/* Website DOM contracts, separate from decision state. No page script bridge. */
(() => {
  'use strict';
  const inputTypes = new Set(['text','email','tel','url','search']);
  const eligible = field => field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement && inputTypes.has(field.type) ||
    field instanceof HTMLElement && field.isContentEditable && !field.parentElement?.closest('[contenteditable]:not([contenteditable="false"])');
  function create() {
    const composing = new WeakSet();
    const chat=globalThis.PrivacyGuardianChatGPT?.create({editor,captureEditor,isComposing:field=>composing.has(field)});
    function editor(node) {
      if (!(node instanceof Element)) return null;
      const field = node.closest('textarea,input,[contenteditable]:not([contenteditable="false"])');
      return field && eligible(field) && field.isConnected && !field.disabled && !field.readOnly && !field.closest('[inert]') &&
        field.getAttribute('aria-disabled') !== 'true' && field.getAttribute('aria-readonly') !== 'true' ? field : null;
    }
    function kind(field) {
      if (location.hostname === 'chatgpt.com' && field.matches('#prompt-textarea,[data-testid="prompt-textarea"]')) return 'ChatGPT draft (manual only)';
      if (location.hostname === 'mail.google.com' && field.matches('[role="textbox"][contenteditable]')) return 'Gmail draft (manual only)';
      return field.isContentEditable ? 'Editable draft' : 'Text field';
    }
    function read(snapshot) {
      const field = snapshot.field;
      if (!field.isContentEditable) return field.value;
      const css=getComputedStyle(field);
      if(!field.getClientRects().length || field.hidden || field.getAttribute('aria-hidden')==='true' ||
        css.visibility!=='visible' || css.contentVisibility==='hidden')throw new Error('unsupported_editor');
      // Plain grammar used by controlled adapters; allow the identical simple
      // DOM under contenteditable=true without changing the actual element.
      try {
        const facade = {getAttribute:()=> 'plaintext-only',childNodes:field.childNodes};
        return globalThis.PrivacyGuardianEditorText.read(facade);
      } catch {
        return richText(field);
      }
    }
    // Read every supported text leaf, never a rendered innerText subset.
    // Positions are optional and represent only actual text leaves.
    function richText(field, positions = null) {
      const inline=new Set(['SPAN','CODE','A','STRONG','EM','B','I','S','U','KBD','MARK']);
      let remaining=20000;
      function visit(node,root=false,start=0) {
        if(--remaining<0)throw new Error('unsupported_editor');
        if(node.nodeType===Node.TEXT_NODE){
          positions?.push({node,start,end:start+node.length});
          return node.data;
        }
        if(node.nodeType===Node.COMMENT_NODE)return '';
        if(!(node instanceof HTMLElement) || !root && !inline.has(node.tagName) && !['P','DIV','BR'].includes(node.tagName))
          throw new Error('unsupported_editor');
        const css=getComputedStyle(node);
        if(node.hidden || node.hasAttribute('inert') || node.getAttribute('aria-hidden')==='true' ||
          !root && node.hasAttribute('contenteditable') || css.display==='none' || css.visibility!=='visible' || css.contentVisibility==='hidden')
          throw new Error('unsupported_editor');
        if(node.tagName==='BR')return '\n';
        // A sole BR is a caret placeholder in an otherwise empty block.
        if(node.childNodes.length>remaining)throw new Error('unsupported_editor');
        const children=[];
        for(const child of node.childNodes) {
          if(child.nodeType===Node.COMMENT_NODE || child.nodeType===Node.TEXT_NODE && !child.data){visit(child);continue;}
          children.push(child);
        }
        if(['P','DIV'].includes(node.tagName) && children.length===1 && children[0].nodeName==='BR') {
          visit(children[0]);return '';
        }
        let text='',previous=0;
        for(const [index,child] of children.entries()) {
          const block=child.nodeName==='P'?2:child.nodeName==='DIV'?1:0;
          if(index && (previous || block))text+='\n'.repeat(Math.max(previous,block));
          text+=visit(child,false,start+text.length);previous=block;
        }
        return text;
      }
      return visit(field,true);
    }
    function inlineRange(snapshot, text, change) {
      const field = snapshot.field;
      if (editor(field) !== field || composing.has(field) || !field.isContentEditable ||
          !document.queryCommandSupported?.('insertText')) return null;
      const declaredPlain = field.getAttribute('contenteditable') === 'plaintext-only';
      const recognisedChat = chat?.capability(field)?.automatic === true;
      if (!declaredPlain && !recognisedChat) return null;
      const positions = [];
      if (richText(field, positions) !== text || read(snapshot) !== text) return null;
      const chars = Array.from(text);
      const start = chars.slice(0, change.start).join('').length;
      const end = start + chars.slice(change.start, change.end).join('').length;
      const place = positions.find(item => start >= item.start && end <= item.end);
      if (!place) return null;
      const parent = place.node.parentNode;
      if (parent !== field && (parent.parentNode !== field || !['P','DIV'].includes(parent.nodeName))) return null;
      if (place.node.data.slice(start-place.start,end-place.start).includes('\n')) return null;
      const range = document.createRange();
      range.setStart(place.node, start - place.start);
      range.setEnd(place.node, end - place.start);
      // Keep a text anchor for Undo after deleting a selected value.
      if (change.replacement==='' && range.startOffset===0 && range.endOffset===place.node.length) return null;
      return range;
    }
    const attrs = node => [...node.attributes].filter(a=>!['style','class'].includes(a.name)).map(a=>[a.name,a.value]);
    function captureEditor(field) {
      if (editor(field) !== field || composing.has(field)) throw new Error('unsupported_editor');
      const text = read({field});
      if (Array.from(text).length > 10000) throw new Error('unsupported_text');
      // Only native controls support whole-draft writes. Rich quick fixes use
      // a separately validated single text range.
      const writable = !field.isContentEditable;
      const ownerForm=field.form || field.closest('form');
      const form=ownerForm instanceof HTMLFormElement?ownerForm:null;
      const serial=JSON.stringify([location.href,document.baseURI,attrs(field),text,field.isContentEditable?field.innerHTML:null,
          form?[attrs(form),form.action,form.method,form.target,form.enctype,form.noValidate]:null]);
      return {adapter:'web',field,controls:form?[field,form]:[field],writable,editorSerial:serial,
        capture:{revision:'full-text-1',code_points:Array.from(text).length,lines:text.split('\n').length},
        info:{...globalThis.PrivacyGuardianReview.websiteInfo(location.href,form?.action ?? null),
        supported_destination:false,destination_note:form?'Observable default form action only; a particular submitter may override it. Manual checking does not authorise sending.':
          'Unavailable: manual checking does not identify or authorise a send operation.'},
        serial};
    }
    function captureForm(form,submitter) {
      // These custom-send targets have no verified replay adapter. A native-
      // looking wrapper must not silently turn their manual badge into a
      // claim that ChatGPT/Gmail Send is intercepted.
      if(['chatgpt.com','mail.google.com'].includes(location.hostname))throw new Error('manual_only_site');
      if (!(form instanceof HTMLFormElement) || !form.isConnected || form.ownerDocument !== document ||
          form.closest('[inert]') || form.method === 'dialog') throw new Error('unsupported_form');
      const controls = [...form.elements];
      if (controls.length > 100 || controls.some(c=>c instanceof HTMLInputElement && ['file','password'].includes(c.type))) throw new Error('unsupported_form');
      const fields = controls.filter(c=>eligible(c) && !c.disabled && !c.readOnly);
      if (fields.length !== 1 || form.querySelector('[contenteditable]:not([contenteditable="false"])')) throw new Error('ambiguous_fields');
      const field = fields[0];
      if (!field.name || composing.has(field)) throw new Error('unsupported_field');
      const snap = captureEditor(field);
      if (submitter && (!(submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement && submitter.type==='submit') ||
          submitter.form !== form || submitter.disabled)) throw new Error('unsupported_submitter');
      if (controls.some(c=>c instanceof HTMLInputElement && c.type==='image')) throw new Error('unsupported_submitter');
      const action = submitter?.hasAttribute('formaction') ? submitter.formAction : form.action;
      const info = globalThis.PrivacyGuardianReview.websiteInfo(location.href,action);
      const method = submitter?.hasAttribute('formmethod') ? submitter.formMethod : form.method;
      // requestSubmit preserves the exact submitter and native constraints.
      // Never create FormData: that can fire page formdata handlers early.
      if (!info.destination_origin || !['get','post'].includes(method)) throw new Error('unsupported_destination');
      info.supported_destination = true;
      return {...snap,adapter:'webform',controls,info,
        serial:JSON.stringify([snap.serial,attrs(form),form.action,form.method,form.enctype,form.target,form.noValidate,
          controls.map(c=>[attrs(c),c.value,c.checked,c.disabled,c.readOnly,c.required]),submitter?attrs(submitter):null,action,method])};
    }
    function capability(field) {
      // Recognition flags do not read draft text. Retain them even when the
      // shared reader declines a snapshot (for example, during composition).
      const custom=chat?.capability(field);
      try {
        const snapshot = captureEditor(field);
        if(custom)return {manual:true,...custom};
        let automatic = false;
        try { if(field.form) automatic = captureForm(field.form,null).field===field; } catch { /* Manual remains separate. */ }
        return {manual:true,automatic,writable:snapshot.writable,label:kind(field),reason:automatic?
          'Standard form submit only; direct network calls and custom shortcuts are outside coverage.':
          'Manual checking available; automatic send protection unavailable. Open the badge to check your draft before sending.'};
      } catch { return {manual:false,automatic:false,writable:false,label:'Unsupported editor',recognition:custom?.recognition,
        reason:'Full draft capture unavailable. Hidden, embedded or unsupported content, composition, or the 10,000-character limit prevents a complete check. No partial draft is assessed.'}; }
    }
    return Object.freeze({editor,read,captureEditor,captureForm,capability,captureSubmission:(form,submitter)=>chat.capture(form,submitter),
      canReplaceInline(snapshot, text, change) {
        try { return !!inlineRange(snapshot, text, change); } catch { return false; }
      },
      replaceInline(snapshot, text, change, stillCurrent) {
        const field = snapshot.field;
        field.focus({preventScroll:true});
        if (document.activeElement !== field || !stillCurrent()) return false;
        const range = inlineRange(snapshot, text, change), selection = document.getSelection();
        if (!range || !selection) return false;
        selection.removeAllRanges();
        selection.addRange(range);
        if (!stillCurrent()) return false;
        // Use Chromium's editor transaction so the application's input handler
        // and edit history receive the selection replacement.
        return change.replacement==='' ? document.execCommand('delete') : document.execCommand('insertText', false, change.replacement);
      },
      composition(event,active) {
        // Do not use editor() here: a disabled/read-only transition between
        // compositionstart and compositionend must not strand the IME guard.
        const field=event.target instanceof Element?event.target.closest('textarea,input,[contenteditable]'):null;
        if(field){if(active && eligible(field))composing.add(field);else if(!active)composing.delete(field);}
      },
      identify(event) {
        const custom=chat?.identify(event);if(custom)return custom;
        if(event.type==='keydown' && event.key==='Enter') {
          const field=editor(event.target);
          if(field?.form && (event.isComposing || event.keyCode===229 || composing.has(field)))
            return {form:field.form,submitter:null,composing:true};
        }
        if(event.type!=='submit' || !(event.target instanceof HTMLFormElement)) return null;
        if([...event.target.elements].some(field=>composing.has(field)))return {form:event.target,submitter:event.submitter,blocked:true};
        try {captureForm(event.target,event.submitter);return {form:event.target,submitter:event.submitter};} catch{return null;}
      },
      write(snapshot,text) {
        if(!snapshot.writable || snapshot.field.isContentEditable)throw new Error('unsupported_write');
        const current=captureEditor(snapshot.field);
        if(!current.writable || current.serial!==snapshot.editorSerial)throw new Error('stale_write');
        const proto=snapshot.field instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
        const setter=Object.getOwnPropertyDescriptor(proto,'value').set,previous=snapshot.field.value;
        setter.call(snapshot.field,text);
        if(snapshot.field.value!==text){setter.call(snapshot.field,previous);throw new Error('unsupported_write');}
      },
      rollback(snapshot,expected,previous) {
        // Revert only our own exact value, never overwrite a subsequent page edit.
        const field=snapshot.field;
        if(!snapshot.writable || field.isContentEditable || !field.isConnected || field.value!==expected)return false;
        const proto=field instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto,'value').set.call(field,previous);
        return field.value===previous;
      }
    });
  }
  globalThis.PrivacyGuardianWebAdapters=Object.freeze({create});
})();
