const $=id=>document.getElementById(id);
const limits={
  txt:'UTF-8 text only. Line endings are normalised. Other encodings and binary contents are unsupported.',
  csv:'UTF-8 CSV source as text. The helper can also pair cells with first-row headers for comma-separated data. No formula evaluation. Other delimiters and column meanings can be missed.',
  docx:'Main document paragraphs and selected core properties. Tables may lose layout. No headers, footers, notes, comments, revision history, embedded files or pictures.',
  pptx:'Slide text runs and selected core properties. Reading order can change. No speaker notes, masters, charts or images.',
  xlsx:'Stored non-formula cell values, including hidden sheet parts, and selected core properties. No formula results, formatting, charts, comments or exact cell layout.',
  pdf:'Up to 20 pages of extractable text and selected Info properties. No OCR, forms, annotation contents, attachments or guarantees of reading order.',
  jpeg:'Header and selected device, author and description tags. Checks for a GPS tag without reading coordinates. No pixels, OCR, full EXIF, thumbnails or XMP review.',
  png:'Header, selected text and EXIF tags only. Later chunks, XMP, embedded profiles and image content may be missed. No OCR.'
};
const errors={
  size:'File is empty or exceeds 4 MiB.',
  unsupported:'Unsupported file type. Choose a listed format.',
  encoding:'Expected UTF-8 plain text. Binary content and other encodings are unsupported.',
  encrypted:'Encrypted PDF. Password-protected content is unsupported.',
  macros:'Macro-enabled documents are unsupported.',
  limit:'A text, metadata, archive, page or resource limit was reached. Try a smaller file.',
  disabled:'Turn on protection first.',
  helper:'Connect the paired helper and try again.',
  busy:'Another inspection is running. Try again.',
  timeout:'The eight-second reader limit was reached.',
  dependencies:'Install the helper dependencies and restart it.',
  unreadable:'The file could not be parsed within the safety limits. Check its format or try a smaller file.'
};
const info=(message,warn=false)=>{$('state').textContent=message;$('state').dataset.tone=warn?'warning':'';};
const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
const initial=$('limits').textContent;
let version=0,parts=[],child=null,waiting=null;
function revoke() {
  child=null;
  clearTimeout(waiting);
  $('confirm').checked=false;
  $('open').disabled=true;
  $('handoff').textContent='';
}
function clear(reset=true) {
  version++;
  revoke();
  parts=[];
  $('source').replaceChildren();
  $('notes').replaceChildren();
  $('scope').textContent='';
  $('parts').replaceChildren();
  $('transfer').hidden=$('results').hidden=true;
  $('cancel').textContent='Clear';
  if(reset) {$('file').value='';$('limits').textContent=initial;}
  $('inspect').disabled=!$('file').files.length;
}
function format(file) {
  const ext=/\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase();
  return ext==='jpg'?'jpeg':ext;
}
function validate(file) {
  if(!file?.size || file.size>4194304) throw Error('size');
  if(!Object.hasOwn(limits,format(file))) throw Error('unsupported');
}
$('file').onchange=()=>{
  clear(false);
  const file=$('file').files[0];
  $('limits').textContent=initial;
  if(!file) return info('No file selected.');
  try {
    validate(file);
    $('limits').textContent=limits[format(file)];
    info('Ready · '+file.size.toLocaleString()+' bytes. Nothing checked yet.');
  } catch(e) {$('inspect').disabled=true;info(errors[e.message]+' Nothing checked.',true);}
};
function encode(bytes) {
  const chunks=[];
  for(let i=0;i<bytes.length;i+=16384) chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
  return btoa(chunks.join(''));
}
async function parse(bytes,fmt) {
  const response=await chrome.runtime.sendMessage({type:'inspectExtract',format:fmt,content:encode(bytes)});
  if(!response?.ok) throw Error(response?.error||'helper');
  const data=response.reply;
  if(data?.error) throw Error(data.error);
  if(typeof data?.text!=='string'||typeof data.metadata!=='string'||typeof data.scope!=='string'||
      !Array.isArray(data.notes)||Array.from(data.text).length>10000||Array.from(data.metadata).length>3000)
    throw Error('unreadable');
  return data;
}
function renderPart(part,reply) {
  const {text,label}=part, chars=Array.from(text);
  const row=el('article',''),summary=el('p',''),pre=el('pre',''),list=el('ul','');
  row.className='inspection';
  row.append(el('h3',label+' · '+chars.length+' characters'),summary);
  pre.dir='auto';
  if(!reply?.ok) {
    summary.className='notice';
    summary.dataset.tone='warning';
    summary.textContent='Check failed. Findings unknown. Retry before sharing.';
    pre.textContent=text;
  } else {
    const limited=reply.mode!=='hybrid';
    const count=reply.findings.length;
    summary.textContent=(limited?'Limited · '+(reply.mode==='javascript_fallback'?'browser fallback':'structured only')+
      '. Names, organisations and places were not checked. ':'Hybrid · local rules and model. ')+
      (count?count+(count===1?' finding.':' findings.'):'No matches in completed checks. ')+
      (reply.skipped.length?' Off in settings · '+reply.skipped.map(k=>PrivacyGuardianUI.names[k]).join(', ')+'.':'');
    summary.className='notice';
    if(limited) summary.dataset.tone='warning';
    let cursor=0;
    for(const f of reply.findings) {
      const mark=el('mark',chars.slice(f.start,f.end).join(''));
      mark.title=PrivacyGuardianUI.names[f.category];
      pre.append(chars.slice(cursor,f.start).join(''),mark);
      list.append(el('li',mark.title+' · '+f.start+'–'+f.end));
      cursor=f.end;
    }
    pre.append(chars.slice(cursor).join(''));
  }
  row.append(pre);
  if(list.childElementCount) {
    const details=el('details','');
    details.append(el('summary','Finding categories and character ranges'),list);
    row.append(details);
  }
  $('parts').append(row);
}
$('inspect').onclick=async()=>{
  clear(false);
  const token=version,file=$('file').files[0];
  $('inspect').disabled=true;$('cancel').textContent='Cancel inspection';
  info('Reading locally…');
  try {
    validate(file);
    const fmt=format(file);
    if(['txt','csv'].includes(fmt)&&file.size>40003) throw Error('limit');
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(token!==version)return;
    if(bytes.length!==file.size) throw Error('size');
    const sections=[],notes=[];
    let scope=fmt.toUpperCase()+' · UTF-8 source';
    if(fmt==='txt'||fmt==='csv') {
      let text;
      try {text=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\r\n?/g,'\n');}
      catch {throw Error('encoding');}
      if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw Error('encoding');
      if(Array.from(text).length>10000) throw Error('limit');
      if(text.trim()) sections.push({text,label:'Source text'});
      if(fmt==='csv') {
        try {
          const parsed=await parse(bytes,fmt);
          if(parsed.text.trim()) sections.unshift({text:parsed.text,label:parsed.scope});
          else notes.push('No data cells under the first row. Only source text was checked.');
        } catch {notes.push('Header-based check unavailable. Only literal CSV text was inspected. Values without labels may be missed.');}
        if(/(?:^|[,\n])\s*"?[=+@-]/.test(text)) notes.push('Possible spreadsheet formula or signed value. Never open untrusted cells as formulas.');
      }
    } else {
      const parsed=await parse(bytes,fmt);
      scope=parsed.scope;
      notes.push(...parsed.notes);
      if(parsed.text.trim()) sections.push({label:'Extracted text',text:parsed.text});
      else notes.push('No readable body text. Scanned images and pictures are unchecked.');
      if(parsed.metadata.trim()) sections.push({label:'Selected metadata',text:parsed.metadata,metadata:true});
      else notes.push('No selected metadata extracted. Other properties may still be present.');
    }
    if(token!==version)return;
    $('scope').textContent=scope;
    $('notes').replaceChildren(...notes.map(note=>el('li',note)));
    let failed=false,limited=false;
    for(const part of sections) {
      info('Checking '+part.label.toLowerCase()+'…');
      const reply=await chrome.runtime.sendMessage({type:'inspectScan',text:part.text}).catch(()=>null);
      if(token!==version)return;
      if(!reply?.ok) failed=true;
      if(reply?.mode!=='hybrid') limited=true;
      renderPart(part,reply);
    }
    $('results').hidden=false;
    if(!sections.length || failed) {
      info(failed?'Incomplete check. Retry before sharing. No transfer available.':'No readable text to scan. Content remains unchecked.',true);
      return;
    }
    parts=sections.filter(p=>!p.metadata);
    $('source').replaceChildren(...parts.map((p,i)=>new Option(p.label,String(i))));
    $('transfer').hidden=!parts.length;
    info((limited?'Limited check. ':'Selected checks completed. ')+'Only the text shown below was scanned. Review it yourself. The original file is unchanged.',true);
  } catch(e) {
    if(token===version) info((errors[e.message]||errors.unreadable)+' Inspection incomplete. No transfer available.',true);
  } finally {
    if(token===version){$('inspect').disabled=false;$('cancel').textContent='Clear';}
  }
};
$('source').onchange=revoke;
$('confirm').onchange=()=>{$('open').disabled=!$('confirm').checked;};
$('open').onclick=e=>{
  if(!e.isTrusted||!$('confirm').checked||!parts[$('source').selectedIndex])return;
  $('open').disabled=true;
  child=chrome.tabs.create({url:chrome.runtime.getURL('composer.html')}).catch(()=>null);
  $('handoff').textContent='Waiting for Composer…';
  waiting=setTimeout(()=>{revoke();$('handoff').textContent='No handoff confirmed. Allow the new tab and retry.';},8000);
};
chrome.runtime.onConnect.addListener(async port=>{
  const sender=port.sender,pending=child;
  if(!pending || port.name!=='inspector-handoff' || sender?.id!==chrome.runtime.id ||
      sender.url!==chrome.runtime.getURL('composer.html') || sender.frameId!==0 ||
      sender.origin!==location.origin || !Number.isInteger(sender.tab?.id)) return;
  const tab=await pending;
  if(pending!==child || tab?.id!==sender.tab.id || !$('confirm').checked)return;
  try {
    port.postMessage({reviewText:parts[$('source').selectedIndex].text});
    revoke();
    $('handoff').textContent='Text passed to Composer for a fresh check. Review the result there.';
  } catch {revoke();$('handoff').textContent='Handoff failed. Try again.';}
});
$('cancel').onclick=()=>{clear();info('Cleared. No file retained by Inspector.');};
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && (changes.enabled||changes.pairing||changes.configuration_cache?.oldValue)) {
    clear(false);info('Settings changed. Inspect again.',true);
  }
});
window.addEventListener('pagehide',()=>clear());
