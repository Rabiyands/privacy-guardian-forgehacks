import {key,readRules,saveRules,validate,treatments,scopeOptions} from './protection.mjs';
import {samples} from './activity-data.mjs';
import {setupTesting} from './testing.mjs';

const $=id=>document.getElementById(id);
const names=PrivacyGuardianUI.names;
let store,editing=-1,previous=null,pending=null,saving=false,stale=false;
let dirty=false;
function changed() {
  dirty=true;
  cancel();
  note('Unsaved rule. You can test it before saving.');
}
function mayReplace() {
  return !dirty || confirm('Discard the unsaved changes in the rule editor?');
}
$('rule').addEventListener('input',changed);
window.addEventListener('beforeunload',event=>{
  if(dirty) {event.preventDefault();event.returnValue='';}
});
const categories=Object.keys(samples);
function note(text,error=false) {
  $('feedback').textContent=text;
  $('feedback').className=text?'notice':'';
  $('feedback').dataset.tone=error?'warning':'';
}
function addRow(category='email',action='mask') {
  const row=document.createElement('div'),type=document.createElement('select'),
    choice=document.createElement('select'),drop=document.createElement('button');
  row.className='treatment';
  type.setAttribute('aria-label','Category');
  choice.setAttribute('aria-label','Treatment');
  for(const c of categories) type.add(new Option(names[c],c));
  type.value=category;
  function choices() {
    choice.replaceChildren();
    for(const [value,name] of Object.entries(treatments))
      if(type.value!=='credential' || value==='remove') choice.add(new Option(name,value));
    choice.value=type.value==='credential'?'remove':action;
  }
  type.onchange=choices;
  choices();
  drop.type='button';
  drop.textContent='×';
  drop.setAttribute('aria-label','Remove category');
  drop.onclick=()=>{row.remove();$('add').disabled=false;changed();$('add').focus();};
  row.append(type,choice,drop);
  $('treatments').append(row);
  $('add').disabled=$('treatments').childElementCount>=categories.length;
}
function edit(index=-1) {
  dirty=false;
  editing=index;
  const data=store.rules[index];
  $('rule').reset();
  $('editor-title').textContent=data?'Edit rule':'New rule';
  $('rule-name').value=data?.name??'';
  $('rule-purpose').value=data?.purpose??'';
  $('rule-destination').value=data?.destination??'';
  $('enabled').checked=data?.enabled??false;
  $('treatments').replaceChildren();
  const requested=location.hash.slice(1);
  const category=categories.includes(requested)?requested:'email';
  const treatment=['identity','passport','payment_card'].includes(category)?'remove':
    ['custom_term','organisation','person'].includes(category)?'label':'mask';
  for(const [c,a] of Object.entries(data?.treatments??{[category]:treatment})) addRow(c,a);
  note('');
  cancel();
}
function proposal(simulate=false) {
  const treatments={};
  for(const row of $('treatments').children) {
    const [c,a]=row.querySelectorAll('select');
    if(Object.hasOwn(treatments,c.value)) throw new Error('Choose each category only once in a rule.');
    treatments[c.value]=a.value;
  }
  const rule={name:$('rule-name').value.trim() || (simulate?'Proposed rule':''),purpose:$('rule-purpose').value.trim(),
    destination:$('rule-destination').value.trim(),treatments,enabled:$('enabled').checked};
  const list=store.rules.slice();
  list[editing<0?list.length:editing]=rule;
  return validate(list);
}
function render() {
  const active=store.rules.filter(r=>r.enabled);
  $('active-count').textContent=active.length+' enabled';
  $('defaults').disabled=!active.length;
  $('undo').disabled=!previous;
  $('save').disabled=false;
  const scope=scopeOptions(store.rules);
  for(const id of ['purposes','destinations']) $(id).replaceChildren(...scope[id].map(name=>new Option(name,name)));
  $('saved').replaceChildren();
  if(!store.rules.length) $('saved').textContent='Using Composer defaults. Save a rule to customise your next draft.';
  store.rules.forEach((r,i)=>{
    const item=document.createElement('article'),title=document.createElement('h3'),sub=document.createElement('p'),
      detail=document.createElement('p'),actions=document.createElement('div');
    item.className='rule-item';
    title.textContent=r.name;
    sub.className='hint';
    sub.textContent=(r.purpose||'Any purpose')+' → '+(r.destination||'Any destination');
    detail.textContent=Object.entries(r.treatments).map(([c,a])=>names[c]+' · '+treatments[a]).join(' / ');
    actions.className='actions';
    const state=document.createElement('span');
    state.textContent=r.enabled?'Enabled':'Off';
    state.className='step-label';
    title.append(state);
    const button=(text,handler)=>{
      const b=document.createElement('button');
      b.textContent=text;
      b.onclick=handler;
      actions.append(b);
    };
    button('Edit',()=>{if(mayReplace()){edit(i);$('rule-name').focus();}});
    button('Test',()=>{if(mayReplace()){edit(i);location.hash='test';}});
    button(r.enabled?'Disable':'Enable',()=>commit(store.rules.map((x,j)=>i===j?{...x,enabled:!x.enabled}:x)));
    button('Delete',()=>confirmChange('Delete “'+r.name+'”?',store.rules.filter((_,j)=>i!==j)));
    item.append(title,sub,detail,actions);
    $('saved').append(item);
  });
}
function cancel(){pending=null;$('confirm').hidden=true;}
function confirmChange(text,list){
  pending=list;
  $('confirm').firstElementChild.textContent=text;
  $('confirm').hidden=false;
  $('cancel').focus();
}
async function commit(list,undo=false,fromEditor=false) {
  if(saving || stale || (!fromEditor && !mayReplace())) return;
  saving=true;
  $('manager').inert=true;
  try {
    const next=await saveRules(store.revision,list);
    previous=undo?null:store.rules;
    store=next;
    render();edit();
    note('Saved in this browser profile. Recheck open drafts.');
  } catch {note('Could not save. Reload to check for changes in another tab.',true);}
  finally {saving=false;$('manager').inert=false;$('feedback').focus();}
}
$('rule').onsubmit=e=>{
  e.preventDefault();
  try {commit(proposal(),false,true);} catch(err){note(err.message,true);}
};
$('new').onclick=()=>{if(mayReplace()){edit();$('rule-name').focus();}};
$('add').onclick=()=>{
  addRow(categories.find(c=>![...$('treatments').children].some(row=>row.firstElementChild.value===c)));
  changed();
  $('treatments').lastElementChild.firstElementChild.focus();
};
$('defaults').onclick=()=>confirmChange('Disable all rules and use Composer defaults?',store.rules.map(r=>({...r,enabled:false})));
$('cancel').onclick=cancel;
$('confirm-change').onclick=()=>{if(pending) commit(pending);};
$('undo').onclick=()=>{if(previous)commit(previous,true);};
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && changes[key] && !saving && changes[key].newValue?.revision!==store?.revision) {
    stale=true;
    $('editor').inert=$('saved').inert=true;
    $('save').disabled=true;
    note('Rules changed in another tab. Reload before editing.',true);
  }
});
try {
  store=await readRules();
  render();edit();
  setupTesting(()=>({current:store.rules,list:proposal(true),index:editing<0?store.rules.length:editing,stale}));
} catch {
  $('rule').inert=true;
  $('new').disabled=true;
  note('Saved rules unavailable. Reload to retry. No changes made.',true);
}
