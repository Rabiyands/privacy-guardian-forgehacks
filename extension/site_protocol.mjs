// Content-free validation at the two site-status reply boundaries.
export const PAGE_VERSION=2, DIAGNOSTIC_SCHEMA=1, SITE_BUILD='chatgpt-send-1';
export const DISCOVERY_REVISION='discovery-2';
const object=v=>!!v && typeof v==='object' && !Array.isArray(v);
const workerErrors=new Set(['invalid_sender','forbidden_extension_context','invalid_message','invalid_pairing','scan_busy',
  'extension_storage_unavailable','extension_assets_unavailable','extension_operation_failed','site_registration_failed','scan_or_message_unavailable']);
export const stages={worker:['ready','unavailable'],site_kind:['restricted','chatgpt','gmail','other_web'],
  access:['unknown','granted','missing','unavailable'],registration:['unknown','matched','not_matched','unavailable'],
  registration_sync:['unknown','ready','failed'],script_startup:['not_probed','bootstrap_loaded','starting','ready','failed','route_excluded','timed_out','unreachable','invalid_response','missing_reply','rejected'],
  capability:['not_probed','responded','timed_out','unreachable','invalid_response','missing_reply','rejected'],
  editor:['unknown','no_active_editor','manual_available','automatic_available','editor_unsupported','page_unavailable','frame_unsupported','shadow_editor_unsupported'],
  badge_mount:['unknown','mounted','not_mounted'],badge_visibility:['unknown','no_editor','pending','visible','positioned','offscreen','no_space','review_open','host_hidden','access_removed']};
const assetNames=['review','editor_text','web_adapters','adapters','theme','badge'];
const recognitionChecks=['origin_supported','form_connected','form_not_inert','single_editor','editor_associated','editor_identity','rich_structure','single_send','send_associated','send_type','attachments_absent','field_enabled','send_enabled','send_not_busy','not_composing','controls_bounded','no_password','capture_supported'];
const recognitionReasons={ready:'The recognised editor and Send route passed the current checks.',unsupported_composer:'The editor is not inside a connected supported ChatGPT form.',
  ambiguous_composer:'There is no single associated visible editor in the form.',unsupported_editor:'The editor does not match a supported ChatGPT structure.',
  unsupported_rich_structure:'The draft contains rich content outside the supported text-only structure.',unsupported_send:'No unique recognised Send button belongs to this composer.',
  attachments_unsupported:'An attachment or attachment marker is present; only text-only drafts are supported.',send_not_ready:'The editor or Send control is disabled, busy, inert or composing text.',
  unsupported_controls:'The composer contains unsupported additional controls.',capture_unavailable:'A fresh text snapshot could not be captured safely.'};
export function projectRecognition(value) {
  if(!object(value) || value.schema_version!==1)return null;
  return {schema_version:1,adapter_revision:value.adapter_revision==='work-composer-1'?'work-composer-1':null,
    pattern:['work-markdown','rich-prompt','mobile-textarea','prompt-textarea'].includes(value.pattern)?value.pattern:'unknown',
    result:['ready','blocked'].includes(value.result)?value.result:'unknown',reason:Object.hasOwn(recognitionReasons,value.reason)?value.reason:'unclassified',
    checks:Object.fromEntries(recognitionChecks.map(k=>[k,typeof value.checks?.[k]==='boolean'?value.checks[k]:null])),
    counts:Object.fromEntries(['visible_editors','send_identity_candidates','send_label_candidates','matching_sends'].map(k=>[k,Number.isSafeInteger(value.counts?.[k]) && value.counts[k]>=0 && value.counts[k]<=101?value.counts[k]:null]))};
}
export function recognitionMessage(value){return recognitionReasons[projectRecognition(value)?.reason] || 'The composer recognition checks are unavailable; no automatic protection is inferred.';}
const reasons=new Set(['completed','request_timeout','request_unreachable','channel_limit','reply_missing','reply_null','reply_not_object','ok_not_boolean','worker_rejected',
  'access_invalid','origin_invalid','manual_not_boolean','automatic_not_boolean','diagnostics_missing','diagnostics_schema_missing',
  'diagnostics_schema_type_invalid','diagnostics_schema_unsupported','page_status_invalid','mute_invalid','page_rejected',
  'integration_version_missing','integration_version_type_invalid','integration_version_unsupported','worker_build_missing','page_build_missing','startup_invalid','assets_invalid',
  'asset_flag_invalid','discovery_invalid','placement_invalid','badge_flag_invalid','capability_on_failed_page','client_render_failed','dependency_unavailable','content_start_failed','startup_incomplete','page_unavailable','unclassified_failure']);
export function safeReason(value){return reasons.has(value)?value:'unclassified_failure';}
const safeNumber=v=>Number.isSafeInteger(v) && v>=0 && v<=999?v:null;
const type=v=>v===undefined?'missing':v===null?'null':Array.isArray(v)?'array':typeof v==='object'?'object':['boolean','number','string'].includes(typeof v)?typeof v:'other';
const discoveryValues=new Set(['unknown','no_active_editor','manual_available','automatic_available','editor_unsupported','page_unavailable','frame_unsupported','shadow_editor_unsupported']);
export function projectReviewCheck(value) {
  if (!object(value) || !['hybrid','structured_only','javascript_fallback','failed','checking','unchecked'].includes(value.mode)) return null;
  const out={mode:value.mode};
  if (value.capture_revision==='full-text-1') out.capture_revision=value.capture_revision;
  if (value.mode==='failed') {
    if (['transport','worker','response','offset_validation','render','fallback_detection','fallback_custom_rules','merge','scoring','scan'].includes(value.failure_stage))
      out.failure_stage=value.failure_stage;
    if (['request_timeout','request_unreachable','request_rejected','response_unusable','scan_failed','scan_busy','invalid_message','forbidden_extension_context',
      'extension_operation_failed','extension_storage_unavailable','extension_assets_unavailable','protection_muted','custom_candidate_limit',
      'custom_rule_budget_exceeded','invalid_custom_scan','engine_error'].includes(value.failure_reason))
      out.failure_reason=value.failure_reason;
  }
  return out;
}
export function replySummary(value) {
  return {kind:type(value),ok:typeof value?.ok==='boolean'?value.ok:null,
    error_code:typeof value?.error==='string'?(workerErrors.has(value.error)?value.error:'unrecognised_error'):null,
    diagnostic_schema_type:type(value?.diagnostics?.schema_version),diagnostic_schema:safeNumber(value?.diagnostics?.schema_version),
    integration_version_type:type(value?.integration_version),integration_version:safeNumber(value?.integration_version),
    rejection_boundary:value?.site_rejection?.boundary==='worker_dispatch'?'worker_dispatch':null,
    rejection_reason:['site_route_not_handled','site_request_fields_invalid'].includes(value?.site_rejection?.reason)?value.site_rejection.reason:null,
    worker_router_version:safeNumber(value?.site_rejection?.router_version),worker_build:value?.worker_build===SITE_BUILD?SITE_BUILD:null,page_build:value?.integration_build===SITE_BUILD?SITE_BUILD:null,
    worker_protocol_revision:value?.worker_protocol_revision===DISCOVERY_REVISION?DISCOVERY_REVISION:null,page_protocol_revision:value?.protocol_revision===DISCOVERY_REVISION?DISCOVERY_REVISION:null,
    discovery_type:type(value?.discovery),discovery_value:discoveryValues.has(value?.discovery)?value.discovery:null,
    discovery_validation:value?.discovery===undefined?'missing':typeof value.discovery!=='string'?'type_invalid':
      stages.editor.includes(value.discovery) && value.discovery!=='unknown'?'supported_state':'unsupported_state'};
}
export function projectDiagnostics(value) {
  const d=object(value)?value:{};
  const out={schema_version:1};
  for(const [name,values] of Object.entries(stages))out[name]=values.includes(d[name])?d[name]:'unknown';
  // An absent/not-run check is not a failed comparison. Legacy true proves a
  // comparison; legacy false alone cannot establish that files were checked.
  const checked=d.registered_files_checked===true || d.registered_files_match===true;
  out.registered_files_checked=checked;
  out.registered_files_match=checked && typeof d.registered_files_match==='boolean'?d.registered_files_match:null;
  if(object(d.assets))out.assets=Object.fromEntries(assetNames.map(k=>[k,typeof d.assets[k]==='boolean'?d.assets[k]:null]));
  if(object(d.dependencies))out.dependencies=Object.fromEntries(['web_adapter_factory','chatgpt_factory_required','chatgpt_factory'].map(k=>[k,typeof d.dependencies[k]==='boolean'?d.dependencies[k]:null]));
  const recognition=projectRecognition(d.recognition);if(recognition)out.recognition=recognition;
  const reviewCheck=projectReviewCheck(d.review_check);if(reviewCheck)out.review_check=reviewCheck;
  if(['on','off','muted','loading','unknown'].includes(d.protection))out.protection=d.protection;
  if(object(d.current_capability))out.current_capability=Object.fromEntries(['manual','automatic'].map(k=>[k,typeof d.current_capability[k]==='boolean'?d.current_capability[k]:null]));
  for(const name of ['startup_reply','capability_reply'])if(object(d[name]))out[name]=projectSummary(d[name]);
  if(['popup_worker','worker_page'].includes(d.failure_boundary))out.failure_boundary=d.failure_boundary;
  if(d.failure_reason)out.failure_reason=safeReason(d.failure_reason);
  if(['startup','capability'].includes(d.failed_probe))out.failed_probe=d.failed_probe;
  return out;
}
export function projectSummary(s) {
  const types=['missing','null','array','object','boolean','number','string','other'];
  return {kind:types.includes(s.kind)?s.kind:'other',ok:typeof s.ok==='boolean'?s.ok:null,
    error_code:workerErrors.has(s.error_code)?s.error_code:s.error_code==='unrecognised_error'?'unrecognised_error':null,
    diagnostic_schema_type:types.includes(s.diagnostic_schema_type)?s.diagnostic_schema_type:'missing',diagnostic_schema:safeNumber(s.diagnostic_schema),
    integration_version_type:types.includes(s.integration_version_type)?s.integration_version_type:'missing',integration_version:safeNumber(s.integration_version),
    rejection_boundary:s.rejection_boundary==='worker_dispatch'?'worker_dispatch':null,
    rejection_reason:['site_route_not_handled','site_request_fields_invalid'].includes(s.rejection_reason)?s.rejection_reason:null,
    worker_router_version:safeNumber(s.worker_router_version),worker_build:s.worker_build===SITE_BUILD?SITE_BUILD:null,page_build:s.page_build===SITE_BUILD?SITE_BUILD:null,
    worker_protocol_revision:s.worker_protocol_revision===DISCOVERY_REVISION?DISCOVERY_REVISION:null,page_protocol_revision:s.page_protocol_revision===DISCOVERY_REVISION?DISCOVERY_REVISION:null,
    discovery_type:types.includes(s.discovery_type)?s.discovery_type:'missing',discovery_value:discoveryValues.has(s.discovery_value)?s.discovery_value:null,
    discovery_validation:['missing','type_invalid','supported_state','unsupported_state'].includes(s.discovery_validation)?s.discovery_validation:'missing'};
}
function fail(value,boundary,reason) {return {accepted:false,boundary,reason,summary:replySummary(value),diagnostics:projectDiagnostics(value?.diagnostics)};}
function header(value,boundary,requireOK) {
  if(value===undefined)return fail(value,boundary,'reply_missing');
  if(value===null)return fail(value,boundary,'reply_null');
  if(!object(value))return fail(value,boundary,'reply_not_object');
  if(requireOK && typeof value.ok!=='boolean')return fail(value,boundary,'ok_not_boolean');
  if(value.ok===false)return fail(value,boundary,requireOK?'worker_rejected':'page_rejected');
  return null;
}
export function inspectSiteReply(value) {
  const boundary='popup_worker',failure=header(value,boundary,true);if(failure)return failure;
  const bad=reason=>fail(value,boundary,reason);
  if(!['restricted','missing','granted','unavailable'].includes(value.access))return bad('access_invalid');
  if(value.origin!==null){try{const u=new URL(value.origin);if(typeof value.origin!=='string' || !['http:','https:'].includes(u.protocol) || u.origin!==value.origin || u.username || u.password)return bad('origin_invalid');}catch{return bad('origin_invalid');}}
  if(typeof value.manual!=='boolean')return bad('manual_not_boolean');
  if(typeof value.automatic!=='boolean')return bad('automatic_not_boolean');
  if(value.automatic && value.worker_build!==SITE_BUILD)return bad('worker_build_missing');
  if(!object(value.diagnostics))return bad('diagnostics_missing');
  if(value.diagnostics.schema_version===undefined)return bad('diagnostics_schema_missing');
  if(typeof value.diagnostics.schema_version!=='number')return bad('diagnostics_schema_type_invalid');
  if(value.diagnostics.schema_version!==DIAGNOSTIC_SCHEMA)return bad('diagnostics_schema_unsupported');
  if(value.page_status!==undefined && !['ready','script_probe_failed','assets_missing','startup_failed','startup_incomplete','capability_failed','registration_failed','injection_failed','page_unavailable','access_check_failed'].includes(value.page_status))return bad('page_status_invalid');
  if(value.page_status && value.page_status!=='ready' && (value.manual || value.automatic))return bad('capability_on_failed_page');
  if(value.muted_until!==undefined && value.muted_until!==null && (typeof value.muted_until!=='string' || value.muted_until.length>40 || !Number.isFinite(Date.parse(value.muted_until))))return bad('mute_invalid');
  return {accepted:true,boundary,reason:'completed',summary:replySummary(value),diagnostics:projectDiagnostics(value.diagnostics),data:value};
}
export function inspectPageReply(value,probe) {
  const boundary='worker_page',failure=header(value,boundary,false);if(failure)return failure;
  const bad=reason=>fail(value,boundary,reason);
  if(value.integration_version===undefined)return bad('integration_version_missing');
  if(typeof value.integration_version!=='number')return bad('integration_version_type_invalid');
  if(value.integration_version!==PAGE_VERSION)return bad('integration_version_unsupported');
  if(typeof value.manual!=='boolean')return bad('manual_not_boolean');
  if(typeof value.automatic!=='boolean')return bad('automatic_not_boolean');
  if(value.automatic && value.integration_build!==SITE_BUILD)return bad('page_build_missing');
  if(probe==='startup') {
    if(!['bootstrap_loaded','starting','ready','failed','route_excluded'].includes(value.startup))return bad('startup_invalid');
    if(!object(value.assets))return bad('assets_invalid');
    if(assetNames.some(k=>typeof value.assets[k]!=='boolean'))return bad('asset_flag_invalid');
    if(!stages.editor.includes(value.discovery) || value.discovery==='unknown')return bad('discovery_invalid');
    if(!stages.badge_visibility.includes(value.placement) || ['unknown','visible'].includes(value.placement))return bad('placement_invalid');
    if(['editor_discovered','badge_mounted','badge_visible'].some(k=>typeof value[k]!=='boolean'))return bad('badge_flag_invalid');
  }
  return {accepted:true,boundary,reason:'completed',summary:replySummary(value),data:value};
}
