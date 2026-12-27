/* Synthetic development page. No localStorage, text logs, transcripts or analytics. */
(() => {
  'use strict';
  const composers=document.getElementById('composers'), composing=new WeakSet(), inflight=new WeakSet();
  let next=0;
  function insert(kind,id) {
    const section=document.createElement('section');section.id=id;section.dataset.pgComposer=kind;section.dataset.route='primary';
    const heading=document.createElement('h2');heading.textContent=kind==='textarea'?'Textarea chat composer':'Plain contenteditable AI prompt';
    const field=document.createElement(kind==='textarea'?'textarea':'div');field.id=id+'-editor';field.dataset.pgEditor='';
    field.setAttribute('aria-label',heading.textContent);field.setAttribute('autocomplete','off');
    if(kind==='plain') {field.setAttribute('contenteditable','plaintext-only');field.setAttribute('role','textbox');field.setAttribute('aria-multiline','true');field.textContent='A fictional ordinary prompt.';}
    else {field.rows=4;field.maxLength=10000;field.value='A fictional ordinary message.';}
    const button=document.createElement('button');button.type='button';button.dataset.pgSend='';button.id=id+'-send';button.textContent='Send '+id;
    section.append(heading,field,button);composers.append(section);
  }
  const read=field=>field instanceof HTMLTextAreaElement?field.value:PrivacyGuardianEditorText.read(field);
  insert('textarea','chat');insert('plain','prompt');
  document.addEventListener('compositionstart',e=>composing.add(e.target));
  document.addEventListener('compositionend',e=>composing.delete(e.target));
  document.addEventListener('keydown',e=>{
    const field=e.target.closest?.('[data-pg-editor]');
    if(!field || e.key!=='Enter')return;
    if(e.isComposing || e.keyCode===229 || composing.has(field) || e.repeat) {e.preventDefault();return;}
    if(e.ctrlKey || e.altKey || e.metaKey)return;
    if(e.shiftKey) {
      if(field.isContentEditable) {
        e.preventDefault();const sel=getSelection();if(!sel.rangeCount)return;
        const range=sel.getRangeAt(0);if(!field.contains(range.commonAncestorContainer))return;
        range.deleteContents();const node=document.createTextNode('\n');range.insertNode(node);range.setStartAfter(node);range.collapse(true);sel.removeAllRanges();sel.addRange(range);
        field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertLineBreak'}));
      }
      return;
    }
    e.preventDefault();field.closest('[data-pg-composer]').querySelector('[data-pg-send]').click();
  });
  // Keep paste/drop plain without guessing block markup or sanitising rich HTML.
  document.addEventListener('paste',e=>{
    if(e.target.getAttribute?.('contenteditable')!=='plaintext-only')return;
    e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));
  });
  document.addEventListener('click',async e=>{
    const button=e.target.closest?.('[data-pg-send]');if(!button)return;
    const section=button.closest('[data-pg-composer]'), field=section.querySelector('[data-pg-editor]');
    if(composing.has(field) || inflight.has(section))return;
    inflight.add(section);
    try {
      const response=await fetch(section.dataset.route==='alternate'?'/chat-alternate':'/chat-receive',{
        method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams({message:read(field),intent:section.id})});
      if(!response.ok)throw new Error();
      const output=document.getElementById('fixture-state'), count=Number(output.dataset.count)+1;
      output.dataset.count=String(count);output.textContent=`Received ${count} local submission(s). Last composer: ${section.id}.`;
    } catch {document.getElementById('fixture-state').textContent='Local send failed; text is retained.';}
    finally {inflight.delete(section);}
  });
  document.getElementById('insert-textarea').onclick=()=>insert('textarea','extra-'+(++next));
  document.getElementById('insert-plain').onclick=()=>insert('plain','extra-'+(++next));
  for(const id of ['chat','prompt']) document.getElementById('replace-'+id).onclick=()=>{
    const old=document.getElementById(id+'-editor');old.replaceWith(old.cloneNode(true));
  };
  document.getElementById('replace-button').onclick=()=>{const b=document.getElementById('prompt-send');b.replaceWith(b.cloneNode(true));};
  document.getElementById('change-route').onclick=()=>{const s=document.getElementById('prompt');s.dataset.route=s.dataset.route==='primary'?'alternate':'primary';};
  document.getElementById('unsupported-prompt').onclick=()=>{const b=document.createElement('b');b.textContent='Unsupported formatted content';document.getElementById('prompt-editor').replaceChildren(b);};
  document.getElementById('navigate').onclick=()=>{history.pushState(null,'','/adapters.html?route=unsupported');document.getElementById('fixture-state').textContent='Unsupported SPA route: reload the exact /adapters.html URL.';};
})();
