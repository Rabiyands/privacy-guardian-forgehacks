/* Site-specific DOM/replay contract; shared decision code owns authorisation. */
(() => {
  'use strict';
  const host=()=>location.origin==='https://chatgpt.com';
  const attrs=n=>[...n.attributes].filter(a=>!['style','class'].includes(a.name)).map(a=>[a.name,a.value]);
  const visible=n=>n.isConnected && !n.closest('[hidden]') && getComputedStyle(n).visibility==='visible' && n.getBoundingClientRect().width>0 && n.getBoundingClientRect().height>0;
  const checkNames=['origin_supported','form_connected','form_not_inert','single_editor','editor_associated','editor_identity',
    'rich_structure','single_send','send_associated','send_type','attachments_absent','field_enabled','send_enabled','send_not_busy','not_composing','controls_bounded','no_password','capture_supported'];
  const messages={unsupported_composer:'The editor is not inside a connected supported ChatGPT form.',ambiguous_composer:'The form has multiple visible editors or the selected editor is not associated with it.',
    unsupported_editor:'The editor does not match a supported ChatGPT composer structure.',unsupported_rich_structure:'The draft contains rich content outside the supported text-only structure.',
    unsupported_send:'No unique recognised Send control is associated with this composer.',attachments_unsupported:'An attachment or attachment marker is present; only text-only drafts are supported.',
    send_not_ready:'The editor or Send control is disabled, busy, inert or composing text.',unsupported_controls:'The composer has unsupported additional controls.',capture_unavailable:'A fresh text snapshot could not be captured safely.'};
  const freshAudit=()=>({schema_version:1,adapter_revision:'work-composer-1',pattern:'unknown',result:'blocked',reason:'unsupported_composer',
    counts:{visible_editors:null,send_identity_candidates:null,send_label_candidates:null,matching_sends:null},checks:Object.fromEntries(checkNames.map(k=>[k,null]))});
  function create({editor,captureEditor,isComposing}) {
    function route(form,audit=freshAudit(),expected=null) {
      const c=audit.checks;c.origin_supported=host();c.form_connected=form instanceof HTMLFormElement && form.isConnected;
      c.form_not_inert=c.form_connected?!form.closest('[inert]'):null;
      if(!c.origin_supported || !c.form_connected || !c.form_not_inert)throw new Error('unsupported_composer');
      const fields=[...form.querySelectorAll('textarea,[contenteditable=true],[contenteditable=plaintext-only]')].filter(visible);
      audit.counts.visible_editors=Math.min(fields.length,101);c.single_editor=fields.length===1;
      if(!c.single_editor)throw new Error('ambiguous_composer');
      const field=fields[0];
      c.editor_associated=(!expected || expected===field) && editor(field)===field;
      // Observed signed-in Work contract: explicit composer form/input/layout
      // markers, ProseMirror textbox, and its own footer submit button. No
      // generic contenteditable or page-wide Send-label fallback.
      const work=form.hasAttribute('data-thread-find-composer') &&
        field.matches('div.ProseMirror[data-composer-markdown][contenteditable][role="textbox"][aria-multiline="true"]') &&
        field.closest('[data-composer-input]')?.closest('form')===form && field.closest('[data-composer-input-layout]')?.closest('form')===form;
      const rich=work || field.matches('#prompt-textarea[contenteditable],[data-testid="prompt-textarea"][contenteditable]') && field.getAttribute('role')==='textbox';
      const mobile=field instanceof HTMLTextAreaElement && field.id==='mobile-composer-prompt';
      const plain=field instanceof HTMLTextAreaElement && field.matches('#prompt-textarea,[data-testid="prompt-textarea"]');
      c.editor_identity=rich || mobile || plain;audit.pattern=work?'work-markdown':rich?'rich-prompt':mobile?'mobile-textarea':plain?'prompt-textarea':'unknown';
      c.rich_structure=!rich || ![...field.querySelectorAll('*')].some(n=>!['P','BR','DIV','SPAN','STRONG','EM','B','I','S','U'].includes(n.tagName) ||
        n.getAttribute('aria-hidden')==='true' || n.getAttribute('contenteditable')==='false');
      const candidates=[...form.querySelectorAll('button')].filter(b=>visible(b) && b.closest('form')===form);
      const identity=b=>work?b.matches('button[type="submit"]') && b.closest('[data-composer-footer-responsive]')?.closest('form')===form:
        mobile?true:b.matches('[data-testid="send-button"],#composer-submit-button');
      const label=b=>work?b.getAttribute('aria-label')==='Send':mobile?b.getAttribute('aria-label')==='Send message':['Send prompt','Send message','Send'].includes(b.getAttribute('aria-label'));
      const buttons=candidates.filter(b=>identity(b) && label(b));
      audit.counts.send_identity_candidates=Math.min(candidates.filter(identity).length,101);audit.counts.send_label_candidates=Math.min(candidates.filter(label).length,101);audit.counts.matching_sends=Math.min(buttons.length,101);
      c.single_send=buttons.length===1;c.send_associated=c.single_send?buttons[0].form===form:null;c.send_type=c.single_send?['button','submit'].includes(buttons[0].type):null;
      c.attachments_absent=![...form.querySelectorAll('input[type=file]')].some(e=>e.files?.length) &&
        !form.querySelector('[data-testid*="attachment"],[data-testid="file-chip"],[data-testid="composer-file-preview"],button[aria-label^="Remove file"]');
      const value={field,button:buttons[0],enter:true,pattern:audit.pattern};
      if(c.single_send)ready(value,audit);
      const extra=[...form.querySelectorAll('button,input,select,[role=combobox],[role=switch]')].filter(n=>n!==value.button && n!==field);
      c.controls_bounded=extra.length<=100;c.no_password=!extra.some(n=>n instanceof HTMLInputElement && n.type==='password');
      if(!c.editor_associated)throw new Error('ambiguous_composer');
      if(!c.editor_identity)throw new Error('unsupported_editor');
      if(!c.rich_structure)throw new Error('unsupported_rich_structure');
      if(!c.single_send || !c.send_associated || !c.send_type)throw new Error('unsupported_send');
      if(!c.attachments_absent)throw new Error('attachments_unsupported');
      return value;
    }
    function ready({field,button},audit=freshAudit()) {
      const c=audit.checks;
      c.field_enabled=!field.matches(':disabled') && !field.disabled && !field.readOnly && !field.closest('[inert]') && field.getAttribute('aria-disabled')!=='true' && field.getAttribute('aria-readonly')!=='true';
      c.send_enabled=!button.matches(':disabled') && !button.disabled && button.getAttribute('aria-disabled')!=='true' && !button.closest('[inert]');
      c.send_not_busy=button.getAttribute('aria-busy')!=='true';c.not_composing=!isComposing(field);
      return c.field_enabled && c.send_enabled && c.send_not_busy && c.not_composing;
    }
    function capture(form,submitter) {
      const v=route(form);
      if(v.button!==submitter || !ready(v))throw new Error('send_not_ready');
      const s=captureEditor(v.field);
      const extra=[...form.querySelectorAll('button,input,select,[role=combobox],[role=switch]')].filter(n=>n!==v.button && n!==v.field);
      if(extra.length>100 || extra.some(n=>n instanceof HTMLInputElement && n.type==='password'))throw new Error('unsupported_controls');
      return {...s,adapter:'webchat',controls:[v.field,v.button,form,...extra],button:v.button,
        replay:v.button.type==='submit'?'native_submit':'click',
        info:{...globalThis.PrivacyGuardianReview.websiteInfo(location.href,null),supported_destination:true,
          destination_note:'Unavailable: this recognised ChatGPT Send route is managed by the website. A button or default form action does not establish its backend recipient.'},
        serial:JSON.stringify([s.serial,v.pattern,attrs(form),form.action,form.method,form.target,form.noValidate,attrs(v.button),v.button.type,v.button.disabled,
          extra.map(n=>[attrs(n),n.value,n.checked,n.disabled,n.textContent])])};
    }
    function identify(event) {
      if(!host() || !(event.target instanceof Element))return null;
      const field=event.type==='keydown'?editor(event.target):null;
      const button=event.type==='click'?event.target.closest('button'):event.type==='submit'?event.submitter:null;
      const form=event.type==='submit'?event.target:(field || button)?.closest('form');
      let v;try{v=route(form);}catch{return null;}
      if(event.type==='submit')return button===v.button && v.button.type==='submit'?{form,submitter:v.button,permitOnly:true}:null;
      if(event.type==='keydown') {
        if(field!==v.field || event.key!=='Enter' || !v.enter || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey)return null;
        if(event.isComposing || event.keyCode===229 || isComposing(field))return {form,submitter:v.button,composing:true};
      }else if(button!==v.button)return null;
      return {form,submitter:v.button,requiresTrusted:true,blocked:!!event.repeat || !ready(v)};
    }
    function capability(field) {
      if(!host())return null;
      const audit=freshAudit();
      try {
        const v=route(field.closest('form'),audit,field);
        if(!ready(v,audit))throw new Error('send_not_ready');
        if(!audit.checks.controls_bounded || !audit.checks.no_password)throw new Error('unsupported_controls');
        try{capture(field.closest('form'),v.button);audit.checks.capture_supported=true;}catch{audit.checks.capture_supported=false;throw new Error('capture_unavailable');}
        audit.result='ready';audit.reason='ready';
        return {automatic:true,writable:captureEditor(field).writable,label:'ChatGPT text composer',recognition:audit,reason:v.enter?
          'Automatic review for this recognised Send button and unmodified Enter. Shift+Enter inserts a line break.':
          'Automatic review for this recognised Send button. Enter keeps this textarea’s native multiline behaviour.'};
      }catch(error){audit.reason=Object.hasOwn(messages,error?.message)?error.message:'capture_unavailable';return {automatic:false,writable:false,label:'ChatGPT draft',recognition:audit,reason:
        'Manual checking only. '+messages[audit.reason]+' Automatic protection is not verified.'};}
    }
    return Object.freeze({identify,capture,capability});
  }
  globalThis.PrivacyGuardianChatGPT=Object.freeze({create});
})();
