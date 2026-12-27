import {suggestion} from './composer-plan.mjs';
import {samples} from './activity-data.mjs';

export const key='composerProtection';
export const treatments={label:'Use label',mask:'Mask',remove:'Remove'};
export const titles={...treatments,keep:'Keep'};
const weight={keep:0,label:1,mask:2,remove:3};
const fields=(obj,keys)=>obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).sort().join('|')===keys;
const fail=reason=>{throw new Error(reason);};
export const normal=value=>value.trim().replace(/ +/g,' ').toLowerCase();
const label=value=>typeof value==='string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,39}$/u.test(value) &&
  value===value.trim() && !/^www /i.test(value);

export function validate(list) {
  if(!Array.isArray(list) || list.length>32) fail('Use up to 32 rules.');
  const seen=new Set();
  for(const rule of list) {
    if(!fields(rule,'destination|enabled|name|purpose|treatments') || typeof rule.enabled!=='boolean')
      fail('Invalid rule.');
    if(!label(rule.name) || [rule.purpose,rule.destination].some(x=>x!=='' && !label(x)))
      fail('Use a name and short labels of up to 40 letters, numbers, spaces, underscores or hyphens. Leave scopes blank for any.');
    if(seen.has(normal(rule.name))) fail('Give each rule a different name.');
    seen.add(normal(rule.name));
    if(!rule.treatments || typeof rule.treatments!=='object' || Array.isArray(rule.treatments) ||
        !Object.keys(rule.treatments).length) fail('Choose at least one category treatment.');
    for(const [category,action] of Object.entries(rule.treatments)) {
      if(!Object.hasOwn(samples,category) || typeof action!=='string' || !Object.hasOwn(treatments,action) ||
          (category==='credential' && action!=='remove')) fail('Invalid treatment. Always remove credentials.');
    }
  }
  return list;
}

export function recommend(category,purpose,destination,list) {
  const [base,advice]=suggestion(category,normal(purpose)==='engineering'?'engineering':'ai');
  const matches=list.filter(r=>r.enabled && Object.hasOwn(r.treatments,category) &&
    (!r.purpose || normal(r.purpose)===normal(purpose)) &&
    (!r.destination || normal(r.destination)===normal(destination)));
  const action=matches.reduce((best,r)=>weight[r.treatments[category]]>weight[best]?r.treatments[category]:best,base);
  return {action,base,advice,matches:matches.map(r=>r.name+' · '+titles[r.treatments[category]])};
}

export async function readRules() {
  const value=(await chrome.storage.local.get(key))[key];
  if(value===undefined) return {revision:0,rules:[]};
  if(!fields(value,'revision|rules') || !Number.isSafeInteger(value.revision) || value.revision<1)
    fail('Invalid rule storage.');
  validate(value.rules);
  return value;
}

// Only trusted extension pages have local storage access. Serialize tabs and
// reject stale edits. Store no revisions of the list, inputs or usage log.
export async function saveRules(revision,rules) {
  validate(rules);
  return navigator.locks.request(key,async()=>{
    if((await readRules()).revision!==revision) fail('Rules changed in another tab. Reload before saving.');
    const value={revision:revision+1,rules};
    await chrome.storage.local.set({[key]:value});
    return value;
  });
}

export function scopeOptions(rules) {
  const options=(field,base=[])=>[...new Map([...base,...rules.filter(r=>r.enabled).map(r=>r[field])]
    .filter(Boolean).map(x=>[normal(x),x])).values()];
  return {purposes:options('purpose',['Engineering','External AI']),destinations:options('destination')};
}
