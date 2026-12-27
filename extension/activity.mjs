import {samples,reportCSV,insights} from './activity-data.mjs';
const $=id=>document.getElementById(id);
const [rules,explanations]=await Promise.all(['structured_rules','explanations'].map(async name=>
  (await fetch('shared/'+name+'.json')).json()));
let version=0, category=null, sampleVersion=0;
const tips={
  email:'Mask addresses in handoffs. If several messages concern the same mailbox, try a consistent label instead.',
  phone:'Mask phone numbers unless the recipient needs to call. Check whether contact details belong to someone else.',
  custom_term:'Replace customer references with labels to keep a ticket understandable without sharing record numbers.',
  organisation:'Try labels for outside audiences. Engineering may only need the product and error code.',
  location:'Mask specific places when the recipient only needs a region.',
  person:'Use labels to distinguish people in a conversation without sharing their names.',
  ipv4:'Mask network addresses when describing a connection problem outside your team.',
  credential:'Remove access secrets and recheck before sharing. Composer already suggests removal.'
};
function showInsights(data) {
  const rows=insights(data);
  if(!rows.length) {
    $('tips').textContent='No final category counts in this period. Earlier findings may have changed during editing.';
    return;
  }
  for(const {category,occurrences,reviews,continued} of rows.slice(0,3)) {
    const card=document.createElement('article'),title=document.createElement('h3'),context=document.createElement('p'),
      advice=document.createElement('p'),action=document.createElement('a');
    title.textContent=PrivacyGuardianUI.names[category];
    context.textContent=reviews+' of '+data.count+' recorded '+(data.count===1?'decision':'decisions')+' included this category. '+
      (continued?continued+' continued once. ':'None continued. ')+occurrences+' final '+(occurrences===1?'occurrence.':'occurrences.');
    const secret=category==='credential';
    advice.textContent=tips[category]??'Consider removing the entire value for outside audiences.';
    action.href='rules.html#'+category;
    action.target='_blank';action.rel='noopener';
    action.textContent=secret?'Review removal rule →':'Draft a rule →';
    action.setAttribute('aria-label',action.textContent+' '+title.textContent);
    card.append(title,context,advice,action);
    $('tips').append(card);
  }
  const limit=document.createElement('p');
  limit.className='hint';
  limit.textContent='Showing '+Math.min(rows.length,3)+' of '+rows.length+' '+(rows.length===1?'category':'categories')+' with findings. A review can include multiple categories. Counts do not prove delivery or harm.';
  $('tips').append(limit);
}
function select(key) {
  category=key;
  sampleVersion++;
  for(const button of $('categories').querySelectorAll('button'))
    button.setAttribute('aria-pressed',String(button.dataset.category===key));
  const explanation=explanations[rules.categories[key].explanation_key];
  $('category').textContent=PrivacyGuardianUI.names[key];
  $('reason').textContent=key==='custom_term'?'A configured term or a labelled customer reference may identify a record.':explanation.reason;
  $('advice').textContent=explanation.safer_alternative;
  $('example-text').textContent=samples[key];
  $('sample-status').textContent='';
  $('sample').disabled=false;
  $('settings').href='preferences.html#category-'+key;
}
$('sample').onclick=async()=>{
  const id=++sampleVersion;
  $('sample').disabled=true;
  $('sample-status').textContent='Checking the fictional example…';
  const result=await chrome.runtime.sendMessage({type:'activitySample',category}).catch(()=>null);
  if(id!==sampleVersion) return;
  $('sample').disabled=false;
  $('sample-status').textContent=result?.ok?
    (result.mode==='hybrid'?'Hybrid':result.mode==='javascript_fallback'?'Limited · JavaScript fallback':'Limited · structured only')+
    ' · '+(result.count?result.count+' matching '+(result.count===1?'finding':'findings'):'No match for this category. Review enabled categories and coverage.') :
    result?.error==='category_disabled'?'Not checked. This category is off in Settings.':
    result?.error==='disabled'?'Turn protection on to check the sample.':'Sample check unavailable. Retry.';
};
function bar(name,value,max,key) {
  const row=document.createElement(key?'button':'div');
  row.className='breakdown';
  if(key) {row.dataset.category=key;row.onclick=()=>{
    select(key);
    if(matchMedia('(max-width: 1050px)').matches) $('detail').focus();
  };}
  const meter=document.createElement('meter');
  meter.max=max||1;
  meter.value=value;
  meter.setAttribute('aria-hidden','true');
  const count=document.createElement('strong');
  count.textContent=value;
  row.append(name,meter,count);
  return row;
}
async function refresh() {
  const token=++version;
  sampleVersion++;
  $('report').hidden=$('empty').hidden=true;
  for(const id of ['total','cancel','continue','categories','risk','csv','sample-status','tips',
      'category','reason','advice','example-text']) $(id).replaceChildren();
  $('settings').href='preferences.html#sensitive';
  $('reconnect').hidden=true;
  $('state').textContent='Reading saved activity…';
  try {
    const {activity:data}=await chrome.runtime.sendMessage({type:'activityRead',days:Number($('period').value)});
    if(token!==version) return;
    const csv=reportCSV(data);
    const period=data.start===data.end?data.end:data.start?data.start+' – '+data.end:'All retained through '+data.end;
    $('state').textContent=(data.enabled?'Recording on':'Recording off · previously saved decisions only')+
      ' · '+period+
      (data.at_limit?' · Retention limit reached. Earlier entries may be missing.':'');
    if(!data.count) {
      category=null;
      $('empty').hidden=false;
      $('empty').textContent=data.enabled?'No decisions recorded for this period. Try a wider date range.':
        'No recorded decisions in this period. Enable Save activity in Settings to count future choices.';
      return;
    }
    showInsights(data);
    $('total').textContent=data.count;
    for(const key of ['cancel','continue']) $(key).textContent=data.actions[key];
    const keys=Object.keys(samples).sort((a,b)=>data.categories[b]-data.categories[a]);
    $('categories').replaceChildren(...keys.map(k=>bar(PrivacyGuardianUI.names[k],data.categories[k],data.categories[keys[0]],k)));
    $('risk').replaceChildren(...['low','moderate','high','critical'].filter(k=>k!=='critical'||data.risk_levels[k])
      .map(k=>bar(k[0].toUpperCase()+k.slice(1),data.risk_levels[k],data.count)));
    select(category||keys[0]);
    $('csv').textContent=csv;
    $('report').hidden=false;
    if(location.hash==='#insights'&&!window.scrollY) $('insights').scrollIntoView();
  } catch {
    if(token!==version)return;
    $('reconnect').hidden=false;
    $('state').textContent='Activity unavailable. Connect the paired helper and refresh. Counts are unknown.';
  }
}
$('download').onclick=async()=>{
  const csv=$('csv').textContent;
  await refresh();
  if(!csv || $('csv').textContent!==csv) {
    if(!$('report').hidden) $('state').textContent+=' · Counts changed. Review the new preview before downloading.';
    return;
  }
  const link=document.createElement('a');
  link.download='privacy-guardian-activity.csv';
  link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
$('period').onchange=$('refresh').onclick=refresh;
window.addEventListener('pageshow',refresh);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh();});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && (changes.configuration_cache || changes.pairing)) refresh();
});
refresh();
