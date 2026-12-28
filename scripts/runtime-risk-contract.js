"use strict";

// Monitoring-only evidence for the currently live-verified 1.36.7 profile.
// Parse the official script as data; never execute it or override its version.
// Fingerprint directly integrated functions and dispatch arms rather than the
// whole bundle. Unknown, missing, or ambiguous evidence is a risk, not a pass.
const acorn = require("acorn");
const { createHash } = require("node:crypto");
const { SUPPORTED_OFFICIAL_RUNTIME_VERSION, readRuntimeVersion } = require("../plugin/runtime-contract");

const REFERENCE_PROFILE = "1.36.7";
const MAX_SOURCE_BYTES = 16 * 1024 * 1024;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

const FUNCTION_GROUPS = {
  hostContentBridge: ["MHt", "EHt", "_p", "De", "fl", "FXe", "gle", "dle", "lle", "Het"],
  lifecycleGuard: ["VXe", "tGt", "va", "$0e", "Fet", "mb", "XR", "Gse", "i_", "Bc", "Cr", "Es", "fn", "Zo", "B$e", "U$e", "C3e", "Dh"],
  regionBridge: ["qS", "ky", "oJ", "Wl", "SLe", "ai", "bh", "oi", "ly", "rIe", "xX"],
};
const FUNCTION_NAMES = new Set(Object.values(FUNCTION_GROUPS).flat());
const BRANCH_TESTS = {
  translatePage: 'o.type==="translatePage"',
  switchTranslationMode: 'o.type==="switchTranslationMode"',
  getMiniConfig: 'o.type=="getMiniConfigAsync"||o.type=="getConfig"',
  setMiniConfig: 'o.type=="setMiniConfigAsync"||o.type=="setConfig"',
  updateTranslationThemeConfig: 'o.type=="updateTranslationThemeConfig"',
  updateTargetLanguage: 'r==="updateTargetLanguage"',
};
const REGISTRATION_KEYS = ["getMiniConfig", "setMiniConfig", "switchTranslationMode", "translatePage", "updateTranslationThemeConfig"];
const LIFECYCLE_BOUNDARY_NAMES = ["EHt", "tGt", "va", "$0e", "Fet"];
const REQUIRED_IDS = [
  ...FUNCTION_NAMES,
  ...Object.keys(BRANCH_TESTS).map(name => "dispatch:" + name),
  ...REGISTRATION_KEYS.map(name => "registration:" + name),
  "region:marking",
  "raw:production-anchors",
].sort();

// These cardinalities track production patcher checks that run on the raw
// source (including duplicates inside an unrelated template/string). Hashing
// the AST bodies alone would miss a new raw anchor collision.
const RAW_ANCHORS = {
  lifecycleGate: /async function [A-Za-z_$][A-Za-z0-9_$]*\(\{isCancelled:e,passGate:t,preparePreviousPage:n,prepareCurrentPage:r,startSession:i\}\)\{/g,
  lifecycleParser: /function [A-Za-z_$][A-Za-z0-9_$]*\(e\)\{if\(!e\)return\{state:void 0,trigger:void 0,startedAt:void 0,floatBallStartId:void 0,documentTerminologyInput:void 0,enableObserver:void 0\}/g,
  lifecyclePage: /async function [A-Za-z_$][A-Za-z0-9_$]*\(e,t,n,\{readingHandoffUrl:r\}=\{\}\)\{if\(!n&&Bc\(\)\)\{!r&&t\?\.trigger!=="auto"&&await Es\(\);return\}let i=!n&&t\?\.enableObserver===!1\?XR\(\):void 0;try\{let o=globalThis\.performance\?\.now\?\.\(\)\?\?Date\.now\(\)/g,
  lifecycleContext: /let r=await [A-Za-z_$][A-Za-z0-9_$]*\(e,t\),i;/g,
  lifecycleRestore: /preparePreviousPage:async\(\)=>\{[A-Za-z_$][A-Za-z0-9_$]*\(\)!=="Original"&&await [A-Za-z_$][A-Za-z0-9_$]*\((?:!0)?\)\}/g,
  regionWrapper: /async function [A-Za-z_$][A-Za-z0-9_$]*\(e,t,n,r\)\{let i=e\.readingRoot,o=i\?\(\)=>!ai\(e\)&&i\.contains\(t\)&&n\?\.shouldContinue\?\.\(\)!==!1:n\?\.shouldContinue;if\(ai\(e\)\|\|o\?\.\(\)===!1\)return;let a=oi\(e\.ctx\),s=n\?\.waitForParagraphs\?\[\]:void 0,l=[^;]{1,240};await ly\("initial_traverse_ms",\(\)=>e\.traverseContent\(/g,
  traverseAssignment: "r.traverseContent=ky,r.walkContainer=ky",
  engineGetter: "function Wl(){return Dn||null}",
  engineInit: "let n=t?.readingRoot,r=n?{}:Dn??{};n?Eh=r:Dn=r;",
  engineGetterName: "function Wl(",
};

function digest(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function countRaw(source, pattern) {
  if (typeof pattern === "string") return source.split(pattern).length - 1;
  return Array.from(source.matchAll(pattern)).length;
}

function textOf(source, node) {
  return source.slice(node.start, node.end);
}

function propKey(node) {
  if (!node || node.computed) return "";
  return node.key?.name || node.key?.value || "";
}

function isFunction(node) {
  return node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression";
}

function scopeOf(source, stack) {
  return stack.map(node => source.slice(node.start, node.body.start));
}

function collectEvidence(source) {
  if (typeof source !== "string" || Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) return { fingerprints: {}, failures: ["source-size-or-type"] };
  let ast;
  try {
    ast = acorn.parse(source, { ecmaVersion: "latest", sourceType: "script" });
  } catch (_) {
    // Do not include third-party contents in logs or issues.
    return { fingerprints: {}, failures: ["static-parse-failed"] };
  }

  const matches = new Map(REQUIRED_IDS.map(id => [id, []]));
  const add = (id, node, scopes, content) => {
    if (matches.has(id)) matches.get(id).push({
      node, scope: scopeOf(source, scopes), text: content === undefined ? textOf(source, node) : content,
    });
  };
  const tests = new Map(Object.entries(BRANCH_TESTS).map(([name, raw]) => [raw, name]));
  const stack = [{ node: ast, scopes: [] }];
  while (stack.length) {
    const { node, scopes } = stack.pop();
    if (node.type === "FunctionDeclaration" && FUNCTION_NAMES.has(node.id?.name)) add(node.id.name, node, scopes);
    if (node.type === "IfStatement") {
      const key = tests.get(textOf(source, node.test)) || (node.test.type === "SequenceExpression" ? tests.get(textOf(source, node.test.expressions.at(-1))) : undefined);
      if (key) add("dispatch:" + key, node, scopes, textOf(source, node.test) + "\n" + textOf(source, node.consequent));
    }
    if (node.type === "AssignmentExpression" && node.left.type === "Identifier" && node.left.name === "Ir" &&
        node.right.type === "ObjectExpression" && node.right.properties.some(p => propKey(p) === "hasMark")) {
      add("region:marking", node, scopes);
    }
    if (node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "FXe" && node.arguments[0]?.type === "ObjectExpression") {
      for (const property of node.arguments[0].properties) {
        const key = propKey(property);
        if (REGISTRATION_KEYS.includes(key)) add("registration:" + key, property, scopes);
      }
    }
    const childScopes = isFunction(node) ? scopes.concat(node) : scopes;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) stack.push({ node: child, scopes: childScopes });
      } else if (value?.type) stack.push({ node: value, scopes: childScopes });
    }
  }

  const fingerprints = {};
  const failures = [];
  for (const id of REQUIRED_IDS) {
    if (id === "raw:production-anchors") continue;
    const found = matches.get(id);
    if (found.length !== 1) {
      failures.push(id + ":" + (found.length === 0 ? "missing" : "ambiguous"));
      continue;
    }
    const { text, scope } = found[0];
    fingerprints[id] = digest(JSON.stringify({ text, scope }));
  }

  // Protect the production lifecycle patcher's function-section extraction
  // against changed raw boundaries even if the actual AST bodies still match.
  const counts = Object.fromEntries(Object.entries(RAW_ANCHORS).map(([name, pattern]) => [name, countRaw(source, pattern)]));
  for (const name of LIFECYCLE_BOUNDARY_NAMES) {
    const matched = matches.get(name);
    if (matched.length !== 1) continue;
    const node = matched[0].node;
    const nextFunction = /(?:async )?function ([A-Za-z_$][A-Za-z0-9_$]*)\(/g;
    nextFunction.lastIndex = node.body.start + 1;
    const next = nextFunction.exec(source);
    if (!next || next.index < node.end || source.slice(node.end, next.index).trim() !== "") {
      failures.push(name + ":raw-boundary");
      continue;
    }
    if (countRaw(source, "function " + next[1] + "(") !== 1) failures.push(name + ":raw-next-function-ambiguous");
  }
  if (Object.values(counts).some(count => count !== 1)) {
    for (const [name, count] of Object.entries(counts)) if (count !== 1) failures.push("anchor:" + name + ":" + (count === 0 ? "missing" : "ambiguous"));
  }
  const context = Array.from(source.matchAll(RAW_ANCHORS.lifecycleContext));
  const handler = matches.get("EHt");
  if (context.length === 1 && handler.length === 1) {
    const priorHandlers = Array.from(source.matchAll(/async function [A-Za-z_$][A-Za-z0-9_$]*\(e,t\)\{/g))
      .filter(match => match.index < context[0].index);
    if (priorHandlers.at(-1)?.index !== handler[0].node.start) failures.push("EHt:raw-handler-binding");
  }
  if (countRaw(source, "async function Fet(e){") !== 1) failures.push("Fet:raw-restore-name");
  const rawFunctionNames = Object.fromEntries(Array.from(FUNCTION_NAMES).sort().map(name => [name, countRaw(source, "function " + name + "(")]));
  fingerprints["raw:production-anchors"] = digest(JSON.stringify({ counts, rawFunctionNames }));
  return { fingerprints, failures: failures.sort() };
}

function validateBaseline(baseline) {
  if (!baseline || baseline.schemaVersion !== 1 || baseline.profile !== REFERENCE_PROFILE ||
      baseline.version !== SUPPORTED_OFFICIAL_RUNTIME_VERSION || baseline.version !== REFERENCE_PROFILE ||
      !DIGEST_PATTERN.test(baseline.sourceSha256 || "") ||
      JSON.stringify(Object.keys(baseline.fingerprints || {}).sort()) !== JSON.stringify(REQUIRED_IDS) ||
      Object.values(baseline.fingerprints).some(value => !DIGEST_PATTERN.test(value))) {
    throw new Error("runtime-risk fingerprint baseline missing, invalid or stale; generate it from the verified release");
  }
  return baseline;
}

function makeBaseline(source) {
  const version = readRuntimeVersion(source);
  if (version !== REFERENCE_PROFILE || version !== SUPPORTED_OFFICIAL_RUNTIME_VERSION) {
    throw new Error("runtime-risk fingerprint baseline must use the current verified runtime and its diagnostic profile");
  }
  const { fingerprints, failures } = collectEvidence(source);
  if (failures.length) throw new Error("cannot fingerprint the verified runtime: " + failures.join(", "));
  return validateBaseline({ schemaVersion: 1, version, profile: REFERENCE_PROFILE, sourceSha256: digest(source), fingerprints });
}

function diagnoseRuntimeRisk(source, baseline) {
  validateBaseline(baseline);
  const evidence = collectEvidence(source);
  const changed = REQUIRED_IDS.filter(id => evidence.fingerprints[id] !== undefined && evidence.fingerprints[id] !== baseline.fingerprints[id]);
  return {
    referenceVersion: baseline.version,
    referenceProfile: baseline.profile,
    status: evidence.failures.length || changed.length ? "risk" : "unchanged",
    checkedFingerprints: Object.keys(evidence.fingerprints).length,
    expectedFingerprints: REQUIRED_IDS.length,
    changed,
    changedFingerprints: Object.fromEntries(changed.map(id => [id, evidence.fingerprints[id]])),
    failures: evidence.failures,
  };
}

module.exports = {
  REFERENCE_PROFILE,
  REQUIRED_IDS,
  FUNCTION_GROUPS,
  BRANCH_TESTS,
  REGISTRATION_KEYS,
  RAW_ANCHORS,
  collectEvidence,
  makeBaseline,
  diagnoseRuntimeRisk,
  validateBaseline,
};

// Regenerate only from the authentic local Release asset of the currently
// verified version after production probes pass. The output contains hashes,
// not upstream script code. Write to a temporary file before replacing the
// checked-in baseline and review the relevant anchors.
if (require.main === module) {
  try {
    const [flag, file, ...rest] = process.argv.slice(2);
    if (flag !== "--source" || !file || rest.length) throw new Error("Usage: node scripts/runtime-risk-contract.js --source <verified official Release file>");
    const source = require("node:fs").readFileSync(file, "utf8");
    const { compatibility, probes } = require("./check-runtime-compat").probeSource(source);
    if (!compatibility.known || compatibility.evidence !== "live-obsidian") throw new Error("baseline source must be the live-verified runtime");
    for (const [name, declared] of Object.entries(compatibility.capabilities)) {
      if (declared && !probes[name]?.changed && probes[name]?.reason !== "already-patched") throw new Error("production probe failed: " + name);
    }
    process.stdout.write(JSON.stringify(makeBaseline(source), null, 2) + "\n");
  } catch (error) {
    process.stderr.write("runtime-risk-contract: " + error.message + "\n");
    process.exitCode = 1;
  }
}
