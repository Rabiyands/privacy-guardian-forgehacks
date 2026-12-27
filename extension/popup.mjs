import {inspectSiteReply,projectDiagnostics,projectSummary,replySummary,safeReason,SITE_BUILD,recognitionMessage,DISCOVERY_REVISION} from './site_protocol.mjs';
import {connectionHint,nerHint} from './helper_status.mjs';
const $ = id => document.getElementById(id);
document.querySelector('.skip').onclick = event => {
  event.preventDefault();
  $('main').focus();
};
const INTERFACE_VERSION = 1;
const DEADLINE_MS = 5000;
let busy = false;
let siteOrigin=null;
let siteChecking=false;
class SiteFailure extends Error {
  constructor(trace){super(trace.reason);this.trace=trace;}
}
function siteFailure(reason){return new SiteFailure({accepted:false,boundary:'popup_worker',reason,summary:replySummary(undefined)});}
function diagnosticReport(value,failureCode=null,trace=null) {
  const d=projectDiagnostics(value);
  const pageFailures=['script_probe_failed','assets_missing','startup_failed','startup_incomplete','capability_failed','registration_failed',
    'injection_failed','page_unavailable','access_check_failed'];
  const safeFailure=failureCode?(pageFailures.includes(failureCode)?failureCode:safeReason(failureCode)):null;
  const report={...d,schema_version:1,expected_page_integration_version:2,expected_build:SITE_BUILD,expected_protocol_revision:DISCOVERY_REVISION,result:safeFailure || 'completed'};
  if(trace?.accepted===false){report.failure_boundary=['popup_worker','popup_render'].includes(trace.boundary)?trace.boundary:'popup_worker';report.failure_reason=safeReason(trace.reason);}
  if(trace?.summary)report.reply_summary=projectSummary(trace.summary);
  if(['siteStatus','activateSite'].includes(trace?.request_type))report.request={type:trace.request_type,fields:['type']};
  if(trace?.summary?.error_code)report.worker_error=trace.summary.error_code;
  $('page-diagnostic-data').value=JSON.stringify(report,null,2);
  $('copy-page-diagnostics').disabled=false;
  const boundary=report.failure_boundary?report.failure_boundary+': '+(report.failure_reason || safeFailure):safeFailure;
  $('page-diagnostic-status').textContent=safeFailure?'Diagnostic check finished with '+boundary+'. No editor capability was verified.':'Diagnostic check complete. These observations do not certify Send interception.';
}

class PopupFailure extends Error {
  constructor(code, details = {}) { super(code); this.code = code; this.details = details; }
}
const instructions = {
  worker_unreachable: 'The extension worker could not be reached. Run scripts/build_extension.py, then Reload Privacy Guardian on chrome://extensions. If it persists, open its service-worker Errors. Keep the existing installation and pairing.',
  worker_timeout: 'The extension worker did not reply in time. Run scripts/build_extension.py, Reload Privacy Guardian on chrome://extensions and inspect its service-worker Errors if needed. This is an extension messaging failure, not a completed scan.',
  worker_version_mismatch: 'The popup and worker do not use the same interface. Run scripts/build_extension.py and Reload Privacy Guardian on chrome://extensions. Keep existing pairing and settings.',
  worker_legacy_rejection: 'The worker rejected this request using an older generic error. This does not prove a version mismatch. Reload this extension; if it persists, show the safe diagnostic details.',
  forbidden_extension_context: 'The worker rejected this extension page. Reload Privacy Guardian on chrome://extensions to load matching popup and worker files. Do not reset pairing.',
  invalid_sender: 'The worker rejected the sender identity. Open the popup from this Privacy Guardian installation and Reload it on chrome://extensions.',
  invalid_message: 'The worker rejected the request format. Rebuild and Reload Privacy Guardian so the popup and worker match.',
  extension_assets_unavailable: 'Shared extension configuration could not load. Run scripts/build_extension.py, then Reload Privacy Guardian on chrome://extensions. Do not delete saved settings.',
  extension_storage_unavailable: 'Chrome extension storage is unavailable. Reload Privacy Guardian and inspect its service-worker Errors if needed. No saved setting was reset; a change is not confirmed.',
  extension_operation_failed: 'The extension worker could not complete this operation. Reload Privacy Guardian and inspect its service-worker Errors if it persists. Keep existing settings and pairing.',
  worker_invalid_response: 'The extension worker returned an unexpected response. Rebuild and Reload Privacy Guardian. No connection or protection result was verified.'
};
function failure(code, details) {
  return new PopupFailure(Object.hasOwn(instructions, code) ? code : 'extension_operation_failed', details);
}
function safeReply(message, reply) {
  const version = reply?.interface_version;
  const versionType = version === undefined ? 'missing' : typeof version;
  const safeVersion = typeof version === 'number' && Number.isSafeInteger(version) && version >= 0 && version <= 999 ? version :
    typeof version === 'string' && /^[0-9]{1,3}$/.test(version) ? version : null;
  const error = reply?.error;
  return {
    request: ['interfaceStatus','setEnabled'].includes(message.type) ? message.type : 'unknown',
    expected_interface_version: INTERFACE_VERSION,
    received_interface_version_type: ['missing','number','string'].includes(versionType) ? versionType : 'other',
    received_interface_version: safeVersion,
    reply_ok: typeof reply?.ok === 'boolean' ? reply.ok : null,
    worker_error: error === 'scan_or_message_unavailable' || typeof error === 'string' && Object.hasOwn(instructions,error) ? error :
      error === undefined ? null : 'unrecognised_error'
  };
}
async function request(message) {
  let timer, reply;
  try {
    reply = await Promise.race([
      chrome.runtime.sendMessage(message),
      new Promise((_, reject) => { timer = setTimeout(() => reject(failure('worker_timeout')), DEADLINE_MS); })
    ]);
  } catch (error) {
    // Runtime exception text can contain arbitrary data. Only fixed codes render.
    throw error instanceof PopupFailure ? error : failure('worker_unreachable');
  } finally { clearTimeout(timer); }
  if (!reply || typeof reply !== 'object' || Array.isArray(reply) || typeof reply.ok !== 'boolean')
    throw failure('worker_invalid_response', safeReply(message, reply));
  if (!reply.ok) {
    if (reply.error === 'scan_or_message_unavailable') throw failure('worker_legacy_rejection', safeReply(message, reply));
    throw failure(reply.error, safeReply(message, reply));
  }
  if (reply.interface_version !== INTERFACE_VERSION) throw failure('worker_version_mismatch', safeReply(message, reply));
  return reply;
}
function report(error, changing = false) {
  const code = error instanceof PopupFailure ? error.code : 'worker_invalid_response';
  $('status').textContent = (changing ? 'Protection change was not confirmed. ' : 'Protection status could not be checked. ') +
    instructions[code] + ' [' + code + ']';
  $('status').dataset.tone = 'error';
  $('next-step').textContent = '';
  $('setup-action').textContent = 'Setup';
  delete $('helper-status').dataset.connection;
  delete $('mode-status').dataset.mode;
  $('helper-status').textContent = 'Not checked · extension messaging failed';
  $('mode-status').textContent = 'Unknown · no completed scan is claimed';
  $('mute-status').hidden = true;
  $('enable').disabled = true; $('disable').disabled = true;
  $('popup-recovery').hidden = false;
  $('reload-extension').disabled = false;
  $('reload-status').textContent = '';
  const manifest = chrome.runtime.getManifest();
  $('diagnostic-data').textContent = JSON.stringify({
    diagnostic_code: code,
    extension_id: chrome.runtime.id,
    manifest_version: typeof manifest.version === 'string' && /^[0-9.]{1,24}$/.test(manifest.version) ? manifest.version : 'unknown',
    registered_worker: manifest.background?.service_worker === 'worker.mjs' ? 'worker.mjs' : 'unexpected_worker',
    expected_interface_version: INTERFACE_VERSION,
    ...(error instanceof PopupFailure ? error.details : {})
  }, null, 2);
}
function controls(locked) {
  $('refresh-status').disabled = locked;
  $('enable').disabled = locked; $('disable').disabled = locked;
  $('reload-extension').disabled = locked;
}
function validateStatus(state) {
  if (typeof state.enabled !== 'boolean' || typeof state.paired !== 'boolean' ||
      !['connected','unavailable'].includes(state.connection) ||
      !['available','unavailable','disabled'].includes(state.ner_status) ||
      typeof state.ner_reason !== 'string' || !/^[a-z_]{1,64}$/.test(state.ner_reason) ||
      ![null,'hybrid','structured_only','javascript_fallback','failed'].includes(state.observed_mode) ||
      !(state.muted_until === null || typeof state.muted_until === 'string' && Number.isFinite(Date.parse(state.muted_until))))
    throw failure('worker_invalid_response');
}
function paint(state) {
  validateStatus(state);
  $('popup-recovery').hidden = true;
  $('diagnostic-data').textContent = '';
  const protection = document.createElement('strong');
  const connected = state.connection === 'connected';
  const limited = !connected || state.ner_status !== 'available';
  protection.textContent = !state.enabled ? 'Protection off' : limited ? 'Basic checks only' : 'Protection on';
  $('status').replaceChildren(protection);
  const connection = !state.paired ? 'Setup incomplete. ' : !connected ? 'Helper disconnected. Pairing saved. ' : '';
  $('next-step').textContent = connection + (!state.enabled ?
    (state.paired ? 'Website submissions aren’t reviewed.' : 'Open Setup for help with Start Privacy Guardian.cmd or turn on basic checks.') :
    limited ? 'People, organisations and places aren’t being checked now.' :
    'Helper connected. Coverage depends on the website and editor.');
  if(state.enabled && state.observed_mode==='failed') $('next-step').textContent+=' The last check failed. Retry before sharing.';
  $('setup-action').textContent = !state.paired ? 'Start setup' : !connected ? 'Reconnect' :
    state.enabled ? 'Test protection' : 'Continue setup';
  $('enable').classList.toggle('primary',connected);
  $('setup-action').classList.toggle('primary',!connected);
  $('helper-status').dataset.connection = state.connection;
  $('mode-status').dataset.mode = state.observed_mode;
  $('status').dataset.tone = state.enabled && !limited ? '' : 'warning';
  $('enable').hidden = state.enabled; $('disable').hidden = !state.enabled;
  $('helper-status').textContent = state.paired ?
    connectionHint(connected?'ready':state.connection_reason || 'helper_unavailable').replace('Refresh status','Refresh') :
    'Not paired. Open Setup to link this extension to the local helper.';
  $('mode-status').textContent = state.observed_mode ?
    ({hybrid:'Hybrid',structured_only:'Structured-only',javascript_fallback:'JavaScript fallback',failed:'Scan failed'})[state.observed_mode] + ' · last completed scan (any page).' :
    'No completed scan yet · check in Setup.';
  if (state.connection !== 'connected') $('mode-status').textContent =
    'Basic checks available. ' +
    (state.observed_mode === 'javascript_fallback' ? 'Last scan completed in fallback.' : 'Next scan will confirm its result.');
  else if (state.ner_status !== 'available') $('mode-status').textContent = 'Structured-only available · ' + nerHint(state.ner_status,state.ner_reason);
  if (state.observed_mode === 'failed') $('mode-status').textContent = 'Last scan failed · risk unknown. No completed result. Retry from the demo or Setup.';
  $('mute-status').hidden = true; // Site-specific mute is verified separately.
}
async function refresh() {
  if (busy) return;
  busy = true; controls(true);
  try { paint(await request({type:'interfaceStatus'})); controls(false); await refreshSite(); }
  catch (error) { report(error); $('refresh-status').disabled = false; }
  finally { busy = false; }
}
async function refreshSite(activate=false) {
  if(siteChecking)return;
  siteChecking=true;
  let timer,inspection=null;
  try {
    const reply=await Promise.race([Promise.resolve().then(()=>chrome.runtime.sendMessage({type:activate?'activateSite':'siteStatus'})).catch(()=>{throw siteFailure('request_unreachable');}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(siteFailure('request_timeout')),5000);})]);
    inspection=inspectSiteReply(reply);
    inspection.request_type=activate?'activateSite':'siteStatus';
    if(!inspection.accepted)throw new SiteFailure(inspection);
    const state=inspection.data;
    let origin=null;try{const url=new URL(state.origin);if(['http:','https:'].includes(url.protocol)&&url.origin===state.origin)origin=url.origin;}catch{}
    siteOrigin=origin;
    $('mute-status').hidden=!origin || !state.muted_until;
    $('mute-status').textContent=origin && state.muted_until?'Protection muted for '+new URL(origin).hostname+' until '+
      new Date(state.muted_until).toLocaleTimeString()+'. Open Settings to unmute.':'';
    $('site-origin').textContent=origin || 'Restricted page or no website selected';
    const failed=state.page_status && state.page_status!=='ready';
    const failures={script_probe_failed:'Website access is granted, but the page-script startup probe did not reply. This is an integration failure, not an unsupported-editor verdict.',
      assets_missing:'Page support files did not all load. Reload this existing extension and page; keep pairing and settings.',
      startup_failed:'Page scripts failed during startup. Open Page integration diagnostics for the failed stage.',
      startup_incomplete:'Page support has not finished starting. No editor capability is confirmed; collect diagnostics again after the page settles.',
      capability_failed:'Page scripts loaded, but the editor capability request failed or timed out. No editor limitation is inferred.',
      registration_failed:'Site script registration failed. Collect diagnostics; no page protection is claimed.',
      injection_failed:'The permitted page could not load its support scripts. Collect diagnostics; no editor limitation is inferred.',
      page_unavailable:'This page integration is no longer active. Refresh the page before checking its editor.',
      access_check_failed:'Chrome site-access verification failed. No editor capability is confirmed.'};
    $('site-status').textContent=failed?(failures[state.page_status] || 'Page integration could not be verified. Collect safe diagnostics.'):
      state.access==='restricted'?'This page cannot be checked. Open an HTTP/HTTPS website.':
      state.access==='missing'?'Site access missing. Allow this site to show the editor badge.':
      state.manual?(state.automatic?state.diagnostics?.site_kind==='chatgpt'?'Automatic review available for this recognised ChatGPT text composer; other Send routes are outside coverage.':'Access granted. Selected standard-form submission review is available.':'Manual checking available; automatic send protection unavailable.'):
        state.diagnostics?.editor==='frame_unsupported'?'The focused surface is inside a frame. This build checks top-page editors only.':
        state.diagnostics?.editor==='shadow_editor_unsupported'?'The focused surface is inside a shadow root. This surface is outside current coverage.':
        state.diagnostics?.editor==='editor_unsupported'?'The selected editor cannot be read safely. Automatic send protection is unavailable.':
        'Page scripts responded. No active supported editor was discovered; focus the composer and collect diagnostics.';
    if(!failed && state.manual && !state.automatic && state.diagnostics?.recognition)$('site-status').textContent+=' '+
      (state.diagnostics.protection==='off'?'Protection is turned off.':state.diagnostics.protection==='muted'?'Protection is temporarily muted for this site.':recognitionMessage(state.diagnostics.recognition));
    if(!failed && state.manual && state.diagnostics?.badge_visibility==='no_space')$('site-status').textContent+=' The badge has no free placement beside this editor; it was hidden to avoid covering controls.';
    if(!failed && state.manual && state.diagnostics?.badge_visibility==='offscreen')$('site-status').textContent+=' The selected editor is outside the viewport; scroll it into view.';
    if(!failed && state.manual && state.diagnostics?.badge_visibility==='host_hidden')$('site-status').textContent+=' The page is hiding the badge host. No badge visibility is confirmed.';
    $('manual-capability').textContent=failed?'Not verified · page integration failed':state.manual?'Available for the selected editor':'No supported editor confirmed';
    $('automatic-capability').textContent=failed?'Not verified · page integration failed':state.automatic?state.diagnostics?.site_kind==='chatgpt'?'Recognised ChatGPT Send button and Enter':'Selected standard submission only':'Unavailable for the current editor';
    $('allow-site').hidden=state.access!=='missing';$('activate-site').hidden=state.access!=='granted';
    $('remove-site').hidden=state.access!=='granted';
    diagnosticReport(state.diagnostics,failed?state.page_status:null,inspection);
  } catch(error) {
    const trace=error instanceof SiteFailure?error.trace:{accepted:false,boundary:'popup_render',reason:'client_render_failed',summary:inspection?.summary};
    trace.request_type=activate?'activateSite':'siteStatus';
    diagnosticReport(trace.diagnostics || inspection?.diagnostics,trace.reason,trace);
    const workerError=trace.summary?.error_code;
    const dispatchReason=trace.summary?.rejection_reason;
    siteOrigin=null;$('site-status').textContent='Website capability failed at '+trace.boundary+' ['+safeReason(trace.reason)+(workerError?' / '+workerError:'')+(dispatchReason?' / '+dispatchReason:'')+']. Open Page integration diagnostics. No editor limitation or site protection is inferred.';
    $('allow-site').hidden=true;$('activate-site').hidden=true;$('remove-site').hidden=true;
    $('manual-capability').textContent='Not verified';$('automatic-capability').textContent='Not verified';
  } finally {clearTimeout(timer);siteChecking=false;}
}
$('collect-page-diagnostics').addEventListener('click',async event=>{
  if(!event.isTrusted || siteChecking)return;
  $('page-diagnostic-status').textContent='Checking page integration…';
  await refreshSite();
});
$('copy-page-diagnostics').addEventListener('click',async event=>{
  if(!event.isTrusted)return;
  try{await navigator.clipboard.writeText($('page-diagnostic-data').value);$('page-diagnostic-status').textContent='Safe diagnostics copied. No draft or credential included.';}
  catch{$('page-diagnostic-data').focus();$('page-diagnostic-data').select();$('page-diagnostic-status').textContent='Select this safe report and press Ctrl+C to copy.';}
});
for(const [id,all,remove] of [['allow-site',false,false],['allow-all-sites',true,false],['remove-site',false,true],['remove-all-sites',true,true]]) {
  $(id).addEventListener('click',async event=>{
    if(!event.isTrusted || busy || !all && !siteOrigin)return;
    const origins=all?['http://*/*','https://*/*']:[siteOrigin+'/*'];
    try {
      // Invoke directly within the trusted gesture; the worker never requests
      // permissions on behalf of a webpage or a background message.
      const accepted=await chrome.permissions[remove?'remove':'request']({origins});
      if(!accepted){$('site-status').textContent=remove?'This built-in or broader grant cannot be removed here. Use Chrome extension Site access controls.':'Site access was not granted. No protection is claimed.';return;}
      await refreshSite(!remove);
    } catch {$('site-status').textContent='Chrome could not change site access. Use this extension’s Details → Site access in chrome://extensions.';}
  });
}
$('activate-site').addEventListener('click',event=>{if(event.isTrusted&&!busy)refreshSite(true);});
for (const [id, enabled] of [['enable', true], ['disable', false]]) {
  $(id).addEventListener('click', async event => {
    if (!event.isTrusted || busy) return;
    busy = true; controls(true);
    try {
      await request({type:'setEnabled', enabled});
    } catch (error) {
      report(error, true); busy = false; $('refresh-status').disabled = false; return;
    }
    busy = false;
    await refresh(); // Read back actual saved state; never infer success locally.
  });
}
$('refresh-status').addEventListener('click', refresh);
$('reload-extension').addEventListener('click', event => {
  if (!event.isTrusted || busy) return;
  controls(true);
  $('reload-status').textContent = 'Reloading this extension. Reopen the toolbar popup afterwards.';
  // Let the trusted activation finish before Chrome closes extension pages.
  setTimeout(() => {
    try { chrome.runtime.reload(); }
    catch {
      controls(false);
      $('reload-status').textContent = 'Chrome could not reload automatically. Open chrome://extensions and Reload the Privacy Guardian card with ID '+chrome.runtime.id+'. Keep its existing data.';
    }
  }, 50);
});
controls(true);
await refresh();
