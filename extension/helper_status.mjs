// Fixed, content-free availability vocabulary. A ready model is not a scan.
const reasons=new Set(['ready','not_paired','helper_unavailable','helper_timeout','helper_unauthorised','helper_forbidden_context',
  'configuration_unavailable','configuration_request_rejected','invalid_configuration','invalid_response','helper_not_ready']);
export const safeConnectionReason=value=>reasons.has(value)?value:'invalid_response';
export function connectionHint(reason){return ({
  ready:'Connected · pairing verified.',
  not_paired:'Not paired. Open Setup & connection; keep the existing installation.',
  helper_unavailable:'Unavailable. Start the local helper and keep its terminal open, then Refresh status. Pairing has not been reset.',
  helper_timeout:'Unavailable. The helper did not reply in time. Retry; if this persists, stop and restart the helper.',
  helper_unauthorised:'Authentication rejected. Check that Setup uses the existing pairing for this extension ID. Do not reset saved settings.',
  helper_forbidden_context:'Extension context rejected. Check that the existing helper pairing matches this extension ID; do not grant broader website access.',
  configuration_unavailable:'Local configuration unavailable. Check the helper/database error and retry; cached rules can still provide fallback.',
  configuration_request_rejected:'The helper rejected configuration access. Check Setup and the running helper version.',
  invalid_configuration:'The helper configuration reply could not be validated. Rebuild/reload matching assets and retry.',
  invalid_response:'The helper reply could not be validated. Check the running helper and matching extension build.',
  helper_not_ready:'The helper is reachable but not ready to scan. Check Setup and the helper startup status.'
})[safeConnectionReason(reason)];}
export function nerHint(status,reason){
  if(status==='available')return 'English contextual model ready. Run Check text to verify an actual Hybrid scan.';
  if(status==='disabled')return 'Contextual checks are turned off. Structured-only scanning is available; enable NER in Settings if wanted.';
  if(['inference_timeout','inference_cancelled','worker_failed','worker_stopped'].includes(reason))return 'Contextual checks unavailable after a model timeout or worker stop. Stop and restart the helper, then check again. Recovery is not automatic; structured checks remain available.';
  if(['model_missing','dependency_missing','model_load_failed','model_startup_timeout'].includes(reason))return 'Contextual model unavailable ('+reason.replaceAll('_',' ')+'). Follow the pinned model/dependency instructions in Setup, restart the helper and check again.';
  return 'Contextual checks unavailable ('+(typeof reason==='string'&&/^[a-z_]{1,64}$/.test(reason)?reason.replaceAll('_',' '):'unverified state')+'). Retry Check text; if this persists, restart the helper. Structured checks remain available.';
}
