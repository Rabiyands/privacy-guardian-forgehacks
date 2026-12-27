import {planDraft,reviewedFindings,retainedLabels} from './composer-plan.mjs';
import {key,readRules,scopeOptions,normal,recommend} from './protection.mjs';
import {setupRecovery} from './recovery.mjs';

const $=id=>document.getElementById(id);
const draft=$('draft');
const sample='Customer: Mira Zafri\nAlias: @mira_77\nCompany: Bayu Cloud Sdn Bhd\nCustomer ID: CX-90813\nEmail: demo@example.test\nReply to demo@example.test\nHTTP 502 on /checkout';
let purpose='engineering', version=0, result=null, plan=null, original='', previous=null, mapping=new Map();
const choices=()=>Array.from($('findings').querySelectorAll('select'),s=>s.value);
let generated=new Set();
let copyScan=null;
let reviewedVersion=null;
let ruleStore=null;
const recovery=setupRecovery(draft,(output,id,saved)=>{
  previous=null;
  for(const label of saved) {
    generated.delete(label);
    generated.add(label.slice(0,-1)+'~'+id+']');
  }
  mapping.clear();
  draft.value=output;
  scan(true);
});
function status(message,warning=false) {
  $('status').textContent=message;
  if(warning) $('status').dataset.tone='warning';
  else delete $('status').dataset.tone;
}
function discardPreview() {
  recovery.reset();
  version++;
  reviewedVersion=null;
  plan=null;
  $('preview').textContent=$('copied').textContent='';
  $('output').hidden=true;
  $('approve').checked=false;
  $('accept-limited').checked=false;
  $('limited-approval').hidden=$('copy-skipped').hidden=true;
  $('copy-coverage').hidden=true;
  $('copy-coverage').textContent='';
  $('copy').disabled=true;
}
function reset(typed=false) {
  discardPreview();
  if(typed) {
    previous=null;
    mapping.clear();
    generated.clear();
  }
  result=null;
  original='';
  $('results').hidden=true;
  $('findings').replaceChildren();
  $('undo').disabled=!previous;
  const size=Array.from(draft.value).length;
  $('length').textContent=size.toLocaleString()+' / 10,000 characters';
  $('example').hidden=!!size;
  $('check').disabled=!ruleStore || !size || size>10000;
  $('check').textContent='Check draft';
  status(size>10000?'Shorten the draft to 10,000 characters. Nothing checked.':
    size?'Check the current draft before previewing.':'Add text or try the fictional ticket to see suggestions.',size>10000);
}
function clear() {
  draft.value='';
  reset(true);
}
function setPurpose(next) {
  purpose=next;
  if(next!=='custom') $('custom-purpose').value='';
  for (const id of ['engineering','ai']) $(id).setAttribute('aria-pressed',String(id===next));
  $('purpose').textContent=next==='engineering'?
    'Keep error codes and routes. Replace customer details and decide if the company helps reproduce the issue.':
    'Replace names and organisations. Remove secrets and read for unique clues that could still identify someone.';
  discardPreview();
  if(result) render();
}
function render() {
  const {findings,mode,configuration_source}=result;
  const limited=mode!=='hybrid';
  const coverage=limited?(mode==='javascript_fallback'?'Limited · JavaScript fallback. ':'Limited · structured checks only. ')+
    'Names, organisations and places were not checked. Review them yourself or reconnect the helper and check again.':
    'Hybrid · local rules and language model. Checks can miss details.';
  const skipped=result.skipped.length?' Off in settings · '+result.skipped.map(k=>PrivacyGuardianUI.names[k]).join(', ')+'.':'';
  status(coverage+skipped+(configuration_source==='cached'?' Using cached settings.':configuration_source==='bundled'?' Using default settings.':''),
    limited || result.skipped.some(k=>k!=='identity' && k!=='passport'));
  $('results').hidden=false;
  $('check').disabled=false;
  $('check').textContent='Check again';
  $('count').textContent=findings.length?findings.length+(findings.length===1?' finding':' findings'):
    (limited?'No structured matches':'No matches in enabled checks')+' · Review the text yourself';
  const list=$('findings');
  list.replaceChildren();
  const chars=Array.from(original);
  findings.forEach((f,index)=>{
    const scope=purpose==='custom'?$('custom-purpose').value:purpose==='ai'?'External AI':'Engineering';
    const {action,advice,matches}=recommend(f.category,scope,$('destination').value,ruleStore.rules);
    const row=document.createElement('div'), head=document.createElement('div');
    row.className='finding';
    head.className='spread';
    const name=document.createElement('label'), select=document.createElement('select');
    name.htmlFor=select.id='choice-'+index;
    const kind=PrivacyGuardianReview.isReference(f)?'Customer reference':
      f.evidence.some(e=>e.rule_id==='ner.support_alias')?'Customer alias':PrivacyGuardianUI.names[f.category];
    name.textContent=(index+1)+'. '+kind;
    for(const [key,title] of [['label','Use label'],['mask','Mask'],['remove','Remove'],['keep','Keep']])
      select.add(new Option(title,key));
    select.value=action;
    select.onchange=discardPreview;
    head.append(name,select);
    const value=document.createElement('p');
    value.textContent=chars.slice(f.start,f.end).join('');
    const details=document.createElement('details'), summary=document.createElement('summary');
    summary.textContent='Why this?';
    details.append(summary, ...f.explanation_keys.map(key=>result.explanations[key].reason+' '), matches.length?
      'The strongest matching treatment or built-in default wins.':advice);
    row.append(head,value,details);
    if(matches.length) {
      const reason=document.createElement('div');
      reason.className='rule-source';
      reason.textContent='Matched · '+matches.join(' / ');
      row.append(reason);
    }
    list.append(row);
  });
}
async function scan(afterEdit=false,kept=0) {
  reset();
  if ($('check').disabled) return;
  const token=version;
  original=draft.value;
  $('check').disabled=true;
  status('Checking on this device…');
  let reply;
  try {
    // A settings change may dismiss the approval before its last scan
    // returns. Do not race the single local model worker on the next check.
    if(copyScan) await copyScan.catch(()=>{});
    if(token!==version) return;
    reply=await chrome.runtime.sendMessage({type:'composerScan',text:original});
    if(token!==version) return;
    if(!reply?.ok || draft.value!==original) throw new Error();
    result={...reply,findings:reviewedFindings(original,reply.findings,generated)};
    render();
    if(!afterEdit && matchMedia('(max-width: 1050px)').matches) $('status').focus();
    if(afterEdit) {
      $('output').hidden=false;
      $('preview-title').textContent='Rechecked output';
      $('preview').textContent=original;
      const limited=reply.mode!=='hybrid';
      const skipped=reply.skipped.some(k=>k!=='identity' && k!=='passport');
      const count=result.findings.length;
      $('summary').textContent=(kept?kept+' kept unchanged. ':'')+
        (count?count+' remaining findings from enabled checks. ':
          limited?'No structured matches. ':'No matches in enabled checks. ')+
        'Checks can miss sensitive text. Read the entire output before copying.';
      reviewedVersion=token;
      $('copy-skipped').hidden=!reply.skipped.length;
      $('copy-skipped').firstElementChild.textContent=reply.skipped.length?'Not checked · '+reply.skipped.map(k=>PrivacyGuardianUI.names[k]).join(', ')+'.':'';
      $('copy-coverage').hidden=$('limited-approval').hidden=!limited;
      $('copy-coverage').textContent=limited?'Limited check. Names, organisations and places were not checked and may still be in your text.':'';
      $('approval-text').textContent=skipped?'I reviewed this output for the unchecked categories listed above.':'I reviewed this exact output and the limits of the check.';
      $('apply').hidden=true;
      $('approval').hidden=$('copy').hidden=false;
      recovery.offer(mapping);
      $('preview-title').focus();
    }
  } catch {
    if(token!==version) return;
    reset();
    status(reply?.error==='disabled'?'Turn on protection in the popup, then check again.':
      'Check failed. Remaining findings are unknown. Retry or check the extension connection.',true);
    $('status').focus();
  }
}
$('preview-button').onclick=()=>{
  if(!result || draft.value!==original) {reset(true);return;}
  discardPreview();
  const selected=choices();
  try {plan={...planDraft(original,result.findings,selected,mapping,generated),selected};}
  catch(error) {
    status(error.message==='unverified_edit'?
      'Could not verify removal. Check for a repeated value or a partial match. Edit the draft manually and check again.':
      'Could not build the preview. Check the selections and the 10,000 character limit.',true);
    $('status').focus();
    return;
  }
  $('preview-title').textContent='Preview';
  $('preview').textContent=plan.output;
  $('summary').textContent=plan.output?plan.kept+(plan.kept===1?' finding':' findings')+' kept unchanged. Review the preview before applying.':'This would leave an empty draft. Choose a different edit.';
  $('output').hidden=false;
  $('apply').hidden=false;
  $('apply').disabled=!plan.output;
  $('approval').hidden=$('copy').hidden=true;
  $('preview-title').focus();
};
$('apply').onclick=()=>{
  if(!plan || draft.value!==original) {reset(true);return;}
  const current=choices();
  if(!result || !plan.output || $('preview').textContent!==plan.output ||
     current.length!==plan.selected.length || current.some((c,i)=>c!==plan.selected[i])) {
    discardPreview();status('The preview changed. Review your choices and preview again.',true);return;
  }
  const {kept,output}=plan;
  if(original!==plan.output) previous={text:original,mapping,generated};
  draft.value=output;
  if(draft.value!==output) {
    draft.value=original;reset();status('Could not confirm the edit. Check the draft again.',true);return;
  }
  mapping=plan.mapping;
  generated=plan.generated;
  scan(true,kept);
};
function approved() {
  return reviewedVersion===version && !!result && $('approve').checked &&
    (result.mode==='hybrid' || $('accept-limited').checked);
}
$('approve').onchange=$('accept-limited').onchange=()=>{$('copy').disabled=!approved();};
$('copy').onclick=async event=>{
  const token=version;
  const current=()=>version===token && approved() && draft.value===original &&
    !$('copy').hidden && $('preview').textContent===original;
  if(!event.isTrusted || $('copy').getAttribute('aria-busy')==='true') return;
  if(!current()) {reset(true);status('The draft or preview changed. Check again before copying.',true);return;}
  $('copy').setAttribute('aria-busy','true');
  $('copy').disabled=true;
  try {
    // A helper may go offline or recover without changing the settings stamp.
    copyScan=chrome.runtime.sendMessage({type:'composerScan',text:original});
    const fresh=await copyScan;
    if(!current()) return;
    if(!fresh?.ok || fresh.mode!==result.mode || fresh.configuration_stamp!==result.configuration_stamp ||
        JSON.stringify(reviewedFindings(original,fresh.findings,generated))!==JSON.stringify(result.findings)) {
      reset();status('Coverage or settings changed, or protection is off. Check again before copying.',true);return;
    }
    const valid=await chrome.runtime.sendMessage({type:'composerValidate',stamp:result.configuration_stamp});
    if(!current()) return;
    if(!valid?.ok || (await readRules()).revision!==ruleStore?.revision) {reset();status('Settings changed or protection is off. Check again.',true);return;}
    if(!current()) return;
    await navigator.clipboard.writeText(original);
    if(current()) {
      $('copied').textContent='Reviewed text copied.';
      $('approve').checked=false;
      $('accept-limited').checked=false;
    }
  } catch {
    if(current()) {
      $('approve').checked=$('accept-limited').checked=false;
      $('copied').textContent='Could not confirm or copy. Check again before copying.';
    }
  } finally {
    copyScan=null;
    $('copy').removeAttribute('aria-busy');
    $('copy').disabled=!approved();
  }
};
$('undo').onclick=()=>{
  if(!previous) return;
  draft.value=previous.text;
  mapping=previous.mapping;
  generated=previous.generated;
  previous=null;
  scan();
};
// Only native single-range edits establish which labels stayed in place.
// Bulk replacements, history, composition and missing events fail open
// for detection. All edits invalidate the review and clear the mapping.
let edit=null;
draft.onbeforeinput=event=>{
  edit=null;
  if(!generated.size || !event.isTrusted || event.isComposing ||
    !['insertText','insertLineBreak','insertFromPaste','deleteByCut','deleteContentBackward','deleteContentForward'].includes(event.inputType))return;
  const snapshot={before:draft.value,start:draft.selectionStart,end:draft.selectionEnd,type:event.inputType};
  edit=snapshot;
  setTimeout(()=>{if(edit===snapshot)edit=null;},0);
};
draft.oninput=event=>{
  let retained=new Set();
  if(edit && event.isTrusted && !event.isComposing && event.inputType===edit.type) {
    // Chromium can emit several input events for one multiline insertion.
    // They already expose the final textarea value on the first event.
    if(edit.after===draft.value)return;
    let {before,start,end,type}=edit;
    const removed=before.length-draft.value.length;
    if(start===end && removed>0) {
      if(type==='deleteContentBackward')start-=removed;
      if(type==='deleteContentForward')end+=removed;
    }
    if(edit.after===undefined)retained=retainedLabels(before,draft.value,start,end,generated);
    edit.after=draft.value;
  } else edit=null;
  reset(true);
  generated=retained;
};
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && changes[key]) {loadRules(true);return;}
  if(area==='local' && result && (changes.enabled || changes.pairing || changes.configuration_cache)) {
    reset();
    status('Settings changed or protection is off. Check again.',true);
  }
});
let ruleLoad=0;
async function loadRules(changed) {
  const request=++ruleLoad;
  ruleStore=null;
  reset();
  try {
    const data=await readRules();
    if(request!==ruleLoad)return;
    ruleStore=data;
    const {purposes,destinations}=scopeOptions(data.rules);
    const custom=purposes.filter(name=>!['engineering','external ai'].includes(normal(name)));
    $('custom-purpose').replaceChildren(new Option('Use preset',''),...custom.map(x=>new Option(x,x)));
    $('destination').replaceChildren(new Option('Unspecified',''),...destinations.map(x=>new Option(x,x)));
    $('purpose-options').hidden=!custom.length;
    $('destination-options').hidden=!destinations.length;
    $('scope').hidden=!custom.length && !destinations.length;
    $('rule-state').textContent=data.rules.filter(r=>r.enabled).length+' enabled';
    reset();
    setPurpose(purpose==='custom'?'ai':purpose);
    if(changed) status('Protection rules changed. Choose your audience again and recheck.',true);
  } catch {
    $('rule-state').textContent='Unavailable. Reload before checking.';
    $('example').disabled=true;
  }
}
for(const id of ['custom-purpose','destination']) $(id).onchange=()=>{
  if(!result) reset();
  setPurpose($('custom-purpose').value?'custom':purpose==='custom'?'ai':purpose);
};
$('check').onclick=()=>scan();
$('example').onclick=()=>{draft.value=sample;scan();};
$('clear').onclick=()=>{clear();draft.focus();};
for(const id of ['engineering','ai']) $(id).onclick=()=>{
  if(id===purpose) return;
  if(!result) reset();
  setPurpose(id);
};
window.addEventListener('pagehide',clear);
window.addEventListener('pageshow',e=>{if(e.persisted) clear();});
clear();
await loadRules(false);
// In-memory, one-use handoff from an extension-owned inspector tab.
if(ruleStore) {
  const token=version;
  const port=chrome.runtime.connect({name:'inspector-handoff'});
  const stop=setTimeout(()=>port.disconnect(),8000);
  port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;clearTimeout(stop);});
  port.onMessage.addListener(message=>{
    port.disconnect();
    clearTimeout(stop);
    if(token!==version || draft.value || typeof message?.reviewText!=='string' ||
        !message.reviewText.trim() || Array.from(message.reviewText).length>10000) return;
    draft.value=message.reviewText;
    reset(true);
    scan();
  });
}
