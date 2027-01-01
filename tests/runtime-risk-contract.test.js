"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  FUNCTION_GROUPS, REQUIRED_IDS, collectEvidence, makeBaseline, diagnoseRuntimeRisk, validateBaseline,
} = require("../scripts/runtime-risk-contract");
const { EXIT_CODES, buildRuntimeCompatReport, formatRuntimeCompatReport } = require("../scripts/check-runtime-compat");
const { actual136ReadingHostLifecycleFixture, hostRegionBridgeFixture } = require("./helpers/userscript-host-bridge");

// Reduced, synthetic source representing the reference profile. It is not
// the official runtime and is never executed. Use the real release asset to
// generate the committed baseline; this fixture tests the diagnostic logic.
function referenceFixture() {
  let lifecycle = actual136ReadingHostLifecycleFixture("1.36.7");
  lifecycle = lifecycle.slice(lifecycle.indexOf("let ile;"))
    .replace("let r=await ctx(e,t),i;", "let r=await VXe(e,t),i;");
  let region = hostRegionBridgeFixture("1.36.7")
    .replace("// @version 1.36.7\n", "")
    .replace("/* __imtHostLifecycleGuardV1 */", "")
    .replace("const document=controls.document,globalThis=controls.globalObject,Ir=controls.ur;", "let Ir;Ir={hasMark(e){return !!e.marked},mark(e){e.marked=true}};")
    .replace("const oi=()=>({}),ly=async(_name,callback)=>await callback();", "function oi(e,t){return {}}async function ly(e,t){return await t()}")
    .replace("function initEngine(e,t)", "function SLe(e,t)")
    .replace("initEngine(Dn.ctx)", "SLe(Dn.ctx)")
    .replace('else if(o.type==="switchTranslationMode"){}', 'else if(o.type==="switchTranslationMode"){}else if(o.type=="getMiniConfigAsync"||o.type=="getConfig")i=await gle(r,o.data);else if(o.type=="setMiniConfigAsync"||o.type=="setConfig")i=await dle(r,o.data);else if(o.type=="updateTranslationThemeConfig")i=await Het(o.data);');
  let source = [
    "// @version 1.36.7",
    lifecycle,
    region,
    "function contentReceiver(r){if(r==='updateContextState'&&touch(),r===\"updateTargetLanguage\"){setLanguage();}}",
    "FXe({getMiniConfig:gle,setMiniConfig:dle,switchTranslationMode:lle,translatePage:va,updateTranslationThemeConfig:Het});",
    "function unrelatedFeature(){return 1}",
  ].join("\n");
  const symbols = {"MHt": "qGt", "EHt": "WGt", "_p": "Vp", "De": "Ie", "fl": "Ml", "FXe": "xet", "gle": "Kle", "dle": "Yle", "lle": "qle", "Het": "Att", "VXe": "Met", "tGt": "vqt", "va": "Ea", "$0e": "Fbe", "Fet": "Stt", "mb": "xb", "XR": "v_", "Gse": "Ele", "i_": "A_", "Bc": "Wc", "Cr": "Ir", "Es": "Bs", "fn": "bn", "Zo": "ia", "B$e": "TXe", "U$e": "vXe", "C3e": "cCe", "Dh": "Bh", "qS": "l2", "ky": "Fy", "oJ": "NJ", "Wl": "eu", "SLe": "t7e", "ai": "gi", "bh": "Ch", "oi": "di", "ly": "yy", "rIe": "BIe", "xX": "XX", "Ir": "Pr", "Dn": "kn", "Eh": "_h"};
  const names = Object.keys(symbols).map(name => name.replace(/[$]/g, "\\$")).join("|");
  source = source.replace(new RegExp("(?<![\\w$])(?:" + names + ")(?![\\w$])", "g"), name => symbols[name]);
  source = source.replace("// @version 1.36.7", "// @version 1.36.8");
  // Match the renamed local bindings used by the production page guard.
  source = source.replace(/\b(?:I|P|x|w)\b/g, name => ({ I:"M", P:"L", x:"w", w:"x" })[name]);
  for (const name of Object.values(FUNCTION_GROUPS).flat()) {
    if (!source.includes("function " + name + "(")) source += "\nfunction " + name + "(){return 1}";
  }
  return source;
}

function withVersion(source, version) {
  return source.replace("// @version 1.36.8", "// @version " + version);
}

test("committed baseline is the digest-only contract for the real verified runtime", () => {
  const baseline = require("../scripts/runtime-risk-baseline.json");
  assert.equal(validateBaseline(baseline), baseline);
  assert.equal(baseline.version, "1.36.8");
  assert.equal(Object.keys(baseline.fingerprints).length, REQUIRED_IDS.length);
  assert.ok(Object.values(baseline.fingerprints).every(hash => /^[a-f0-9]{64}$/.test(hash)));
});

test("a version bump and unrelated code changes remain quiet with unchanged profile evidence", () => {
  const source = referenceFixture();
  assert.deepEqual(collectEvidence(source).failures, []);
  const baseline = makeBaseline(source);
  const candidate = withVersion(source, "1.36.9").replace("function unrelatedFeature(){return 1}", "function unrelatedFeature(){return 2}");
  const diagnostic = diagnoseRuntimeRisk(candidate, baseline);
  assert.equal(diagnostic.status, "unchanged");
  assert.equal(diagnostic.checkedFingerprints, REQUIRED_IDS.length);
  const report = buildRuntimeCompatReport(candidate, { riskBaseline: baseline });
  assert.equal(report.status, "unchanged", JSON.stringify(report.diagnostic));
  assert.equal(report.exitCode, EXIT_CODES.ok);
  assert.equal(report.version, "1.36.9");
  assert.equal(report.known, false);
  assert.equal(report.capabilities.lifecycleGuard.enabled, false);
  assert.equal(report.capabilities.regionBridge.enabled, false);
  assert.equal(report.capabilities.hostContentBridge.enabled, true);
  assert.equal(report.riskSignature, "");
  assert.match(formatRuntimeCompatReport(report), /本次版本更新不告警/);
  assert.match(formatRuntimeCompatReport(report), /生产兼容策略未改变/);
});

test("changed relevant function behavior is risk even when the version stays unknown and its header still matches", () => {
  const source = referenceFixture(), baseline = makeBaseline(source);
  const candidate = withVersion(source, "1.36.9").replace("function xb(){return 1}", "function xb(){return 0}");
  const report = buildRuntimeCompatReport(candidate, { riskBaseline: baseline });
  assert.equal(report.status, "risk");
  assert.equal(report.exitCode, EXIT_CODES.drift);
  assert.deepEqual(report.diagnostic.changed, ["xb"]);
  assert.match(report.riskSignature, /^[a-f0-9]{64}$/);
  assert.match(formatRuntimeCompatReport(report), /变化指纹：xb/);
});

test("changed direct dispatcher arm is relevant but a new unrelated arm is not", () => {
  const source = referenceFixture(), baseline = makeBaseline(source);
  const change = withVersion(source, "1.36.9").replace('else if(o.type=="getMiniConfigAsync"||o.type=="getConfig")i=await Kle(r,o.data);', 'else if(o.type=="getMiniConfigAsync"||o.type=="getConfig")i=await Kle(r,o.data?.broken);');
  const report = buildRuntimeCompatReport(change, { riskBaseline: baseline });
  assert.equal(report.status, "risk");
  assert.deepEqual(report.diagnostic.changed, ["dispatch:getMiniConfig"]);
  const unrelated = withVersion(source, "1.36.9").replace('else if(o.type==="getAsyncTranslationServiceList"){}', 'else if(o.type==="getAsyncTranslationServiceList"){}else if(o.type==="subtitle-only"){}');
  assert.equal(buildRuntimeCompatReport(unrelated, { riskBaseline: baseline }).status, "unchanged");
});

test("renamed, missing and duplicate relevant anchors are risks, not verified by a version rewrite", () => {
  const source = referenceFixture(), baseline = makeBaseline(source);
  const rename = withVersion(source, "1.36.9").replace("function l2(", "function olderWrapper(");
  assert.equal(buildRuntimeCompatReport(rename, { riskBaseline: baseline }).status, "risk");
  assert.ok(diagnoseRuntimeRisk(rename, baseline).failures.includes("l2:missing"));
  const missing = withVersion(source, "1.36.9").replace("function eu(){return kn||null}", "");
  assert.ok(diagnoseRuntimeRisk(missing, baseline).failures.includes("eu:missing"));
  const duplicate = withVersion(source, "1.36.9") + "\nfunction eu(){return kn||null}";
  assert.ok(diagnoseRuntimeRisk(duplicate, baseline).failures.includes("eu:ambiguous"));
  const rawCollision = withVersion(source, "1.36.9") + "\nconst unrelated = 'function eu(){return kn||null}';";
  assert.ok(diagnoseRuntimeRisk(rawCollision, baseline).failures.includes("anchor:engineGetter:ambiguous"));
  for (const candidate of [missing, duplicate, rawCollision]) {
    assert.equal(buildRuntimeCompatReport(candidate, { riskBaseline: baseline }).exitCode, EXIT_CODES.drift);
  }
});

test("unresolved static parse or stale baseline cannot result in a quiet success", () => {
  const source = referenceFixture(), baseline = makeBaseline(source);
  const unreadable = withVersion(source, "1.36.9") + "\nfunction !!!";
  const report = buildRuntimeCompatReport(unreadable, { riskBaseline: baseline });
  assert.equal(report.status, "risk");
  assert.ok(report.diagnostic.failures.includes("static-parse-failed"));
  assert.throws(() => diagnoseRuntimeRisk(source, { ...baseline, version: "1.35.1" }), /invalid or stale/);
});

test("known reference versions still run the production checks and detect body changes", () => {
  const source = referenceFixture(), baseline = makeBaseline(source);
  const healthy = buildRuntimeCompatReport(source, { riskBaseline: baseline });
  assert.equal(healthy.known, true);
  assert.equal(healthy.status, "ok", JSON.stringify(healthy));
  assert.equal(healthy.capabilities.lifecycleGuard.enabled, true);
  const drift = buildRuntimeCompatReport(source.replace("function l2(", "function olderWrapper("), { riskBaseline: baseline });
  assert.equal(drift.status, "drift");
  assert.ok(drift.failedDeclared.includes("regionBridge"));
  const changed = buildRuntimeCompatReport(source.replace("function xb(){return 1}", "function xb(){return 0}"), { riskBaseline: baseline });
  assert.equal(changed.known, true);
  assert.equal(changed.status, "risk");
});

test("the risk signature ignores version-only changes but detects different relevant evidence", () => {
  const source = referenceFixture(), baseline = makeBaseline(source);
  const first = source.replace("function xb(){return 1}", "function xb(){return 0}");
  const second = first.replace("function unrelatedFeature(){return 1}", "function unrelatedFeature(){return 99}");
  const third = first.replace("function xb(){return 0}", "function xb(){return false}");
  const reports = [[first, "1.36.9"], [second, "1.36.10"], [third, "1.36.11"]].map(([text, version]) => buildRuntimeCompatReport(withVersion(text, version), { riskBaseline: baseline }));
  assert.equal(reports[0].riskSignature, reports[1].riskSignature);
  assert.notEqual(reports[0].riskSignature, reports[2].riskSignature);
  assert.match(formatRuntimeCompatReport(reports[1]), /官方版本：1.36.10/);
  assert.match(formatRuntimeCompatReport(reports[1]), new RegExp("<!-- imt-runtime-risk: " + reports[1].riskSignature + " -->"));
});


test("the real Issue workflow comments only on a changed relevant-risk signature", { skip: require("node:child_process").spawnSync("bash", ["--version"]).status !== 0 }, (t) => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const { spawnSync } = require("node:child_process");
  const roots = ["public-site/.github/workflows/runtime-compat-watch.yml", ".github/workflows/runtime-compat-watch.yml"]
    .map(file => path.join(__dirname, "..", file));
  const workflow = fs.readFileSync(roots.find(file => fs.existsSync(file)), "utf8");
  assert.match(workflow, /if: steps\.compat\.outputs\.code == '3'/);
  assert.match(workflow, /steps\.compat\.outputs\.code != '0' && steps\.compat\.outputs\.code != '3'/);
  const section = workflow.split("      - name: Open or update the drift issue\n")[1];
  const script = section.split("        run: |\n")[1].split("\n\n      #")[0].split("\n").map(line => line.slice(10)).join("\n");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "imt-risk-workflow-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const log = path.join(directory, "gh.log");
  const fake = [
    'gh() {',
    '  printf "%s\\n" "$*" >> "$GH_TEST_LOG";',
    '  case "$1 $2" in',
    '    "issue list") printf "%s\\n" "$GH_TEST_NUMBER" ;;',
    '    "issue view") if [[ "$*" == *".title"* ]]; then printf "%s\\n" "$GH_TEST_TITLE"; else printf "%s\\n" "$GH_TEST_REPORT"; fi ;;',
    '  esac',
    '}',
  ].join("\n");
  const previous = "官方版本：1.36.9\n<!-- imt-runtime-risk: " + "a".repeat(64) + " -->";
  function run(signature, number = "16", body = previous) {
    const report = "官方版本：1.36.10\n<!-- imt-runtime-risk: " + signature + " -->";
    fs.writeFileSync(path.join(directory, "runtime-alert.md"), report + "\n");
    fs.writeFileSync(log, "");
    const result = spawnSync("bash", ["-euo", "pipefail", "-c", fake + "\n" + script], {
      cwd: directory, encoding: "utf8", env: { ...process.env,
        RUNTIME_ALERT_TITLE: "[IMT 提醒] 沉浸式翻译 v1.36.10 可能不兼容，暂缓更新", RUNTIME_RISK_SIGNATURE: signature,
        GH_TEST_LOG: log, GH_TEST_TITLE: "[IMT 兼容性预警] 官方运行时 v1.36.9 相关接口风险", GH_TEST_REPORT: body, GH_TEST_NUMBER: number,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return fs.readFileSync(log, "utf8");
  }
  const unchanged = run("a".repeat(64));
  assert.match(unchanged, /issue edit 16 --title .*1\.36\.10/);
  assert.match(unchanged, /issue edit 16 --body-file runtime-alert\.md/);
  assert.doesNotMatch(unchanged, /issue comment/);
  assert.match(run("b".repeat(64)), /issue comment 16 --body-file runtime-alert\.md/);
  assert.match(run("a".repeat(64), ""), /issue create .*--body-file runtime-alert\.md/);
  const exact = "官方版本：1.36.10\n<!-- imt-runtime-risk: " + "a".repeat(64) + " -->";
  assert.doesNotMatch(run("a".repeat(64), "16", exact), /issue comment|--body-file/);
});
