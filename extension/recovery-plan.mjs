// Recovery is exact and single-pass. No fuzzy matching, substring
// substitutions inside other labels, or expansion of restored values.
const pattern=/^\[([A-Z_]+_[1-9]\d{0,4})\]$/;
export const validID=id=>typeof id==='string' && /^[a-f0-9]{32}$/.test(id);

function tokens(text) {
  const found=[];
  let depth=0,start=0,nested=false;
  for(let i=0;i<text.length;i++) {
    if(text[i]==='[') {
      if(depth===0) {start=i;nested=false;}
      else nested=true;
      depth++;
    } else if(text[i]===']' && depth && --depth===0 && !nested && text[i+1]!==']') {
      found.push({token:text.slice(start,i+1),start,end:i+1});
    }
  }
  return found;
}
function replace(text,edits) {
  let last=0,output='';
  for(const {start,end,value} of edits) {
    output+=text.slice(last,start)+value;
    last=end;
    if(output.length>20000) throw new Error('too_long');
  }
  output+=text.slice(last);
  if(Array.from(output).length>10000) throw new Error('too_long');
  return output;
}
export function sealPlan(text,mapping,selected,id) {
  if(!validID(id) || !selected.size || selected.size>100 || text.includes(id))
    throw new Error('invalid_selection');
  const edits=[], entries=new Map();
  for(const token of tokens(text)) {
    const label=token.token;
    if(!pattern.test(label) || !selected.has(label) || !mapping.has(label)) continue;
    entries.set(label,{label,value:mapping.get(label).value});
    edits.push({...token,value:label.slice(0,-1)+'~'+id+']'});
  }
  if(entries.size!==selected.size) throw new Error('invalid_selection');
  return {output:replace(text,edits),entries:[...entries.values()]};
}
export function recoveryItems(text,id,entries) {
  if(!validID(id) || !Array.isArray(entries) || !entries.length || entries.length>100)
    throw new Error('invalid_record');
  const index=new Map();
  for(const {label,value} of entries) {
    if(typeof label!=='string' || !pattern.test(label) || typeof value!=='string' || !value ||
        Array.from(value).length>10000) throw new Error('invalid_record');
    const tag=label.slice(0,-1)+'~'+id+']';
    index.set(tag,index.has(tag)?null:{label,value});
  }
  const items=[];
  for(const token of tokens(text)) {
    const entry=index.get(token.token);
    if(entry) items.push({...token,...entry});
  }
  return items;
}
export function restorePlan(text,items,approved) {
  const edits=items.filter(item=>approved.has(item.start));
  if(!edits.length || edits.length!==approved.size || edits.some(item=>text.slice(item.start,item.end)!==item.token))
    throw new Error('stale_selection');
  return replace(text,edits);
}
