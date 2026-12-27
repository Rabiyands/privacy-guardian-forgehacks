import {detect, mergeFindings, scoreFindings} from './shared/structured_engine.mjs';
import './shared/review_actions.js';
import './adapters.js';
import {createPolicy} from './shared/policy.mjs';
import {allowedPage, httpOrigin, syncAccess, siteStatus, activateSite, activateGrantedTabs} from './site_access.mjs';
import {SITE_BUILD,DISCOVERY_REVISION} from './site_protocol.mjs';
import {safeConnectionReason} from './helper_status.mjs';
import {samples} from './activity-data.mjs';

const FIXTURE = 'http://127.0.0.1:8765';
const review = globalThis.PrivacyGuardianReview;
const PAGES = globalThis.PrivacyGuardianAdapters.urls();
const WEB_PAGES=['http://*/*','https://*/*'];
// Content scripts receive only the color choice, never extension storage access.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.appearance) return;
  const dark = changes.appearance.newValue === 'dark';
  chrome.tabs.query({url:WEB_PAGES}).then(tabs => Promise.all(tabs.map(tab =>
    chrome.tabs.sendMessage(tab.id,{type:'appearance', dark},{frameId:0}).catch(() => {})
  ))).catch(() => {});
});
syncAccess().catch(()=>{});
chrome.permissions.onAdded.addListener(value=>{activateGrantedTabs(value.origins || []).catch(()=>{});});
chrome.permissions.onRemoved.addListener(()=>{
  syncAccess().catch(()=>{});
  chrome.tabs.query({}).then(tabs=>Promise.all(tabs.map(tab=>chrome.tabs.sendMessage(tab.id,{type:'siteAccessChanged'}).catch(()=>{})))).catch(()=>{});
});
const HELPER = 'http://127.0.0.1:8000';
const TIMEOUT_MS = 2500;
// Settle startup failures without unhandled rejections; requests receive fixed,
// content-free diagnostics. Module import failure is detected by the popup.
const ready = Promise.resolve().then(() => Promise.all([
  chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}),
  chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})
])).then(() => true, () => false);
const configReady = Promise.all(['structured_rules', 'risk_config', 'explanations', 'ner_config', 'policy'].map(async name => {
  const response = await fetch(chrome.runtime.getURL(`shared/${name}.json`));
  if (!response.ok) throw new Error('configuration_unavailable');
  return response.json();
})).then(([rules, risk, explanations, ner, policy]) => ({rules, risk, explanations, ner, policy:createPolicy(policy)})).catch(() => null);
const busy = new Set();
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).sort().join('|') === [...keys].sort().join('|');
const validBadgePosition = value => exact(value, ['x','y']) &&
  [value.x, value.y].every(axis => Number.isInteger(axis) && axis >= 0 && axis <= 10000);
let logoBytes;
let badgeWrites = Promise.resolve();
function badgeLogo() {
  logoBytes ??= fetch(chrome.runtime.getURL('icons/brand-64.png')).then(async response => {
    if (!response.ok) return null;
    return btoa(String.fromCharCode(...new Uint8Array(await response.arrayBuffer())));
  }).catch(() => null);
  return logoBytes;
}
function checkPairing(p) {
  if (!exact(p, ['schema_version', 'extension_id', 'token', 'helper_origin', 'fixture_origin']) ||
      p.schema_version !== 1 || p.extension_id !== chrome.runtime.id ||
      typeof p.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(p.token) ||
      p.helper_origin !== HELPER || p.fixture_origin !== FIXTURE) throw new Error('invalid_pairing');
  return p;
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
async function boundedJson(response, signal, limit = 2 * 1024 * 1024) {
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      signal.throwIfAborted();
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new Error('invalid_response');
      chunks.push(value);
    }
    const buffer = new Uint8Array(size);
    let offset = 0;
    for (const part of chunks) { buffer.set(part, offset); offset += part.length; }
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(buffer));
  } finally { await reader.cancel().catch(() => {}); }
}
let memoryPolicy = null, syncInFlight = null, cacheConfirmed = false;
let localMuteResumes = null;
async function loadLocalResumes() {
  if (localMuteResumes === null) localMuteResumes = (await chrome.storage.session.get('mute_resumes')).mute_resumes || {};
}
function effectiveMute(snapshot,domain,config) {
  const until = config.policy.mutedUntil(snapshot,domain);
  return until && localMuteResumes?.[snapshot.database_id+'|'+domain] === until ? null : until;
}
const setupURLs = ['onboarding.html','preferences.html','popup.html','help.html'].map(p => chrome.runtime.getURL(p));
const composerURL = chrome.runtime.getURL('composer.html');
// Content-free session observation only. A worker restart truthfully clears it.
let lastObservation = null, interfaceCheckBusy = false;
async function interfaceStatus(state, config) {
  const value = await currentPolicy(state);
  let connected = false, nerStatus = 'unavailable', nerReason = 'helper_unavailable';
  let connectionReason=safeConnectionReason(value.reason || 'helper_unavailable');
  if (!value.skip_helper) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 1000);
    try {
      const response = await fetch(HELPER+'/health',{cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
      const health = await boundedJson(response,controller.signal,8192);
      // Configuration read above authenticates the pairing. Health alone cannot.
      connected = response.ok && health.status === 'ok' && health.service === 'privacy-guardian-helper' && health.structured_scan_available === true;
      connectionReason=connected?'ready':'helper_not_ready';
      if (connected && ['available','unavailable','disabled'].includes(health.ner?.status) && /^[a-z_]{1,64}$/.test(health.ner.reason)) {
        nerStatus=health.ner.status;nerReason=health.ner.reason;
      }
    } catch(error) { connectionReason=controller.signal.aborted?'helper_timeout':error instanceof TypeError?'helper_unavailable':'invalid_response'; }
    finally { clearTimeout(timer); }
  }
  const stamp = config.policy.stamp(value.snapshot);
  return {ok:true,interface_version:1,enabled:state.enabled===true,paired:!!state.pairing,connection:connected?'connected':'unavailable',
    connection_reason:connectionReason,ner_status:nerStatus,ner_reason:nerReason,muted_until:effectiveMute(value.snapshot,'127.0.0.1',config),
    observed_mode:lastObservation?.stamp===stamp?lastObservation.mode:null};
}
async function api(path, body, pairing, configurationStamp = null, timeoutMs = TIMEOUT_MS) {
  if (!pairing) throw new Error('not_paired');
  checkPairing(pairing);
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {'Content-Type':'application/json',Authorization:'Bearer '+pairing.token,'X-Privacy-Guardian-Extension':chrome.runtime.id};
    if (configurationStamp) headers['X-Privacy-Guardian-Configuration'] = configurationStamp;
    const raw = JSON.stringify(body);
    if (new TextEncoder().encode(raw).length > (path==='/inspect'?5600000:65536)) throw new Error('request_too_large');
    const response = await fetch(HELPER+path,{method:'POST',headers,body:raw,cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
    const value = await boundedJson(response,controller.signal,128*1024);
    if (!response.ok) {
      if(response.status===401)throw new Error('helper_unauthorised');
      if(response.status===403)throw new Error('helper_forbidden_context');
      const codes = ['not_paired','configuration_changed','configuration_unavailable','unsupported_regex','threshold_1_to_100','invalid_categories',
        'invalid_boolean','invalid_settings','invalid_rule','label_1_to_64','pattern_2_to_128','invalid_rule_type','rule_limit_32','rule_not_found',
        'hostname_only','mute_1_to_86400_seconds','mute_limit','invalid_event'];
      const failure = new Error(codes.includes(value.error) ? value.error : 'configuration_request_rejected');
      failure.knownRejection = true;
      throw failure;
    }
    return value;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('helper_timeout');
    if (error instanceof TypeError) throw new Error('helper_unavailable');
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(error.message)) throw new Error('invalid_configuration');
    throw error;
  } finally { clearTimeout(timer); }
}
async function broadcastConfiguration(snapshot, source = 'sqlite') {
  const config = await configReady;
  const tabs = await chrome.tabs.query({url:WEB_PAGES});
  await Promise.all(tabs.map(tab => chrome.tabs.sendMessage(tab.id,{type:'configuration',configuration_stamp:config.policy.stamp(snapshot),
    muted_until:effectiveMute(snapshot,new URL(tab.url).hostname,config),configuration_source:source}).catch(() => {})));
}
async function acceptPolicy(value) {
  const config = await configReady, snapshot = config.policy.snapshot(value), previous = memoryPolicy;
  if (previous?.database_id === snapshot.database_id && previous.revision > snapshot.revision) throw new Error('configuration_changed');
  if (previous && config.policy.stamp(previous) === config.policy.stamp(snapshot) && cacheConfirmed)
    return {snapshot:memoryPolicy,source:'sqlite',cache_saved:true,reason:null};
  memoryPolicy = snapshot;
  let cacheSaved = true;
  try { await chrome.storage.local.set({configuration_cache:snapshot}); }
  catch {
    cacheSaved = false;
    // Never intentionally leave an obsolete cache after a known successful save.
    await chrome.storage.local.remove('configuration_cache').catch(() => {});
  }
  cacheConfirmed = cacheSaved;
  if (!previous || config.policy.stamp(previous) !== config.policy.stamp(snapshot)) await broadcastConfiguration(snapshot,cacheSaved?'sqlite':'memory_only');
  return {snapshot,source:cacheSaved?'sqlite':'memory_only',cache_saved:cacheSaved,reason:null};
}
async function currentPolicy(state, fresh = true) {
  const config = await configReady;
  if (!memoryPolicy && state.configuration_cache) {
    try { memoryPolicy = config.policy.snapshot(state.configuration_cache); cacheConfirmed = true; } catch { /* Invalid cache is never executed. */ }
  }
  if (!fresh) return {snapshot:memoryPolicy || config.policy.defaults(),source:memoryPolicy?'cached':'bundled',reason:null};
  if (!syncInFlight) syncInFlight = (async () => {
    try {
      // Leave room inside the unchanged five-second content coordination budget
      // for helper scanning/fallback after a slow configuration read.
      const value = await api('/configuration',{operation:'read'},state.pairing,null,1000);
      if (!exact(value,['configuration'])) throw new Error('invalid_configuration');
      return await acceptPolicy(value.configuration);
    } catch (error) {
      return {snapshot:memoryPolicy || config.policy.defaults(),source:memoryPolicy?'cached':'bundled',reason:error.message,skip_helper:true};
    }
  })().finally(() => { syncInFlight = null; });
  return syncInFlight;
}
function publicPolicyStatus(value, enabled, config, domain='127.0.0.1') {
  return {enabled,configuration_stamp:config.policy.stamp(value.snapshot),configuration_source:value.source,
    muted_until:effectiveMute(value.snapshot,domain,config)};
}
function validateNer(value, detectorStatus, config) {
  if (!exact(value, ['status', 'reason', 'model', 'model_version', 'spacy_version', 'confidence_policy']) ||
      !exact(detectorStatus, ['regex', 'rules', 'ner']) || detectorStatus.regex !== 'available' || detectorStatus.rules !== 'available' ||
      !['available', 'disabled', 'unavailable'].includes(value.status) || value.status !== detectorStatus.ner ||
      value.model !== config.ner.model || value.confidence_policy !== config.ner.confidence_policy ||
      ![null, config.ner.model_version].includes(value.model_version) || ![null, config.ner.spacy_version].includes(value.spacy_version))
    throw new Error('invalid_response');
  const unavailable = ['dependency_missing', 'model_missing', 'model_load_failed', 'worker_start_failed', 'model_startup_timeout',
    'not_started', 'worker_stopped', 'busy', 'inference_timeout', 'inference_failed', 'inference_cancelled', 'worker_failed', 'stopped'];
  if (value.status === 'available' && (value.reason !== 'completed' || value.model_version !== config.ner.model_version || value.spacy_version !== config.ner.spacy_version) ||
      value.status === 'disabled' && value.reason !== 'disabled' ||
      value.status === 'unavailable' && !unavailable.includes(value.reason)) throw new Error('invalid_response');
}
async function localScan(message, pairing, config, policyState) {
  const started = performance.now(), policy = policyState.snapshot;
  let helper = 'unknown', helperStructured = 'unavailable', reason = 'not_paired', candidates;
  let ner = {status: 'unavailable', reason: 'helper_unavailable'};
  if (policyState.skip_helper) {
    reason = policyState.reason === 'not_paired' ? 'helper_not_ready' : ['helper_timeout','helper_unauthorised','helper_forbidden_context','configuration_unavailable'].includes(policyState.reason)?policyState.reason:'helper_unavailable';
    helper = policyState.reason === 'not_paired' || policyState.reason === 'configuration_unavailable' ? 'available' : 'unavailable';
  } else if (pairing) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      checkPairing(pairing);
      const health = await fetch(HELPER + '/health', {cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal});
      const state = await boundedJson(health, controller.signal, 2048);
      if (!health.ok || state.service !== 'privacy-guardian-helper' || state.status !== 'ok') throw new Error('invalid_response');
      helper = 'available';
      if (state.scan_available !== true || state.structured_scan_available !== true || typeof state.ner_available !== 'boolean') throw new Error('helper_not_ready');
      const body = JSON.stringify({schema_version: 1, request_id: message.request_id, text: message.text,
        page_origin: message.page_origin, form_action_origin: message.form_action_origin});
      if (new TextEncoder().encode(body).length > 65536) throw new Error('request_too_large');
      const response = await fetch(HELPER + '/scan', {method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + pairing.token,
          'X-Privacy-Guardian-Extension': chrome.runtime.id,'X-Privacy-Guardian-Configuration':config.policy.stamp(policy)},
        body, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal});
      if (!response.ok) throw new Error('helper_rejected_request');
      const value = await boundedJson(response, controller.signal);
      if (!exact(value, ['schema_version', 'request_id', 'offset_unit', 'findings', 'detector_status', 'processing_ms', 'ner', 'configuration_stamp']) ||
          value.schema_version !== 1 || value.request_id !== message.request_id || value.offset_unit !== 'unicode_code_point' ||
          value.configuration_stamp !== config.policy.stamp(policy) ||
          !Number.isInteger(value.processing_ms) || value.processing_ms < 0 || !Array.isArray(value.findings) || value.findings.length > Array.from(message.text).length)
        throw new Error('invalid_response');
      validateNer(value.ner, value.detector_status, config);
      // Distinct rules can share one span; a rule count is not an evidence cap.
      // Each configured Regex produces at most one nonempty match per text
      // code point; custom and NER producers have their own shared output caps.
      // Bound the complete response, retaining every linked evidence record.
      const sourceLimits = {regex:Array.from(message.text).length * (config.rules.rules.length+(config.rules.credential_context?1:0)),
        rule:config.policy.limits.max_candidates, ner:config.ner.max_candidates};
      const maxEvidence = Object.values(sourceLimits).reduce((n, limit) => n + limit, 0);
      candidates = [];
      for (const f of value.findings) {
        if (!Array.isArray(f.evidence) || !f.evidence.length || f.evidence.length > maxEvidence - candidates.length)
          throw new Error('invalid_response');
        candidates.push(...f.evidence);
      }
      const sourceCounts = {regex:0,rule:0,ner:0};
      const contextualCategories = new Set(Object.values(config.ner.labels));
      for (const candidate of candidates) {
        if (!Object.hasOwn(sourceCounts,candidate.source_detector) || ++sourceCounts[candidate.source_detector] > sourceLimits[candidate.source_detector])
          throw new Error('invalid_response');
        if (!policy.settings.enabled_categories.includes(candidate.category)) throw new Error('invalid_response');
        if (candidate.source_detector === 'ner') {
          const label = candidate.rule_id?.replace(/^ner\./, '').toUpperCase();
          const category = config.ner.labels[label];
          if (value.ner.status !== 'available' || !category || candidate.rule_id !== 'ner.' + label.toLowerCase() ||
              candidate.category !== category || candidate.confidence !== config.ner.confidence || candidate.explanation_key !== category + '_context')
            throw new Error('invalid_response');
        } else if (contextualCategories.has(candidate.category)) throw new Error('invalid_response');
      }
      const merged = mergeFindings(message.text, candidates, config);
      if (JSON.stringify(canonical(merged)) !== JSON.stringify(canonical(value.findings))) throw new Error('invalid_response');
      helperStructured = 'available';
      ner = value.ner;
      reason = null;
    } catch (error) {
      const allowed = ['helper_not_ready', 'helper_rejected_request', 'invalid_response', 'request_too_large'];
      reason = controller.signal.aborted ? 'helper_timeout' : allowed.includes(error.message) ? error.message : 'helper_unavailable';
      if (helper !== 'available') helper = 'unavailable';
    } finally { clearTimeout(timer); }
  }
  if (helperStructured !== 'available') {
    candidates = scanStage('fallback_detection',()=>detect(message.text, config,{enabled_categories:policy.settings.enabled_categories})).concat(
      scanStage('fallback_custom_rules',()=>config.policy.customCandidates(message.text,policy.rules,policy.settings.enabled_categories.includes('custom_term'))));
    ner = policy.settings.ner_enabled ? {status:'unavailable',reason:'helper_unavailable'} : {status:'disabled',reason:'disabled'};
  }
  // D02: this worker owns the final merge and score, including the fallback path.
  const findings = scanStage('merge',()=>mergeFindings(message.text, candidates, config));
  const risk = scanStage('scoring',()=>scoreFindings(findings, config, {threshold:policy.settings.warning_threshold,context: {is_https: message.page_origin.startsWith('https:'),
    cross_origin_destination: message.form_action_origin === null ? false : message.form_action_origin !== message.page_origin}}));
  const mode = helperStructured !== 'available' ? 'javascript_fallback' : ner.status === 'available' ? 'hybrid' : 'structured_only';
  return {ok: true, request_id: message.request_id, mode, reason, ner,
    skipped:config.policy.limits.categories.filter(category=>!policy.settings.enabled_categories.includes(category)),
    configuration_stamp:config.policy.stamp(policy),configuration_source:policyState.source,event_epoch:policy.event_epoch,
    event_storage_enabled:policy.settings.event_storage_enabled,processing_ms:Math.min(60000,Math.round(performance.now()-started)),
    availability: {helper, helper_structured: helperStructured, structured: 'available', ner: ner.status}, findings, risk,
    explanations: Object.fromEntries(findings.flatMap(f => f.explanation_keys.map(k => [k, config.explanations[k]])))};
}
function scanStage(stage,operation) {
  try{return operation();}catch(error){
    const failure=new Error('scan_failed');
    failure.scanFailure={stage,reason:['custom_candidate_limit','custom_rule_budget_exceeded','invalid_custom_scan'].includes(error?.message)?error.message:'engine_error'};
    throw failure;
  }
}
// The page can request operations but cannot choose a local identity handle.
let sharingBusy=false;
async function recipientFile(message) {
  const args={status:[],create:[],open:['address','content'],delete:['address'],export:['recipient','fields']};
  const operation=message?.operation;
  if(message?.type!=='recipientFile' || typeof operation!=='string' || !Object.hasOwn(args,operation) ||
      !exact(message,['type','operation',...args[operation]])) throw new Error('invalid_message');
  if(sharingBusy)return {ok:false,error:'busy'};
  sharingBusy=true;
  try {
    const {pairing,recipientHandle}=await chrome.storage.local.get(['pairing','recipientHandle']);
    checkPairing(pairing);
    const {type,...body}=message;
    if(operation!=='export') {
      body.id=recipientHandle??null;
      if(operation==='create' && !body.id) {
        body.id=crypto.randomUUID().replaceAll('-','');
        // Reserve first so even a lost response cannot orphan a new identity.
        await chrome.storage.local.set({recipientHandle:body.id});
      }
    }
    const reply=await api('/sharing',body,pairing);
    if(reply.error)return {ok:false,error:reply.error};
    if(operation==='delete' && reply.deleted) {
      await chrome.storage.local.remove('recipientHandle');
    }
    return {ok:true,reply};
  } catch {return {ok:false,error:'unavailable'};}
  finally {sharingBusy=false;}
}
async function handle(message, sender) {
  if (!await ready) throw new Error('extension_storage_unavailable');
  try { await loadLocalResumes(); }
  catch { throw new Error('extension_storage_unavailable'); }
  if (sender.id !== chrome.runtime.id) throw new Error('invalid_sender');
  if(sender.url===chrome.runtime.getURL('share.html') && sender.origin===new URL(composerURL).origin &&
      sender.frameId===0 && Number.isInteger(sender.tab?.id)) return recipientFile(message);
  const inspector=sender.url===chrome.runtime.getURL('inspect.html');
  if ((inspector || sender.url?.split('#')[0]===chrome.runtime.getURL('rules.html')) &&
      sender.origin===new URL(composerURL).origin && sender.frameId===0 && Number.isInteger(sender.tab?.id)) {
    const state=await chrome.storage.local.get(['enabled','pairing','configuration_cache']);
    if(state.enabled!==true) return {ok:false,error:'disabled'};
    if(inspector && message?.type==='inspectExtract' && exact(message,['type','format','content']) &&
        ['docx','xlsx','pptx','pdf','jpeg','png','csv'].includes(message.format) &&
        typeof message.content==='string' && message.content.length<=5592408) {
      const {format,content}=message;
      try {
        const reply=await api('/inspect',{format,content},state.pairing,null,10500);
        return {ok:true,reply};
      } catch {return {ok:false,error:'helper'};}
    }
    if (message?.type!==(inspector?'inspectScan':'ruleTest') || !exact(message,['type','text'])) throw new Error('invalid_message');
    review.spans(message.text,[]);
    if(!message.text.trim()) throw new Error('invalid_message');
    const policy=await currentPolicy(state);
    const {mode,findings,explanations,skipped,configuration_source}=await localScan({
      request_id:crypto.randomUUID(),text:message.text,page_origin:'https://composer.invalid',form_action_origin:null
    },state.pairing,await configReady,policy);
    return {ok:true,mode,findings,explanations,skipped,configuration_source};
  }
  // A private tool has no page grant, submit permit, event route or access
  // to setup operations. Never accept caller-supplied origins for its checks.
  if (sender.url===composerURL && sender.origin===new URL(composerURL).origin &&
      sender.frameId===0 && Number.isInteger(sender.tab?.id)) {
    if (message?.type==='composerVault') {
      const {operation,id,entries}=message;
      const fields={list:[],save:['id','entries'],open:['id'],forget:['id']};
      if (typeof operation!=='string' || !Object.hasOwn(fields,operation) ||
          !exact(message,['type','operation',...fields[operation]]) ||
          operation!=='list' && (typeof id!=='string' || !/^[a-f0-9]{32}$/.test(id)))
        throw new Error('invalid_message');
      const {pairing}=await chrome.storage.local.get('pairing');
      const reply=await api('/vault',{operation,id,entries},pairing);
      if(operation==='forget' && reply.forgotten)
        chrome.runtime.sendMessage({type:'recoveryForgotten'}).catch(()=>{});
      return {ok:true,reply};
    }
    const check = message?.type==='composerScan' && exact(message,['type','text']);
    const validate = message?.type==='composerValidate' && exact(message,['type','stamp']);
    if (!check && !validate) throw new Error('invalid_message');
    if (check) review.spans(message.text,[]);
    const state=await chrome.storage.local.get(['enabled','pairing','configuration_cache']);
    if (state.enabled!==true) return {ok:false,error:'disabled'};
    const config=await configReady;
    const policy=await currentPolicy(state);
    if (validate) return {ok:config.policy.stamp(policy.snapshot)===message.stamp};
    // Non-routable origin metadata only. Fetch still targets the local helper.
    const result=await localScan({request_id:crypto.randomUUID(),text:message.text,
      page_origin:'https://composer.invalid',form_action_origin:null},state.pairing,config,policy);
    const {mode,findings,explanations,configuration_stamp,configuration_source,skipped}=result;
    return {ok:true,mode,findings,explanations,configuration_stamp,configuration_source,skipped};
  }
  if (sender.url===chrome.runtime.getURL('reports.html') &&
      sender.origin===new URL(composerURL).origin && sender.frameId===0 && Number.isInteger(sender.tab?.id)) {
    if(message?.type!=='comparison' || !exact(message,['type','days','today','action','risk','category']) ||
       ![7,14,30].includes(message.days) || typeof message.today!=='boolean' ||
       !['all','cancel','continue'].includes(message.action) ||
       !['all','low','moderate','high','critical'].includes(message.risk) ||
       !['all',...Object.keys(samples)].includes(message.category)) throw new Error('invalid_message');
    const {pairing}=await chrome.storage.local.get('pairing');
    const {type,...filters}=message;
    const {comparison}=await api('/configuration',{operation:'comparison',...filters},pairing);
    return {ok:true,comparison};
  }
  if (sender.url?.split('#')[0]===chrome.runtime.getURL('activity.html') &&
      sender.origin===new URL(composerURL).origin && sender.frameId===0 && Number.isInteger(sender.tab?.id)) {
    const state=await chrome.storage.local.get(['enabled','pairing','configuration_cache']);
    if(message?.type==='activityRead' && exact(message,['type','days']) && [0,1,7,30].includes(message.days)) {
      const {activity}=await api('/configuration',{operation:'activity',days:message.days},state.pairing);
      return {ok:true,activity};
    }
    if(message?.type==='activitySample' && exact(message,['type','category']) &&
       typeof message.category==='string' && Object.hasOwn(samples,message.category)) {
      if(state.enabled!==true) return {ok:false,error:'disabled'};
      const policy=await currentPolicy(state);
      if(!policy.snapshot.settings.enabled_categories.includes(message.category))
        return {ok:false,error:'category_disabled'};
      const result=await localScan({request_id:crypto.randomUUID(),text:samples[message.category],
        page_origin:'https://composer.invalid',form_action_origin:null},state.pairing,await configReady,policy);
      return {ok:true,mode:result.mode,count:result.findings.filter(f=>f.category===message.category).length};
    }
    throw new Error('invalid_message');
  }
  const trusted = setupURLs.includes(sender.url) && !sender.tab;
  // A standalone onboarding tab also has sender.tab; its URL is still extension-owned.
  const setup = trusted || setupURLs.includes(sender.url) ||
    sender.url?.split('#')[0]===chrome.runtime.getURL('preferences.html');
  const page = await allowedPage(sender);
  if (!setup && !page) throw new Error('forbidden_extension_context');
  if (page && exact(message,['type']) && message.type==='openReviewSettings') {
    await chrome.tabs.create({url:chrome.runtime.getURL('preferences.html')});
    return {ok:true};
  }
  if (page && exact(message, ['type']) && message.type === 'badgeAppearance') {
    const [{badge_position,appearance}, logo] = await Promise.all([chrome.storage.local.get(['badge_position','appearance']), badgeLogo()]);
    return {position:validBadgePosition(badge_position) ? badge_position : null, logo, dark:appearance==='dark'};
  }
  if (page && exact(message, ['type','position']) && message.type === 'saveBadgePosition') {
    const {position} = message;
    if (position !== null && !validBadgePosition(position)) throw new Error('invalid_message');
    const write = badgeWrites.then(async () => {
      if (position === null) await chrome.storage.local.remove('badge_position');
      else await chrome.storage.local.set({badge_position:position});
      const tabs = await chrome.tabs.query({url:WEB_PAGES});
      await Promise.all(tabs.filter(tab => tab.id !== sender.tab.id).map(tab =>
        chrome.tabs.sendMessage(tab.id,{type:'badgePosition',position},{frameId:0}).catch(() => {})));
      return {ok:true};
    });
    badgeWrites = write.catch(() => {});
    return write;
  }
  let state;
  try { state = await chrome.storage.local.get(['enabled', 'pairing','configuration_cache']); }
  catch { throw new Error('extension_storage_unavailable'); }
  const config = await configReady;
  if (!config) throw new Error('extension_assets_unavailable');
  if (setup) {
    if(exact(message,['type']) && message.type==='siteStatus'){
      const [site,value]=await Promise.all([siteStatus(),currentPolicy(state)]);
      return {...site,worker_build:SITE_BUILD,worker_protocol_revision:DISCOVERY_REVISION,muted_until:site.origin?effectiveMute(value.snapshot,new URL(site.origin).hostname,config):null};
    }
    if(exact(message,['type']) && message.type==='activateSite')return {...await activateSite(),worker_build:SITE_BUILD,worker_protocol_revision:DISCOVERY_REVISION};
    if (exact(message, ['type']) && message.type === 'setupStatus') return {enabled: state.enabled === true, paired: !!state.pairing};
    if (exact(message, ['type']) && message.type === 'interfaceStatus') return interfaceStatus(state,config);
    if (exact(message, ['type']) && message.type === 'protectionCheck') {
      if (state.enabled !== true) return {ok:false,error:'protection_disabled'};
      if (interfaceCheckBusy) return {ok:false,error:'check_busy'};
      interfaceCheckBusy = true;
      try {
        const policy = await currentPolicy(state), stamp = config.policy.stamp(policy.snapshot);
        // Fixed exposed fictional setup text. No page content and no submission.
        const result = await localScan({request_id:crypto.randomUUID(),text:'Fictional contact: alex@example.com and 012-3456789.',
          page_origin:FIXTURE,form_action_origin:FIXTURE},state.pairing,config,policy);
        const latest=await chrome.storage.local.get(['enabled','pairing','configuration_cache']);
        const current=await currentPolicy(latest);
        if(latest.enabled!==true || latest.pairing?.token!==state.pairing?.token || config.policy.stamp(current.snapshot)!==stamp)
          throw new Error('check_changed');
        lastObservation={mode:result.mode,stamp};
        return {ok:true,mode:result.mode};
      } catch { lastObservation=null;return {ok:false,error:'check_failed'}; }
      finally { interfaceCheckBusy=false; }
    }
    if (exact(message, ['type', 'pairing']) && message.type === 'pair') {
      await chrome.storage.local.set({pairing: checkPairing(message.pairing)});
      memoryPolicy = null;
      cacheConfirmed = false;
      lastObservation = null;
      return {ok: true};
    }
    if (exact(message, ['type', 'enabled']) && message.type === 'setEnabled' && typeof message.enabled === 'boolean') {
      try { await chrome.storage.local.set({enabled: message.enabled}); }
      catch { throw new Error('extension_storage_unavailable'); }
      lastObservation = null;
      const tabs = await chrome.tabs.query({url: WEB_PAGES});
      await Promise.all(tabs.map(tab => chrome.tabs.sendMessage(tab.id, {type: 'protection', enabled: message.enabled}).catch(() => {})));
      return {ok: true, interface_version:1};
    }
    if (exact(message,['type']) && message.type === 'configurationRead') {
      const value = await currentPolicy(state);
      return {ok:!value.skip_helper,configuration:value.snapshot,configuration_source:value.source,error:value.skip_helper?'configuration_unavailable':null};
    }
    if (exact(message,['type','operation','expected_stamp','data']) && message.type === 'configurationWrite') {
      let committed = false;
      try {
        const result = await api('/configuration',{operation:message.operation,expected_stamp:message.expected_stamp,data:message.data},state.pairing);
        committed = true;
        const accepted = await acceptPolicy(result.configuration);
        return {ok:true,persisted:true,cache_saved:accepted.cache_saved,configuration:accepted.snapshot};
      } catch (error) {
        if (message.operation === 'unmute' && exact(message.data,['domain']) && memoryPolicy &&
            ['helper_unavailable','helper_timeout','configuration_unavailable'].includes(error.message)) {
          const domain = config.policy.hostname(message.data.domain), until = config.policy.mutedUntil(memoryPolicy,domain);
          if (until) {
            const resumes = {};
            for (const m of memoryPolicy.mutes) {
              const key = memoryPolicy.database_id+'|'+m.domain;
              if (localMuteResumes[key] === m.muted_until && Date.parse(m.muted_until)>Date.now()) resumes[key] = m.muted_until;
            }
            resumes[memoryPolicy.database_id+'|'+domain] = until;
            await chrome.storage.session.set({mute_resumes:resumes});
            localMuteResumes = resumes;
            await broadcastConfiguration(memoryPolicy,'cached');
            return {ok:false,persisted:error.knownRejection?false:null,local_resume:true,error:error.message};
          }
        }
        return {ok:false,persisted:committed?true:error.knownRejection?false:null,error:error.message};
      }
    }
    if (exact(message,['type']) && message.type === 'summaryRead') {
      try { return {ok:true,...await api('/configuration',{operation:'summary'},state.pairing)}; }
      catch { return {ok:false,error:'summary_unavailable'}; }
    }
  }
  if(setup && ['siteStatus','activateSite'].includes(message?.type)) {
    const error=new Error('invalid_message');
    error.siteReason=exact(message,['type'])?'site_route_not_handled':'site_request_fields_invalid';
    throw error;
  }
  if (page && exact(message, ['type']) && message.type === 'status') return publicPolicyStatus(await currentPolicy(state,state.enabled===true),state.enabled===true,config,new URL(sender.url).hostname);
  if (page && exact(message,['type','configuration_stamp']) && message.type === 'authorise') {
    const value = await currentPolicy(state);
    return {ok:state.enabled===true && !effectiveMute(value.snapshot,new URL(sender.url).hostname,config) && config.policy.stamp(value.snapshot)===message.configuration_stamp,
      ...publicPolicyStatus(value,state.enabled===true,config,new URL(sender.url).hostname)};
  }
  if (page && exact(message,['type','event']) && message.type === 'decisionEvent') {
    if (!exact(message.event,['event_id','event_epoch','risk_level','category_counts','action_taken','processing_ms'])) return {ok:false,error:'invalid_event'};
    try {
      const result = await api('/events',{...message.event,domain:new URL(sender.url).hostname},state.pairing);
      return {ok:true,...result};
    } catch { return {ok:false,error:'optional_event_not_saved'}; }
  }
  if (!page || state.enabled !== true || !['scan','draftScan'].includes(message.type) ||
      !exact(message, ['type', 'request_id', 'text', 'page_origin', 'form_action_origin']) ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(message.request_id) || typeof message.request_id !== 'string' ||
      message.page_origin !== (page ? new URL(sender.url).origin : null) ||
      !(message.form_action_origin === null || httpOrigin(message.form_action_origin)) || typeof message.text !== 'string')
    throw new Error('invalid_message');
  // The unchanged core validates Unicode scalar values and its 10,000-code-point bound.
  if (Array.from(message.text).length > 10000 || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(message.text)) throw new Error('invalid_message');
  if (busy.has(sender.tab.id)) throw new Error('scan_busy');
  busy.add(sender.tab.id);
  try {
    const policy = await currentPolicy(state);
    if (effectiveMute(policy.snapshot,new URL(sender.url).hostname,config)) return {ok:false,error:'protection_muted'};
    try {
      const result=await localScan(message, state.pairing, config, policy);
      lastObservation={mode:result.mode,stamp:config.policy.stamp(policy.snapshot)};
      return result;
    }
    catch(error) {
      // Valid supported request, but no completed result from either engine.
      // No partial findings, score or optional event metadata is invented.
      lastObservation={mode:'failed',stamp:config.policy.stamp(policy.snapshot)};
      const f=error?.scanFailure;
      const failure=f && ['fallback_detection','fallback_custom_rules','merge','scoring'].includes(f.stage) &&
        ['custom_candidate_limit','custom_rule_budget_exceeded','invalid_custom_scan','engine_error'].includes(f.reason)?{stage:f.stage,reason:f.reason}:{stage:'scan',reason:'engine_error'};
      return {ok:false,error:'scan_failed',request_id:message.request_id,
        configuration_stamp:config.policy.stamp(policy.snapshot),configuration_source:policy.source,
        scan_failure:failure};
    }
  }
  finally { busy.delete(sender.tab.id); }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  handle(message, sender).then(respond, error => {
    const permitted = ['invalid_sender','forbidden_extension_context','invalid_message','invalid_pairing','scan_busy',
      'extension_storage_unavailable','extension_assets_unavailable'];
    // Never forward an exception message, URL, body or credential to the UI.
    const reply={ok:false,error:permitted.includes(error?.message)?error.message:'extension_operation_failed'};
    if(['siteStatus','activateSite'].includes(message?.type) && ['site_route_not_handled','site_request_fields_invalid'].includes(error?.siteReason))
      reply.site_rejection={boundary:'worker_dispatch',reason:error.siteReason,router_version:1};
    respond(reply);
  });
  return true;
});
