"use strict";

function hostBridgeFixture(version = "1.32.7") {
  return "// @version " + version + "\n" +
    'async function hostHandler(i){let a;const calls=[],r={},we=async(...args)=>{calls.push(["we",...args]);return{ok:true}},aKe=async(...args)=>{calls.push(["translate",...args])},vu=()=>{};if(i.type==="noop"){}else if(i.type==="translatePage")await aKe(r,i.data);else if(i.type==="getAsyncTranslationServiceList"){}else if(i.type==="switchTranslationMode"){calls.push(["switch"])}else i.type==="fallback"?a={fallback:true}:we("content",i.type);a!==void 0&&i.id&&vu(i.type,a,i.id);return{a,calls}}';
}

function actual1328HostBridgeFixture() {
  return '// @version 1.32.8\n' +
    'async function hostHandler(i){let a;const calls=[],r={},we=async(...args)=>{calls.push(["we",...args]);return{ok:true}},unt=async(...args)=>{calls.push(["translate",...args])},Xu=(...args)=>{calls.push(["response",...args])};if(i.type==="noop"){}else if(i.type==="translatePage")await unt(r,i.data);else if(i.type==="getAsyncTranslationServiceList"){}else if(i.type==="switchTranslationMode"){calls.push(["switch"])}else we("content",i.type);a!==void 0&&i.id&&Xu(i.type,a,i.id);return{a,calls}}';
}

function renamedTransportHostBridgeFixture() {
  return actual1328HostBridgeFixture()
    .replace("we=async", "Qe=async")
    .replace('else we("content",i.type)', 'else Qe("content",i.type)');
}

// Minimal executable shape of the official 1.33.2 third-party dispatcher:
// message local is `o`, result accumulator is `i`, content transport is `Ae`.
function actual1332HostBridgeFixture() {
  return '// @version 1.33.2\n' +
    'async function hostHandler(e,t){const calls=[],r=e,Ae=async(...args)=>{calls.push(["Ae",...args]);return{ok:true}},E1t=async(...args)=>{calls.push(["translate",...args])},td=(...args)=>{calls.push(["response",...args])};let i;try{let o=JSON.parse(typeof t==="string"?t:t.detail||"{}");if(o&&o.type){if(o.type==="noop"){}else if(o.type==="translatePage")await E1t(r,o.data);else if(o.type==="getAsyncTranslationServiceList"){}else if(o.type==="switchTranslationMode"){calls.push(["switch"])}else Ae("content",o.type);i!==void 0&&o.id&&td(o.type,i,o.id)}}catch(u){}return{i,calls}}';
}

// Reduced executable copies of the 1.33.2 k1t -> fo -> Yue call shape.
function actual1332HostLifecycleFixture() {
  return `// @version 1.33.2
const events=controls.events;
const R9e=controls.R9e,ao=controls.ao,Yt=controls.Yt;
const RestoreContext=async()=>{await controls.Nu();return{rule:{}}};
const Bt=()=>"Translated",She=()=>true,VE=()=>{};
const D5e=async()=>false,P5e=async()=>false;
const Uue=()=>{events.push("startSession");controls.onStartSession?.();return{session_id:"session"}};
const G3t=()=>{events.push("G3t")};
const NG=t=>t?.trigger;
const Va=name=>name==="translatePage"?fo:()=>{};
function B3t(e){if(!e)return{state:void 0,trigger:void 0,startedAt:void 0,documentTerminologyInput:void 0};let{trigger:t,startedAt:n,documentTerminologyInput:r,...i}=e;return{state:Object.keys(i).length?i:void 0,trigger:t,startedAt:n,documentTerminologyInput:r}}
function zn(){return "test:"}
async function k1t(e,t){let n=await R9e(e,t),r;return await Va("translatePage")(n,{trigger:NG(t),...r!==void 0?{documentTerminologyInput:r}:{}}),n}
function td(){}
async function Yue({passGate:e,preparePreviousPage:t,prepareCurrentPage:n,startSession:r}){if(await e())return await t(),n(),r()}
function I0(){}
async function Nu(){let e=await RestoreContext(zn(),{});controls.onRestore?.();}
function afterRestore(){}
async function fo(e,t){let n=globalThis.performance?.now?.()??Date.now(),r=Date.now(),i=true;let o=e,{state:a,trigger:s,startedAt:l,documentTerminologyInput:u}=B3t(t),c=typeof s=="string"?s:"unknown";let d;if(a){let b=globalThis.performance?.now?.()??Date.now();try{o=await Yt(zn(),a)}finally{d=(globalThis.performance?.now?.()??Date.now())-b}}if(!She(o.translationService,o.targetLanguage,o.config))return;let m=b=>{fo(e,{...a,...b,...s?{trigger:s}:{},...l?{startedAt:l}:{},...u!==void 0?{documentTerminologyInput:u}:{}})};if(VE(o),await D5e(o,c,m)||await P5e(o,m))return;let p,f=await Yue({passGate:async()=>{let y={onRetry:()=>(fo(e,t),!0)};return(await ao()).allowed},preparePreviousPage:async()=>{Bt()!=="Original"&&await Nu()},prepareCurrentPage:()=>{events.push("prepareCurrentPage")},startSession:()=>Uue(o,{trigger:c})});if(!f)return;let h=f.session_id;G3t(o);return f}
async function _De(){}
`;
}

const REGION_FIXTURE_SHAPES = {
  "1.33.2": { wrapper: "w9", traverser: "Ap", timer: "bp", marks: "ur", stopped: "Yr", engine: "Ve", context: "Ci", entry: "Yr()" },
  "1.33.3": { wrapper: "A9", traverser: "Mp", timer: "Tp", marks: "ur", stopped: "Yr", engine: "Ve", context: "Ci", entry: "Yr()" },
  "1.34.1": { wrapper: "$M", traverser: "Of", timer: "pf", marks: "sr", stopped: "ei", engine: "He", context: "Di", entry: "ei()||n?.shouldContinue?.()===!1" },
  "1.34.4": { wrapper: "$M", traverser: "Ff", timer: "hf", marks: "sr", stopped: "ei", engine: "He", context: "Di", entry: "ei()||n?.shouldContinue?.()===!1" },
  "1.35.1": { wrapper: "z8", traverser: "A0", timer: "r0", marks: "wr", stopped: "bi", engine: "Qe", context: "Xi", entry: "bi()||n?.shouldContinue?.()===!1" },
  "1.35.2": { wrapper: "z8", traverser: "E0", timer: "o0", marks: "wr", stopped: "bi", engine: "Qe", context: "Xi", entry: "bi()||n?.shouldContinue?.()===!1" },
  "1.35.3": { wrapper: "V8", traverser: "E0", timer: "o0", marks: "wr", stopped: "bi", engine: "Qe", context: "Xi", entry: "bi()||n?.shouldContinue?.()===!1" },
  "1.35.4": { wrapper: "H8", traverser: "E0", timer: "o0", marks: "wr", stopped: "bi", engine: "Qe", context: "Xi", entry: "bi()||n?.shouldContinue?.()===!1" },
  "1.36.2": { wrapper: "UM", traverser: "Fy", timer: "iy", marks: "jr", stopped: "Pr", engine: "Ye", context: "Si", entry: "Pr()||n?.shouldContinue?.()===!1", deferred: true },
  "1.36.3": { wrapper: "zM", traverser: "zy", timer: "sy", marks: "_r", stopped: "Nr", engine: "Ye", context: "Si", entry: "Nr()||n?.shouldContinue?.()===!1", deferred: true },
  "1.36.4": { wrapper: "YM", traverser: "Gy", timer: "cy", marks: "_r", stopped: "Nr", engine: "Ye", context: "Si", entry: "Nr()||n?.shouldContinue?.()===!1", deferred: true },
  "1.36.5": { wrapper: "iE", traverser: "Qy", timer: "gy", marks: "_r", stopped: "Nr", engine: "Ye", context: "Si", entry: "Nr()||n?.shouldContinue?.()===!1", deferred: true },
  "1.36.6": { wrapper: "i2", traverser: "Hy", timer: "vy", marks: "Dr", stopped: "ai", engine: "kn", reading: "zh", context: "oi", deferred: true },
  "1.36.8": { wrapper: "l2", traverser: "Fy", timer: "yy", marks: "Pr", stopped: "gi", engine: "kn", reading: "_h", getter: "eu", context: "di", deferred: true },
  "1.36.7": { wrapper: "qS", traverser: "ky", timer: "ly", marks: "Ir", stopped: "ai", engine: "Dn", reading: "Eh", context: "oi", deferred: true },
};

function hostRegionBridgeFixture(version = "1.33.2") {
  const shape = REGION_FIXTURE_SHAPES[version] || REGION_FIXTURE_SHAPES["1.33.2"];
  const { wrapper, traverser, timer, marks, stopped, engine, context, entry, deferred, reading, getter = "Wl" } = shape;
  // 1.36.2 collects paragraph parses only when the caller asks to wait for
  // them; the fixture echoes that option into the traversal request.
  const wrapperBody = reading
    ? `let i=e.readingRoot,o=i?()=>!${stopped}(e)&&i.contains(t)&&n?.shouldContinue?.()!==!1:n?.shouldContinue;if(${stopped}(e)||o?.()===!1)return;let a=${context}(e.ctx),s=n?.waitForParagraphs?[]:void 0,l=r!=="initial-viewport"&&r!=="hotkey-hover"&&e.isLargeDom&&controls.defer?.()?controls.defer():void 0;await ${timer}("initial_traverse_ms",()=>e.traverseContent({id:e.id,container:t,filterRule:a,shouldContinue:o,waitForParagraphs:n?.waitForParagraphs,shouldDeferSubtree:l,performancePhase:r,onParagraph:async u=>{if(o?.()===!1)return;let g=(async()=>{if(n?.shouldParseParagraph&&!n.shouldParseParagraph(u).shouldParse){n.onParsed?.(null);return}n?.onParsed?.(u??null);await controls.onParagraph?.(u)})();s?.push(g),await g},engineCtx:e})),s&&await Promise.all(s)}`
    : deferred
    ? `let i=${context}(e.ctx),o=n?.waitForParagraphs?[]:void 0,a=r!=="initial-viewport"&&r!=="hotkey-hover"&&controls.defer?.()?controls.defer():void 0;await ${timer}("initial_traverse_ms",()=>e.traverseContent({id:e.id,container:t,filterRule:i,shouldContinue:n?.shouldContinue,waitForParagraphs:n?.waitForParagraphs,shouldDeferSubtree:a,performancePhase:r,onParagraph:async s=>{if(n?.shouldContinue?.()===!1)return;let c=(async()=>{if(n?.shouldParseParagraph&&!n.shouldParseParagraph(s).shouldParse){n.onParsed?.(null);return}n?.onParsed?.(s??null);await controls.onParagraph?.(s)})();o?.push(c),await c},engineCtx:e})),o&&await Promise.all(o)}`
    : `let i=${context}(e.ctx);await ${timer}("initial_traverse_ms",()=>e.traverseContent({id:e.id,container:t,filterRule:i,shouldContinue:n?.shouldContinue,performancePhase:r,onParagraph:async o=>{if(n?.shouldContinue?.()===!1)return;if(n?.shouldParseParagraph&&!n.shouldParseParagraph(o).shouldParse){n.onParsed?.(null);return}n?.onParsed?.(o??null);await controls.onParagraph?.(o)},engineCtx:e}))}`;
  const initialize = reading
    ? `let ${engine}=controls.engine,${reading};
function initEngine(e,t){let n=t?.readingRoot,r=n?{}:${engine}??{};n?${reading}=r:${engine}=r;r.traverseContent=${traverser},r.walkContainer=${traverser};r.ctx=e;r.readingRoot=n;return r}
function ${getter}(){return ${engine}||null}
if(${engine})initEngine(${engine}.ctx);
function ${stopped}(e){return controls.Yr(e)}`
    : `let ${engine}=controls.engine;const ${stopped}=controls.Yr;
if(${engine}){${engine}.traverseContent=${traverser},${engine}.walkContainer=${traverser}}`;
  return `// @version ${version}
const document=controls.document,globalThis=controls.globalObject,${marks}=controls.ur;
const ${context}=()=>({}),${timer}=async(_name,callback)=>await callback();
function ${traverser}(request){return controls.scan(request)}
${initialize}
function setRegionEngine(value){${engine}=value}
async function ${wrapper}(e,t,n,r){${reading ? "" : "if(" + entry + ")return;"}${wrapperBody}
/* __imtHostLifecycleGuardV1 */
async function hostHandler(e,t){const calls=[],r=e,Ae=async()=>({ok:true}),E1t=async()=>{},td=()=>{};let i;try{let o=JSON.parse(typeof t==="string"?t:t.detail||"{}");if(o&&o.type){if(o.type==="noop"){}else if(o.type==="translatePage")await E1t(r,o.data);else if(o.type==="getAsyncTranslationServiceList"){}else if(o.type==="switchTranslationMode"){}else Ae("content",o.type);i!==void 0&&o.id&&td(o.type,i,o.id)}}catch(error){throw error}return i}
`;
}

// Reduced executable copy of the 1.34.1 bSt -> vo -> Yme call shape.
function actual1341HostLifecycleFixture() {
  return `// @version 1.34.1
const events=controls.events;
const H7e=controls.R9e,Kt=controls.Yt,Vn=()=>"test:";
const _t=()=>"Translated",oE=()=>undefined;
const rxe=()=>true,nQ=()=>{},FIe=async()=>false,UIe=async()=>false;
const Ta=()=>"retry",Jo=()=>({dispose(){}}),fo=async()=>({allowed:true}),iRe=async()=>true,rRe=async()=>false,aRe=()=>{};
const jme=()=>{events.push("startSession");controls.onStartSession?.();return{session_id:"session"}};
const hQ=t=>t?.trigger;
const Xa=name=>name==="translatePage"?vo:()=>{};
function gwt(e){if(!e)return{state:void 0,trigger:void 0,startedAt:void 0,documentTerminologyInput:void 0,enableObserver:void 0};let{trigger:t,startedAt:n,documentTerminologyInput:r,enableObserver:i,...o}=e;return{state:Object.keys(o).length?o:void 0,trigger:t,startedAt:n,documentTerminologyInput:r,enableObserver:i}}
function Zn(){return "test:"}
async function bSt(e,t){let n=t?.enableObserver===!1?oE():void 0;try{let r=await H7e(e,t),i;return await Xa("translatePage")(r,{trigger:hQ(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}}),r}finally{n?.()}}
function Pd(){}
async function Yme({passGate:e,preparePreviousPage:t,prepareCurrentPage:n,startSession:r}){if(await e())return await t(),n(),r()}
function D1(){return globalThis.performance?.now?.()??Date.now()}
async function Zu(){let e=await Kt(Vn(),{});controls.onRestore?.()}
function vwt(){}
async function vo(e,t){let n=t?.enableObserver===!1?oE():void 0;try{let r=globalThis.performance?.now?.()??Date.now(),i=Date.now(),o=globalThis.self===globalThis.top;let a=e,{state:s,trigger:l,startedAt:u,documentTerminologyInput:c,enableObserver:g}=gwt(t),d=typeof l=="string"?l:"unknown";let p;if(s){let v=globalThis.performance?.now?.()??Date.now();try{a=await Kt(Vn(),s)}finally{p=(globalThis.performance?.now?.()??Date.now())-v}}if(!rxe(a.translationService,a.targetLanguage,a.config))return;let f=v=>{vo(e,{...s,...v,...l?{trigger:l}:{},...u?{startedAt:u}:{},...c!==void 0?{documentTerminologyInput:c}:{},...g===!1?{enableObserver:!1}:{}})};if(nQ(a),await FIe(a,d,f)||await UIe(a,f))return;let h,b=await Yme({passGate:async()=>{let v=Ta(),S=Jo({retryId:v,onRetry:()=>(vo(e,t),!0)});return(await controls.ao({})).allowed?(S.dispose(),await iRe(a)&&!await rRe(a)?(aRe(a),!1):!0):!1},preparePreviousPage:async()=>{_t()!=="Original"&&await Zu()},prepareCurrentPage:()=>{events.push("prepareCurrentPage")},startSession:()=>jme(a,{trigger:d})});if(!b)return;let y=b.session_id;events.push("session");return b}finally{n?.()}}
function FRe(){}
`;
}

// Reduced executable copy of the 1.34.4 bSt -> vo -> Yme call shape: 1.34.4
// keeps the 1.34.1 body and renames the trigger normalizer the handler passes
// to translatePage.
function actual1344HostLifecycleFixture() {
  return actual1341HostLifecycleFixture()
    .replace("// @version 1.34.1", "// @version 1.34.4")
    .replace("const hQ=t=>t?.trigger;", "const yQ=t=>t?.trigger;")
    .replace("trigger:hQ(t)", "trigger:yQ(t)");
}

// Reduced executable copy of the 1.35.1 E8t -> qo -> BTe call shape.
function actual1351HostLifecycleFixture() {
  return `// @version 1.35.1
const events=controls.events;
const fUe=controls.R9e,Zt=controls.Yt,cr=()=>"test:";
const Ht=()=>"Translated",W8=()=>undefined;
const cIe=()=>true,AP=()=>{},dFe=async()=>false,gFe=async()=>false;
const kTe=()=>{events.push("startSession");controls.onStartSession?.();return{session_id:"session"}};
const XX=t=>t?.trigger,js=name=>name==="translatePage"?qo:()=>{};
function TLt(e){if(!e)return{state:void 0,trigger:void 0,startedAt:void 0,documentTerminologyInput:void 0,enableObserver:void 0};let{trigger:t,startedAt:n,documentTerminologyInput:r,enableObserver:i,...o}=e;return{state:Object.keys(o).length?o:void 0,trigger:t,startedAt:n,documentTerminologyInput:r,enableObserver:i}}
function nextParser(){}
async function E8t(e,t){let n=t?.enableObserver===!1?W8():void 0;try{let r=await fUe(e,t),i;return await js("translatePage")(r,{trigger:XX(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}}),r}finally{n?.()}}
function nextHandler(){}
async function BTe({passGate:e,preparePreviousPage:t,prepareCurrentPage:n,startSession:r}){if(await e())return await t(),n(),r()}
function nextGate(){}
async function rd(e=!1){events.push(["restore-request",e]);let t=await Zt(cr(),{});controls.onRestore?.(e)}
function nextRestore(){}
async function qo(e,t){let n=t?.enableObserver===!1?W8():void 0;try{let r=globalThis.performance?.now?.()??Date.now(),i=Date.now(),o=globalThis.self===globalThis.top;let a=e,{state:s,trigger:l,startedAt:u,documentTerminologyInput:c,enableObserver:d}=TLt(t),g=typeof l=="string"?l:"unknown";let m;if(s){let v=globalThis.performance?.now?.()??Date.now();try{a=await Zt(cr(),s)}finally{m=(globalThis.performance?.now?.()??Date.now())-v}}if(!cIe(a.translationService,a.targetLanguage,a.config))return;let f=v=>{qo(e,{...s,...v,...l?{trigger:l}:{},...u?{startedAt:u}:{},...c!==void 0?{documentTerminologyInput:c}:{},...d===!1?{enableObserver:!1}:{}})};if(AP(a),await dFe(a,g,f)||await gFe(a,f))return;let h,b=await BTe({passGate:async()=>{let retry={onRetry:()=>(qo(e,t),!0)};controls.onRetry?.(retry.onRetry);return(await controls.ao()).allowed},preparePreviousPage:async()=>{Ht()!=="Original"&&await rd(!0)},prepareCurrentPage:()=>{events.push("prepareCurrentPage")},startSession:()=>kTe(a,{trigger:g})});if(!b)return;let y=b.session_id;events.push("session");return b}finally{n?.()}}
function nextPage(){}
`;
}

// Reduced executable copy of the 1.35.2 call shape: 1.35.2 keeps the 1.35.1
// body and renames the trigger normalizer the handler passes to translatePage.
function actual1352HostLifecycleFixture() {
  return actual1351HostLifecycleFixture()
    .replace("// @version 1.35.1", "// @version 1.35.2")
    .replace("const XX=t=>t?.trigger,", "const $X=t=>t?.trigger,")
    .replace("trigger:XX(t)", "trigger:$X(t)");
}

// Reduced executable copies of the 1.35.3 and 1.35.4 call shapes: each keeps
// the 1.35.1 body and renames the observer pause helper, the dispatcher and
// the trigger normalizer the handler passes to translatePage.
function actual1353HostLifecycleFixture() {
  return actual1351HostLifecycleFixture()
    .replace("// @version 1.35.1", "// @version 1.35.3")
    .replaceAll("W8", "Q8")
    .replace("const XX=t=>t?.trigger,", "const e$=t=>t?.trigger,")
    .replace("trigger:XX(t)", "trigger:e$(t)");
}

function actual1354HostLifecycleFixture() {
  return actual1351HostLifecycleFixture()
    .replace("// @version 1.35.1", "// @version 1.35.4")
    .replaceAll("W8", "Y8")
    .replace("const XX=t=>t?.trigger,js=name=>", "const r$=t=>t?.trigger,Us=name=>")
    .replace('await js("translatePage")(r,{trigger:XX(t)', 'await Us("translatePage")(r,{trigger:r$(t)');
}

// Reduced executable copy of the 1.36.4 hWt -> pa -> Y0e call shape. The page
// carries a float-ball start id, asks s4 whether that start was superseded,
// and hands the same predicate to the gate as isCancelled. The restore reuses
// a translated page's engine context and awaits a new one otherwise.
function actual1364HostLifecycleFixture() {
  return `// @version 1.36.4
const events=controls.events;
const ZXe=controls.R9e,mn=controls.Yt,Ar=()=>"test:";
const Vt=()=>"Translated",Vu=()=>controls.engine?.(),BR=()=>undefined;
const IJe=()=>true,dU=()=>{},q$e=async()=>false,W$e=async()=>false;
const zxe=()=>{events.push("startSession");controls.onStartSession?.();return{session_id:"session"}};
const ele=t=>t?.trigger,Al=name=>name==="translatePage"?pa:()=>{};
const s4=e=>controls.superseded?.(e)===!0;
function GWt(e){if(!e)return{state:void 0,trigger:void 0,startedAt:void 0,floatBallStartId:void 0,documentTerminologyInput:void 0,enableObserver:void 0};let{trigger:t,startedAt:n,floatBallStartId:r,documentTerminologyInput:i,enableObserver:o,...a}=e;return{state:Object.keys(a).length?a:void 0,trigger:t,startedAt:n,floatBallStartId:r,documentTerminologyInput:i,enableObserver:o}}
function nextParser(){}
async function hWt(e,t){let n=t?.enableObserver===!1?BR():void 0;try{let r=await ZXe(e,t),i;return await Al("translatePage")(r,{trigger:ele(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}}),r}finally{n?.()}}
function nextHandler(){}
async function Y0e({isCancelled:e,passGate:t,preparePreviousPage:n,prepareCurrentPage:r,startSession:i}){if(!(e?.()||!await t()||e?.())&&(await n(),!e?.()))return r(),i()}
function nextGate(){}
async function Ng(e=!1){events.push(["restore-request",e]);let n=(Vt()!=="Original"?Vu()?.ctx:void 0)??await mn(Ar(),{});controls.onRestore?.(e)}
function nextRestore(){}
async function pa(e,t){let n=t?.enableObserver===!1?BR():void 0;try{let r=globalThis.performance?.now?.()??Date.now(),i=Date.now(),o=globalThis.self===globalThis.top;let a=e,{state:s,trigger:l,startedAt:u,floatBallStartId:c,documentTerminologyInput:d,enableObserver:g}=GWt(t),p=c===void 0?void 0:()=>s4(c);if(p?.())return;let f=typeof l=="string"?l:"unknown";let b;if(s){let C=globalThis.performance?.now?.()??Date.now();try{a=await mn(Ar(),s)}finally{b=(globalThis.performance?.now?.()??Date.now())-C}}if(p?.()||!IJe(a.translationService,a.targetLanguage,a.config))return;let v=C=>{pa(e,{...s,...C,...l?{trigger:l}:{},...u?{startedAt:u}:{},floatBallStartId:c,...d!==void 0?{documentTerminologyInput:d}:{},...g===!1?{enableObserver:!1}:{}})};if(dU(a),await q$e(a,f,v)||p?.()||await W$e(a,v))return;let S,w=await Y0e({isCancelled:p,passGate:async()=>{let retry={onRetry:()=>(pa(e,t),!0)};controls.onRetry?.(retry.onRetry);return(await controls.ao()).allowed},preparePreviousPage:async()=>{Vt()!=="Original"&&await Ng(!0)},prepareCurrentPage:()=>{events.push("prepareCurrentPage")},startSession:()=>zxe(a,{trigger:f})});if(!w)return;let x=w.session_id;events.push("session");return w}finally{n?.()}}
function nextPage(){}
`;
}

function actual1365HostLifecycleFixture() {
  return actual1364HostLifecycleFixture()
    .replace("// @version 1.36.4", "// @version 1.36.5")
    .replaceAll("BR(", "t_(").replace("BR=()=>", "t_=()=>")
    .replaceAll("Al(", "Ml(").replace("Al=name", "Ml=name")
    .replaceAll("ele(", "Lle(").replace("ele=t", "Lle=t")
    .replaceAll("s4(", "p4(").replace("s4=e", "p4=e");
}

// Reduced executable fixture of v1.36.6 / v1.36.7; preserve a separate
// reading mode and URL-bound cancellation in addition to the float-ball check.
function actual136ReadingHostLifecycleFixture(version) {
  const source = `// @version 1.36.7
const events=controls.events;
const ctx=controls.R9e,fn=controls.Yt,Cr=()=>controls.url?.()||"test:";
const _t=()=>"Translated",Wl=()=>controls.engine?.(),XR=()=>undefined;
const ase=()=>true,LF=()=>{},B$e=async(_l,_b,callback)=>{controls.onSwitch?.(callback);return false},U$e=async()=>false;
const C3e=()=>{events.push("startSession");controls.onStartSession?.();return{session_id:"session"}};
const Gse=t=>t?.trigger,fl=name=>name==="translatePage"?va:()=>{};
const mb=e=>controls.superseded?.(e)===!0,i_=e=>controls.readingCancelled?.(e)===true,Bc=()=>controls.readingActive?.()===true;
const Es=async()=>events.push("leave-reading");
let ile;
function tGt(e){if(!e)return{state:void 0,trigger:void 0,startedAt:void 0,floatBallStartId:void 0,documentTerminologyInput:void 0,enableObserver:void 0};let{trigger:t,startedAt:n,floatBallStartId:r,documentTerminologyInput:i,enableObserver:o,...a}=e;return{state:Object.keys(a).length?a:void 0,trigger:t,startedAt:n,floatBallStartId:r,documentTerminologyInput:i,enableObserver:o}}
function nextParser(){}
async function EHt(e,t){let r=await ctx(e,t),i;return await fl("translatePage")(r,{trigger:Gse(t),...t?.enableObserver===!1?{enableObserver:!1}:{},...i!==void 0?{documentTerminologyInput:i}:{}}),r}
function nextHandler(){}
async function $0e({isCancelled:e,passGate:t,preparePreviousPage:n,prepareCurrentPage:r,startSession:i}){if(!(e?.()||!await t()||e?.())&&(await n(),!e?.()))return r(),i()}
function nextGate(){}
async function Fet(e){events.push(["restore-request",e]);let n=(_t()!=="Original"?Wl()?.ctx:void 0)??await fn(Cr(),{});controls.onRestore?.(e)}
function nextRestore(){}
async function va(e,t,n,{readingHandoffUrl:r}={}){if(!n&&Bc()){!r&&t?.trigger!=="auto"&&await Es();return}let i=!n&&t?.enableObserver===!1?XR():void 0;try{let o=globalThis.performance?.now?.()??Date.now(),a=Date.now(),s=globalThis.self===globalThis.top;let l=e,{state:u,trigger:c,startedAt:d,floatBallStartId:g,documentTerminologyInput:p,enableObserver:f}=tGt(t),h=g===void 0&&!n&&!r?void 0:()=>!!n&&i_(n)||!!r&&(Bc()||Cr()!==r)||mb(g);if(h?.())return;let b=typeof c=="string"?c:"unknown";let S;if(u||n){let P=globalThis.performance?.now?.()??Date.now();try{l=await fn(Cr(),u??{})}finally{S=(globalThis.performance?.now?.()??Date.now())-P}}if(h?.()||!ase(l.translationService,l.targetLanguage,l.config)){return}let x=!1,w=(P,k=e)=>{h?.()||(x=!0,n&&P.translationService&&(n.translationService=P.translationService),va(k,{...u,...P,...c?{trigger:c}:{},...d?{startedAt:d}:{},floatBallStartId:g,...p!==void 0?{documentTerminologyInput:p}:{},...f===!1?{enableObserver:!1}:{}},n,{readingHandoffUrl:r}))};LF(l);let A=await B$e(l,b,w,n?.controller.signal);if(h?.()||(A&&!x&&(ile=n||r?P=>w({},P):void 0),A)||!n&&await U$e(l,w))return;let C=async()=>{let retry={onRetry:()=>h?.()?!1:(va(e,t,n,{readingHandoffUrl:r}),!0)};controls.onRetry?.(retry.onRetry);return(await controls.ao()).allowed},I,D=await $0e({isCancelled:h,passGate:C,preparePreviousPage:async()=>{_t()!=="Original"&&await Fet(!0)},prepareCurrentPage:()=>{events.push("prepareCurrentPage")},startSession:()=>C3e(l,{trigger:b})});if(!D)return;let R=D.session_id;events.push("session");return D}finally{i?.()}}
function nextPage(){}
`;
  if (version === "1.36.7") return source;
  if (version === "1.36.8") {
    const mapping = { XR: "v_", fl: "Ml", Gse: "Ele", mb: "xb", i_: "A_", Bc: "Wc", Cr: "Ir", Es: "Bs",
      I: "M", P: "L", x: "w", w: "x", Wl: "eu" };
    return source.replace("// @version 1.36.7", "// @version 1.36.8")
      .replace(/\b(?:XR|fl|Gse|mb|i_|Bc|Cr|Es|I|P|x|w|Wl)\b/g, name => mapping[name]);
  }
  return source.replace("// @version 1.36.7", "// @version 1.36.6")
    .replace(/\bXR\b/g, "p_").replace(/\bfl\b/g, "yl").replace(/\bGse\b/g, "sle")
    .replace(/\bmb\b/g, "Ab").replace(/\bi_\b/g, "T_").replace(/\bBc\b/g, "jc")
    .replace(/\bCr\b/g, "Ar").replace(/\bEs\b/g, "Ds");
}

function legacyHostRegionBridgeFixture() {
  return [
    "// @version 1.32.10",
    "const document=controls.document,globalThis=controls.globalObject;",
    "let Oe=controls.engine;",
    "const Wn={hasMark:node=>node.marked};",
    "function Er(){return false}",
    'async function IC(engine,container){return controls.scan({container,performancePhase:"dynamic",engine})}',
    "Oe.traverseContent=()=>{};",
    "const tc={};",
    'tc.handleThirdPartyTell=async(e,t)=>{let i;let a;let r=e;let we=async()=>{};try{if(t&&t.detail){let o=JSON.parse(t.detail);i=o;if(o&&o.type){if(o.type==="noop"){}else if(o.type==="translatePage")await pnt(r,o.data);else if(o.type==="switchTranslationMode"){ }else we("content",o.type);a!==void 0&&o.id&&ec(o.type,a,o.id)}}}catch(error){throw error}return a};',
    "async function pnt(){}",
    "function ec(){}",
    "",
  ].join("\n");
}

module.exports = {
  hostBridgeFixture,
  actual1328HostBridgeFixture,
  actual1332HostBridgeFixture,
  actual1332HostLifecycleFixture,
  actual1341HostLifecycleFixture,
  actual1344HostLifecycleFixture,
  actual1351HostLifecycleFixture,
  actual1352HostLifecycleFixture,
  actual1353HostLifecycleFixture,
  actual1354HostLifecycleFixture,
  actual1364HostLifecycleFixture,
  actual1365HostLifecycleFixture,
  actual136ReadingHostLifecycleFixture,
  legacyHostRegionBridgeFixture,
  hostRegionBridgeFixture,
  renamedTransportHostBridgeFixture,
};
