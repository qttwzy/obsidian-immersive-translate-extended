"use strict";

const { HOST_UI_REGIONS } = require("./host-ui-regions");
const { readRuntimeVersion, resolveRuntimeCompatibility } = require("./runtime-contract");

const UPSTREAM_MOCK_SIDE_PANEL_MIN_WIDTH = 435;
const OBSIDIAN_MOCK_SIDE_PANEL_MIN_WIDTH = 280;
const DEFAULT_MOCK_SIDE_PANEL_WIDTH = 340;
const MOCK_SIDE_PANEL_WIDTH_KEY = "mock-side-panel-width";
const MOCK_SIDE_PANEL_HOST_KEY = "cursor-mock-side-panel-host";
const OBSIDIAN_HOST_UPDATE_TARGET_LANGUAGE_MESSAGE = "obsidianHostUpdateTargetLanguage";
const OBSIDIAN_HOST_TRANSLATE_PAGE_MESSAGE = "obsidianHostTranslatePage";
const OBSIDIAN_HOST_TRANSLATE_REGIONS_MESSAGE = "obsidianHostTranslateRegions";
const MAX_HOST_CONTENT_BRIDGE_DISPATCHER_SPAN = 128 * 1024;
const JS_IDENTIFIER = "[A-Za-z_$][A-Za-z0-9_$]*";

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
// Minified dispatcher locals change across userscript releases (i/a in 1.32.x,
// o/i in 1.33.x). Capture the names instead of hardcoding them.
const HOST_CONTENT_BRIDGE_ANCHOR_PATTERN = /else if\(([A-Za-z_$][A-Za-z0-9_$]*)\.type(?:===|==)["']switchTranslationMode["']\)\{/;
const HOST_CONTENT_BRIDGE_TRANSLATE_ANCHOR_PATTERN = /else if\(([A-Za-z_$][A-Za-z0-9_$]*)\.type(?:===|==)["']translatePage["']\)(await [A-Za-z_$][A-Za-z0-9_$]*\([A-Za-z_$][A-Za-z0-9_$]*,\1\.data\));/;
const HOST_CONTENT_BRIDGE_RESPONSE_ANCHOR_PATTERN = /([A-Za-z_$][A-Za-z0-9_$]*)\(["']content["'],([A-Za-z_$][A-Za-z0-9_$]*)\.type\);([A-Za-z_$][A-Za-z0-9_$]*)!==void 0&&\2\.id&&[A-Za-z_$][A-Za-z0-9_$]*\(\2\.type,\3,\2\.id\)/;

const MOCK_SIDE_PANEL_DECLARATION = /([A-Za-z_$][A-Za-z0-9_$]*\s*=\s*)(\d+)(\s*,\s*[A-Za-z_$][A-Za-z0-9_$]*\s*=\s*(["'])mock-side-panel-width\4\s*,\s*[A-Za-z_$][A-Za-z0-9_$]*\s*=\s*(["'])cursor-mock-side-panel-host\5)/;

// Compatibility patches select their anchor shape from the compatibility
// declaration for the source's declared version (see runtime-contract).
function countOccurrences(source, value) {
  let count = 0;
  let offset = 0;
  while ((offset = source.indexOf(value, offset)) !== -1) {
    count++;
    offset += value.length;
  }
  return count;
}

function findPatternMatches(source, pattern) {
  const flags = pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g";
  return Array.from(source.matchAll(new RegExp(pattern.source, flags)));
}

function containsCodeFunctionKeyword(source, start, end) {
  let state = "code";
  for (let index = start; index < end; index++) {
    const current = source[index];
    const next = source[index + 1];
    if (state === "single" || state === "double") {
      if (current === "\\") index++;
      else if ((state === "single" && current === "'") || (state === "double" && current === '"')) state = "code";
      continue;
    }
    if (state === "line-comment") {
      if (current === "\n" || current === "\r") state = "code";
      continue;
    }
    if (state === "block-comment") {
      if (current === "*" && next === "/") { state = "code"; index++; }
      continue;
    }
    if (current === "'") { state = "single"; continue; }
    if (current === '"') { state = "double"; continue; }
    if (current === "/" && next === "/") { state = "line-comment"; index++; continue; }
    if (current === "/" && next === "*") { state = "block-comment"; index++; continue; }
    if (/[A-Za-z_$]/.test(current)) {
      let token = current;
      while (index + 1 < end && /[A-Za-z0-9_$]/.test(source[index + 1])) token += source[++index];
      if (token === "function") return true;
    }
  }
  return false;
}

function anchorsShareDispatcherScope(source, start, end) {
  let depth = 0;
  let state = "code";
  for (let index = start; index < end; index++) {
    const current = source[index];
    const next = source[index + 1];
    if (state === "single" || state === "double") {
      if (current === "\\") index++;
      else if ((state === "single" && current === "'") || (state === "double" && current === '"')) state = "code";
      continue;
    }
    if (state === "line-comment") {
      if (current === "\n" || current === "\r") state = "code";
      continue;
    }
    if (state === "block-comment") {
      if (current === "*" && next === "/") { state = "code"; index++; }
      continue;
    }
    if (current === "'") { state = "single"; continue; }
    if (current === '"') { state = "double"; continue; }
    if (current === "`") return false;
    if (current === "/" && next === "/") { state = "line-comment"; index++; continue; }
    if (current === "/" && next === "*") { state = "block-comment"; index++; continue; }
    if (current === "/") return false;
    if (current === "{") depth++;
    else if (current === "}") {
      if (depth === 0) return false;
      depth--;
    }
  }
  return state === "code" && depth === 0 && !containsCodeFunctionKeyword(source, start, end);
}

function findEnclosingArrowFunctionBodyStart(source, target) {
  const braceStack = [];
  let state = "code";
  let pendingArrowBody = false;
  let previousSignificant = "";
  for (let index = 0; index < target; index++) {
    const current = source[index];
    const next = source[index + 1];
    if (state === "single" || state === "double" || state === "template") {
      if (current === "\\") index++;
      else if ((state === "single" && current === "'") || (state === "double" && current === '"') || (state === "template" && current === String.fromCharCode(96))) state = "code";
      continue;
    }
    if (state === "line-comment") {
      if (current === "\n" || current === "\r") state = "code";
      continue;
    }
    if (state === "block-comment") {
      if (current === "*" && next === "/") { state = "code"; index++; }
      continue;
    }
    if (state === "regex") {
      if (current === "\\") index++;
      else if (current === "[") state = "regex-class";
      else if (current === "/") state = "code";
      continue;
    }
    if (state === "regex-class") {
      if (current === "\\") index++;
      else if (current === "]") state = "regex";
      continue;
    }
    if (current === "'") { state = "single"; continue; }
    if (current === '"') { state = "double"; continue; }
    if (current === String.fromCharCode(96)) { state = "template"; continue; }
    if (current === "/" && next === "/") { state = "line-comment"; index++; continue; }
    if (current === "/" && next === "*") { state = "block-comment"; index++; continue; }
    if (current === "/" && (!previousSignificant || /[({[=,:;!&|?+\-*%^~<>]/.test(previousSignificant))) { state = "regex"; continue; }
    if (current === "=" && next === ">") {
      let bodyStart = index + 2;
      while (bodyStart < target && /\s/.test(source[bodyStart])) bodyStart++;
      if (bodyStart < target && source[bodyStart] === "{") {
        pendingArrowBody = true;
        index = bodyStart - 1;
      } else {
        index++;
      }
      continue;
    }
    if (current === "{") {
      braceStack.push({ start: index, arrow: pendingArrowBody });
      pendingArrowBody = false;
      previousSignificant = current;
      continue;
    }
    if (current === "}") {
      if (braceStack.length > 0) braceStack.pop();
      pendingArrowBody = false;
      previousSignificant = current;
      continue;
    }
    if (!/\s/.test(current)) previousSignificant = current;
  }
  for (let index = braceStack.length - 1; index >= 0; index--) {
    if (braceStack[index].arrow) return braceStack[index].start;
  }
  return -1;
}

function unchanged(source, reason) {
  return { source, changed: false, reason };
}

function patchUserscriptHostContentBridge(source) {
  if (typeof source !== "string") return unchanged(source, "invalid-source");

  const updateMarkerCount = countOccurrences(source, OBSIDIAN_HOST_UPDATE_TARGET_LANGUAGE_MESSAGE);
  const translateMarkerCount = countOccurrences(source, OBSIDIAN_HOST_TRANSLATE_PAGE_MESSAGE);
  if (updateMarkerCount === 1 && translateMarkerCount === 1) return unchanged(source, "already-patched");
  if (updateMarkerCount !== 0 || translateMarkerCount !== 0) return unchanged(source, "partial-patch");

  const switchAnchors = findPatternMatches(source, HOST_CONTENT_BRIDGE_ANCHOR_PATTERN);
  const translateAnchors = findPatternMatches(source, HOST_CONTENT_BRIDGE_TRANSLATE_ANCHOR_PATTERN);
  const responseAnchors = findPatternMatches(source, HOST_CONTENT_BRIDGE_RESPONSE_ANCHOR_PATTERN);
  const anchorCounts = [switchAnchors.length, translateAnchors.length, responseAnchors.length];
  if (anchorCounts.some((count) => count === 0)) return unchanged(source, "anchor-not-found");
  if (anchorCounts.some((count) => count !== 1)) return unchanged(source, "ambiguous-anchor");

  const dispatcherSpan = responseAnchors[0].index - translateAnchors[0].index;
  const translateArrowScope = findEnclosingArrowFunctionBodyStart(source, translateAnchors[0].index);
  const switchArrowScope = findEnclosingArrowFunctionBodyStart(source, switchAnchors[0].index);
  const responseArrowScope = findEnclosingArrowFunctionBodyStart(source, responseAnchors[0].index);
  const messageVar = translateAnchors[0][1];
  if (messageVar !== switchAnchors[0][1] || messageVar !== responseAnchors[0][2]) {
    return unchanged(source, "ambiguous-anchor");
  }
  if (translateAnchors[0].index >= switchAnchors[0].index || switchAnchors[0].index >= responseAnchors[0].index || dispatcherSpan > MAX_HOST_CONTENT_BRIDGE_DISPATCHER_SPAN || translateArrowScope !== switchArrowScope || switchArrowScope !== responseArrowScope || !anchorsShareDispatcherScope(source, translateAnchors[0].index, responseAnchors[0].index)) {
    return unchanged(source, "ambiguous-anchor");
  }

  const translateInvocation = translateAnchors[0][2];
  const contentTransport = responseAnchors[0][1];
  const resultVar = responseAnchors[0][3];
  const targetLanguageVar = "__imtTargetLanguage";
  const hostBridgeSource =
    'else if(' + messageVar + '.type==="' + OBSIDIAN_HOST_UPDATE_TARGET_LANGUAGE_MESSAGE + '"){let ' + targetLanguageVar + '=' + messageVar + '.data?.targetLanguage;if(typeof ' + targetLanguageVar + '==="string"&&' + targetLanguageVar + '.trim().length>0&&' + targetLanguageVar + '.length<=64){await ' + contentTransport + '({type:"content",topFrame:!0,forwardToSubFrames:!0},{method:"updateTargetLanguage",data:{targetLanguage:' + targetLanguageVar + '.trim(),hasPageTranslationStarted:' + messageVar + '.data?.hasPageTranslationStarted===!0,trigger:"obsidianHost"}}),' + resultVar + '={success:!0}}else ' + resultVar + '={success:!1,error:"invalid-target-language"}}' +
    'else if(' + messageVar + '.type==="' + OBSIDIAN_HOST_TRANSLATE_PAGE_MESSAGE + '")' + translateInvocation + ',' + resultVar + '={success:!0};';

  return {
    source: source.replace(switchAnchors[0][0], hostBridgeSource + switchAnchors[0][0]),
    changed: true,
    reason: "patched",
  };
}

// This bridge is installed after the host content bridge and lifecycle guard.
// Keep the upstream engine's paragraph callback by calling its own bounded
// traversal wrapper (w9/A9 in 1.33.x, $M in 1.34.x, z8/V8/H8 in 1.35.x,
// UM/zM/YM in 1.36.x).
const REGION_BRIDGE_DEFERRED_TRAVERSAL = {
  contextSuffix: ",o=n\\?\\.waitForParagraphs\\?\\[\\]:void 0,a=[^;]{1,240}",
  wrapperSpan: 1700,
  scanOptions: "waitForParagraphs:true,",
};
// 1.36.6 separates editable reading-surface engines from the main page engine.
// Use the official main-engine getter; the traversal checks the chosen engine
// and its optional reading root.
const REGION_BRIDGE_READING_SURFACE = {
  wrapperPrefix: stopped => "let i=e.readingRoot,o=i?()=>!" + stopped + "(e)&&i.contains(t)&&n?.shouldContinue?.()!==!1:n?.shouldContinue;if(" + stopped + "(e)||o?.()===!1)return;let a=",
  contextSuffix: ",s=n\\?\\.waitForParagraphs\\?\\[\\]:void 0,l=[^;]{1,240}",
  wrapperSpan: 2100,
  scanOptions: "waitForParagraphs:true,",
  traverseOwner: "r",
  stoppedArgument: "engine",
};
const REGION_BRIDGE_SHAPES = {
  "1.33.2": { engine: "Ve", marks: "ur", stopped: "Yr", wrapper: "w9", traverse: "Ap", timing: "(?:bp|Tp)", context: "Ci", entryCondition: "Yr()" },
  "1.33.3": { engine: "Ve", marks: "ur", stopped: "Yr", wrapper: "A9", traverse: "Mp", timing: "(?:bp|Tp)", context: "Ci", entryCondition: "Yr()" },
  "1.34.x": { engine: "He", marks: "sr", stopped: "ei", wrapper: "$M", traverse: "Of", timing: "pf", context: "Di", entryCondition: "ei()||n?.shouldContinue?.()===!1" },
  "1.34.4": { engine: "He", marks: "sr", stopped: "ei", wrapper: "$M", traverse: "Ff", timing: "hf", context: "Di", entryCondition: "ei()||n?.shouldContinue?.()===!1" },
  "1.35.1": { engine: "Qe", marks: "wr", stopped: "bi", wrapper: "z8", traverse: "A0", timing: "r0", context: "Xi", entryCondition: "bi()||n?.shouldContinue?.()===!1" },
  "1.35.2": { engine: "Qe", marks: "wr", stopped: "bi", wrapper: "z8", traverse: "E0", timing: "o0", context: "Xi", entryCondition: "bi()||n?.shouldContinue?.()===!1" },
  "1.35.3": { engine: "Qe", marks: "wr", stopped: "bi", wrapper: "V8", traverse: "E0", timing: "o0", context: "Xi", entryCondition: "bi()||n?.shouldContinue?.()===!1" },
  "1.35.4": { engine: "Qe", marks: "wr", stopped: "bi", wrapper: "H8", traverse: "E0", timing: "o0", context: "Xi", entryCondition: "bi()||n?.shouldContinue?.()===!1" },
  // 1.36.2 adds deferred subtrees and an opt-in paragraph wait between the
  // filter rule and the traversal; the bridge asks the wrapper to wait so a
  // scan still finishes its paragraphs before the next candidate.
  "1.36.2": { engine: "Ye", marks: "jr", stopped: "Pr", wrapper: "UM", traverse: "Fy", timing: "iy", context: "Si", entryCondition: "Pr()||n?.shouldContinue?.()===!1", ...REGION_BRIDGE_DEFERRED_TRAVERSAL },
  "1.36.3": { engine: "Ye", marks: "_r", stopped: "Nr", wrapper: "zM", traverse: "zy", timing: "sy", context: "Si", entryCondition: "Nr()||n?.shouldContinue?.()===!1", ...REGION_BRIDGE_DEFERRED_TRAVERSAL },
  "1.36.4": { engine: "Ye", marks: "_r", stopped: "Nr", wrapper: "YM", traverse: "Gy", timing: "cy", context: "Si", entryCondition: "Nr()||n?.shouldContinue?.()===!1", ...REGION_BRIDGE_DEFERRED_TRAVERSAL },
  "1.36.5": { engine: "Ye", marks: "_r", stopped: "Nr", wrapper: "iE", traverse: "Qy", timing: "gy", context: "Si", entryCondition: "Nr()||n?.shouldContinue?.()===!1", ...REGION_BRIDGE_DEFERRED_TRAVERSAL },
  "1.36.6": { engine: "Wl()", engineGetter: "function Wl(){return kn||null}", engineInit: "let n=t?.readingRoot,r=n?{}:kn??{};n?zh=r:kn=r;", marks: "Dr", stopped: "ai", wrapper: "i2", traverse: "Hy", timing: "vy", context: "oi", ...REGION_BRIDGE_READING_SURFACE },
  "1.36.8": { engine: "eu()", engineGetter: "function eu(){return kn||null}", engineInit: "let n=t?.readingRoot,r=n?{}:kn??{};n?_h=r:kn=r;", marks: "Pr", stopped: "gi", wrapper: "l2", traverse: "Fy", timing: "yy", context: "di", ...REGION_BRIDGE_READING_SURFACE },
  "1.36.7": { engine: "Wl()", engineGetter: "function Wl(){return Dn||null}", engineInit: "let n=t?.readingRoot,r=n?{}:Dn??{};n?Eh=r:Dn=r;", marks: "Ir", stopped: "ai", wrapper: "qS", traverse: "ky", timing: "ly", context: "oi", ...REGION_BRIDGE_READING_SURFACE },
};

function patchUserscriptHostRegionBridge(source) {
  if (typeof source !== "string") return unchanged(source, "invalid-source");
  const compatibility = resolveRuntimeCompatibility(readRuntimeVersion(source));
  if (!compatibility.capabilities.regionBridge) return unchanged(source, "unsupported-version");
  if (compatibility.profile === "1.32.x") return patchLegacyHostRegionBridge(source);
  const shape = REGION_BRIDGE_SHAPES[compatibility.profile];
  if (!shape) return unchanged(source, "unsupported-version");

  const marker = "__imtHostRegionBridgeV1";
  const markerCount = countOccurrences(source, marker);
  const messageCount = countOccurrences(source, OBSIDIAN_HOST_TRANSLATE_REGIONS_MESSAGE);
  if (markerCount > 1 || messageCount > 1 || markerCount !== messageCount) return unchanged(source, "partial-patch");
  if (countOccurrences(source, OBSIDIAN_HOST_TRANSLATE_PAGE_MESSAGE) !== 1 ||
      countOccurrences(source, "__imtHostLifecycleGuardV1") !== 1) {
    return unchanged(source, "prerequisite-not-patched");
  }

  const identifier = "[A-Za-z_$][A-Za-z0-9_$]*";
  const branchPattern = new RegExp('else if\\((' + identifier + ')\\.type==="' + OBSIDIAN_HOST_TRANSLATE_PAGE_MESSAGE + '"\\)await ' + identifier + '\\(' + identifier + ',\\1\\.data\\),(' + identifier + ')=\\{success:!0\\};');
  const branches = findPatternMatches(source, branchPattern);
  const responses = findPatternMatches(source, HOST_CONTENT_BRIDGE_RESPONSE_ANCHOR_PATTERN);
  const traverseOwner = shape.traverseOwner || shape.engine;
  const traverseAssignment = traverseOwner + ".traverseContent=" + shape.traverse + "," + traverseOwner + ".walkContainer=" + shape.traverse;
  const wrapperPrefix = (shape.wrapperPrefix && shape.wrapperPrefix(shape.stopped)) || "if(" + shape.entryCondition + ")return;let i=";
  const wrapperPattern = new RegExp("async function (" + JS_IDENTIFIER + ")\\(e,t,n,r\\)\\{" + escapeRegExp(wrapperPrefix + shape.context) +
    "\\(e\\.ctx\\)" + (shape.contextSuffix || "") + ";await " + shape.timing + "\\(\"initial_traverse_ms\",\\(\\)=>e\\.traverseContent\\(");
  const wrappers = findPatternMatches(source, wrapperPattern);
  const counts = [branches.length, responses.length, wrappers.length, countOccurrences(source, traverseAssignment)];
  if (shape.engineGetter) counts.push(countOccurrences(source, shape.engineGetter), countOccurrences(source, shape.engineInit), countOccurrences(source, "function " + shape.engine.slice(0, -2) + "("));
  if (counts.some(count => count === 0)) return unchanged(source, "anchor-not-found");
  if (counts.some(count => count !== 1)) return unchanged(source, "ambiguous-anchor");

  const branch = branches[0];
  const response = responses[0];
  const wrapper = wrappers[0];
  const expectedWrapper = shape.wrapper;
  if (wrapper[1] !== expectedWrapper || branch[1] !== response[2] || branch[2] !== response[3] ||
      branch.index >= response.index || response.index - branch.index > MAX_HOST_CONTENT_BRIDGE_DISPATCHER_SPAN ||
      findEnclosingArrowFunctionBodyStart(source, branch.index) !== findEnclosingArrowFunctionBodyStart(source, response.index) ||
      !anchorsShareDispatcherScope(source, branch.index, response.index)) {
    return unchanged(source, "ambiguous-anchor");
  }
  if (shape.engineInit) {
    const initIndex = source.indexOf(shape.engineInit);
    const assignmentIndex = source.indexOf(traverseAssignment);
    const initPrefix = /function [A-Za-z_$][A-Za-z0-9_$]*\(e,t\)\{$/.test(source.slice(Math.max(0, initIndex - 100), initIndex));
    const between = source.slice(initIndex, assignmentIndex);
    if (!initPrefix || assignmentIndex <= initIndex || between.length > 12000 ||
        containsCodeFunctionKeyword(source, initIndex, assignmentIndex)) return unchanged(source, "ambiguous-anchor");
  }
  const wrapperBody = source.slice(wrapper.index, wrapper.index + (shape.wrapperSpan || 1300));
  if (!wrapperBody.includes("onParagraph:async") || !wrapperBody.includes("engineCtx:e")) return unchanged(source, "ambiguous-anchor");

  const helper = `async function __imtHostScanRegionsV1(data){/* __imtHostRegionBridgeV1 */
    const selectors=${JSON.stringify(HOST_UI_REGIONS)};
    const names=data?.regions;
    if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).some(key=>key!=="regions"&&key!=="__imtHostGeneration")||!Array.isArray(names)||names.length===0||names.length>16||names.some(name=>typeof name!=="string"||!Object.prototype.hasOwnProperty.call(selectors,name)))return{success:false,error:"invalid-region"};
    const policy=globalThis.__imtHostTranslationPolicy,engine=${shape.engine},engineId=engine?.id,generation=data.__imtHostGeneration;
    if(!engine||!engineId||!engine.ctx||typeof engine.traverseContent!=="function"||typeof engine.walkContainer!=="function"||${shape.stopped}(${shape.stoppedArgument || ""}))return{success:false,error:"engine-not-ready"};
    const current=()=>Number.isSafeInteger(generation)&&generation>=0&&globalThis.__imtHostTranslationPolicy===policy&&policy?.active===true&&policy.generation===generation&&(policy.mode==="dual"||policy.mode==="translation")&&${shape.engine}===engine&&engine.id===engineId&&!${shape.stopped}(${shape.stoppedArgument || ""})&&(engine.translateState==="dual"||engine.translateState==="translation");
    if(!current())return{success:false,error:"stale-host-policy"};
    let visited=0,scanned=0;
    const owned=node=>node.immersive||node.formatHtml||node.id==="immersive-translate-popup"||typeof node.className==="string"&&/(?:^|\\s)(?:immersive-translate-|notranslate(?:\\s|$))/.test(node.className);
    function collect(node){
      if(!node||node.nodeType!==1||node.ownerDocument!==document||!node.isConnected)return{protected:true,nodes:[]};
      if(++visited>4096)throw new Error("region-too-large");
      if(owned(node)||node.hasAttribute("data-imt-p")||node.paragraphs?.length)return{protected:true,nodes:[]};
      const marked=${shape.marks}.hasMark(node),children=Array.from(node.children||[]).map(collect);
      if(!marked&&children.every(child=>!child.protected))return{protected:false,nodes:[node]};
      return{protected:true,nodes:children.flatMap(child=>child.nodes)};
    }
    try{
      for(const name of new Set(names)){
        if(!current())return{success:false,error:"stale-host-policy"};
        for(const root of document.querySelectorAll(selectors[name])){
          if(!current())return{success:false,error:"stale-host-policy"};
          if(root.ownerDocument!==document||!root.isConnected||root.closest?.('[data-imt-p]'))continue;
          const candidates=collect(root).nodes;
          if(candidates.length>64)return{success:false,error:"region-too-large"};
          for(const candidate of candidates){
            if(!current())return{success:false,error:"stale-host-policy"};
            if(root.ownerDocument!==document||!root.isConnected||candidate.ownerDocument!==document||!candidate.isConnected||!root.contains(candidate))return{success:false,error:"region-detached"};
            const shouldContinue=()=>current()&&root.ownerDocument===document&&root.isConnected&&candidate.ownerDocument===document&&candidate.isConnected&&root.contains(candidate);
            await ${expectedWrapper}(engine,candidate,{${shape.scanOptions || ""}shouldContinue,shouldParseParagraph:()=>({shouldParse:shouldContinue()})},"dynamic");
            if(!current())return{success:false,error:"stale-host-policy"};
            if(root.ownerDocument!==document||!root.isConnected||candidate.ownerDocument!==document||!candidate.isConnected||!root.contains(candidate))return{success:false,error:"region-detached"};
            scanned++;
          }
        }
      }
      return{success:true,scannedRoots:scanned};
    }catch(error){return{success:false,error:error?.message==="region-too-large"?"region-too-large":"region-scan-failed"}}
  }`;
  const messageBranch = 'else if(' + branch[1] + '.type==="' + OBSIDIAN_HOST_TRANSLATE_REGIONS_MESSAGE + '")' + branch[2] + '=await __imtHostScanRegionsV1(' + branch[1] + '.data);';
  if (markerCount === 1) {
    return unchanged(source, source.includes(helper) && source.includes(branch[0] + messageBranch) ? "already-patched" : "partial-patch");
  }
  const withHelper = source.replace(wrapper[0], helper + wrapper[0]);
  return { source: withHelper.replace(branch[0], branch[0] + messageBranch), changed: true, reason: "patched" };
}

// The 1.32 dispatcher exposes the engine as Oe and its bounded dynamic walk
// as IC. Require the exact anchors before enabling the regional protocol.
function patchLegacyHostRegionBridge(source) {
  const marker = "__imtHostRegionBridgeV1";
  const markerCount = countOccurrences(source, marker);
  const messageCount = countOccurrences(source, OBSIDIAN_HOST_TRANSLATE_REGIONS_MESSAGE);
  if (markerCount > 1 || messageCount > 1 || markerCount !== messageCount) return unchanged(source, "partial-patch");
  if (countOccurrences(source, OBSIDIAN_HOST_TRANSLATE_PAGE_MESSAGE) !== 1 ||
      !source.includes("async function IC(") || !source.includes("Oe.traverseContent")) {
    return unchanged(source, "prerequisite-not-patched");
  }
  const dispatcher = /([A-Za-z_$][A-Za-z0-9_$]*)\.handleThirdPartyTell=async\(([A-Za-z_$][A-Za-z0-9_$]*),([A-Za-z_$][A-Za-z0-9_$]*)\)=>\{/;
  const dispatchers = findPatternMatches(source, dispatcher);
  const translate = findPatternMatches(source, /else if\(([A-Za-z_$][A-Za-z0-9_$]*)\.type===\"translatePage\"\)await [A-Za-z_$][A-Za-z0-9_$]*\([^;]+\);/);
  if (dispatchers.length !== 1 || translate.length !== 1) return unchanged(source, "ambiguous-anchor");
  const messageVar = translate[0][1];
  const helper = [
    "async function __imtHostScanRegionsV1(data){/* __imtHostRegionBridgeV1 */",
    "const selectors=" + JSON.stringify(HOST_UI_REGIONS) + ",names=data?.regions;",
    "if(!data||typeof data!==\"object\"||Array.isArray(data)||Object.keys(data).some(key=>key!==\"regions\"&&key!==\"__imtHostGeneration\")||!Array.isArray(names)||names.length===0||names.length>16||names.some(name=>typeof name!==\"string\"||!Object.prototype.hasOwnProperty.call(selectors,name)))return{success:false,error:\"invalid-region\"};",
    "const policy=globalThis.__imtHostTranslationPolicy,engine=Oe,engineId=engine?.id,generation=data.__imtHostGeneration;",
    "if(!engine||!engineId||!engine.ctx||typeof engine.traverseContent!==\"function\"||typeof IC!==\"function\"||Er())return{success:false,error:\"engine-not-ready\"};",
    "const current=()=>Number.isSafeInteger(generation)&&generation>=0&&globalThis.__imtHostTranslationPolicy===policy&&policy?.active===true&&policy.generation===generation&&!Er()&&(engine.translateState===\"dual\"||engine.translateState===\"translation\")&&Oe===engine;",
    "if(!current())return{success:false,error:\"stale-host-policy\"};",
    "let visited=0,scanned=0;",
    "const owned=node=>node?.immersive||node?.formatHtml||node?.id===\"immersive-translate-popup\"||typeof node?.className===\"string\"&&/(?:^|\\s)(?:immersive-translate-|notranslate(?:\\s|$))/.test(node.className);",
    "function collect(node){if(!node||node.nodeType!==1||node.ownerDocument!==document||!node.isConnected)return{protected:true,nodes:[]};if(++visited>4096)throw new Error(\"region-too-large\");if(owned(node)||node.hasAttribute?.(\"data-imt-p\")||Wn?.hasMark?.(node))return{protected:true,nodes:[]};const children=Array.from(node.children||[]).map(collect);if(!Wn?.hasMark?.(node)&&children.every(child=>!child.protected))return{protected:false,nodes:[node]};return{protected:true,nodes:children.flatMap(child=>child.nodes)}}",
    "try{for(const name of new Set(names)){if(!current())return{success:false,error:\"stale-host-policy\"};for(const root of document.querySelectorAll(selectors[name])){if(!current())return{success:false,error:\"stale-host-policy\"};if(root.ownerDocument!==document||!root.isConnected||root.closest?.('[data-imt-p]'))continue;const candidates=collect(root).nodes;if(candidates.length>64)return{success:false,error:\"region-too-large\"};for(const candidate of candidates){if(!current())return{success:false,error:\"stale-host-policy\"};if(!root.contains(candidate))return{success:false,error:\"region-detached\"};await IC(engine,candidate,void 0,\"dynamic\");if(!current())return{success:false,error:\"stale-host-policy\"};if(!root.contains(candidate))return{success:false,error:\"region-detached\"};scanned++}}}return{success:true,scannedRoots:scanned}}catch(error){return{success:false,error:error?.message===\"region-too-large\"?\"region-too-large\":\"region-scan-failed\"}}",
    "}"
  ].join("");
  const branch = "else if(" + messageVar + ".type===\"" + OBSIDIAN_HOST_TRANSLATE_REGIONS_MESSAGE + "\")a=await __imtHostScanRegionsV1(" + messageVar + ".data);";
  if (markerCount === 1) return unchanged(source, source.includes(helper) ? "already-patched" : "partial-patch");
  const withHelper = source.replace(dispatchers[0][0], helper + dispatchers[0][0]);
  return { source: withHelper.replace(translate[0][0], translate[0][0] + branch), changed: true, reason: "patched" };
}

// These lifecycle boundaries were inspected in the registered official
// 1.33.x, 1.34.x, 1.35.x and 1.36.x runtimes. Capture names, but require the profile's
// full call shape before editing a source.
const LIFECYCLE_GUARD_SHAPE_133 = {
  parser: new RegExp("function (" + JS_IDENTIFIER + ")\\(e\\)\\{if\\(!e\\)return\\{state:void 0,trigger:void 0,startedAt:void 0,documentTerminologyInput:void 0\\}"),
  page: new RegExp("async function (" + JS_IDENTIFIER + ")\\(e,t\\)\\{let n=globalThis\\.performance\\?\\.now\\?\\.\\(\\)\\?\\?Date\\.now\\(\\)"),
  context: /let n=await ([A-Za-z_$][A-Za-z0-9_$]*)\(e,t\),r;/,
  invocation: new RegExp("await " + JS_IDENTIFIER + "\\(\\\"translatePage\\\"\\)\\(n,\\{trigger:" + JS_IDENTIFIER + "\\(t\\),\\.\\.\\.r!==void 0\\?\\{documentTerminologyInput:r\\}:\\{\\}\\}\\)"),
  parserFields: "let{trigger:t,startedAt:n,documentTerminologyInput:r,...i}=e;return{state:Object.keys(i).length?i:void 0,trigger:t,startedAt:n,documentTerminologyInput:r}",
  parserFieldsPatched: "let{trigger:t,startedAt:n,documentTerminologyInput:r,__imtHostGeneration:__imtHostGeneration,...i}=e;return{state:Object.keys(i).length?i:void 0,trigger:t,startedAt:n,documentTerminologyInput:r}",
  pagePreamble: function (parser) { return "let o=e,{state:a,trigger:s,startedAt:l,documentTerminologyInput:u}=" + parser + "(t),c=typeof s==\"string\"?s:\"unknown\";"; },
  initialCheck: /finally\{d=\(globalThis\.performance\?\.now\?\.\(\)\?\?Date\.now\(\)\)-b\}\}if\(!([A-Za-z_$][A-Za-z0-9_$]*)/,
  beforeGate: function (gate) { return new RegExp("if\\(" + JS_IDENTIFIER + "\\(o\\),await " + JS_IDENTIFIER + "\\(o,c,m\\)\\|\\|await " + JS_IDENTIFIER + "\\(o,m\\)\\)return;let p,f=await " + escapeRegExp(gate) + "\\(\\{"); },
  beforeGateInsert: ["return;let p,f=await", "return;if(!__imtHostCurrent())return;let p,f=await"],
  gateResult: ["});if(!f)return;let h=f.session_id;", "});if(!__imtHostCurrent()||!f)return;let h=f.session_id;"],
  recursionTail: "...u!==void 0?{documentTerminologyInput:u}:{}})};",
};
const LIFECYCLE_GUARD_SHAPE_134 = {
  parser: new RegExp("function (" + JS_IDENTIFIER + ")\\(e\\)\\{if\\(!e\\)return\\{state:void 0,trigger:void 0,startedAt:void 0,documentTerminologyInput:void 0,enableObserver:void 0\\}"),
  page: new RegExp("async function (" + JS_IDENTIFIER + ")\\(e,t\\)\\{let n=t\\?\\.enableObserver===!1\\?oE\\(\\):void 0;try\\{let r=globalThis\\.performance\\?\\.now\\?\\.\\(\\)\\?\\?Date\\.now\\(\\)"),
  context: /let r=await ([A-Za-z_$][A-Za-z0-9_$]*)\(e,t\),i;/,
  invocation: new RegExp(escapeRegExp('await Xa("translatePage")(r,{trigger:hQ(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}})')),
  parserFields: "let{trigger:t,startedAt:n,documentTerminologyInput:r,enableObserver:i,...o}=e;return{state:Object.keys(o).length?o:void 0,trigger:t,startedAt:n,documentTerminologyInput:r,enableObserver:i}",
  parserFieldsPatched: "let{trigger:t,startedAt:n,documentTerminologyInput:r,enableObserver:i,__imtHostGeneration:__imtHostGeneration,...o}=e;return{state:Object.keys(o).length?o:void 0,trigger:t,startedAt:n,documentTerminologyInput:r,enableObserver:i}",
  pagePreamble: function (parser) { return "let a=e,{state:s,trigger:l,startedAt:u,documentTerminologyInput:c,enableObserver:g}=" + parser + "(t),d=typeof l==\"string\"?l:\"unknown\";"; },
  initialCheck: /finally\{p=\(globalThis\.performance\?\.now\?\.\(\)\?\?Date\.now\(\)\)-v\}\}if\(!([A-Za-z_$][A-Za-z0-9_$]*)/,
  beforeGate: function (gate) { return new RegExp("if\\(" + JS_IDENTIFIER + "\\(a\\),await " + JS_IDENTIFIER + "\\(a,d,f\\)\\|\\|await " + JS_IDENTIFIER + "\\(a,f\\)\\)return;let h,b=await " + escapeRegExp(gate) + "\\(\\{"); },
  beforeGateInsert: ["return;let h,b=await", "return;if(!__imtHostCurrent())return;let h,b=await"],
  gateResult: ["});if(!b)return;let y=b.session_id;", "});if(!__imtHostCurrent()||!b)return;let y=b.session_id;"],
  recursionTail: "...g===!1?{enableObserver:!1}:{}})};",
};
// 1.34.4 keeps the 1.34 call shape and renames the trigger normalizer the
// invocation passes to translatePage (yQ; hQ in 1.34.1).
const LIFECYCLE_GUARD_SHAPE_1344 = {
  ...LIFECYCLE_GUARD_SHAPE_134,
  invocation: new RegExp(escapeRegExp('await Xa("translatePage")(r,{trigger:yQ(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}})')),
};
const LIFECYCLE_GUARD_SHAPE_1351 = {
  ...LIFECYCLE_GUARD_SHAPE_134,
  page: new RegExp("async function (" + JS_IDENTIFIER + ")\\(e,t\\)\\{let n=t\\?\\.enableObserver===!1\\?W8\\(\\):void 0;try\\{let r=globalThis\\.performance\\?\\.now\\?\\.\\(\\)\\?\\?Date\\.now\\(\\)"),
  invocation: new RegExp(escapeRegExp('await js("translatePage")(r,{trigger:XX(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}})')),
  pagePreamble: function (parser) { return "let a=e,{state:s,trigger:l,startedAt:u,documentTerminologyInput:c,enableObserver:d}=" + parser + "(t),g=typeof l==\"string\"?l:\"unknown\";"; },
  initialCheck: /finally\{m=\(globalThis\.performance\?\.now\?\.\(\)\?\?Date\.now\(\)\)-v\}\}if\(!([A-Za-z_$][A-Za-z0-9_$]*)/,
  beforeGate: function (gate) { return new RegExp("if\\(" + JS_IDENTIFIER + "\\(a\\),await " + JS_IDENTIFIER + "\\(a,g,f\\)\\|\\|await " + JS_IDENTIFIER + "\\(a,f\\)\\)return;let h,b=await " + escapeRegExp(gate) + "\\(\\{"); },
  recursionTail: "...d===!1?{enableObserver:!1}:{}})};",
};
// 1.35.2 keeps the 1.35.1 call shape and renames the trigger normalizer the
// invocation passes to translatePage ($X; XX in 1.35.1).
const LIFECYCLE_GUARD_SHAPE_1352 = {
  ...LIFECYCLE_GUARD_SHAPE_1351,
  invocation: new RegExp(escapeRegExp('await js("translatePage")(r,{trigger:$X(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}})')),
};
// 1.35.3 and 1.35.4 keep the 1.35.1 call shape; each release renames
// the observer pause helper, the handler's dispatcher and the trigger
// normalizer it passes to translatePage.
function lifecycleGuardShape1351Family(observer, dispatcher, trigger) {
  return {
    ...LIFECYCLE_GUARD_SHAPE_1351,
    page: new RegExp("async function (" + JS_IDENTIFIER + ")\\(e,t\\)\\{let n=t\\?\\.enableObserver===!1\\?" + escapeRegExp(observer) + "\\(\\):void 0;try\\{let r=globalThis\\.performance\\?\\.now\\?\\.\\(\\)\\?\\?Date\\.now\\(\\)"),
    invocation: new RegExp(escapeRegExp("await " + dispatcher + '("translatePage")(r,{trigger:' + trigger + "(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}})")),
  };
}
// 1.36.2 threads a float-ball start id through translatePage and lets the
// upstream page gate take an isCancelled predicate that it checks before the
// entitlement gate, after it and after the previous page is restored. The
// guard composes the host generation into that predicate at the call site,
// so the upstream gate keeps its own body. The restore reuses the engine
// context of a translated page and awaits a fresh context only otherwise.
function lifecycleGuardShape136(observer, dispatcher, trigger, cancelled) {
  return {
    gate: new RegExp("async function (" + JS_IDENTIFIER + ")\\(\\{isCancelled:e,passGate:t,preparePreviousPage:n,prepareCurrentPage:r,startSession:i\\}\\)\\{"),
    gateEdit: function (gate) {
      const original = "async function " + gate + "({isCancelled:e,passGate:t,preparePreviousPage:n,prepareCurrentPage:r,startSession:i}){if(!(e?.()||!await t()||e?.())&&(await n(),!e?.()))return r(),i()}";
      return [original, original];
    },
    parser: new RegExp("function (" + JS_IDENTIFIER + ")\\(e\\)\\{if\\(!e\\)return\\{state:void 0,trigger:void 0,startedAt:void 0,floatBallStartId:void 0,documentTerminologyInput:void 0,enableObserver:void 0\\}"),
    page: new RegExp("async function (" + JS_IDENTIFIER + ")\\(e,t\\)\\{let n=t\\?\\.enableObserver===!1\\?" + escapeRegExp(observer) + "\\(\\):void 0;try\\{let r=globalThis\\.performance\\?\\.now\\?\\.\\(\\)\\?\\?Date\\.now\\(\\)"),
    context: /let r=await ([A-Za-z_$][A-Za-z0-9_$]*)\(e,t\),i;/,
    invocation: new RegExp(escapeRegExp("await " + dispatcher + '("translatePage")(r,{trigger:' + trigger + "(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}})")),
    parserFields: "let{trigger:t,startedAt:n,floatBallStartId:r,documentTerminologyInput:i,enableObserver:o,...a}=e;return{state:Object.keys(a).length?a:void 0,trigger:t,startedAt:n,floatBallStartId:r,documentTerminologyInput:i,enableObserver:o}",
    parserFieldsPatched: "let{trigger:t,startedAt:n,floatBallStartId:r,documentTerminologyInput:i,enableObserver:o,__imtHostGeneration:__imtHostGeneration,...a}=e;return{state:Object.keys(a).length?a:void 0,trigger:t,startedAt:n,floatBallStartId:r,documentTerminologyInput:i,enableObserver:o}",
    pagePreamble: function (parser) { return "let a=e,{state:s,trigger:l,startedAt:u,floatBallStartId:c,documentTerminologyInput:d,enableObserver:g}=" + parser + "(t),p=c===void 0?void 0:()=>" + cancelled + "(c);"; },
    initialCheck: /finally\{b=\(globalThis\.performance\?\.now\?\.\(\)\?\?Date\.now\(\)\)-C\}\}if\(p\?\.\(\)\|\|!([A-Za-z_$][A-Za-z0-9_$]*)/,
    initialCheckInsert: ["}}if(p?.()||!", "}}if(!__imtHostCurrent())return;if(p?.()||!"],
    beforeGate: function (gate) { return new RegExp("if\\(" + JS_IDENTIFIER + "\\(a\\),await " + JS_IDENTIFIER + "\\(a,f,v\\)\\|\\|p\\?\\.\\(\\)\\|\\|await " + JS_IDENTIFIER + "\\(a,v\\)\\)return;let S,w=await " + escapeRegExp(gate) + "\\(\\{isCancelled:p,"); },
    beforeGatePatch: function (text) { return text.replace("return;let S,w=await", "return;if(!__imtHostCurrent())return;let S,w=await").replace("({isCancelled:p,", "({isCancelled:()=>!__imtHostCurrent()||p?.(),"); },
    gateResult: ["});if(!w)return;let x=w.session_id;", "});if(!__imtHostCurrent()||!w)return;let x=w.session_id;"],
    recursionTail: "...g===!1?{enableObserver:!1}:{}})};",
    restoreContext: /let n=\([A-Za-z_$][A-Za-z0-9_$]*\(\)!=="Original"\?[A-Za-z_$][A-Za-z0-9_$]*\(\)\?\.ctx:void 0\)\?\?await [A-Za-z_$][A-Za-z0-9_$]*\([A-Za-z_$][A-Za-z0-9_$]*\(\),\{\}\);/,
  };
}
// 1.36.6 added a separate reading-surface path and URL-bound cancellation.
// Compose the host generation with the official predicate at its definition
// so the native gate, service switch, retry, and reading handoff keep their
// own cancellation semantics, including recursive calls carrying n/r.
function lifecycleGuardShape136Reading(observer, dispatcher, trigger, cancelled, readingCancelled, readingActive, location, leaveReading, locals = { gateTemporary: "I", timer: "P", retryFlag: "x", serviceCallback: "w" }) {
  const base = lifecycleGuardShape136(observer, dispatcher, trigger, cancelled);
  const cancellation = "h=g===void 0&&!n&&!r?void 0:()=>!!n&&" + readingCancelled + "(n)||!!r&&(" + readingActive + "()||" + location + "()!==r)||" + cancelled + "(g);";
  return {
    ...base,
    page: new RegExp("async function (" + JS_IDENTIFIER + ")\\(e,t,n,\\{readingHandoffUrl:r\\}=\\{\\}\\)\\{" +
      escapeRegExp("if(!n&&" + readingActive + "()){!r&&t?.trigger!==\"auto\"&&await " + leaveReading + "();return}let i=!n&&t?.enableObserver===!1?" + observer + "():void 0;try{let o=globalThis.performance?.now?.()??Date.now()")),
    pagePreamble: function(parser) { return "let l=e,{state:u,trigger:c,startedAt:d,floatBallStartId:g,documentTerminologyInput:p,enableObserver:f}=" + parser + "(t)," + cancellation; },
    pageGuardEarly: true,
    gateInvocation: function(gate) { return "," + locals.gateTemporary + ",D=await " + gate + "({isCancelled:h,passGate:C,"; },
    pageGuardSuffix: "if(__imtHostPolicy){let __imtUpstreamCancelled=h;h=()=>!__imtHostCurrent()||__imtUpstreamCancelled?.()}",
    initialCheck: new RegExp("finally\\{S=\\(globalThis\\.performance\\?\\.now\\?\\.\\(\\)\\?\\?Date\\.now\\(\\)\\)-" + locals.timer + "\\}\\}if\\(h\\?\\.\\(\\)\\|\\|!([A-Za-z_$][A-Za-z0-9_$]*)"),
    initialCheckInsert: ["}}if(h?.()||!", "}}if(!__imtHostCurrent())return;if(h?.()||!"],
    beforeGate: function(gate) { return new RegExp("if\\(h\\?\\.\\(\\)\\|\\|\\(A&&!" + locals.retryFlag + "&&\\(" + JS_IDENTIFIER + "=n\\|\\|r\\?" + locals.timer + "=>" + locals.serviceCallback + "\\(\\{\\}," + locals.timer + "\\):void 0\\),A\\)\\|\\|!n&&await " + JS_IDENTIFIER + "\\(l," + locals.serviceCallback + "\\)\\)return;let C=async\\(\\)=>\\{"); },
    beforeGatePatch: function(text) { return text.replace("return;let C", "return;if(!__imtHostCurrent())return;let C"); },
    gateResult: ["});if(!D)return;let R=D.session_id;", "});if(!__imtHostCurrent()||!D)return;let R=D.session_id;"],
    recursionTail: "...f===!1?{enableObserver:!1}:{}},n,{readingHandoffUrl:r}))};",
    recursionTailPatched: "...f===!1?{enableObserver:!1}:{},...__imtHostPolicy?{__imtHostGeneration:__imtHostExpectedGeneration}:{}},n,{readingHandoffUrl:r}))};",
    retry: function(page) { return ["onRetry:()=>h?.()?!1:(" + page + "(e,t,n,{readingHandoffUrl:r}),!0)",
      "onRetry:()=>h?.()?!1:(" + page + "(e,{...t,...__imtHostPolicy?{__imtHostGeneration:__imtHostExpectedGeneration}:{}},n,{readingHandoffUrl:r}),!0)"]; },
    restoreArgs: "e",
  };
}
const LIFECYCLE_GUARD_SHAPES = {
  "1.33.2": LIFECYCLE_GUARD_SHAPE_133,
  "1.33.3": LIFECYCLE_GUARD_SHAPE_133,
  "1.34.x": LIFECYCLE_GUARD_SHAPE_134,
  "1.34.4": LIFECYCLE_GUARD_SHAPE_1344,
  "1.35.1": LIFECYCLE_GUARD_SHAPE_1351,
  "1.35.2": LIFECYCLE_GUARD_SHAPE_1352,
  "1.35.3": lifecycleGuardShape1351Family("Q8", "js", "e$"),
  "1.35.4": lifecycleGuardShape1351Family("Y8", "Us", "r$"),
  "1.36.2": lifecycleGuardShape136("kR", "xl", "Vse", "$T"),
  "1.36.3": lifecycleGuardShape136("PR", "Cl", "Qse", "n4"),
  "1.36.4": lifecycleGuardShape136("BR", "Al", "ele", "s4"),
  "1.36.5": lifecycleGuardShape136("t_", "Ml", "Lle", "p4"),
  "1.36.6": lifecycleGuardShape136Reading("p_", "yl", "sle", "Ab", "T_", "jc", "Ar", "Ds"),
  "1.36.8": lifecycleGuardShape136Reading("v_", "Ml", "Ele", "xb", "A_", "Wc", "Ir", "Bs", { gateTemporary: "M", timer: "L", retryFlag: "w", serviceCallback: "x" }),
  "1.36.7": lifecycleGuardShape136Reading("XR", "fl", "Gse", "mb", "i_", "Bc", "Cr", "Es"),
};
function patchUserscriptHostLifecycleGuard(source) {
  if (typeof source !== "string") return unchanged(source, "invalid-source");
  const compatibility = resolveRuntimeCompatibility(readRuntimeVersion(source));
  if (!compatibility.capabilities.lifecycleGuard) return unchanged(source, "unsupported-version");
  const shape = LIFECYCLE_GUARD_SHAPES[compatibility.profile];
  if (!shape) return unchanged(source, "unsupported-version");

  const guardPrologue = "let __imtHostPolicy=globalThis.__imtHostTranslationPolicy,__imtHostExpectedGeneration=t?.__imtHostGeneration??__imtHostPolicy?.generation,__imtHostCurrent=()=>!__imtHostPolicy?t?.__imtHostGeneration===undefined:globalThis.__imtHostTranslationPolicy===__imtHostPolicy&&__imtHostPolicy.active===!0&&__imtHostPolicy.generation===__imtHostExpectedGeneration;if(!__imtHostCurrent())return;";
  const marker = "__imtHostLifecycleGuardV1";
  const alreadyPatched = source.includes(marker);
  if (alreadyPatched && countOccurrences(source, marker) !== 1) return unchanged(source, "partial-patch");
  if (alreadyPatched) {
    // Remove exactly the fragments this patch inserts, then re-apply them. The
    // removal is shape-independent: every fragment below is our own text.
    let original = source
      .replace(guardPrologue, "")
      .replace(shape.pageGuardSuffix || "", "")
      .replace("/* __imtHostLifecycleGuardV1 */", "")
      .replace("let __imtHostPolicy=globalThis.__imtHostTranslationPolicy,__imtHostExpectedGeneration=t?.__imtHostGeneration??__imtHostPolicy?.generation;", "")
      .replace("if(!__imtHostPolicy&&t?.__imtHostGeneration!==undefined||__imtHostPolicy&&(globalThis.__imtHostTranslationPolicy!==__imtHostPolicy||!__imtHostPolicy.active||__imtHostPolicy.generation!==__imtHostExpectedGeneration))return;", "")
      .replace("let __imtHostRestorePolicy=globalThis.__imtHostTranslationPolicy,__imtHostRestoreGeneration=__imtHostRestorePolicy?.generation;", "")
      .replace("if(__imtHostRestorePolicy&&(globalThis.__imtHostTranslationPolicy!==__imtHostRestorePolicy||__imtHostRestorePolicy.generation!==__imtHostRestoreGeneration))return;", "")
      .replaceAll(",...__imtHostPolicy?{__imtHostGeneration:__imtHostExpectedGeneration}:{}", "")
      .replace(",__imtHostGeneration:__imtHostGeneration", "")
      .replaceAll("if(!__imtHostCurrent())return;", "")
      .replace("isCurrent:__imtHostCurrent,", "")
      .replace("isCancelled:()=>!__imtHostCurrent()||p?.(),", "isCancelled:p,")
      .replace("if(!__imtHostCurrent()||", "if(")
      .replace(/onRetry:\(\)=>h\?\.\(\)\?!1:\(([A-Za-z_$][A-Za-z0-9_$]*)\(e,\{\.\.\.t\},n,\{readingHandoffUrl:r\}\),!0\)/, "onRetry:()=>h?.()?!1:($1(e,t,n,{readingHandoffUrl:r}),!0)")
      .replace(/onRetry:\(\)=>\(([A-Za-z_$][A-Za-z0-9_$]*)\(e,\{\.\.\.t\}\),!0\)/, "onRetry:()=>($1(e,t),!0)")
      .replace("({passGate:e,preparePreviousPage:t,prepareCurrentPage:n,startSession:r,isCurrent:i}){if(await e()){if(i&&!i())return;await t();if(i&&!i())return;n();if(i&&!i())return;return r()}}", "({passGate:e,preparePreviousPage:t,prepareCurrentPage:n,startSession:r}){if(await e())return await t(),n(),r()}");
    if (original.includes(marker)) return unchanged(source, "partial-patch");
    const reapplied = patchUserscriptHostLifecycleGuard(original);
    return unchanged(source, reapplied.changed && reapplied.source === source ? "already-patched" : "partial-patch");
  }

  const identifier = JS_IDENTIFIER;
  const gateMatches = findPatternMatches(source, shape.gate || new RegExp("async function (" + identifier + ")\\(\\{passGate:e,preparePreviousPage:t,prepareCurrentPage:n,startSession:r(?:,isCurrent:i)?\\}\\)\\{"));
  const parserMatches = findPatternMatches(source, shape.parser);
  const pageMatches = findPatternMatches(source, shape.page);
  const contextMatches = findPatternMatches(source, shape.context);
  if ([gateMatches, parserMatches, pageMatches, contextMatches].some((matches) => matches.length === 0)) return unchanged(source, "anchor-not-found");
  if ([gateMatches, parserMatches, pageMatches, contextMatches].some((matches) => matches.length !== 1)) return unchanged(source, "ambiguous-anchor");

  const handlerStarts = findPatternMatches(source, new RegExp("async function (" + identifier + ")\\(e,t\\)\\{"))
    .filter((match) => match.index < contextMatches[0].index);
  const handlerStart = handlerStarts.at(-1);
  if (!handlerStart || contextMatches[0].index - handlerStart.index > 4096) return unchanged(source, "ambiguous-anchor");
  const starts = [gateMatches[0], handlerStart, parserMatches[0], pageMatches[0]];
  const restoreCalls = findPatternMatches(source, /preparePreviousPage:async\(\)=>\{[A-Za-z_$][A-Za-z0-9_$]*\(\)!=="Original"&&await ([A-Za-z_$][A-Za-z0-9_$]*)\((?:!0)?\)\}/);
  if (restoreCalls.length !== 1) return unchanged(source, "ambiguous-anchor");
  const restoreName = restoreCalls[0][1];
  const restoreStarts = findPatternMatches(source, new RegExp("async function " + escapeRegExp(restoreName) + "\\(" + (shape.restoreArgs || "(?:e=!1)?") + "\\)\\{"));
  if (restoreStarts.length !== 1) return unchanged(source, "ambiguous-anchor");
  starts.push(restoreStarts[0]);
  const limits = [1024, 4096, 2048, 12000, 4096];
  const edits = [];
  for (let index = 0; index < starts.length; index++) {
    const start = starts[index];
    const next = /(?:async )?function ([A-Za-z_$][A-Za-z0-9_$]*)\(/g;
    next.lastIndex = start.index + start[0].length;
    const end = next.exec(source);
    if (!end || end.index <= start.index || end.index - start.index > limits[index]) return unchanged(source, "ambiguous-anchor");
    if (countOccurrences(source, "function " + end[1] + "(") !== 1) return unchanged(source, "ambiguous-anchor");
    const text = source.slice(start.index, end.index);
    if (!/\}\s*$/.test(text)) return unchanged(source, "ambiguous-anchor");
    edits.push({ from: start.index, to: end.index, text });
  }
  if (edits.some((section, index) => edits.some((other, otherIndex) => index !== otherIndex && section.from < other.to && other.from < section.to))) return unchanged(source, "ambiguous-anchor");

  const gate = gateMatches[0][1];
  const handler = handlerStart[1];
  const parser = parserMatches[0][1];
  const page = pageMatches[0][1];
  if (!edits[1].text.includes(contextMatches[0][0]) || !edits[3].text.includes("=" + parser + "(t)") || !edits[3].text.includes("await " + gate + "({")) return unchanged(source, "ambiguous-anchor");
  if (shape.gateInvocation && countOccurrences(edits[3].text, shape.gateInvocation(gate)) !== 1) return unchanged(source, "ambiguous-anchor");
  const contextCall = contextMatches[0][0];
  const invocation = findPatternMatches(edits[1].text, shape.invocation);
  const initialCheck = findPatternMatches(edits[3].text, shape.initialCheck);
  const beforeGate = findPatternMatches(edits[3].text, shape.beforeGate(gate));
  const restoreContext = findPatternMatches(edits[4].text, shape.restoreContext || /let [et]=await [A-Za-z_$][A-Za-z0-9_$]*\([A-Za-z_$][A-Za-z0-9_$]*\(\),\{\}\);/);
  if ([invocation, initialCheck, beforeGate, restoreContext].some((matches) => matches.length !== 1)) return unchanged(source, "anchor-not-found");

  function replaceInSection(index, oldText, newText) {
    const section = edits[index];
    const count = countOccurrences(section.text, oldText);
    if (count !== 1) return count === 0 ? "anchor-not-found" : "ambiguous-anchor";
    section.text = section.text.replace(oldText, newText);
    return null;
  }

  const [gateOriginal, gatePatched] = shape.gateEdit ? shape.gateEdit(gate) : [
    "async function " + gate + "({passGate:e,preparePreviousPage:t,prepareCurrentPage:n,startSession:r}){if(await e())return await t(),n(),r()}",
    "async function " + gate + "({passGate:e,preparePreviousPage:t,prepareCurrentPage:n,startSession:r,isCurrent:i}){if(await e()){if(i&&!i())return;await t();if(i&&!i())return;n();if(i&&!i())return;return r()}}",
  ];
  const initialCheckInsert = shape.initialCheckInsert || ["}}if(!", "}}if(!__imtHostCurrent())return;if(!"];
  const beforeGatePatch = shape.beforeGatePatch || function (text) { return text.replace(shape.beforeGateInsert[0], shape.beforeGateInsert[1]).replace("({", "({isCurrent:__imtHostCurrent,"); };
  const invocationPatched = invocation[0][0].replace(/\}\)$/, ",...__imtHostPolicy?{__imtHostGeneration:__imtHostExpectedGeneration}:{}})");
  const retry = shape.retry ? shape.retry(page) : ['onRetry:()=>(' + page + '(e,t),!0)', 'onRetry:()=>(' + page + '(e,{...t,...__imtHostPolicy?{__imtHostGeneration:__imtHostExpectedGeneration}:{}}),!0)'];
  const replacements = [
    [0, gateOriginal, gatePatched],
    [1, "async function " + handler + "(e,t){",
      "async function " + handler + "(e,t){/* __imtHostLifecycleGuardV1 */let __imtHostPolicy=globalThis.__imtHostTranslationPolicy,__imtHostExpectedGeneration=t?.__imtHostGeneration??__imtHostPolicy?.generation;"],
    [1, contextCall,
      contextCall + "if(!__imtHostPolicy&&t?.__imtHostGeneration!==undefined||__imtHostPolicy&&(globalThis.__imtHostTranslationPolicy!==__imtHostPolicy||!__imtHostPolicy.active||__imtHostPolicy.generation!==__imtHostExpectedGeneration))return;"],
    [1, invocation[0][0], invocationPatched],
    [2, shape.parserFields, shape.parserFieldsPatched],
    [3, shape.pagePreamble(parser), shape.pagePreamble(parser) + (shape.pageGuardEarly ? "" : guardPrologue) + (shape.pageGuardSuffix || "")],
    [3, initialCheck[0][0], initialCheck[0][0].replace(initialCheckInsert[0], initialCheckInsert[1])],
    [3, shape.recursionTail,
      shape.recursionTailPatched || shape.recursionTail.replace("})};", ",...__imtHostPolicy?{__imtHostGeneration:__imtHostExpectedGeneration}:{}})};")],
    [3, retry[0], retry[1]],
    [3, beforeGate[0][0], beforeGatePatch(beforeGate[0][0])],
    [3, shape.gateResult[0], shape.gateResult[1]],
    [4, restoreStarts[0][0], restoreStarts[0][0] + "let __imtHostRestorePolicy=globalThis.__imtHostTranslationPolicy,__imtHostRestoreGeneration=__imtHostRestorePolicy?.generation;"],
    [4, restoreContext[0][0], restoreContext[0][0] + "if(__imtHostRestorePolicy&&(globalThis.__imtHostTranslationPolicy!==__imtHostRestorePolicy||__imtHostRestorePolicy.generation!==__imtHostRestoreGeneration))return;"],
  ];
  if (shape.pageGuardEarly) {
    const signature = "async function " + page + "(e,t,n,{readingHandoffUrl:r}={}){";
    replacements.push([3, signature, signature + guardPrologue]);
  }
  for (const [index, oldText, newText] of replacements) {
    const failure = replaceInSection(index, oldText, newText);
    if (failure) return unchanged(source, failure);
  }

  let patched = source;
  for (const section of edits.sort((a, b) => b.from - a.from)) {
    patched = patched.slice(0, section.from) + section.text + patched.slice(section.to);
  }
  return { source: patched, changed: true, reason: "patched" };
}

function patchUserscriptSidePanelMinWidth(source, minWidth = OBSIDIAN_MOCK_SIDE_PANEL_MIN_WIDTH) {
  if (typeof source !== "string") return unchanged(source, "invalid-source");
  if (!Number.isInteger(minWidth) || minWidth <= 0) return unchanged(source, "invalid-min-width");

  const widthAnchorCount = countOccurrences(source, MOCK_SIDE_PANEL_WIDTH_KEY);
  const hostAnchorCount = countOccurrences(source, MOCK_SIDE_PANEL_HOST_KEY);
  if (widthAnchorCount === 0 || hostAnchorCount === 0) return unchanged(source, "anchor-not-found");
  if (widthAnchorCount !== 1 || hostAnchorCount !== 1) return unchanged(source, "ambiguous-anchor");

  const match = MOCK_SIDE_PANEL_DECLARATION.exec(source);
  if (!match) return unchanged(source, "anchor-not-found");

  const currentWidth = Number(match[2]);
  if (currentWidth === minWidth) return unchanged(source, "already-patched");
  if (currentWidth !== UPSTREAM_MOCK_SIDE_PANEL_MIN_WIDTH) return unchanged(source, "unexpected-width");

  const widthOffset = match.index + match[1].length;
  return {
    source: source.slice(0, widthOffset) + String(minWidth) + source.slice(widthOffset + match[2].length),
    changed: true,
    reason: "patched",
  };
}

module.exports = {
  DEFAULT_MOCK_SIDE_PANEL_WIDTH,
  MOCK_SIDE_PANEL_HOST_KEY,
  MOCK_SIDE_PANEL_WIDTH_KEY,
  OBSIDIAN_HOST_TRANSLATE_PAGE_MESSAGE,
  OBSIDIAN_HOST_TRANSLATE_REGIONS_MESSAGE,
  OBSIDIAN_HOST_UPDATE_TARGET_LANGUAGE_MESSAGE,
  OBSIDIAN_MOCK_SIDE_PANEL_MIN_WIDTH,
  UPSTREAM_MOCK_SIDE_PANEL_MIN_WIDTH,
  patchUserscriptHostContentBridge,
  patchUserscriptHostRegionBridge,
  patchUserscriptHostLifecycleGuard,
  patchUserscriptSidePanelMinWidth,
};
