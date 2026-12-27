import {inspectPageReply,replySummary,projectRecognition,projectReviewCheck,recognitionMessage} from './site_protocol.mjs';
// Optional site grants; no URLs, editor text or permissions are persisted by us.
export const files=['integration_diagnostics.js','shared/review_actions.js','shared/editor_text.js','chatgpt_adapter.js','web_adapters.js','adapters.js','ui-theme.js','editor_badge.js','content.js'];
const legacy=['http://127.0.0.1:8765/fixture.html','https://127.0.0.1:8765/fixture.html',
  'http://127.0.0.1:8765/adapters.html','https://127.0.0.1:8765/adapters.html'];
export function httpOrigin(value) {
  try {const u=new URL(value);return ['http:','https:'].includes(u.protocol) && !u.username && !u.password && u.origin===value;}catch{return false;}
}
export async function allowedPage(sender) {
  if(sender.id!==chrome.runtime.id || sender.frameId!==0 || !Number.isInteger(sender.tab?.id))return false;
  if(legacy.includes(sender.url))return true;
  try {
    const url=new URL(sender.url);
    if(!httpOrigin(url.origin) || new URL(sender.tab.url).origin!==url.origin)return false;
    if(!await chrome.permissions.contains({origins:[url.origin+'/*']}))return false;
    if(sender.url===sender.tab.url)return true;
    // Chrome retains the original content-script sender URL after pushState.
    // Admit same-document navigation only with browser-stamped active document
    // identity, a current-tab origin check and an actual top-frame identity proof.
    if(sender.origin!==url.origin || sender.documentLifecycle!=='active' ||
      typeof sender.documentId!=='string' || !/^[a-f0-9]{32}$/i.test(sender.documentId))return false;
    const key='identity:'+sender.tab.id+':'+sender.documentId;
    if(!channels.has(key)) {
      if(channels.size>=64)return false;
      const task=Promise.all([chrome.tabs.get(sender.tab.id),chrome.scripting.executeScript({target:{tabId:sender.tab.id,frameIds:[0]},func:()=>null})]);
      channels.set(key,task);task.then(()=>{if(channels.get(key)===task)channels.delete(key);},()=>{if(channels.get(key)===task)channels.delete(key);});
    }
    const [current,proof]=await bounded(channels.get(key),700,'identity_timeout');
    return current.id===sender.tab.id && new URL(current.url).origin===url.origin && proof.length===1 &&
      proof[0].frameId===0 && proof[0].documentId===sender.documentId;
  } catch {return false;}
}
let updating=Promise.resolve(), registrationState='unknown';
const channels=new Map();
function bounded(promise,ms,code) {
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(code)),ms);})]).finally(()=>clearTimeout(timer));
}
function pageRequest(tab,type) {
  const key=tab.id+':'+type;
  if(!channels.has(key)) {
    if(channels.size>=64)return Promise.reject(new Error('channel_limit'));
    const task=Promise.resolve().then(()=>chrome.tabs.sendMessage(tab.id,{type},{frameId:0}));
    channels.set(key,task);
    task.then(()=>{if(channels.get(key)===task)channels.delete(key);},()=>{if(channels.get(key)===task)channels.delete(key);});
  }
  // At most one unresolved channel of each type per tab; retries cannot stack
  // background requests if a legacy/malfunctioning listener keeps it open.
  return bounded(channels.get(key),1000,'page_timeout');
}
export function syncAccess() {
  updating=updating.catch(()=>{}).then(async()=>{
    const {origins=[]}=await chrome.permissions.getAll();
    const matches=origins.filter(x=>x==='<all_urls>' || /^https?:\/\//.test(x) && x!=='http://127.0.0.1:8000/*');
    const [existing]=await chrome.scripting.getRegisteredContentScripts({ids:['pg-granted-sites']});
    const wanted={id:'pg-granted-sites',matches,excludeMatches:legacy,js:files,runAt:'document_start',allFrames:false,persistAcrossSessions:true};
    if(!matches.length){if(existing)await chrome.scripting.unregisterContentScripts({ids:['pg-granted-sites']});}
    else if(!existing)await chrome.scripting.registerContentScripts([wanted]);
    else if(JSON.stringify([...existing.matches].sort())!==JSON.stringify([...matches].sort()) ||
      JSON.stringify(existing.js)!==JSON.stringify(files) || JSON.stringify(existing.excludeMatches)!==JSON.stringify(legacy) ||
      existing.allFrames!==false || existing.runAt!=='document_start')await chrome.scripting.updateContentScripts([wanted]);
    // Preserve a valid registration; unregister/register creates a refresh gap.
    registrationState='ready';
  }).catch(()=>{registrationState='failed';throw new Error('site_registration_failed');});
  return updating;
}
function matches(pattern,url) {
  if(pattern==='<all_urls>')return /^https?:/.test(url);
  const escaped=pattern.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*');
  try{return new RegExp('^'+escaped+'$').test(url);}catch{return false;}
}
function inspectProbe(settled,probe) {
  if(settled.status==='fulfilled')return inspectPageReply(settled.value,probe);
  const code=settled.reason?.message;
  return {accepted:false,boundary:'worker_page',reason:code==='page_timeout'?'request_timeout':code==='channel_limit'?'channel_limit':'request_unreachable',summary:replySummary(undefined)};
}
function outcome(check,success) {
  return check.accepted?success:check.reason==='request_timeout'?'timed_out':check.reason==='page_rejected'?'rejected':
    ['reply_missing','reply_null'].includes(check.reason)?'missing_reply':['request_unreachable','channel_limit'].includes(check.reason)?'unreachable':'invalid_response';
}
export async function siteStatus() {
  const diagnostics={schema_version:1,worker:'ready',site_kind:'restricted',access:'unknown',registration:'unknown',
    registration_sync:registrationState,registered_files_checked:false,registered_files_match:null,script_startup:'not_probed',capability:'not_probed',editor:'unknown',badge_mount:'unknown',badge_visibility:'unknown'};
  const result=(extra)=>({ok:true,origin:null,access:'restricted',manual:false,automatic:false,label:'Unavailable',...extra,diagnostics});
  let tab,origin;
  try {
    [tab]=await bounded(chrome.tabs.query({active:true,lastFocusedWindow:true}),700,'tab_timeout');
    const url=new URL(tab?.url);if(httpOrigin(url.origin))origin=url.origin;
  } catch {return result({reason:'An ordinary HTTP/HTTPS tab is not available.'});}
  if(!origin)return result({reason:'Restricted browser page; no editor coverage claimed.'});
  diagnostics.site_kind=new URL(origin).hostname==='chatgpt.com'?'chatgpt':new URL(origin).hostname==='mail.google.com'?'gmail':'other_web';
  try {
    const access=await bounded(chrome.permissions.contains({origins:[origin+'/*']}),700,'access_timeout');
    diagnostics.access=access?'granted':'missing';
    if(!access)return result({origin,access:'missing',reason:'Site access missing.'});
  } catch {diagnostics.access='unavailable';return result({origin,access:'unavailable',page_status:'access_check_failed'});}
  try {
    const registered=await bounded(chrome.scripting.getRegisteredContentScripts({ids:['pg-granted-sites']}),700,'registration_timeout');
    const entry=registered[0],dynamic=entry?.matches.some(x=>matches(x,tab.url)) && !(entry.excludeMatches || []).some(x=>matches(x,tab.url));
    diagnostics.registration=legacy.includes(tab.url)||dynamic?'matched':'not_matched';
    diagnostics.registered_files_checked=!!entry && Array.isArray(entry.js);
    diagnostics.registered_files_match=diagnostics.registered_files_checked?JSON.stringify(entry.js)===JSON.stringify(files):null;
  } catch {diagnostics.registration='unavailable';}
  const [boot,capability]=await Promise.allSettled([pageRequest(tab,'integrationDiagnostics'),pageRequest(tab,'pageCapabilities')]);
  const bootCheck=inspectProbe(boot,'startup'),capCheck=inspectProbe(capability,'capability');
  const page=bootCheck.accepted?bootCheck.data:null,cap=capCheck.accepted?capCheck.data:null;
  diagnostics.startup_reply=bootCheck.summary;diagnostics.capability_reply=capCheck.summary;
  diagnostics.capability=outcome(capCheck,'responded');
  diagnostics.script_startup=outcome(bootCheck,page?.startup);
  if(page) {
    diagnostics.assets=page.assets;diagnostics.editor=page.discovery;
    if(page.dependencies)diagnostics.dependencies=Object.fromEntries(['web_adapter_factory','chatgpt_factory_required','chatgpt_factory'].map(k=>[k,typeof page.dependencies[k]==='boolean'?page.dependencies[k]:null]));
    diagnostics.badge_mount=page.badge_mounted?'mounted':'not_mounted';diagnostics.badge_visibility=page.badge_visible?'visible':page.placement;
    if(['on','off','muted','loading','unknown'].includes(page.protection))diagnostics.protection=page.protection;
  }
  const recognition=projectRecognition(cap?.recognition ?? page?.recognition);if(recognition)diagnostics.recognition=recognition;
  let status='ready',failure=null,failedProbe='startup';
  if(!page){status='script_probe_failed';failure=bootCheck;}
  else if(!Object.values(page.assets).every(Boolean)){status='assets_missing';failure={reason:'dependency_unavailable'};}
  else if(page.startup==='failed'){status='startup_failed';failure={reason:'content_start_failed'};}
  else if(page.startup!=='ready'){status='startup_incomplete';failure={reason:'startup_incomplete'};}
  else if(!capCheck.accepted){status='capability_failed';failure=capCheck;failedProbe='capability';}
  else if(page.discovery==='page_unavailable'){status='page_unavailable';failure={reason:'page_unavailable'};}
  if(failure){diagnostics.failure_boundary='worker_page';diagnostics.failure_reason=failure.reason;diagnostics.failed_probe=failedProbe;}
  const valid=status==='ready';
  const reviewCheck=valid && projectReviewCheck(cap?.review_check);
  if(reviewCheck)diagnostics.review_check=reviewCheck;
  diagnostics.current_capability={manual:!!(valid && cap.manual),automatic:!!(valid && cap.automatic)};
  return result({origin,access:'granted',page_status:status,manual:valid && cap.manual,automatic:valid && cap.automatic,
    label:valid?'Selected editor':'Page integration failure',reason:valid?recognition?recognitionMessage(recognition):'Capability response verified.':'Page checks did not complete; inspect safe diagnostics.'});
}
export async function activateSite() {
  try {await bounded(syncAccess(),1500,'registration_timeout');}
  catch {const state=await siteStatus();return {...state,page_status:'registration_failed'};}
  const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
  let origin;try{origin=new URL(tab?.url).origin;}catch{return siteStatus();}
  if(!httpOrigin(origin) || !await chrome.permissions.contains({origins:[origin+'/*']}))return siteStatus();
  try {await bounded(chrome.scripting.executeScript({target:{tabId:tab.id,allFrames:false},files}),1200,'injection_timeout');}
  catch {const state=await siteStatus();return {...state,page_status:'injection_failed'};}
  return siteStatus();
}
export async function activateGrantedTabs(origins) {
  await syncAccess();
  const matches=origins.filter(x=>/^https?:\/\//.test(x));
  if(!matches.length)return;
  const tabs=await chrome.tabs.query({url:matches});
  await Promise.all(tabs.map(async tab=>{
    try {
      const origin=new URL(tab.url).origin;
      if(httpOrigin(origin) && await chrome.permissions.contains({origins:[origin+'/*']}))
        await chrome.scripting.executeScript({target:{tabId:tab.id,allFrames:false},files});
    } catch { /* Restricted tabs never imply successful coverage. */ }
  }));
}
