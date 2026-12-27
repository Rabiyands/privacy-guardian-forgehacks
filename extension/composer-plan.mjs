import './shared/review_actions.js';
const review=globalThis.PrivacyGuardianReview;

export function suggestion(category,purpose) {
  if (category==='credential') return ['remove','A secret could grant access. Remove it entirely.'];
  if (purpose==='engineering' && category==='organisation')
    return ['keep','Keep the company only if engineering needs it to reproduce the issue.'];
  return ['label',purpose==='engineering' ? 'Use a label to preserve relationships in the ticket.' :
    'Limit identifying context in the AI prompt. Check indirect clues too.'];
}

// Textarea selections and string offsets both use UTF-16. Keep a label
// only when every occurrence survived outside one verified edit range.
// A new duplicate makes the whole label ambiguous. Never carry originals.
export function retainedLabels(before,after,start,end,generated) {
  const retained=new Set();
  if(!Number.isInteger(start) || !Number.isInteger(end) || start<0 || end<start ||
      end>before.length || after.length>10000*2 || after.length<start+before.length-end ||
      !after.startsWith(before.slice(0,start)) || !after.endsWith(before.slice(end))) return retained;
  for(const label of generated) {
    if(!label) continue;
    let count=0,changed=false;
    for(let i=before.indexOf(label);i>=0;i=before.indexOf(label,i+label.length)) {
      if(i<end && i+label.length>start) {changed=true;break;}
      count++;
    }
    if(count && !changed && after.split(label).length===count+1) retained.add(label);
  }
  return retained;
}

// Keep only the fixed field syntax and the generated mask. Never include
// the original reference or surrounding prose in this in-memory marker.
function maskedCustomer(before,mask) {
  const prefix=/\b(?:kata laluan|password)[ \t]{0,8}[:=][ \t]{0,8}\n[ \t]{0,8}customer:[ \t]{1,8}\[$/i.exec(before);
  return prefix && prefix[0]+mask+']';
}

// Never infer provenance from a label's appearance alone.
export function reviewedFindings(text,findings,generated) {
  const chars=review.spans(text,findings);
  if(!generated.size) return findings;
  return findings.filter(f=>{
    if(f.category==='credential' && f.evidence.length===1 && f.evidence[0].rule_id==='credential.context' &&
        chars.slice(f.start,f.end).join('').toLowerCase()==='customer:') {
      const tail=/^([ \t]{1,8}\[)(•{7,12})\](?=[ \t\n,;.]|$)/.exec(chars.slice(f.end,f.end+24).join(''));
      if(tail && generated.has(maskedCustomer(chars.slice(Math.max(0,f.start-48),f.end).join('')+tail[1],tail[2])))return false;
    }
    if(!f.evidence.every(e=>e.rule_id==='support.customer_reference' || e.source_detector==='ner')) return true;
    const start=chars[f.start]==='['?f.start:f.start-1;
    if(start<0 || chars[start]!=='[') return true;
    const end=chars.indexOf(']',start+1);
    if(end<0 || f.end>end+1) return true;
    return !generated.has(chars.slice(start,end+1).join(''));
  });
}

// One map per open draft. Number every occurrence by exact category and
// Unicode value, independently of which occurrences the user decides to keep.
export function planDraft(text,findings,choices,prior=new Map(),generated=new Set(prior.keys())) {
  const chars=review.spans(text,findings);
  const mapping=new Map(prior);
  const labels=new Map(), used=new Set(text.match(/\[[A-Z0-9_]+_\d+\]/g) || []);
  const counters=new Map();
  for (const [label,entry] of mapping) labels.set(JSON.stringify([entry.category,entry.value]),label);
  const chunks=[],emitted=new Set(),intact=new Map();
  const remember=label=>intact.set(label,(intact.get(label)||0)+1);
  let cursor=0,kept=0;
  findings.forEach((f,i)=>{
    const value=chars.slice(f.start,f.end).join('');
    const category=review.isReference(f)?'reference':f.category;
    const key=JSON.stringify([category,value]);
    let label=labels.get(key);
    if (!label) {
      let next=counters.get(category) || 0;
      do { label='['+category.toUpperCase()+'_'+(++next)+']'; } while(used.has(label)||mapping.has(label));
      counters.set(category,next);
      labels.set(key,label);
      mapping.set(label,{category,value});
    }
    chunks.push(chars.slice(cursor,f.start).join(''));
    switch (choices[i]) {
      case 'keep': chunks.push(value); kept++; break;
      case 'mask': {
        const mask='•'.repeat(f.end-f.start);
        if(review.isReference(f) && /^(?:EMAIL|PHONE|PERSON)_[0-9]{1,5}$/.test(value) && chars[f.end]===']') {
          const marker=maskedCustomer(chunks.at(-1),mask);
          if(marker)remember(marker);
        }
        chunks.push(mask);
        break;
      }
      case 'remove': break;
      case 'label': chunks.push(label); emitted.add(label); break;
      default: throw new Error('invalid_choice');
    }
    cursor=f.end;
  });
  chunks.push(chars.slice(cursor).join(''));
  const output=chunks.join('');
  review.spans(output,[]);
  review.verifyEdits(text,findings,choices,output);
  // A removal can accidentally join two pieces of user text into a
  // lookalike. Never grant provenance or recovery for such a collision.
  const verified=new Set(),priorMasks=[...generated].filter(marker=>marker.endsWith('•]'));
  for(const chunk of chunks) {
    for(const label of chunk.match(/\[[A-Z0-9_]+_\d+(?:~[a-f0-9]{32})?\]/g) || []) {
      if(generated.has(label) || emitted.has(label))remember(label);
    }
    for(const marker of priorMasks)if(chunk.includes(marker))
      intact.set(marker,(intact.get(marker)||0)+chunk.split(marker).length-1);
  }
  for(const [label,count] of intact)if(output.split(label).length===count+1)verified.add(label);
  for(const label of mapping.keys())if(!verified.has(label))mapping.delete(label);
  return {output,mapping,kept,generated:verified};
}
