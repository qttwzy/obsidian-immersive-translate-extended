#!/usr/bin/env node
"use strict";

// Official-runtime compatibility smoke check. It fetches (or reads) the
// official userscript, resolves its version against RUNTIME_COMPAT_MATRIX,
// and runs the static anchor probes the plugin uses at activation time. The
// script itself is never executed.
//
// Exit codes:
//   0  no monitored interface risk detected (includes unchanged unknown versions)
//   1  usage or internal error
//   2  the official script could not be fetched or its version unreadable
//   3  risk: a declared capability moved or relevant static evidence changed/failed

const fs = require("node:fs");
const { createHash } = require("node:crypto");

const {
  OFFICIAL_RUNTIME_URL,
  RUNTIME_CAPABILITY_NAMES,
  SUPPORTED_OFFICIAL_RUNTIME_VERSION,
  readRuntimeVersion,
  resolveRuntimeCompatibility,
} = require("../plugin/runtime-contract");
const {
  OBSIDIAN_MOCK_SIDE_PANEL_MIN_WIDTH,
  patchUserscriptHostContentBridge,
  patchUserscriptHostLifecycleGuard,
  patchUserscriptHostRegionBridge,
  patchUserscriptSidePanelMinWidth,
} = require("../plugin/userscript-compat");

const { diagnoseRuntimeRisk, REFERENCE_PROFILE, REQUIRED_IDS, FUNCTION_GROUPS, BRANCH_TESTS, REGISTRATION_KEYS } = require("./runtime-risk-contract");

const EXIT_CODES = { ok: 0, usage: 1, source: 2, drift: 3 };
const FETCH_TIMEOUT_MS = 30000;
const CAPABILITY_LABELS = {
  hostContentBridge: "宿主内容桥（Dashboard 设置同步）",
  lifecycleGuard: "生命周期保护（设置窗口的自动翻译）",
  regionBridge: "区域增量补译（设置窗口的局部重译）",
  sidePanelWidth: "侧栏宽度补丁",
};

function probeSource(source) {
  const compatibility = resolveRuntimeCompatibility(readRuntimeVersion(source));
  const probes = {};
  let patched = source;
  probes.sidePanelWidth = patchUserscriptSidePanelMinWidth(patched, OBSIDIAN_MOCK_SIDE_PANEL_MIN_WIDTH);
  if (compatibility.capabilities.sidePanelWidth) patched = probes.sidePanelWidth.source;
  probes.hostContentBridge = patchUserscriptHostContentBridge(patched);
  patched = probes.hostContentBridge.source;
  probes.lifecycleGuard = patchUserscriptHostLifecycleGuard(patched);
  patched = probes.lifecycleGuard.source;
  probes.regionBridge = patchUserscriptHostRegionBridge(patched);
  return { compatibility, probes };
}

function buildRuntimeCompatReport(source, options) {
  const meta = options && typeof options === "object" ? options : {};
  const version = typeof source === "string" ? readRuntimeVersion(source) : "";
  const { compatibility, probes } = typeof source === "string" && version
    ? probeSource(source)
    : { compatibility: resolveRuntimeCompatibility(version), probes: {} };
  const capabilities = {};
  const failedDeclared = [];
  for (const name of RUNTIME_CAPABILITY_NAMES) {
    const probe = probes[name] || { changed: false, reason: "source-unreadable" };
    const declared = compatibility.capabilities[name] === true;
    const probed = probe.changed === true || probe.reason === "already-patched";
    // The host content bridge is the connection layer: it stays available on
    // its probe result, while every automatic capability also needs a
    // declaration for the probed version.
    capabilities[name] = { declared, probed, enabled: probed && (name === "hostContentBridge" || declared), reason: probe.reason };
    if (declared && !probed) failedDeclared.push(name);
  }
  let diagnostic = null;
  // Known older profiles retain their production checks. Unregistered versions
  // and the currently verified reference additionally get static body evidence.
  // This does not change the version or execute or patch an unknown runtime.
  if (version && (!compatibility.known || version === REFERENCE_PROFILE || version === SUPPORTED_OFFICIAL_RUNTIME_VERSION)) {
    const baseline = meta.riskBaseline || require("./runtime-risk-baseline.json");
    diagnostic = diagnoseRuntimeRisk(source, baseline);
    if (!capabilities.hostContentBridge.probed) {
      diagnostic.failures.push("hostContentBridge:" + capabilities.hostContentBridge.reason);
      diagnostic.status = "risk";
    }
  }
  const status = !version ? "unreadable" : failedDeclared.length ? "drift" :
    diagnostic?.status === "risk" ? "risk" : !compatibility.known ? "unchanged" : "ok";
  const exitCode = status === "ok" || status === "unchanged" ? EXIT_CODES.ok : status === "unreadable" ? EXIT_CODES.source : EXIT_CODES.drift;
  // Do not send a fresh issue comment just because an already-open relevant
  // risk survived a new unrelated version. Hash relevant evidence, not the
  // official version, timestamp or full source.
  const riskSignature = exitCode === EXIT_CODES.drift ? createHash("sha256").update(JSON.stringify({
    status,
    reference: diagnostic?.referenceVersion || compatibility.profile,
    changed: diagnostic?.changedFingerprints || {},
    failures: diagnostic?.failures || [],
    failedDeclared: failedDeclared.map(name => [name, capabilities[name].reason]),
  }), "utf8").digest("hex") : "";
  return {
    schemaVersion: 2,
    source: meta.source || "official-cdn",
    url: meta.url || OFFICIAL_RUNTIME_URL,
    checkedAt: new Date().toISOString(),
    version,
    known: compatibility.known,
    profile: compatibility.profile,
    evidence: compatibility.evidence,
    expectedVersion: SUPPORTED_OFFICIAL_RUNTIME_VERSION,
    status,
    exitCode,
    capabilities,
    failedDeclared,
    diagnostic,
    riskSignature,
  };
}

function formatRuntimeCompatReport(report) {
  const lines = [
    "## 官方运行时兼容冒烟",
    "",
    "- 来源：" + report.source,
    "- 官方版本：" + (report.version || "未读取到 @version"),
    "- 矩阵状态：" + (report.known ? "已登记（" + report.profile + "，证据 " + report.evidence + "）" : "未登记"),
    "- 结果：" + report.status + "（退出码 " + report.exitCode + "）",
    "",
    report.status === "risk"
      ? "**需要核查：** 与已验证参考版本相比，相关接口证据发生变化、缺失、歧义或无法解析。并非仅因上游版本号更新而告警。"
      : report.status === "drift"
        ? "**需要修复：** 已登记版本的部分能力未通过接口锚点探测。"
        : report.status === "unchanged"
          ? "未发现当前监测范围内的静态接口变化；本次版本更新不告警。"
          : report.status === "ok"
            ? "已登记能力均通过本次静态接口探测。"
            : "无法读取运行时版本，不能判断兼容性。",
    "",
    "| 能力 | 矩阵声明 | 锚点探测 | 结论 | 探测结果 |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const name of RUNTIME_CAPABILITY_NAMES) {
    const capability = report.capabilities[name] || {};
    lines.push("| " + (CAPABILITY_LABELS[name] || name) + " | " +
      (capability.declared ? "允许" : "未声明") + " | " +
      (capability.probed ? "通过" : "未通过") + " | " +
      (capability.enabled ? "启用" : "未启用") + " | " +
      (!report.known && capability.reason === "unsupported-version" ? "未登记策略禁用（未作生产接口判断）" : capability.reason || "未探测") + " |");
  }
  if (report.failedDeclared.length > 0) {
    lines.push("", "已登记但探测失败：" + report.failedDeclared.map((name) => CAPABILITY_LABELS[name] || name).join("、"));
  }
  lines.push("", "宿主内容桥属连接层，按锚点探测保留；其余能力要求版本已登记且探测通过。");
  if (report.diagnostic) {
    const diagnostic = report.diagnostic;
    lines.push("", "### 相关接口静态诊断（监控用途）",
      "- 参考版本：v" + diagnostic.referenceVersion + "；指纹证据：" + diagnostic.checkedFingerprints + "/" + diagnostic.expectedFingerprints,
      "- 诊断结果：" + (diagnostic.status === "unchanged" ? "监测范围内指纹一致" : "存在接口变化或证据不足"));
    if (diagnostic.changed.length) lines.push("- 变化指纹：" + diagnostic.changed.join("、"));
    if (diagnostic.failures.length) lines.push("- 未取得可靠证据：" + diagnostic.failures.join("、"));
    lines.push("- 此诊断只覆盖与现有兼容桥直接相关的消息、函数、区域扫描及绑定，不证明任意翻译引擎、Dashboard 完整登录流程或 PDF 功能均未变化。");
  }
  if (!report.known && report.version) lines.push("", "**生产兼容策略未改变：** 本版本仍未登记，静态一致并不等于已适配或已实机验证；相关自动能力仍按既有策略禁用。");
  lines.push("", "已验证回退版本：v" + report.expectedVersion + "；若新运行时影响使用，可在插件设置中安装已验证版本并重启 Obsidian。");
  if (report.status === "risk" || report.status === "drift") {
    lines.push("", "维护者处理：核查官方脚本、修复兼容层并进行回归和实机验证，再更新兼容矩阵及发布插件。");
  }
  if (report.riskSignature) lines.push("", "<!-- imt-runtime-risk: " + report.riskSignature + " -->");
  return lines.join("\n");
}

// Issue bodies also become emails. Lead with the decision, then present
// actionable evidence grouped by the monitoring contract (not by guesses
// about the meaning of individual minified symbols). Do not change risk
// classification, production gates or signature when formatting the report.
const ALERT_FEATURES = {
  hostContentBridge: {
    label: "宿主内容桥（Dashboard 设置同步、整页翻译）",
    task: "对照消息分发与配置注册，核对目标语言同步、整页翻译和回复的调用路径；确认相同语义后再修改桥接锚点。",
    test: "Dashboard 配置读写及目标语言同步、主窗口与独立窗口的翻译指令。",
  },
  lifecycleGuard: {
    label: "生命周期保护（设置窗口自动翻译）",
    task: "重新定位翻译入口、取消/重试保护、页面恢复以及上下文绑定，确认是重命名还是控制流程改变。",
    test: "独立设置窗口开启自动翻译，关闭、快速重开及停止翻译后不得出现迟到的翻译结果。",
  },
  regionBridge: {
    label: "区域增量补译（设置窗口新增内容）",
    task: "先确认生命周期保护，再核对引擎获取与初始化、区域遍历及段落标记，保持增量扫描只作用于目标区域。",
    test: "切换设置导航后只补译新增内容，已译内容保留；停止或重开后拒绝旧任务。",
  },
  sidePanelWidth: {
    label: "侧栏宽度补丁",
    task: "核对侧栏宽度声明与定位锚点，仅在确认目标版本支持该补丁时调整。",
    test: "检查侧栏尺寸、布局与重开行为。",
  },
};
const PROBE_REASONS = {
  "anchor-not-found": "未找到既有定位锚点",
  "ambiguous-anchor": "定位锚点不唯一或作用域/调用绑定不符",
  "partial-patch": "已有补丁标记不完整",
  "prerequisite-not-patched": "前置桥接补丁未安装",
  "unsupported-version": "版本/能力未登记或无对应兼容配置，未执行该能力的定位检查",
  "unexpected-width": "宽度值不同于预期",
  "source-unreadable": "没有可读取的源码",
  "invalid-source": "源码无效",
  "invalid-min-width": "宽度参数不合法",
  "already-patched": "既有补丁检查通过",
  "patched": "补丁定位检查通过",
};
const RAW_ANCHOR_LABELS = {
  lifecycleGate: "翻译会话前置门",
  lifecycleParser: "生命周期状态解析",
  lifecyclePage: "页面翻译入口",
  lifecycleContext: "翻译上下文绑定",
  lifecycleRestore: "上一页面恢复",
  regionWrapper: "区域遍历包装函数",
  traverseAssignment: "区域遍历方法绑定",
  engineGetter: "翻译引擎获取",
  engineInit: "翻译引擎初始化",
  engineGetterName: "引擎获取函数名",
};
const SUPPLEMENTAL_REASONS = {
  missing: "旧定位未找到",
  ambiguous: "定位不唯一",
  "raw-boundary": "原文函数边界不匹配",
  "raw-next-function-ambiguous": "后续函数边界不唯一",
  "raw-handler-binding": "原文处理函数绑定不匹配",
  "raw-restore-name": "恢复函数名定位不满足旧规则",
  "static-parse-failed": "源码静态解析未完成",
  "source-size-or-type": "源码大小或类型不满足检查条件",
};

function formatRuntimeAlertTitle(report) {
  return report.known
    ? "[IMT 兼容预警] 官方运行时 v" + report.version + " 已登记版本检查异常"
    : "[IMT 兼容预警] 官方运行时 v" + report.version + " 待适配验证，暂缓更新";
}

function evidenceGroup(diagnostic, ids) {
  const changed = ids.filter(id => diagnostic.changed.includes(id));
  const missing = ids.filter(id => diagnostic.failures.includes(id + ":missing"));
  const ambiguous = ids.filter(id => diagnostic.failures.includes(id + ":ambiguous"));
  // A parser/size failure prevents all comparisons, with no per-ID results.
  const unlocated = diagnostic.checkedFingerprints === 0 ? ids.filter(id => !missing.includes(id) && !ambiguous.includes(id)) : [];
  const unavailable = missing.length + ambiguous.length + unlocated.length;
  return { changed, missing, ambiguous, unlocated, compared: ids.length - unavailable, total: ids.length };
}

function evidenceGroupSummary(group) {
  return "可比对 " + group.compared + "/" + group.total + " 项，其中 " + group.changed.length +
    " 项指纹变化；" + (group.total - group.compared) + " 项未取得比对结果。";
}

function formatEvidenceName(id) {
  return "`" + id.replace(/^(?:dispatch|registration):/, "") + "`";
}

function formatEvidenceRows(label, group, showCounts = true) {
  const lines = ["- **" + label + "：**" + (showCounts ? " " + evidenceGroupSummary(group) : "")];
  for (const [key, title] of [["changed", "指纹变化"], ["missing", "旧定位未找到"], ["ambiguous", "定位不唯一"]]) {
    if (group[key].length) lines.push("  - " + title + "：" + group[key].map(formatEvidenceName).join("、"));
  }
  if (!showCounts && lines.length === 1) lines[0] += group.unlocated.length ? " 无法完成比较。" : " 无定位异常或指纹变化。";
  // When parsing could not start, every identifier is unavailable for the
  // same reason. Show the global cause once, not a fabricated list of misses.
  return lines;
}

function formatSupplementalFailure(failure) {
  const cut = failure.lastIndexOf(":");
  if (cut < 0) return SUPPLEMENTAL_REASONS[failure] || "`" + failure + "`";
  const id = failure.slice(0, cut);
  const reason = failure.slice(cut + 1);
  const anchor = id.startsWith("anchor:") ? id.slice("anchor:".length) : "";
  const label = RAW_ANCHOR_LABELS[anchor] || (id === "hostContentBridge" ? "宿主内容桥探测" : reason === "raw-restore-name" ? "页面恢复函数" : "");
  return (label ? label + " " : "") + "`" + (anchor || id) + "`：" + (SUPPLEMENTAL_REASONS[reason] || PROBE_REASONS[reason] || "`" + reason + "`");
}

function formatRuntimeAlert(report) {
  const version = "v" + report.version;
  const fallback = "v" + report.expectedVersion;
  const baseline = resolveRuntimeCompatibility(report.expectedVersion);
  const diagnostic = report.diagnostic;
  const lines = [
    report.known
      ? "官方运行时 " + version + " 此前已登记支持，本次兼容检查发现异常，需要核查。"
      : "官方运行时 " + version + " 尚未登记支持；相关代码有变化或无法确认一致，需要进行适配验证。",
    "这是静态检查结论，并非已确认的实机故障。",
  ];
  // The inspected artifact is the currently served upstream script; installed
  // copies do not change simply because upstream published a new version.
  if (!report.known) {
    const disabled = RUNTIME_CAPABILITY_NAMES.filter(name => baseline.capabilities[name] && !report.capabilities[name]?.enabled);
    lines.push("已安装的 " + fallback + " 不受此次上游脚本变化影响。" +
      (disabled.length ? "若换装 " + version + "，原本支持的" + disabled.map(name => ALERT_FEATURES[name].label).join("、") + "暂时不可用，应优先核查并适配。" : ""));
    if (report.capabilities.hostContentBridge?.enabled) lines.push("Dashboard 桥接层通过静态定位检查，仍需核实调用路径与实机行为。");
    lines.push("建议继续使用 " + fallback + "；若已换装新版本，可在插件设置中安装已验证版本并重启 Obsidian。");
  } else {
    if (report.failedDeclared.length) lines.push("本次未通过静态补丁检查的是：" + report.failedDeclared.map(name => ALERT_FEATURES[name].label).join("、") + "。");
    lines.push(report.version === report.expectedVersion
      ? "应暂缓重新下载这个运行时；现有安装若正常，可继续使用并等待核查。"
      : "暂缓换装 " + version + "；如已换装，可在插件设置中安装已验证的 " + fallback + " 并重启 Obsidian。");
  }
  lines.push("", "## 1. 功能影响和适配方向", "", "检测对象：沉浸式翻译 " + version + " 官方 userscript（" + (report.source === "official-cdn" ? "官方 CDN" : "本地源码重放") + "）。");
  if (diagnostic) {
    lines.push("", "以实机验证过的 v" + diagnostic.referenceVersion + " 为基线，本次取得 " +
      diagnostic.checkedFingerprints + "/" + diagnostic.expectedFingerprints + " 项可比对指纹：" +
      diagnostic.changed.length + " 项变化、" + (diagnostic.checkedFingerprints - diagnostic.changed.length) +
      " 项一致，另有 " + (diagnostic.expectedFingerprints - diagnostic.checkedFingerprints) + " 项无法比对。");
  } else {
    lines.push("", "此已登记旧版本只执行对应兼容配置的补丁定位检查；不适用当前参考版本的指纹统计。");
  }
  for (const name of RUNTIME_CAPABILITY_NAMES) {
    const capability = report.capabilities[name];
    const feature = ALERT_FEATURES[name];
    const baselineEnabled = baseline.capabilities[name] === true;
    const gate = capability.declared ? "已登记支持" : "尚未登记支持";
    const reason = PROBE_REASONS[capability.reason] || "`" + capability.reason + "`";
    const group = diagnostic && FUNCTION_GROUPS[name] ? evidenceGroup(diagnostic, FUNCTION_GROUPS[name]) : null;
    lines.push("", "**" + feature.label + "**");
    if (name === "sidePanelWidth" && !baselineEnabled && !capability.enabled && !capability.declared) {
      lines.push("- " + fallback + " 本来就不启用此补丁；" + version + " 保持关闭。本次定位结果：" + reason + "。不属于新增功能损失。");
      continue;
    }
    if (name === "hostContentBridge") {
      lines.push("- 生产策略按定位检查决定是否启用；本次" + reason + "，" + (capability.enabled ? "桥接层仍可启用（未实机验证新结果）。" : "桥接层无法启用。"));
    } else if (capability.reason === "unsupported-version" && !capability.declared) {
      lines.push("- " + fallback + (baselineEnabled ? " 已支持该能力" : " 未开放该能力") + "；本插件尚未为 " + version + " 开放该能力，因此主动关闭。本次没有执行该功能的生产定位检查，不能据此断言接口失效。");
    } else {
      lines.push("- " + gate + "；" + reason + "，当前" + (capability.enabled ? "可启用" : "关闭") + "（静态结果）。");
    }
    if (group) lines.push("- 相关函数：" + evidenceGroupSummary(group));
    const needReview = report.failedDeclared.includes(name) || !report.known || (group && (group.changed.length || group.compared < group.total));
    if (needReview) lines.push("- **适配建议：** " + feature.task, "- **验收：** " + feature.test);
  }
  if (diagnostic) {
    lines.push("", "## 2. 具体变动线索（供开发和 Agent 定位）", "",
      "指纹比较考虑了函数文本及所在作用域。官方压缩后的变量/函数名变化也会触发差异；“旧定位未找到”不代表该功能已被删除。以下按监控契约分组，不推断每个压缩符号的业务语义。");
    for (const [name, ids] of Object.entries(FUNCTION_GROUPS)) {
      lines.push(...formatEvidenceRows(ALERT_FEATURES[name].label + "函数", evidenceGroup(diagnostic, ids), false));
    }
    lines.push(...formatEvidenceRows("消息分发分支（共享调用入口）", evidenceGroup(diagnostic, Object.keys(BRANCH_TESTS).map(name => "dispatch:" + name))),
      ...formatEvidenceRows("消息注册属性（共享配置与翻译入口）", evidenceGroup(diagnostic, REGISTRATION_KEYS.map(name => "registration:" + name))),
      ...formatEvidenceRows("区域段落标记", evidenceGroup(diagnostic, ["region:marking"])),
      ...formatEvidenceRows("生产定位规则聚合签名", evidenceGroup(diagnostic, ["raw:production-anchors"])));
    const evidenceFailures = new Set(REQUIRED_IDS.flatMap(id => [id + ":missing", id + ":ambiguous"]));
    const supplemental = diagnostic.failures.filter(failure => !evidenceFailures.has(failure));
    if (supplemental.length) {
      lines.push("", "**补充定位异常（不重复计入 " + diagnostic.expectedFingerprints + " 项分母）：**");
      for (const failure of supplemental) lines.push("- " + formatSupplementalFailure(failure));
    }
  }
  lines.push("", "## " + (diagnostic ? "3" : "2") + ". 处理及发布条件", "",
    "检查 `plugin/userscript-compat.js` 的兼容定位逻辑，结合 `scripts/runtime-risk-contract.js` 的监测分组对照两版源码。仅修改证实失效的兼容逻辑；通过相关回归和 Obsidian 实机验证后，再更新 `plugin/runtime-contract.js` 的版本登记、监控基线并决定是否发布插件。",
    "检查仅覆盖接入现有桥接功能的相关接口；不能据此认定翻译引擎整体、Dashboard 完整登录流程或 PDF 功能兼容性。",
    "", "[完整技术诊断（Actions 运行记录）](https://github.com/qttwzy/obsidian-immersive-translate-extended/actions/workflows/runtime-compat-watch.yml)",
    "", "<!-- imt-runtime-risk: " + report.riskSignature + " -->");
  return lines.join("\n");
}

function parseArgs(argv) {
  const options = { source: "", url: "", report: "", issueReport: "", json: false, help: false };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === "--json") options.json = true;
    else if (argument === "--help") options.help = true;
    else if (argument === "--source" || argument === "--url" || argument === "--report" || argument === "--issue-report") {
      const value = argv[++index];
      if (typeof value !== "string" || !value) return { error: argument + " needs a value" };
      if (argument === "--source") options.source = value;
      else if (argument === "--url") options.url = value;
      else if (argument === "--report") options.report = value;
      else options.issueReport = value;
    } else return { error: "unknown argument: " + argument };
  }
  return { options };
}

async function fetchOfficialRuntime(url) {
  const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return await response.text();
}

async function runRuntimeCompatCheck(argv, io) {
  const output = io && io.stdout && typeof io.stdout.write === "function" ? io.stdout : process.stdout;
  const errorOutput = io && io.stderr && typeof io.stderr.write === "function" ? io.stderr : process.stderr;
  const loadRemote = io && typeof io.fetchRuntime === "function" ? io.fetchRuntime : fetchOfficialRuntime;
  const parsed = parseArgs(argv);
  if (parsed.error) {
    errorOutput.write("check-runtime-compat: " + parsed.error + "\n");
    return EXIT_CODES.usage;
  }
  const { options } = parsed;
  if (options.help) {
    output.write("Usage: node scripts/check-runtime-compat.js [--source <file>] [--url <url>] [--json] [--report <file>] [--issue-report <file>]\n");
    return EXIT_CODES.ok;
  }
  const url = options.url || OFFICIAL_RUNTIME_URL;
  let source = "";
  let sourceLabel = "official-cdn";
  try {
    if (options.source) {
      source = fs.readFileSync(options.source, "utf8");
      sourceLabel = options.source;
    } else {
      source = await loadRemote(url);
    }
  } catch (error) {
    errorOutput.write("check-runtime-compat: cannot read the official runtime (" + (error && error.message ? error.message : "unknown error") + ")\n");
    return EXIT_CODES.source;
  }
  const report = buildRuntimeCompatReport(source, { source: sourceLabel, url });
  if (!report.version) {
    errorOutput.write("check-runtime-compat: the source has no readable @version\n");
    return EXIT_CODES.source;
  }
  const markdown = formatRuntimeCompatReport(report);
  if (options.report) fs.writeFileSync(options.report, markdown + "\n", "utf8");
  if (options.issueReport && report.exitCode === EXIT_CODES.drift) fs.writeFileSync(options.issueReport, formatRuntimeAlert(report) + "\n", "utf8");
  if (options.json) output.write(JSON.stringify(report, null, 2) + "\n");
  else output.write(markdown + "\n");
  return report.exitCode;
}

if (require.main === module) {
  runRuntimeCompatCheck(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
    if (code === EXIT_CODES.drift) process.stderr.write("check-runtime-compat: runtime interface risk or declared capability drift detected\n");
  }).catch((error) => {
    process.stderr.write("check-runtime-compat: " + (error && error.stack ? error.stack : String(error)) + "\n");
    process.exitCode = EXIT_CODES.usage;
  });
}

module.exports = {
  EXIT_CODES,
  probeSource,
  buildRuntimeCompatReport,
  formatRuntimeCompatReport,
  formatRuntimeAlert,
  formatRuntimeAlertTitle,
  parseArgs,
  runRuntimeCompatCheck,
};
