import {key,recommend,titles,validate} from './protection.mjs';
import {planDraft} from './composer-plan.mjs';

const $=id=>document.getElementById(id);
const names=PrivacyGuardianUI.names;
const examples={
  ticket:'Customer email: demo@example.test\nPhone: 012-5550185\nCustomer ID: CX-90813\nHTTP 502 on /checkout',
  mixed:'Emel pelanggan: sample@example.test\nTolong reset kata laluan: BiruLamp4455\nTelefon: 03-2123 4567',
  clean:'The build completed. Please review the release notes.'
};
const el=(tag,text)=>{
  const item=document.createElement(tag);
  item.textContent=text;
  return item;
};

function explain(items,reply) {
  $('evidence').replaceChildren();
  const chars=Array.from($('sample').value);
  let changed=0;
  for(const {finding,current,proposed} of items) {
    const row=el('div','');
    row.className='comparison-row';
    const evidence=el('div','');
    const {category,start,end,explanation_keys}=finding;
    const details=el('details','');
    details.append(el('summary','Evidence · '+start+'–'+end),
      el('p',explanation_keys.map(k=>reply.explanations[k].reason).join(' ')),
      el('p','Matched by '+[...new Set(finding.evidence.map(e=>e.rule_id))].join(', ')+'. Offsets count characters from zero, excluding the end.'));
    const kind=PrivacyGuardianReview.isReference(finding)?'Customer reference':
      finding.evidence.some(e=>e.rule_id==='ner.support_alias')?'Customer alias':names[category];
    evidence.append(el('strong',kind),el('code',chars.slice(start,end).join('')),details);
    row.append(evidence);
    for(const [heading,result] of [['Current',current],['Proposed',proposed]]) {
      const part=el('div','');
      part.append(el('small',heading),el('b',titles[result.action]),
        el('small',result.matches.length?'Matched · '+result.matches.join(' / '):'Composer default'));
      row.append(part);
    }
    if(current.action!==proposed.action) {
      row.lastChild.className='changed';
      changed++;
    }
    $('evidence').append(row);
  }
  $('differences').textContent=items.length?items.length+(items.length===1?' finding':' findings')+' · '+changed+(changed===1?' changed suggestion':' changed suggestions'):
    reply.mode==='hybrid'?'No matches in enabled checks':'No structured matches · limited coverage';
}
export function setupTesting(getProposal) {
  let version=0, lastProposal;
  function invalidate(text='Sample or scope changed. Run a new comparison.',warning=false) {
    version++;
    $('run').disabled=false;
    $('comparison').hidden=true;
    for(const id of ['evidence','before','after','differences']) $(id).replaceChildren();
    $('test-status').textContent=text;
    $('test-status').dataset.tone=warning?'warning':'';
  }
  function present() {
    const testing=location.hash==='#test';
    $('manager').hidden=testing;
    $('testing').hidden=!testing;
    $('test-link').setAttribute('aria-current',testing?'page':'false');
    $('manager-link').setAttribute('aria-current',testing?'false':'page');
    invalidate('Ready for a fictional sample. Nothing checked yet.');
    if(!testing) return;
    $('proposed-name').textContent=$('proposed-scope').textContent='';
    $('proposed-actions').replaceChildren();
    try {
      const {list,index,stale}=getProposal();
      if(stale) throw new Error('Rules changed. Reload before testing.');
      const rule=list[index];
      $('proposed-name').textContent=rule.name;
      $('proposed-scope').textContent=(rule.purpose||'Any purpose')+' → '+(rule.destination||'Any destination');
      for(const [c,a] of Object.entries(rule.treatments))
        $('proposed-actions').append(el('li',names[c]+' · '+titles[a]));
      const signature=JSON.stringify(rule);
      if(lastProposal!==signature) {
        $('test-purpose').value=rule.purpose||'Engineering';
        $('test-destination').value=rule.destination;
        $('simulate').value='on';
        lastProposal=signature;
      }
    } catch(e) {
      invalidate(e.message+' Check the rule editor.',true);
      $('run').disabled=true;
    }
  }
  $('run').onclick=async()=>{
    invalidate('Checking on this device…');
    const token=version;
    const text=$('sample').value;
    const purpose=$('test-purpose').value.trim(),destination=$('test-destination').value.trim();
    if(!text.trim() || Array.from(text).length>10000) {
      invalidate('Enter 1 to 10,000 characters. Nothing checked.',true);
      return;
    }
    let candidate;
    try {
      candidate=getProposal();
      if(candidate.stale) throw new Error('Rules changed. Reload before testing.');
      const rule=candidate.list[candidate.index];
      rule.enabled=$('simulate').value==='on';
      if(!purpose) throw new Error('Choose a test purpose.');
      validate([{...rule,purpose,destination}]);
    } catch(e) { invalidate(e.message,true);return; }
    $('run').disabled=true;
    try {
      const reply=await chrome.runtime.sendMessage({type:'ruleTest',text});
      if(token!==version) return;
      if(!reply?.ok) {
        invalidate(reply?.error==='disabled'?'Turn on protection before testing. Nothing checked.':
          'Test failed. No comparison available. Retry or check Setup.',true);
        return;
      }
      const rows=reply.findings.map(finding=>({finding,
        current:recommend(finding.category,purpose,destination,candidate.current),
        proposed:recommend(finding.category,purpose,destination,candidate.list)}));
      const preview=field=>planDraft(text,reply.findings,rows.map(row=>row[field].action)).output;
      $('before').textContent=preview('current')||'Empty output';
      $('after').textContent=preview('proposed')||'Empty output';
      explain(rows,reply);
      const limited=reply.mode!=='hybrid';
      $('test-status').textContent=(limited?
        'Limited · '+(reply.mode==='javascript_fallback'?'browser fallback':'structured only')+'. Names, organisations and places were not checked.':
        'Hybrid · local model and rules. Findings can be incomplete.')+
        (reply.skipped.length?' Off in Settings · '+reply.skipped.map(k=>names[k]).join(', ')+'.':'')+
        (reply.configuration_source==='cached'?' Using cached settings.':reply.configuration_source==='bundled'?' Using defaults.':'');
      $('test-status').dataset.tone=limited?'warning':'';
      $('comparison').hidden=false;
      $('run').disabled=false;
      $('test-status').focus();
    } catch {if(token===version) invalidate('Test failed. No comparison available. Retry with a shorter sample.',true);}
  };
  $('examples').onchange=()=>{$('sample').value=examples[$('examples').value];invalidate();};
  $('sample').value=examples.ticket;
  $('clear-sample').onclick=()=>{$('sample').value='';invalidate('Nothing checked.');};
  for(const id of ['sample','test-purpose','test-destination','simulate']) $(id).oninput=()=>invalidate();
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && (changes[key] || changes.pairing || changes.enabled ||
       changes.configuration_cache && (changes.configuration_cache.oldValue || !$('comparison').hidden)))
      invalidate('Rules or settings changed. Check again.',true);
  });
  window.addEventListener('hashchange',()=>{
    present();
    const heading=document.querySelector('#testing:not([hidden]) h1,#manager:not([hidden]) h1');
    heading.tabIndex=-1;
    heading.focus({preventScroll:true});
    window.scrollTo(0,0);
  });
  window.addEventListener('pagehide',()=>{$('sample').value='';invalidate();});
  present();
}
