import {samples} from './activity-data.mjs';
import {summarize} from './report-data.mjs';
const $=id=>document.getElementById(id);
const filters=()=>({days:Number($('days').value),today:$('today').checked,action:$('action').value,
  risk:$('risk').value,category:$('category').value});
const el=(tag,text='')=>{
  const element=document.createElement(tag);
  element.textContent=text;
  return element;
};
for(const name of Object.keys(samples)) $('category').add(new Option(PrivacyGuardianUI.names[name],name));

// Keep the most recent days visible when a narrow screen cannot fit the range.
function showLatestDays() {
  const trend=$('trend');
  const row=trend.firstElementChild;
  if(!row?.firstElementChild || !trend.clientWidth) return;
  // Share the available width among whole days. Keep native scrolling for
  // earlier dates, including when the user scrolls between columns.
  const gap=parseFloat(getComputedStyle(row).columnGap);
  const minimum=parseFloat(getComputedStyle(row.firstElementChild).minWidth);
  const count=Math.max(1,Math.floor((trend.clientWidth+gap)/(minimum+gap)));
  row.style.setProperty('--day-width',((trend.clientWidth+gap)/count-gap)+'px');
  $('trend-help').hidden=trend.scrollWidth<=trend.clientWidth;
  trend.scrollLeft=trend.scrollWidth;
}
new ResizeObserver(showLatestDays).observe($('trend'));

function draw(data,stats,selection) {
  const {previous,current}=stats;
  for(const [key,name] of [['matched','Matching decisions'],['continued','Continued once'],['occurrences','Final occurrences']]) {
    const card=el('div',name);
    card.className='section-card';
    const value=s=>s.recorded?s[key]:'—';
    const result=el('strong',value(current));
    result.id=key;
    const delta=current[key]-previous[key];
    const change=current.recorded && previous.recorded?' · '+(delta>0?'+':'')+delta+' change':' · comparison unavailable';
    card.append(result,el('small','Previous '+value(previous)+change));
    $('totals').append(card);
  }
  $('range').textContent='Current '+current.start+' – '+current.end+' · Previous '+previous.start+' – '+previous.end+
    (selection.today?'. Both final days are partial through the same local time.':'. Both periods end on completed days.');
  const max=Math.max(1,...[...data.current,...data.previous].map(d=>d.matched));
  const row=el('div');
  row.className='days';
  for(const [index,day] of data.current.entries()) {
    const pair=el('div');
    pair.className='day';
    const bars=el('div');
    bars.className='day-bars';
    for(const [window,item] of [['Current',day],['Previous',data.previous[index]]]) {
      const line=el('div');
      line.className='day-bar';
      const label=window+' '+item.date+' · '+(item.recorded?item.matched+' matching decisions':'no records');
      line.title=label;
      line.setAttribute('role','img');
      line.setAttribute('aria-label',label);
      const bar=el('span');
      bar.style.height=(item.matched/max*94)+'px';
      if(!item.recorded) bar.className='gap';
      line.append(el('small',item.recorded?item.matched:'—'),bar);
      bars.append(line);
    }
    pair.append(bars,el('small',day.date.slice(5)),el('small',data.previous[index].date.slice(5)));
    row.append(pair);
  }
  $('trend').replaceChildren(row);
  $('gaps').textContent='Days with records before filtering · Current '+(selection.days-current.gaps)+' of '+selection.days+
    ', previous '+(selection.days-previous.gaps)+' of '+selection.days+'. '+current.matched+' of '+current.recorded+
    ' current decisions match. '+previous.matched+' of '+previous.recorded+' previous decisions match.';
  $('csv').textContent=stats.csv;
  $('report').hidden=false;
  showLatestDays();
}
let version=0;
async function refresh() {
  const request=++version,selection=filters();
  $('report').hidden=$('empty').hidden=true;
  for(const id of ['totals','trend','csv','range','gaps','empty']) $(id).replaceChildren();
  $('reconnect').hidden=true;
  $('state').textContent='Reading saved activity…';
  try {
    const result=await chrome.runtime.sendMessage({type:'comparison',...selection});
    if(request!==version) return;
    const data=result.comparison;
    const stats=summarize(data,selection);
    $('state').textContent=(data.enabled?'Recording on':'Recording off · retained choices only')+
      (data.at_limit?' · Retention limit reached. Earlier entries may be missing.':'');
    if(!stats.current.recorded && !stats.previous.recorded) {
      $('empty').hidden=false;
      $('empty').textContent=data.enabled?'No records in either window. Try a longer period.':
        'No records in either window. Turn on Save activity in Settings to count future choices.';
      return;
    }
    draw(data,stats,selection);
    return stats.csv;
  } catch {
    if(request!==version)return;
    $('reconnect').hidden=false;
    $('state').textContent='Report unavailable. Check the paired helper and refresh. Counts are unknown.';
  }
}
$('download').onclick=async()=>{
  const csv=$('csv').textContent;
  const fresh=await refresh();
  if(!csv || csv!==fresh || csv!==$('csv').textContent) {
    if(fresh) $('state').textContent+=' · Report changed. Check the updated preview before downloading.';
    return;
  }
  const link=el('a');
  link.download='privacy-guardian-comparison.csv';
  link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
$('reset').onclick=()=>{
  for(const id of ['days','action','risk','category']) $(id).selectedIndex=0;
  $('today').checked=true;
  refresh();
};
for(const id of ['days','action','risk','category','today']) $(id).onchange=refresh;
$('refresh').onclick=refresh;
window.addEventListener('pageshow',refresh);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh();});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && (changes.configuration_cache || changes.pairing)) refresh();
});
refresh();
