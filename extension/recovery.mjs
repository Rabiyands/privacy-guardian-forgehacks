import {sealPlan,recoveryItems,restorePlan,validID} from './recovery-plan.mjs';

const $=id=>document.getElementById(id);
const idle=120000;
const unavailable='Encrypted recovery unavailable. Check the paired Windows helper and your account. No plaintext fallback is used.';
async function request(operation,data={}) {
  const result=await chrome.runtime.sendMessage({type:'composerVault',operation,...data});
  if(!result?.ok || !result.reply) throw new Error('recovery_unavailable');
  return result.reply;
}
function note(message='',error=false) {
  $('vault-status').hidden=!message;
  $('vault-status').textContent=message;
  if(error) $('vault-status').dataset.tone='warning';
  else delete $('vault-status').dataset.tone;
}
function checklist(target,rows,action) {
  const group=$(target);
  group.replaceChildren();
  $(action).disabled=true;
  for(const [key,text] of rows) {
    const label=document.createElement('label'), box=document.createElement('input');
    label.className='check';
    box.type='checkbox';
    box.value=key;
    box.autocomplete='off';
    box.onchange=()=>{$(action).disabled=!group.querySelector(':checked');};
    label.append(box,document.createTextNode(text));
    group.append(label);
  }
}
const selected=id=>Array.from($(id).querySelectorAll('input:checked'),box=>box.value);

export function setupRecovery(draft,onSaved) {
  let revision=0, timer, deadline=0, available=null, items=[], source='';
  function clearMatches() {
    revision++;
    source='';
    items=[];
    $('confirm-forget').hidden=$('restore-options').hidden=$('restored').hidden=true;
    $('restored-text').textContent='';
    $('restore-list').replaceChildren();
    $('unlock').disabled=!$('record').value || !draft.value.includes('~'+$('record').value+']') ||
      Array.from(draft.value).length>10000;
    $('forget').disabled=!$('record').value;
  }
  function lock(message='') {
    clearTimeout(timer);
    deadline=0;
    clearMatches();
    $('vault-body').hidden=$('saved-options').hidden=$('save-options').hidden=true;
    $('save-list').replaceChildren();
    $('record').replaceChildren();
    note(message);
  }
  function reset() {
    lock();
    available=null;
    $('choose-save').disabled=true;
    $('recovery-hint').hidden=false;
  }
  function offer(mapping) {
    if(!mapping.size) return;
    available={mapping,text:draft.value};
    $('choose-save').disabled=false;
    $('recovery-hint').hidden=true;
  }
  function active() {
    if(deadline && Date.now()<deadline && !document.hidden) return true;
    lock('Recovery locked.');
    return false;
  }
  function arm() {
    clearTimeout(timer);
    deadline=Date.now()+idle;
    timer=setTimeout(()=>lock('Recovery locked after inactivity.'),idle);
  }
  for(const event of ['keydown','pointerdown','input','wheel'])
    document.addEventListener(event,e=>{if(e.isTrusted && deadline && active()) arm();},true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden && deadline) lock('Recovery locked.');});
  window.addEventListener('pagehide',reset);
  chrome.runtime.onMessage.addListener((message,sender)=>{
    if(sender.id===chrome.runtime.id && message?.type==='recoveryForgotten' && deadline)
      lock('A saved set was deleted. Recovery locked.');
  });
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && changes.pairing && deadline) lock('Pairing changed. Recovery locked.');
  });
  $('lock').onclick=()=>lock('Recovery locked.');
  async function open(save) {
    lock();
    arm();
    const ticket=revision;
    note('Checking local recovery…');
    try {
      const {ids}=await request('list');
      if(ticket!==revision || !active()) return;
      if(!Array.isArray(ids) || !ids.every(validID)) throw new Error();
      if(save) {
        if(!available || available.text!==draft.value) {reset();return;}
        checklist('save-list',Array.from(available.mapping,([label,{value}])=>[label,label+' → '+value]),'save-labels');
        $('save-options').hidden=false;
        note('Use only on your own Windows account. Other apps running as you may recover these values.');
      } else {
        if(!ids.length) {lock('No saved sets on this device.');return;}
        const matches=ids.filter(id=>draft.value.includes('~'+id+']'));
        $('record').add(new Option('Select a saved set',''));
        for(const id of ids) $('record').add(new Option((matches.includes(id)?'In draft · ':'')+id,id));
        if(matches.length===1) $('record').value=matches[0];
        $('saved-options').hidden=false;
        clearMatches();
        note(Array.from(draft.value).length>10000?'Shorten the draft to 10,000 characters before recovery.':
          matches.length?'Preview exact matches before restoring.':'No matching draft code found. Paste the version with saved codes to recover.');
      }
      $('vault-body').hidden=false;
    } catch {if(ticket===revision) {lock();note(unavailable,true);}}
  }
  $('choose-save').onclick=()=>open(true);
  $('manage').onclick=()=>open(false);
  $('save-labels').onclick=async event=>{
    if(!event.isTrusted || !active() || !available || available.text!==draft.value) return;
    const id=crypto.randomUUID().replaceAll('-','');
    let plan;
    try {plan=sealPlan(draft.value,available.mapping,new Set(selected('save-list')),id);}
    catch {note('Choose up to 100 valid labels. Leave space for draft codes within 10,000 characters.',true);return;}
    const ticket=++revision;
    $('save-options').hidden=true;
    $('save-list').replaceChildren();
    note('Encrypting selected labels…');
    try {
      const reply=await request('save',{id,entries:plan.entries});
      if(ticket!==revision || !active()) return;
      if(!reply.saved || available?.text!==draft.value) throw new Error();
      onSaved(plan.output,id,plan.entries.map(e=>e.label));
      note('Saved with Windows account protection. Review the new coded labels before copying.');
    } catch {
      if(ticket===revision) {lock();note('Save not confirmed. '+unavailable,true);}
    }
  };
  $('record').onchange=()=>{clearMatches();note();};
  $('unlock').onclick=async event=>{
    if(!event.isTrusted || !active()) return;
    clearMatches();
    const id=$('record').value, ticket=revision;
    source=draft.value;
    $('unlock').disabled=true;
    note('Checking this saved set…');
    try {
      const {entries}=await request('open',{id});
      if(ticket!==revision || !active()) return;
      if(source!==draft.value || id!==$('record').value) {lock();return;}
      items=recoveryItems(source,id,entries);
      if(!items.length) {clearMatches();note('No exact, unambiguous matches. Nothing restored.');return;}
      checklist('restore-list',items.map(({start,label,value},i)=>{
        const line=source.slice(0,start).split('\n').length;
        return [start,(i+1)+'. Line '+line+' · '+label+' → '+value];
      }),'restore');
      $('restore-options').hidden=false;
      note('Preview only. Your original draft stays unchanged.');
    } catch {
      if(ticket===revision) {clearMatches();note('Cannot open this record. It may be damaged, missing or protected under another account.',true);}
    }
  };
  $('restore').onclick=async event=>{
    if(!event.isTrusted || !active() || !items.length) return;
    const ticket=++revision,id=$('record').value;
    const approved=new Set(selected('restore-list').map(Number));
    $('restore').disabled=true;
    for(const box of $('restore-list').querySelectorAll('input')) box.disabled=true;
    try {
      // Confirm the set still exists and the approved proposal has not changed.
      const {entries}=await request('open',{id});
      if(ticket!==revision || !active()) return;
      if(source!==draft.value || id!==$('record').value ||
         JSON.stringify(recoveryItems(source,id,entries))!==JSON.stringify(items)) throw new Error();
      const text=restorePlan(source,items,approved);
      clearMatches();
      $('restored-text').textContent=text;
      $('restored').hidden=false;
      $('restored-text').focus();
      note('Restored '+approved.size+' selected occurrence'+(approved.size===1?'':'s')+' in this private view only.');
    } catch {
      if(ticket===revision) {clearMatches();note('Restoration unavailable. Check the saved set and output length, then preview again.',true);}
    }
  };
  $('forget').onclick=()=>{
    if(!active()) return;
    clearMatches();
    note();
    $('confirm-forget').hidden=false;
  };
  $('delete-record').onclick=async event=>{
    if(!event.isTrusted || !active() || $('confirm-forget').hidden) return;
    const id=$('record').value;
    lock();
    const ticket=revision;
    try {
      const {forgotten}=await request('forget',{id});
      if(ticket===revision) note(forgotten?'Saved set deleted.':'Saved set not found.');
    } catch {if(ticket===revision) note('Deletion not confirmed. Check the helper and try again.',true);}
  };
  return {reset,offer};
}
