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

const { diagnoseRuntimeRisk, REFERENCE_PROFILE } = require("./runtime-risk-contract");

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

// Issue bodies also become emails: keep them actionable, not diagnostic dumps.
// The full report remains available in the Actions run summary.
function formatRuntimeAlertTitle(report) {
  return report.known
    ? "[IMT 提醒] 沉浸式翻译 v" + report.version + " 兼容检查异常"
    : "[IMT 提醒] 沉浸式翻译 v" + report.version + " 可能不兼容，暂缓更新";
}

function formatRuntimeAlert(report) {
  const version = "v" + report.version;
  const fallback = "v" + report.expectedVersion;
  const lines = [];
  if (report.known) {
    lines.push("沉浸式翻译 " + version + " 此前已纳入支持范围，但这次自动检查发现异常。尚未确认实际使用时是否会出错。");
  } else {
    lines.push("沉浸式翻译发布了 " + version + "，自动检查发现它与 Obsidian 插件的对接方式可能有变化，尚未确认新版本能否正常使用。");
  }
  const visible = {
    hostContentBridge: "官方设置页（Dashboard）的配置同步",
    lifecycleGuard: "设置窗口的自动翻译",
    regionBridge: "设置窗口新增内容的局部补译",
    sidePanelWidth: "沉浸式翻译侧栏宽度",
  };
  if (!report.known) {
    const baseline = resolveRuntimeCompatibility(report.expectedVersion);
    const disabled = RUNTIME_CAPABILITY_NAMES.filter(name => baseline.capabilities[name] && !report.capabilities[name]?.enabled).map(name => visible[name]);
    lines.push("", "**对你的影响：** 已安装的 " + fallback + " 不会因这次上游发布而改变。");
    if (disabled.length) lines.push("若换装 " + version + "，插件将暂时关闭原本支持的功能：" + disabled.join("、") + "，直到确认兼容。");
    if (report.capabilities.hostContentBridge?.enabled) lines.push("官方设置页的配置同步通过了代码检查，但尚未在 Obsidian 中实际测试。");
    lines.push("", "**你现在要做什么：** 正常使用 " + fallback + " 即可，不必升级；若已换装新版本，可在插件设置中安装已验证版本并重启 Obsidian。");
  } else {
    const failed = report.failedDeclared.map(name => visible[name]);
    lines.push("", "**对你的影响：** " + (failed.length ? "本次检查异常涉及：" + failed.join("、") + "。" : "检查发现它与本插件的对接方式可能有变化，具体受影响的功能仍需确认。") + "这不是对实际故障的确认。");
    if (report.version === report.expectedVersion) {
      lines.push("", "**你现在要做什么：** 暂缓重新下载这个运行时；若现有安装正常，可继续使用并等待核查。");
    } else {
      lines.push("", "**你现在要做什么：** 暂缓换装 " + version + "；如已换装，可在插件设置中安装已验证的 " + fallback + " 并重启 Obsidian。");
    }
  }
  lines.push("", "**维护计划：** 对比官方脚本，确认是否需要修改插件；完成必要的回归和实机验证后再宣布支持。",
    "", "[查看完整技术诊断（Actions 运行记录）](https://github.com/qttwzy/obsidian-immersive-translate-extended/actions/workflows/runtime-compat-watch.yml)",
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
