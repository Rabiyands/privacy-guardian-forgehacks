/* First isolated-world script. Fixed-size, content-free startup observations. */
(() => {
  'use strict';
  if(globalThis.PrivacyGuardianIntegration)return;
  let startup='bootstrap_loaded', reporter=null;
  const phases=new Set(['bootstrap_loaded','starting','ready','failed','route_excluded']);
  const discovery=new Set(['no_active_editor','manual_available','automatic_available','editor_unsupported','page_unavailable','frame_unsupported','shadow_editor_unsupported']);
  const placement=new Set(['no_editor','pending','positioned','offscreen','no_space','review_open','host_hidden','access_removed']);
  function snapshot() {
    const dependencies={web_adapter_factory:typeof globalThis.PrivacyGuardianWebAdapters?.create==='function',
      chatgpt_factory_required:location.hostname==='chatgpt.com',chatgpt_factory:typeof globalThis.PrivacyGuardianChatGPT?.create==='function'};
    const assets={review:!!globalThis.PrivacyGuardianReview,editor_text:!!globalThis.PrivacyGuardianEditorText,
      web_adapters:dependencies.web_adapter_factory && (!dependencies.chatgpt_factory_required || dependencies.chatgpt_factory),adapters:!!globalThis.PrivacyGuardianAdapters,
      theme:!!globalThis.PrivacyGuardianUI,badge:!!globalThis.PrivacyGuardianBadge};
    let state={};
    try{state=reporter?.() || {};}catch{ /* Never forward arbitrary exception text. */ }
    return {integration_version:2,integration_build:'chatgpt-send-1',protocol_revision:'discovery-2',startup,assets,dependencies,recognition:state.recognition,
      protection:['on','off','muted','loading'].includes(state.protection)?state.protection:'unknown',
      discovery:discovery.has(state.discovery)?state.discovery:'no_active_editor',
      editor_discovered:state.editor_discovered===true,manual:state.manual===true,automatic:state.automatic===true,
      badge_mounted:state.badge_mounted===true,badge_visible:state.badge_visible===true,
      placement:placement.has(state.placement)?state.placement:'pending'};
  }
  globalThis.PrivacyGuardianIntegration=Object.freeze({
    stage(value){if(phases.has(value))startup=value;},
    ready(fn){reporter=fn;startup='ready';},snapshot
  });
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(sender.id===chrome.runtime.id && message?.type==='integrationDiagnostics' && Object.keys(message).length===1){respond(snapshot());}
  });
})();
