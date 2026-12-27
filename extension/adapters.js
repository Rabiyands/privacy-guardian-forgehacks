/* Selected DOM adapters. Shared with the worker only for the exact URL allowlist. */
(() => {
  'use strict';
  const paths = Object.freeze(['/fixture.html', '/adapters.html']);
  const urls = () => globalThis.PrivacyGuardianReview.pages.flatMap(origin => paths.map(path => origin + path));
  function create() {
    const actions = globalThis.PrivacyGuardianReview;
    const web = globalThis.PrivacyGuardianWebAdapters?.create();
    // At document_start the parser has not created the form yet.
    const recognised=new WeakSet();
    function controlledForm(form) {
      if(!(form instanceof HTMLFormElement))return false;
      if(recognised.has(form))return true;
      if(!controlled() || location.pathname!=='/fixture.html' ||
          !['compose','quick'].includes(form.id) || document.getElementById(form.id)!==form)return false;
      recognised.add(form);
      return true;
    }
    const composing = new WeakSet();
    const fingerprintSeed = crypto.getRandomValues(new Uint32Array(2));
    function fingerprint(serial) {
      // A document-local change marker for advisory UI only. Submit and Apply
      // still compare exact snapshots and DOM identities, without hashing.
      let first = fingerprintSeed[0], second = fingerprintSeed[1];
      for (let index = 0; index < serial.length; index++) {
        const unit = serial.charCodeAt(index);
        first = Math.imul(first ^ unit, 0x01000193);
        second = Math.imul(second ^ unit, 0x5bd1e995);
      }
      return `${serial.length}:${first}:${second}`;
    }
    const controlled = () => actions.pages.includes(location.origin) && paths.includes(location.pathname);
    const allowed = () => window === window.top && (controlled() ? urls().includes(location.href) : /^https?:$/.test(location.protocol));
    const plain = field => globalThis.PrivacyGuardianEditorText.read(field);
    const read = snapshot => snapshot.adapter.startsWith('web') ? web.read(snapshot) : snapshot.adapter === 'plain' ? plain(snapshot.field) : snapshot.field.value;
    function captureForm(form, submitter) {
    if (!form.isConnected || form.ownerDocument !== document || !controlledForm(form)) throw new Error();
    const info = actions.websiteInfo(location.href, form.action);
    if (form.method !== 'post' || form.target !== 'receipt' || form.enctype !== 'application/x-www-form-urlencoded' || form.noValidate ||
        info.destination_origin !== null && !actions.destinations.includes(info.destination_origin)) throw new Error();
    const controls = Array.from(form.elements);
    const fields = controls.filter(c => c.name === 'message' && (c instanceof HTMLTextAreaElement || c instanceof HTMLInputElement && c.type === 'text'));
    if (fields.length !== 1 || controls.length > 5) throw new Error();
    const field = fields[0];
    if (field.disabled || field.readOnly || composing.has(field) || Array.from(field.value).length > 10000) throw new Error();
    for (const c of controls) {
      if (c === field) continue;
      if (c instanceof HTMLButtonElement && c.type === 'submit' && c.name === 'intent') continue;
      if (c instanceof HTMLInputElement && c.type === 'number' && c.name === 'quantity' && c.min === '1' && c.max === '5') continue;
      throw new Error();
    }
    if (submitter && (!controls.includes(submitter) || submitter.form !== form || submitter.disabled || submitter.formNoValidate ||
        ['formaction', 'formmethod', 'formenctype', 'formtarget'].some(a => submitter.hasAttribute(a)))) throw new Error();
    const values = Array.from(new FormData(form, submitter || undefined));
    if (values.some(([, v]) => typeof v !== 'string')) throw new Error();
    const properties = controls.map(c => [c.tagName, c.type, c.name, c.value, c.disabled, c.readOnly, c.required,
      c.pattern, c.min, c.max, c.minLength, c.maxLength, c.getAttribute('form'), c.getAttribute('formnovalidate'),
      ...['formaction', 'formmethod', 'formenctype', 'formtarget'].map(a => c.getAttribute(a))]);
    return {field, controls, info, serial: JSON.stringify([location.href, document.baseURI, form.method, form.action, form.target, form.enctype, form.noValidate, values, properties])};
  }

    function captureComposer(form, submitter) {
      if (!allowed() || location.pathname !== '/adapters.html' || !form.isConnected || form.ownerDocument !== document ||
          form.parentElement !== document.getElementById('composers') || !['textarea','plain'].includes(form.dataset.pgComposer)) throw new Error('unsupported_composer');
      const editors = form.querySelectorAll('[data-pg-editor]'), buttons = form.querySelectorAll('[data-pg-send]');
      if (editors.length !== 1 || buttons.length !== 1) throw new Error('ambiguous_composer');
      const field=editors[0], button=buttons[0];
      if (field.parentElement !== form || button.parentElement !== form || submitter !== button ||
          !(button instanceof HTMLButtonElement) || button.type !== 'button' || button.disabled ||
          form.inert || field.inert || button.inert || field.getAttribute('aria-disabled')==='true' ||
          field.getAttribute('aria-readonly')==='true' || button.getAttribute('aria-disabled')==='true' ||
          !['primary','alternate'].includes(form.dataset.route) || composing.has(field)) throw new Error('unsupported_composer');
      if (form.dataset.pgComposer === 'textarea') {
        if (!(field instanceof HTMLTextAreaElement) || field.disabled || field.readOnly) throw new Error('unsupported_editor');
      } else if (!(field instanceof HTMLDivElement) || !field.isContentEditable) throw new Error('unsupported_editor');
      const snapshot={adapter:form.dataset.pgComposer,field,controls:[field,button],button};
      const text=read(snapshot);
      if (Array.from(text).length>10000) throw new Error('unsupported_text');
      // The route token is an invalidation signal, not evidence of a backend URL.
      snapshot.info={...actions.websiteInfo(location.href,null),supported_destination:true,
        destination_note:'Unavailable: this dynamic composer has no observable form action. A send button does not identify its backend recipient.'};
      // Bind semantic controls/context, not presentation-only inline styles
      // (for example caret hiding during a screenshot).
      const attributes=(node,names)=>names.map(name=>[name,node.getAttribute(name)]);
      snapshot.serial=JSON.stringify([location.href,document.baseURI,form.dataset.pgComposer,form.dataset.route,
        attributes(form,['id','data-pg-composer','data-route','inert']),
        attributes(field,['id','data-pg-editor','contenteditable','disabled','readonly','aria-disabled','aria-readonly','inert','maxlength']),
        attributes(button,['id','data-pg-send','type','disabled','aria-disabled','form','name','value','inert']),text,
        snapshot.adapter==='plain'?Array.from(field.childNodes,n=>[n.nodeType,n.nodeName,n.textContent,
          Array.from(n.childNodes,c=>[c.nodeType,c.nodeName,c.textContent])]):null]);
      return snapshot;
    }
    function capture(target, submitter) {
      if (!allowed()) throw new Error('unsupported_route');
      if (web?.editor(target) === target) return web.captureEditor(target);
      if (target instanceof HTMLFormElement) return controlledForm(target) ? {...captureForm(target,submitter),adapter:'form'} :
        location.hostname==='chatgpt.com'?web.captureSubmission(target,submitter):web.captureForm(target,submitter);
      return captureComposer(target,submitter);
    }
    function identify(event) {
      if (event.type==='submit') return controlledForm(event.target)?{form:event.target,submitter:event.submitter,
        blocked:Array.from(event.target.elements).some(field=>composing.has(field))}:web?.identify(event);
      if (location.pathname!=='/adapters.html' || !(event.target instanceof Element)) return web?.identify(event);
      const form=event.target.closest('[data-pg-composer]');
      if (!form) return null;
      const field=event.target.closest('[data-pg-editor]'), submitter=form.querySelector('[data-pg-send]');
      if (event.type==='keydown') {
        if (!field || event.key!=='Enter') return null;
        if (event.isComposing || event.keyCode===229 || composing.has(field)) return {form,submitter,composing:true};
        if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return null;
        return {form,submitter,blocked:event.repeat};
      }
      if (event.type==='click' && event.target.closest('[data-pg-send]')===submitter)
        return {form,submitter,blocked:!!form.querySelector('[data-pg-editor]') && composing.has(form.querySelector('[data-pg-editor]'))};
      return null;
    }
    function composition(event, active) {
      web?.composition(event,active);
      // Resolve the original field even if the page disabled it during an IME
      // session. compositionend must release its guard in that state too.
      const field=event.target instanceof Element?event.target.closest('textarea,input,[contenteditable]'):null;
      if (field) { if(active) composing.add(field); else composing.delete(field); }
    }
    function selection(snapshot) {
      const field=snapshot.field;
      if(snapshot.adapter!=='plain') return {start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection};
      const sel=getSelection();
      const {offset}=globalThis.PrivacyGuardianEditorText.map(field);
      if(!sel?.rangeCount)return {start:0,end:0};
      const range=sel.getRangeAt(0);
      return {start:offset(range.startContainer,range.startOffset)??0,end:offset(range.endContainer,range.endOffset)??0};
    }
    function write(snapshot,text) {
      if(snapshot.adapter.startsWith('web')) web.write(snapshot,text);
      else if(snapshot.adapter==='plain') snapshot.field.replaceChildren(document.createTextNode(text));
      else {
        const prototype=snapshot.field instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype,'value').set.call(snapshot.field,text);
      }
    }
    function restore(snapshot,saved) {
      const field=snapshot.field;
      if(snapshot.adapter!=='plain') {try{field.setSelectionRange(saved.start,saved.end,saved.direction);}catch{/* Email controls expose no selection API. */}return;}
      const node=field.firstChild;
      if(!node || node.nodeType!==Node.TEXT_NODE)return;
      const range=document.createRange();
      range.setStart(node,Math.min(saved.start,node.length));range.setEnd(node,Math.min(saved.end,node.length));
      const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
    }
    function replay(d) {
      const native=['form','webform'].includes(d.snapshot.adapter) || d.snapshot.replay==='native_submit';
      let submitted=false,invalid=false;
      const onInvalid=()=>{invalid=true;};
      // Keep references independent of decision cleanup during the event.
      const form=d.form,submitter=d.submitter;
      const observe=e=>{if(e.target===form && e.submitter===(submitter || null))submitted=true;};
      if(native){form.addEventListener('submit',observe,true);form.addEventListener('invalid',onInvalid,true);}
      try {
        if(native)HTMLFormElement.prototype.requestSubmit.call(form,submitter||undefined);
        else HTMLElement.prototype.click.call(submitter);
        return {route:native?'native_submit':'click',submitted,invalid};
      }finally{if(native){form.removeEventListener('submit',observe,true);form.removeEventListener('invalid',onInvalid,true);}}
    }
    function capability(field) {
      const value=web?.capability(field);
      if(!value?.manual)return value;
      try {
        if(controlledForm(field.form)) {captureForm(field.form,null);return {...value,automatic:true};}
        const composer=field.closest('[data-pg-composer]');
        if(composer){captureComposer(composer,composer.querySelector('[data-pg-send]'));return {...value,automatic:true,writable:true,reason:'Selected controlled composer: Send click and Enter submission review available.'};}
      } catch { /* Keep generic manual capability. */ }
      return value;
    }
    return Object.freeze({capture,fingerprint,read,identify,write,selection,restore,replay,composition,allowed,
      canReplaceInline:(snapshot,text,change)=>snapshot.adapter.startsWith('web') && web.canReplaceInline(snapshot,text,change),
      replaceInline:(snapshot,text,change,guard)=>web.replaceInline(snapshot,text,change,guard),
      rollback:(snapshot,expected,previous)=>snapshot.adapter.startsWith('web')?web.rollback(snapshot,expected,previous):false,
      editor:node=>web?.editor(node),capability});
  }
  globalThis.PrivacyGuardianAdapters=Object.freeze({paths,urls,create});
})();
