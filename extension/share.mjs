const $=id=>document.getElementById(id);
const addressPattern=/^age1[a-z0-9]{58}$/;
const messages={
  busy:'Another file operation is running. Try again.',
  unavailable:'Sharing unavailable. Check the paired helper, dependencies and Windows account. No plaintext fallback.',
  address:'Invalid public address. Verify the full age address with your recipient.',
  fields:'Check your labels, values and the 8 KiB limit.',
  cannot_open:'Cannot open this file. Check the recipient key, file integrity and supported format. Nothing displayed.',
  locked:'The saved key could not be read. Check the Windows account and database before considering deletion.',
  missing:'No key found. Refresh to check your receiving address.',
  changed:'The receiving key changed. Refresh and verify the new address.'
};
let mode='send',version=0,preview=null,address=null,timer,working=false;
const state=(text,warn=false)=>{$('state').textContent=text;$('state').dataset.tone=warn?'warning':'';};
const error=e=>Object.hasOwn(messages,e?.message)?messages[e.message]:messages.unavailable;
async function request(operation,data={}) {
  const result=await chrome.runtime.sendMessage({type:'recipientFile',operation,...data});
  if(!result?.ok)throw Error(result?.error);
  return result.reply;
}
function values(id,fields) {
  $(id).replaceChildren();
  for(const {label,value} of fields) {
    const term=document.createElement('dt'),detail=document.createElement('dd');
    term.textContent=label;detail.textContent=value;detail.dir='auto';
    $(id).append(term,detail);
  }
}
function invalidate() {
  if(preview)state('Selection changed. Preview and approve again before downloading.');
  version++;
  preview=null;
  $('issue').textContent=$('export-status').textContent=$('target').textContent='';
  $('chosen').replaceChildren();
  $('preview').hidden=$('download').disabled=true;
  $('approved').checked=false;
}
function addField() {
  if($('fields').childElementCount>=12)return;
  invalidate();
  const row=document.createElement('div'),bar=document.createElement('div'),remove=document.createElement('button');
  row.className='field';bar.className='spread';
  const input=(parent,caption,type,limit)=>{
    const label=document.createElement('label'),node=document.createElement('input');
    node.type=type;node.autocomplete='off';node.spellcheck=false;
    node.autocapitalize='off';node.setAttribute('autocorrect','off');
    if(limit){node.maxLength=limit;label.append(caption,node);}
    else {label.className='check';label.append(node,caption);}
    parent.append(label);
  };
  input(bar,'Include this field','checkbox');
  remove.textContent='Remove';
  remove.onclick=()=>{row.remove();invalidate();$('add').disabled=false;};
  bar.append(remove);row.append(bar);
  input(row,'Field label','text',40);
  input(row,'Original value','text',2048);
  $('fields').append(row);
  $('add').disabled=$('fields').childElementCount>=12;
}
function selection() {
  const fields=[],labels=new Set();
  for(const row of $('fields').children) {
    const [include,key,entry]=row.querySelectorAll('input');
    if(!include.checked)continue;
    const label=key.value.trim(),value=entry.value;
    if(!/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/.test(label) || labels.has(label.toLowerCase()) ||
        !value.trim() || /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value))
      throw Error('fields');
    fields.push({label,value});labels.add(label.toLowerCase());
  }
  if(!fields.length)throw Error('empty');
  if(new TextEncoder().encode(JSON.stringify({format:'privacy-guardian-fields-v1',fields})).length>8192)throw Error('fields');
  const recipient=$('recipient').value.trim();
  if(!addressPattern.test(recipient))throw Error('address');
  if(!$('verified').checked || $('ending').value!==recipient.slice(-8))throw Error('verification');
  return {recipient,fields};
}
function clearFile(message='') {
  version++;
  if(address)state('Keep your private key on this device. Share only the public address.');
  $('file').value='';
  $('open').disabled=$('view').hidden=true;
  $('opened').replaceChildren();
  $('view-status').textContent=message;
}
function resetKey() {
  address=null;
  $('lose').checked=$('danger').open=false;
  $('address').textContent=$('key-status').textContent='';
  $('file').disabled=$('setup').disabled=$('delete').disabled=$('danger').hidden=$('public').hidden=true;
  clearFile();
}
function clear() {
  invalidate();
  $('recipient').value=$('ending').value='';
  $('verified').checked=false;
  $('fields').replaceChildren();addField();
  resetKey();
  state(mode==='send'?'Select fields and verify one recipient to create a file.':'Refresh to check this profile’s key.');
}
function idle() {
  clearTimeout(timer);
  timer=setTimeout(()=>{clear();state('Session cleared after two minutes. Any saved recipient key stays on this device.');},120000);
}
for(const type of ['input','keydown','pointerdown'])document.addEventListener(type,idle);
window.addEventListener('pagehide',()=>{clearTimeout(timer);clear();});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && mode==='receive' && $('file').files.length)clearFile('View cleared when you left this tab.');
});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&(changes.pairing || changes.recipientHandle?.oldValue)) {
    clear();
    if(changes.recipientHandle?.oldValue&&!changes.recipientHandle.newValue) {
      state('Key removed from this profile. Exported copies remain. Refresh to set up another address.');
      $('key-status').textContent='Key removed from this profile. Exported copies remain.';
    } else state('Local connection or key changed. Check again before sharing.',true);
  }
});
$('clear').onclick=()=>{clear();state('Session cleared. Any saved key stays on this device.');};
$('add').onclick=addField;
$('send').oninput=e=>{
  if(e.target===$('approved'))return;
  state('Select fields and verify one recipient to create a file.');
  invalidate();
  if(e.target===$('recipient')){$('ending').value='';$('verified').checked=false;}
  if(e.target===$('ending'))$('verified').checked=false;
};
$('review').onclick=()=>{
  invalidate();
  try {
    preview=selection();
    $('target').textContent=preview.recipient;
    values('chosen',preview.fields);
    const n=preview.fields.length;
    state(n+(n===1?' field selected.':' fields selected.')+' Review the full address and exact values before downloading.');
    $('preview').hidden=false;
    $('preview').scrollIntoView({block:'nearest'});
  } catch(e) {
    $('issue').textContent=e.message==='empty'?'Select at least one field.':
      e.message==='verification'?'Confirm the last eight characters and verify the full address independently.':error(e);
  }
};
$('cancel').onclick=()=>{invalidate();state('Export cancelled. Clear session to discard the entries.');};
$('approved').onchange=()=>{$('download').disabled=!preview||!$('approved').checked||working;};
$('download').onclick=async event=>{
  if(!event.isTrusted||working||!preview||!$('approved').checked)return;
  const token=version,plan=preview;
  working=true;
  $('download').disabled=true;
  $('approved').disabled=true;
  $('export-status').textContent='Encrypting locally…';
  try {
    if(JSON.stringify(selection())!==JSON.stringify(plan))return invalidate();
    const {content}=await request('export',plan);
    if(token!==version||!$('approved').checked||document.hidden)return;
    if(JSON.stringify(selection())!==JSON.stringify(plan))return invalidate();
    const bytes=Uint8Array.from(atob(content),c=>c.charCodeAt(0));
    if(bytes.length>24576 || !new TextDecoder().decode(bytes.slice(0,32)).startsWith('age-encryption.org/v1\n-> X25519 '))throw Error();
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    const link=document.createElement('a');
    link.href=url;link.download='private-fields.age';
    try {link.click();} finally {setTimeout(()=>URL.revokeObjectURL(url),30000);}
    clear();state('Encrypted download requested. Check your downloads. Entries cleared. Nothing sent.');
  } catch(e) {
    if(token===version){$('export-status').textContent=error(e);state(error(e),true);}
  } finally {
    working=false;
    $('approved').disabled=false;
    if(token===version) {
      $('approved').checked=false;
      if($('export-status').textContent==='Encrypting locally…')$('export-status').textContent='Export cancelled. Review again.';
    }
    $('download').disabled=!preview||!$('approved').checked;
  }
};
async function keyAction(operation) {
  if(mode!=='receive'||(operation==='delete'&&!$('lose').checked))return;
  const previous=address;
  resetKey();
  const token=version;
  state('Keep your private key on this device. Share only the public address.');
  $('key-status').textContent='Checking local key…';
  try {
    const result=await request(operation,operation==='delete'?{address:previous}:{});
    if(token!==version)return;
    if(result.deleted) {
      $('setup').disabled=false;
      $('key-status').textContent='Key removed from this profile. Exported copies remain.';
    } else if(result.address===null) {
      $('setup').disabled=false;
      $('key-status').textContent='No recipient key in this profile.';
    } else if(addressPattern.test(result.address)) {
      address=result.address;
      $('key-status').textContent='Ready to receive on this device.';
      $('address').textContent=address;
      $('public').hidden=$('danger').hidden=$('file').disabled=false;
    } else throw Error();
  } catch(e) {
    if(token!==version)return;
    state(error(e),true);
    $('key-status').textContent=error(e);
    if(e.message==='locked')$('danger').hidden=false;
  }
}
for(const [id,op] of [['refresh','status'],['setup','create'],['delete','delete']])$(id).onclick=()=>keyAction(op);
$('lose').onchange=()=>{$('delete').disabled=!$('lose').checked;};
$('close').onclick=()=>clearFile('File and view cleared. The encrypted file remains on disk.');
$('file').onchange=()=>{
  version++;
  state('Choose a file and verify its source before opening.');
  $('opened').replaceChildren();
  $('view').hidden=true;
  const file=$('file').files[0];
  $('open').disabled=!address||!file?.size||file.size>24576||!file.name.toLowerCase().endsWith('.age');
  $('view-status').textContent=$('open').disabled?'Choose a .age file up to 24 KiB.':'Ready. The file has not been opened.';
};
$('open').onclick=async event=>{
  const file=$('file').files[0];
  if(!event.isTrusted || $('open').disabled || !address || !file)return;
  const token=++version;
  $('open').disabled=true;
  $('view-status').textContent='Opening locally…';
  try {
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(version!==token)return;
    if(bytes.length!==file.size || bytes.length>24576)throw Error('cannot_open');
    const {fields}=await request('open',{address,content:btoa(String.fromCharCode(...bytes))});
    if(token!==version || document.hidden)return;
    values('opened',fields);
    $('view').hidden=false;
    state('File opened for local viewing. Clear the view when finished.');
    $('view-status').textContent='Opened on this device. Sender identity unverified.';
    $('view').scrollIntoView({block:'nearest'});
  } catch(e) {
    if(token===version){clearFile(error(e));state(error(e),true);}
  }
};
for(const next of ['send','receive'])$(next+'-mode').onclick=()=>{
  if(mode===next)return;
  if(mode==='send' && [...$('send').querySelectorAll('input,textarea')].some(
    node=>node.type==='checkbox'?node.checked:node.value
  ) && !confirm('Switch to receiving? This clears your entered fields and recipient details.'))return;
  mode=next;clear();
  for(const m of ['send','receive']) {
    $(m).hidden=m!==mode;
    $(m+'-mode').setAttribute('aria-pressed',String(mode===m));
  }
  if(mode==='receive')keyAction('status');
};
clear();idle();
