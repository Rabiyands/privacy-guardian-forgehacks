// M2 pure library for the future service worker: no DOM, network, storage or helper.
// Supply the same three JSON configurations used by the Python reference engine.

const word = c => Boolean(c) && /[\p{L}\p{M}\p{N}_]/u.test(c);
const asciiLower = text => text.replace(/[A-Z]/g, c => c.toLowerCase());
const invalid = message => { throw new Error(message); };
const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;

const credentialCompact=s=>asciiLower(s).replace(/[ _\t\r\n-]/g,'');
function credentialOneEdit(a,b){
  if(a===b)return true;if(Math.abs(a.length-b.length)>1)return false;
  let i=0;while(i<Math.min(a.length,b.length)&&a[i]===b[i])i++;
  if(a.length>b.length)return a.slice(i+1)===b.slice(i);
  if(b.length>a.length)return a.slice(i)===b.slice(i+1);
  return a.slice(i+1)===b.slice(i+1) || i+1<a.length&&a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2);
}
// Exact single-ASCII-letter runs only; qualified/reverse/fuzzy spacing is excluded.
const credentialSpacedConnector=/^["'`]?[ \t]{0,8}(?::|=|\bis(?:[ \t]{1,8}now)?\b|\bwas(?:[ \t]{1,8}set[ \t]{1,8}to)?\b|\bset[ \t]{1,8}to\b)[ \t\r\n]{0,8}/i;
function credentialSpacedLabel(chars,tokens,index,p,exact,maxLetters){
  const letter=t=>Boolean(t)&&/^[A-Za-z]$/.test(t.value),at=tokens[index].start;
  const gap=(a,b)=>/^[ \t]{1,8}$/.test(chars.slice(a,b).join(''));
  if(!letter(tokens[index])||!letter(tokens[index+1])||!gap(tokens[index].end,tokens[index+1].start))return {spaced:false};
  if(index&&letter(tokens[index-1])&&gap(tokens[index-1].end,at))return {spaced:true};
  let normal='',end=at;
  for(let offset=0;offset<=maxLetters;offset++){
    const current=tokens[index+offset];
    if(!letter(current)||end!==at&&!gap(end,current.start))break;
    if(current.end-at>p.max_label_code_points)return {spaced:true};
    normal+=asciiLower(current.value);end=current.end;
    if(normal.length>maxLetters)return {spaced:true};
  }
  if(!exact.has(normal)||end<chars.length&&word(chars[end])||!credentialSpacedConnector.test(chars.slice(end,end+p.max_connector_code_points).join('')))return {spaced:true};
  return {spaced:true,choice:{edit:0,width:end-at,entry:exact.get(normal),end}};
}
function credentialFuzzyContext(chars,start,end,p){
  if(new RegExp(p.connector_pattern,'i').test(chars.slice(end,end+p.max_connector_code_points).join('')))return true;
  const before=chars.slice(Math.max(0,start-p.max_value_code_points-40),start).join('');
  return new RegExp(p.reverse_link_pattern+'$','i').test(before)&&new RegExp(p.reverse_action_pattern,'i').test(before);
}
function credentialAuthenticationContext(text,p){
  // Portable ASCII regexes must not admit context inside a Unicode word.
  return Array.from(text.matchAll(new RegExp(p.authentication_context_pattern,'gi'))).some(m=>
    !word(Array.from(text.slice(0,m.index)).at(-1))&&!word(Array.from(text.slice(m.index+m[0].length))[0]));
}
function credentialPossessiveContext(text){
  const m=/\b(?:my|our|your)[ \t]*$/i.exec(text);
  return Boolean(m&&(!m.index||!word(Array.from(text.slice(0,m.index)).at(-1))));
}
function credentialValue(chars,at,p,family,wrapper=null){
  let start=at,end=at;const limit=p.max_value_code_points,quote=p.quotes[chars[at]];let newlines=0,valid,consumed;
  const code=['one_time_code','pin','recovery_code'].includes(family);
  if(quote){start++;end=start;
    while(end<chars.length&&end-start<=limit){
      if(chars[end]==='\r'||chars[end]==='\n'){
        if(chars[end]==='\n'||chars[end]==='\r'&&chars[end+1]!=='\n')newlines++;
        if(newlines>p.max_quoted_line_breaks)return {item:null,consumed:end+1};
      }
      if(chars[end]===quote){
        if("'’".includes(quote)&&end>start&&word(chars[end-1])&&word(chars[end+1])&&
            chars.slice(end+1,start+limit+1).includes(quote)){end++;continue;}
        let slash=end-1;while(slash>=start&&chars[slash]==='\\')slash--;if((end-1-slash)%2===0)break;
      }
      end++;
    }
    valid=end<chars.length&&chars[end]===quote;consumed=valid?end+1:end;
  }else{
    const grouped=(code || family==='password') && new RegExp(p.grouped_code).exec(chars.slice(start,start+32).join(''));
    if(grouped)end=start+grouped[0].length;
    else while(end<chars.length&&end-start<=limit){
      const c=chars[end];
      if(',;&'.includes(c) && new RegExp(p.field_separator).test(chars.slice(end,end+36).join('')))break;
      if(p.token_delimiters.includes(c)||p.value_whitespace_code_points.includes(c.codePointAt(0))){
        if(!(!code && ",;'’".includes(c) && end>start && word(chars[end+1])))break;
      }
      end++;
    }
    valid=end-start<=limit;consumed=end;
    if(!grouped && end<chars.length&&p.quote_delimiters.includes(chars[end])&&chars[end]!==wrapper&&!code)return {item:null,consumed:end+1};
    while(end>start&&(code?'.!?)':'.').includes(chars[end-1]))end--;
    if(end>start && chars[end-1]===wrapper && [')','}',']'].includes(wrapper))end--;
  }
  const value=chars.slice(start,end).join('');
  if(!valid||!value||end-start>limit)return {item:null,consumed};
  if(' \t\r\n'.includes(chars[start])||' \t\r\n'.includes(chars[end-1])||value.startsWith('[')||value.startsWith('<'))return {item:null,consumed};
  if(p.placeholders.some(v=>credentialCompact(v)===credentialCompact(value))||!Array.from(value).some(word))return {item:null,consumed};
  return {item:{start,end,quoted:Boolean(quote),value},consumed};
}
function credentialPlausible(item,family,assignment,p,naturalPassword=false,label='',tail=''){
  const value=new RegExp('(?:'+p.grouped_code+')$').test(item.value)?item.value.replace(/[^0-9]/g,''):item.value;
  const r=p.families[family],n=Array.from(value).length;
  if (n < r.min_length) {
    if(family==='password' && n>=4 && (assignment || item.quoted || naturalPassword) && /[0-9]/.test(value) && /[a-zA-Z]/.test(value))return true;
    const policy = p.short_numeric_password;
    return Boolean(family === 'password' && policy && n >= policy.min_length
      && (label.endsWith('password') || policy.aliases.includes(label))
      && /^[0-9]+$/.test(value) && (assignment || item.quoted || naturalPassword)
      && (item.quoted || !new RegExp(policy.unquoted_tail_denial, 'i').test(tail)));
  }
  if (n > r.max_length) return false;
  const whitespace=Array.from(value).some(c=>p.value_whitespace_code_points.includes(c.codePointAt(0)));
  if(['numeric','code','recovery'].includes(r.value_kind)&&whitespace)return false;
  if(r.value_kind==='numeric')return /^[0-9]+$/.test(value);
  if(r.value_kind==='code')return /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/.test(value)&&(/[0-9]/.test(value)||/^[A-Z]+$/.test(value));
  if(r.value_kind==='recovery')return /[0-9]/.test(value)||/[A-Z]/.test(value)&&value.includes('-');
  if(family==='access_secret'&&whitespace&&!item.quoted)return false;
  if(item.quoted||assignment)return true;
  if(family==='password'&&naturalPassword)return !(p.natural_password_non_values||[]).includes(asciiLower(value));
  return [/[A-Z]/.test(value),/[a-z]/.test(value),/[0-9]/.test(value),Array.from(value).some(c=>!word(c))].filter(Boolean).length>=2||/^[0-9]+$/.test(value);
}
export function credentialFamilyMatches(text,p,contactFields){
  const crossLine=new Set();
  const chars=Array.from(text),byU=[];let u=0;for(let i=0;i<chars.length;i++){byU[u]=i;u+=chars[i].length;byU[u]=i+1;}
  const tokens=Array.from(text.matchAll(/[A-Za-z0-9]+/g),m=>({value:m[0],start:byU[m.index],end:byU[m.index+m[0].length]}));
  const matches=[],anchors=[],seen=new Set(),aliases=[],exact=new Map();let skip=-1,work=0;
  for(const [family,r] of Object.entries(p.families))for(const original of r.labels){const label=credentialCompact(original),entry={label,family,original};aliases.push(entry);exact.set(label,entry);}
  for (const [family, labels] of Object.entries(p.reference_aliases ?? {})) {
    for (const original of labels) {
      const label = credentialCompact(original);
      if (!exact.has(label)) exact.set(label, {label, family, original});
    }
  }
  const exclusions=new Set(p.fuzzy_label_exclusions.map(credentialCompact));
  const maxLetters=Math.min(p.max_label_code_points,Math.max(0,...Array.from(exact.keys(),label=>label.length)));
  for(let index=0;index<tokens.length;index++){
    const at=tokens[index].start;if(at<skip||at&&word(chars[at-1]))continue;
    const spaced=credentialSpacedLabel(chars,tokens,index,p,exact,maxLetters);
    const choices=spaced.choice?[spaced.choice]:[];let normal='';
    for(let offset=0;offset<(spaced.spaced?0:p.max_label_tokens);offset++){
      const current=tokens[index+offset];if(!current||current.end-at>p.max_label_code_points)break;
      if(offset&&!/^[ _\t-]{1,8}$/.test(chars.slice(tokens[index+offset-1].end,current.start).join('')))break;
      normal+=asciiLower(current.value);
      if(current.end<chars.length&&word(chars[current.end]))continue;
      if(exact.has(normal))choices.push({edit:0,width:current.end-at,entry:exact.get(normal),end:current.end});
      if(normal.length>=p.fuzzy_min_label_letters&&!exact.has(normal)&&!exclusions.has(normal)&&credentialFuzzyContext(chars,at,current.end,p))for(const entry of aliases){
        if(entry.label.length<p.fuzzy_min_label_letters||Math.abs(entry.label.length-normal.length)>1||entry.label===normal)continue;
        if(++work>p.max_fuzzy_comparisons)invalid('credential_work_limit');
        if(credentialOneEdit(normal,entry.label))choices.push({edit:1,width:current.end-at,entry,end:current.end});
      }
    }
    if(!choices.length)continue;
    choices.sort((a,b)=>a.edit-b.edit||b.width-a.width||compareText(a.entry.family,b.entry.family));
    const choice=choices[0],{label,family}=choice.entry,labelEnd=choice.end;skip=labelEnd;
    const before=chars.slice(Math.max(0,at-p.context_code_points),at).join('').split(/[.;!?\r\n]/).at(-1);
    const following=chars.slice(labelEnd,labelEnd+p.max_connector_code_points).join('');
    let connector=null,bareLink=false;
    if(['sid','sessionid'].includes(label)&&!new RegExp(p.named_cookie,'i').test(before))continue;
    let authLink=false;
    if(!spaced.spaced && !choice.edit){
      if(label==='code'||label==='kod'){
        connector=new RegExp(p.auth_code_link,'i').exec(following);
        authLink=Boolean(connector);
        if(authLink&&new RegExp(p.other_code,'i').test(before))continue;
      }
      connector ||= new RegExp(p.disclosure_connector,'i').exec(following);
    }
    if(label==='kod'&&!authLink)continue;
    connector ||= (spaced.spaced?credentialSpacedConnector:new RegExp(p.connector_pattern,'i')).exec(following);
    if(!connector&&!spaced.spaced&&!choice.edit&&(label==='pin'||!p.ambiguous_labels.includes(label))){
      if(/\b(?:set|change|reset|update)(?: the| my| your)?[ \t]+$/i.test(before))
        connector=/^[ \t]{1,8}to[ \t]{1,8}/i.exec(following);
      if(!connector){
        connector=new RegExp(p.bare_connector,'i').exec(following);
        bareLink=Boolean(connector);
      }
    }
    let item=null,consumed=labelEnd,assignment=false;
    if(connector){
      let wrapper=null;
      if(at&&!Object.hasOwn(p.quotes,chars[labelEnd])){
        wrapper=({...p.quotes,'(':')','[':']','{':'}'})[chars[at-1]];
        if(!wrapper)wrapper=p.quotes[new RegExp(p.quoted_lead,'i').exec(before)?.[1]];
      }
      let start=labelEnd+Array.from(connector[0]).length;
      if(['backupcodes','recoverycodes'].includes(label)){
        const bullet=new RegExp(p.list_bullet).exec(chars.slice(start,start+8).join(''));
        if(bullet)start+=bullet[0].length;
      }
      ({item,consumed}=credentialValue(chars,start,p,family,wrapper));
      assignment=/[:=：]/.test(connector[0]);
      anchors.push([at,Math.max(labelEnd+1,consumed+1)]);
    }
    else if(!spaced.spaced){
      const back=Math.max(0,at-p.max_value_code_points-40),zone=chars.slice(back,at).join('');
      for(const action of zone.matchAll(new RegExp(p.reverse_action_pattern,'gi'))){
        const found=credentialValue(chars,back+Array.from(zone.slice(0,action.index+action[0].length)).length,p,family);
        if(found.item&&new RegExp('^(?:'+p.reverse_link_pattern+')$','i').test(chars.slice(found.consumed,at).join(''))){item=found.item;consumed=found.consumed;assignment=true;anchors.push([back+Array.from(zone.slice(0,action.index)).length,labelEnd+1]);break;}
      }
    }
    if(!item)continue;
    if(connector&&!item.quoted){
      if(new RegExp(p.prose,'i').test(chars.slice(item.start,item.start+64).join('')))continue;
      if(item.value.startsWith('$')&&credentialCompact(item.value.slice(1).replace(/^[{}]+|[{}]+$/g,''))===label)continue;
      if(bareLink && ['password','access_secret'].includes(family)&&!/[a-zA-Z]/.test(item.value))continue;
    }
    if(connector && !item.quoted && /[\r\n]/.test(connector[0])) {
      const line=chars.slice(item.start,item.start+96).join('');
      if(new RegExp(p.blank_field,'i').test(line)||new RegExp(p.annotation_field,'i').test(line))continue;
      crossLine.add(item.start);
      const field=/^([a-zA-Z][a-zA-Z0-9_-]{1,40})[:=]/.exec(line);
      if(field){
        const key=credentialCompact(field[1]);
        const contact=['phone','mobile','telefon','tel','emel','email','customer'].includes(key);
        if((exact.has(key)||contact)&&/^\u2022{3}/.test(line.slice(field[0].length)))continue;
        if(contact)contactFields?.set(item.start,item.start+field[0].length);
      }
      const heading=/^([A-Za-z][A-Za-z_ \t-]{1,47})[:=](?=[ \t\r\n]|$)/.exec(line);
      if((heading && exact.has(credentialCompact(heading[1]))) || new RegExp(p.empty_assignment).test(line))continue;
      if(new RegExp(p.next_field,'i').test(line))continue;
      if(/^(?:customer[ \t]{1,8}(?:e-?mail|phone|mobile)[ \t]{0,8}[:=]|e-?mail[:=][ \t]{1,8}(?=[^ \t\r\n@]{1,64}@|\u2022{3}|\[EMAIL_\d+\]))/i.test(line))continue;
      // Skip just the heading before a name or its redaction.
      if(family==='password' && assignment && asciiLower(item.value)==='customer:') {
        const tail=chars.slice(item.end,item.end+96).join('');
        if(/^[ \t]{1,8}(?:[A-Z][A-Za-z'-]{1,31}[ \t]{1,8}[A-Z][A-Za-z'-]{1,31}|\[(?:PERSON|EMAIL|PHONE)_[0-9]{1,5}\]|\u2022{3,80})(?=[ \t\r\n,;.]|$)/.test(tail))continue;
        // Only a validated contact starting right here can exclude this heading.
        const gap=/^[ \t]{1,8}/.exec(tail);
        if(gap)contactFields?.set(item.start,item.end+gap[0].length);
      }
    }
    const bare=p.bare_label_value_overrides[label];
    if(bare&&(Array.from(item.value).length<bare.min_length||Array.from(item.value).length>bare.max_length||bare.require_ascii_letter_digit&&!(/[A-Za-z]/.test(item.value)&&/[0-9]/.test(item.value))))continue;
    const local=before+' '+chars.slice(labelEnd,Math.min(chars.length,consumed+40)).join('');
    if(p.ambiguous_labels.includes(label)&&!authLink){
      if(new RegExp(p.ambiguity_denials[label]||'(?!)','i').test(local))continue;
      const auth=credentialAuthenticationContext(local,p);
      if(['code','key'].includes(label)&&!auth)continue;
      if(['token','secret'].includes(label)&&!(assignment||auth))continue;
      if(label==='pass'){
        const possessive=credentialPossessiveContext(before);
        if(!(assignment||auth||possessive)||/^[0-9]+$/.test(item.value)&&!auth)continue;
        if(/^[ \t]{1,8}(?:for|on)\b/i.test(following)&&!auth)continue;
      }
      if(label==='pin'&&!(assignment||auth||bareLink||/^[ \t]+(?:saya|anda|dia|pelanggan)\b/i.test(following)||/\b(?:my|our|your|the)[ \t]*$/i.test(before)))continue;
    }
    const possessive=credentialPossessiveContext(before);
    const naturalPassword=possessive||credentialAuthenticationContext(before,p)||/^(?:login|account|signin)/.test(label);
    if(!credentialPlausible(item,family,assignment,p,naturalPassword,label,chars.slice(consumed,consumed+40).join('')))continue;
    for(let n=0;n<12;n++){
      const key=item.start+':'+item.end;if(seen.has(key))break;seen.add(key);
      matches.push({family,start:item.start,end:item.end,label_start:at,label_end:labelEnd,label_edit_distance:choice.edit});
      if(!connector||choice.edit||p.ambiguous_labels.includes(label))break;
      const join=new RegExp(p.list_separator,'i').exec(chars.slice(consumed,consumed+16).join(''));
      if(!join)break;
      if(!label.endsWith('s')&&!/[a-z]/i.test(join[0]))break;
      const next=consumed+join[0].length;
      if(new RegExp(p.next_assignment).test(chars.slice(next,next+64).join('')))break;
      ({item,consumed}=credentialValue(chars,consumed+join[0].length,p,family));
      if(!item||!credentialPlausible(item,family,false,p))break;
      if(!item.quoted&&!/[0-9]/.test(item.value))break;
      if(['access_secret','password'].includes(family)&&!/[a-zA-Z]/.test(item.value))break;
    }
  }
  const nested=new Set(matches.filter(m=>crossLine.has(m.label_start)&&m.start>m.label_end&&
    ':='.includes(chars[m.label_end])).map(m=>m.label_start));
  return {matches:matches.filter(m=>!nested.has(m.start)),anchors};
}

function credentialContexts(text, policy, contactFields) {
  if (!policy) return {spans:[],anchors:[]};
  if(policy.families){const found=credentialFamilyMatches(text,policy,contactFields);return {spans:found.matches.map(m=>[m.start,m.end]),anchors:found.anchors};}
  const chars=Array.from(text),spans=[],anchors=[];
  for (const match of text.matchAll(new RegExp(policy.anchor_pattern,'gi'))) {
    const at=utf16ToCodePoint(text,match.index),stop=utf16ToCodePoint(text,match.index+match[0].length);
    if(at && word(chars[at-1]))continue;
    let start=stop,end=start;const limit=policy.max_value_code_points,quote=policy.quotes[chars[start]];
    let validClose;
    if(quote){start++;end=start;while(end<chars.length && end-start<=limit){if('\r\n'.includes(chars[end]) || chars[end]===quote && (end===start || chars[end-1]!=='\\'))break;end++;}validClose=end<chars.length && chars[end]===quote;}
    else {while(end<chars.length && end-start<=limit && !policy.token_delimiters.includes(chars[end]))end++;validClose=!(end<chars.length && !policy.token_delimiters.includes(chars[end]));while(end>start && chars[end-1]==='.')end--;}
    anchors.push([at,Math.max(stop+1,end+1)]);
    const value=chars.slice(start,end).join(''),lower=asciiLower(value);
    if(!validClose || end-start<policy.min_value_code_points || end-start>limit || policy.placeholders.includes(lower))continue;
    if(/[<>]/.test(value) || value.startsWith('[') || !value || ' \t'.includes(chars[start]) || ' \t'.includes(chars[end-1]) || !Array.from(value).some(word))continue;
    if(!quote && !/[:=]/.test(match[0])){
      const classes=[/[A-Z]/.test(value),/[a-z]/.test(value),/[0-9]/.test(value),Array.from(value).some(c=>!word(c))];
      if(classes.filter(Boolean).length<2 && !/^[0-9]+$/.test(value))continue;
    }
    spans.push([start,end]);
  }
  return {spans,anchors};
}

function validateOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      Object.keys(options).some(k => !['enabled_categories', 'custom_terms', 'context', 'threshold'].includes(k)))
    invalid('Invalid analysis options');
}

function validateText(text, config) {
  if (typeof text !== 'string' || Array.from(text).length > config.rules.max_text_code_points)
    invalid('Invalid text type or length');
  if (Array.from(text).some(c => c.codePointAt(0) >= 0xD800 && c.codePointAt(0) <= 0xDFFF))
    invalid('Invalid Unicode scalar value');
}

export function codePointToUtf16(text, offset) {
  if (!Number.isInteger(offset) || offset < 0 || offset > Array.from(text).length)
    invalid('Invalid code-point offset');
  return Array.from(text).slice(0, offset).join('').length;
}

export function utf16ToCodePoint(text, offset) {
  if (!Number.isInteger(offset) || offset < 0 || offset > text.length)
    invalid('Invalid UTF-16 offset');
  const prefix = text.slice(0, offset);
  if (offset > 0 && offset < text.length && /[\uD800-\uDBFF]/.test(text[offset - 1]) && /[\uDC00-\uDFFF]/.test(text[offset]))
    invalid('Offset splits a surrogate pair');
  return Array.from(prefix).length;
}

function referenceValidator(spec, text) {
  const {owner,key,bridge} = spec;
  const label = "(?:" + owner + "(?:(?:['’]s)?(?: internal)?" + bridge + key +
    ")?|" + key + bridge + "(?:(?:for|utk|untuk) )?" + owner + ")";
  const left = new RegExp("(?<![\\w./-])(?:" + label + "|" + spec.otherLeft + ")\\b" + spec.leftLink,'i');
  const right = new RegExp(spec.rightLink + "(?:" + label + "|" + spec.otherRight + ")\\b",'i');
  const [reject,before,after,prefix] = ['rejectValue','rejectLeft','rejectRight','prefix']
    .map(k => new RegExp(spec[k],'i'));
  const chars = Array.from(text);
  return (value,start,end) => {
    const a = chars.slice(Math.max(0,start-96),start).join('');
    const b = chars.slice(end,end+96).join('');
    return !reject.test(value) && !before.test(a) && !after.test(b) &&
      (prefix.test(value) || left.test(a) || right.test(b));
  };
}

function valid(value, kind, phoneFormats) {
  if (kind==='basic_header') return value.length%4===0 &&
    (/[0-9+/=]/.test(value) || (/[A-Z]/.test(value) && /[a-z]/.test(value)));
  if (kind==='bearer') return /[A-Za-z0-9]/.test(value) && value!=='YOUR_TOKEN_HERE' &&
    !['missing','undefined','redacted','your-token'].includes(asciiLower(value));
  if(kind==='my_landline') return valid(value,'phone_selected',phoneFormats) ||
    /^(?:03[ -]?[2-9][0-9]{3}[ -]?[0-9]{4}|0[4-79][ -]?[2-9][0-9]{2}[ -]?[0-9]{4}|08[2-9][ -]?[2-9][0-9]{2}[ -]?[0-9]{3})$/.test(value);
  if(kind==='otp_numeric') return /^[0-9]{4,12}$/.test(value);
  if(kind==='my_labelled') {
    const digits=value.replaceAll('-','');
    const year=Number(digits.slice(0,2)),month=Number(digits.slice(2,4)),day=Number(digits.slice(4,6));
    return day>0 && day<=[0,31,year%4===0?29:28,31,30,31,30,31,31,30,31,30,31][month];
  }
  if(kind==='us_ssn_labelled') {
    const [area,group,serial]=value.split('-');
    return area!=='000' && area!=='666' && Number(area)<900 && group!=='00' && serial!=='0000';
  }
  if(kind==='phone_selected') {
    if((value.match(/\(/g)||[]).length!==(value.match(/\)/g)||[]).length || (value.match(/\(/g)||[]).length>1 || value.includes('(') && value.indexOf(')')<value.indexOf('('))return false;
    const number=value.replace(/[ ().-]/g,''),regions=phoneFormats || {};
    let options;
    if(number.startsWith('+'))options=Object.values(regions).filter(r=>number.slice(1).startsWith(r.country_code)).map(r=>[r,number.slice(1+r.country_code.length)]);
    else if(number.startsWith('0'))options=regions.MY?[[regions.MY,number.slice(1)]]:[];
    else options=regions.US?[[regions.US,number.replace(/^1(?=\d{10}$)/,'')]]:[];
    return options.some(([region,national])=>region.possible_lengths.includes(national.length) && region.patterns.some(p=>new RegExp('^(?:'+p+')$').test(national)));
  }
  if (kind === 'email') {
    const [local, domain] = value.split('@');
    return value.length <= 254 && local.length <= 64 && !local.startsWith('.') &&
      !local.endsWith('.') && !local.includes('..') && domain.split('.').every(p => p.length <= 63);
  }
  const digits = value.replace(/[^0-9]/g, '');
  if (kind === 'my_mobile') {
    const national = value.startsWith('+60') ? '0' + digits.slice(2) : digits;
    return national.startsWith('01') && national.length === (national.startsWith('011') ? 11 : 10);
  }
  if (kind === 'luhn') {
    if (digits.length < 13 || digits.length > 19 || new Set(digits).size === 1) return false;
    const total = Array.from(digits).reverse().reduce((sum, c, i) => {
      const n = Number(c) * (i % 2 ? 2 : 1);
      return sum + (n > 9 ? n - 9 : n);
    }, 0);
    return total % 10 === 0;
  }
  if (kind === 'ipv4')
    return value.split('.').every(p => Number(p) <= 255 && (p === '0' || !p.startsWith('0')));
  if (kind === 'scenario_identity' || kind === 'scenario_passport' || kind === 'selected_passport') return new Set(digits).size > 1;
  if (kind === 'credential') return /[A-Za-z]/.test(value) && /[0-9]/.test(value);
  invalid('Unknown validator');
}

function bounded(text, start, end, matchStart, kind) {
  const chars = Array.from(text);
  const before = chars[start - 1] || '', after = chars[end] || '';
  if (word(before) || word(after)) return false;
  if (matchStart && word(chars[matchStart - 1])) return false;
  if (['passport','labelled_numeric'].includes(kind) && /^[A-Za-z][ \t]{1,8}[A-Za-z][ \t]/.test(chars.slice(matchStart,start).join(''))) {
    const prefix=chars.slice(0,matchStart).join(''),previous=/([A-Za-z])[ \t]{1,8}$/.exec(prefix);
    if(previous&&(!previous.index||!word(Array.from(prefix.slice(0,previous.index)).at(-1))))return false;
  }
  if (kind === 'email') {
    if (before && '.@+-'.includes(before)) return false;
    if (after && '@+-'.includes(after)) return false;
    if (after === '.' && (chars[end + 1] === '.' || word(chars[end + 1]))) return false;
  }
  if (kind === 'passport' && after && '/=-'.includes(after)) return false;
  if (kind === 'numeric' || kind === 'ipv4' || kind === 'labelled_numeric' || kind === 'passport') {
    if (before === '.' || (after === '.' && /[0-9]/.test(chars[end + 1] || ''))) return false;
    if (/[0-9][ -]$/.test(chars.slice(0, start).join('')) || /^[ -][0-9]/.test(chars.slice(end).join(''))) return false;
    if (before && '+-'.includes(before)) return false;
    if (['labelled_numeric','passport'].includes(kind) &&
        (/[0-9][ \t\u00a0-]+$/.test(text.slice(0,codePointToUtf16(text,start))) || /^[ \t\u00a0-]+[0-9]/.test(text.slice(codePointToUtf16(text,end))))) return false;
  }
  if (kind === 'credential' && after && '.@+/=-'.includes(after)) return false;
  return true;
}

export function detect(text, config, options = {}) {
  validateOptions(options);
  validateText(text, config);
  const {rules, categories} = config.rules;
  if (options.enabled_categories != null && (!Array.isArray(options.enabled_categories) || options.enabled_categories.some(k => typeof k !== 'string')))
    invalid('Invalid enabled categories');
  const enabled = new Set(options.enabled_categories ?? Object.keys(categories).filter(k => categories[k].enabled));
  if (Array.from(enabled).some(k => !Object.hasOwn(categories, k))) invalid('Unknown enabled category');
  const terms = options.custom_terms === undefined ? [] : options.custom_terms;
  if (!Array.isArray(terms) || terms.length > config.rules.max_custom_terms) invalid('Invalid custom terms');
  for (const term of terms) {
    validateText(term, config);
    if (Array.from(term).length < 2 || Array.from(term).length > config.rules.max_custom_term_code_points)
      invalid('Invalid custom term length');
  }
  const candidates = [];
  const seenSpans = new Set();
  function add(category, start, end, confidence, source, ruleId, explanation) {
    seenSpans.add(`${category}:${start}:${end}`);
    candidates.push({category, start, end, confidence, source_detector: source, rule_id: ruleId,
      explanation_key: explanation || categories[category].explanation_key});
  }
  const reference = config.rules.reference_pack;
  const basePolicy = config.rules.credential_context;
  const credentialPolicy = basePolicy && reference?.credential_aliases
    ? {...basePolicy, reference_aliases: reference.credential_aliases} : basePolicy;
  const contactFields=new Map();
  const credentials = enabled.has('credential') ? credentialContexts(text, credentialPolicy, contactFields) : {spans:[],anchors:[]};
  const allRules = [...rules, ...(reference?.rules ?? [])];
  // Phone-only view, preserving both UTF-16 and original code-point indices.
  const phoneText = enabled.has('phone') ? text.replace(/[\u00a0\u2007\u2009\u202f]/g,' ')
    .replace(/[\u2010-\u2014\u2212\uff0d]/g,'-') : text;
  for (const [index, rule] of allRules.entries()) {
    if (!enabled.has(rule.category)) continue;
    // 'd' gives exact capture indices, including repeated values in labels/text.
    const regex = new RegExp(rule.pattern, 'gd' + rule.flags);
    const contextual = rule.validator==='customer_reference' && referenceValidator(rule.context,text);
    const subject = rule.category==='phone' ? phoneText : text;
    for (const match of subject.matchAll(regex)) {
      const [uStart, uEnd] = match.indices[rule.group];
      const start = utf16ToCodePoint(text, uStart), end = utf16ToCodePoint(text, uEnd);
      // Only an immediately adjacent software version label on this number.
      if (rule.rule_id==='phone.my_mobile_dotted' && text[uStart]!=='+' &&
          /\b(?:software|firmware|application|app|package)[ \t]{1,8}version[ \t]{0,8}[:=]?[ \t]{0,8}$/i
            .test(text.slice(Math.max(0,uStart-64),uStart))) continue;
      if(rule.category==='credential' && credentials.anchors.some(([a,b])=>a<=utf16ToCodePoint(text,match.index) && utf16ToCodePoint(text,match.index)<b) && !credentials.spans.some(([a,b])=>a===start && b===end))continue;
      if (index >= rules.length && seenSpans.has(`${rule.category}:${start}:${end}`))
        continue;
      if (!bounded(subject, start, end, utf16ToCodePoint(text, match.index), rule.boundary)) continue;
      const value = subject.slice(uStart,uEnd);
      if (contextual ? contextual(value,start,end) : valid(value,rule.validator,config.rules.phone_formats))
        add(rule.category, start, end, rule.confidence, 'regex', rule.rule_id, rule.explanation_key);
    }
  }
  const contacts=new Set();
  if(contactFields.size)for(const c of candidates)if(c.category==='email'||c.category==='phone')contacts.add(c.start);
  for(const [start,end] of credentials.spans) {
    if(contacts.has(contactFields.get(start)))continue;
    add('credential',start,end,0.9,'regex','credential.context','credential_context_disclosure');
  }
  if (credentialPolicy?.repeat_token && candidates.some(f=>f.category==='credential')) {
    const chars=Array.from(text);
    const values=new Set(candidates.filter(f=>f.category==='credential')
      .map(f=>chars.slice(f.start,f.end).join('')));
    const strong=new Set([...values].filter(v=>v.length>=8&&/[A-Za-z]/.test(v)&&/[0-9]/.test(v)));
    // Short values require an explicit copy label on their own line.
    if(credentialPolicy.labelled_copy)for(const match of text.matchAll(new RegExp(credentialPolicy.labelled_copy,'gdi'))){
      if(!values.has(match[1])||!/[0-9]/.test(match[1]))continue;
      const start=utf16ToCodePoint(text,match.indices[1][0]),end=start+match[1].length;
      if(!seenSpans.has('credential:'+start+':'+end))
        add('credential',start,end,0.9,'regex','credential.repeat','credential_repeat');
    }
    if(strong.size)for(const match of text.matchAll(new RegExp(credentialPolicy.repeat_token,'gd'))){
      if(!strong.has(match[1]))continue;
      const start=utf16ToCodePoint(text,match.indices[1][0]),end=start+match[1].length;
      if(!seenSpans.has('credential:'+start+':'+end))
        add('credential',start,end,0.9,'regex','credential.repeat','credential_repeat');
    }
  }
  if (enabled.has('custom_term')) {
    const lowered = asciiLower(text);
    for (const term of terms) {
      const needle = asciiLower(term);
      let position = 0, at;
      while ((at = lowered.indexOf(needle, position)) !== -1) {
        const start = utf16ToCodePoint(text, at), end = utf16ToCodePoint(text, at + term.length);
        if (bounded(text, start, end, start, 'word')) add('custom_term', start, end, 1, 'rule', 'custom.literal');
        position = at + 1;
      }
    }
  }
  return candidates;
}

function evidenceKey(c) {
  return [c.start, c.end, c.category, c.rule_id, c.confidence, c.explanation_key, c.source_detector];
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i++) {
    const result = typeof a[i] === 'number' ? a[i] - b[i] : compareText(a[i], b[i]);
    if (result) return result;
  }
  return 0;
}

export function mergeFindings(text, candidates, config) {
  validateText(text, config);
  const chars = Array.from(text);
  const categories = config.rules.categories, unique = new Map();
  const fields = ['category', 'start', 'end', 'confidence', 'source_detector', 'rule_id', 'explanation_key'].sort();
  for (const original of candidates) {
    if (JSON.stringify(Object.keys(original).sort()) !== JSON.stringify(fields)) invalid('Invalid evidence fields');
    const c = {...original};
    if (!Object.hasOwn(categories, c.category) || !Object.hasOwn(config.explanations, c.explanation_key)) invalid('Unknown evidence category or explanation');
    if (!Number.isInteger(c.start) || !Number.isInteger(c.end) || c.start < 0 || c.start >= c.end || c.end > chars.length)
      invalid('Invalid evidence offsets');
    if (typeof c.confidence !== 'number' || !Number.isFinite(c.confidence) || c.confidence < 0 || c.confidence > 1 || Math.abs(c.confidence * 1000 - Math.round(c.confidence * 1000)) > 1e-8)
      invalid('Invalid evidence confidence');
    if (!['regex', 'rule', 'ner'].includes(c.source_detector) || typeof c.rule_id !== 'string' || !/^[a-z0-9_.-]{1,64}$/.test(c.rule_id)) invalid('Invalid evidence provenance');
    unique.set(JSON.stringify(evidenceKey(c)), c);
  }
  const groups = [];
  for (const c of Array.from(unique.values()).sort((a, b) => compareKeys(evidenceKey(a), evidenceKey(b)))) {
    const group = groups[groups.length - 1];
    if (group && c.start < group.end) {
      group.end = Math.max(group.end, c.end);
      group.evidence.push(c);
    } else groups.push({start: c.start, end: c.end, evidence: [c]});
  }
  const findings = groups.map((g, index) => {
    const priorityKey = c => [-categories[c.category].priority, -c.confidence, -(c.end - c.start), c.category, c.rule_id, c.start, c.end];
    // Same narrow tie between a contextual alias and a heuristic reference as Python.
    const alias = g.evidence.length === 2 && g.evidence.every(e=>e.start===g.start && e.end===g.end)
      && g.evidence.some(e=>e.rule_id==='support.customer_reference')
      && g.evidence.find(e=>e.rule_id==='ner.support_alias');
    const forum = alias && /\b(?:i|he|she|we|they)(?:['’](?:m|s|re)| (?:am|is|are|was|were)) listed as $/i.test(
      chars.slice(Math.max(0,g.start-48),g.start).join(''))
      && /^ (?:on|in) (?:[a-z]{2,20} ){0,3}(?:forum|chat|leaderboard|guild)\b/i.test(chars.slice(g.end,g.end+96).join(''));
    const primary = forum ? alias : [...g.evidence].sort((a, b) => compareKeys(priorityKey(a), priorityKey(b)))[0];
    return {finding_id: 'f' + (index + 1), category: primary.category, start: g.start, end: g.end,
      masked_preview: '[' + primary.category.toUpperCase() + ']', confidence: primary.confidence,
      source_detector: primary.source_detector, explanation_key: primary.explanation_key,
      evidence: g.evidence, explanation_keys: [...new Set(g.evidence.map(c => c.explanation_key))].sort()};
  });
  reviewCues(text, findings, config.risk);
  return findings;
}

// Same bounded code-point windows and cue IDs as helper/structured/engine.py.
// Signed specificity, never risk points. Break ties by locality.
function outsideOwner(left, right, rules) {
  let best=0, nearest=Infinity, local=Infinity, outside=false;
  for (const [before,side] of [[true,left],[false,right]]) {
    const parts=side.split(/[.!?;\r\n]+/);
    if (before) parts.reverse();
    for (const [adjacent,part] of parts.slice(0,2).entries()) {
      for (const [rank,pattern] of rules) {
        const strength=Math.abs(rank)-3*adjacent;
        if (strength<=0 || strength<best) continue;
        for (const match of part.matchAll(pattern)) {
          if (rank>0 && /\bno $/i.test(part.slice(0,match.index)) &&
              /^(?:customer|client|member|patient) (?:record|profile|data|file)s?\b/i.test(part.slice(match.index))) continue;
          if (/\b(?:not|isn't|bukan|bukannya) (?:(?:a|the|his|her|my) )?$/i.test(part.slice(0,match.index))) continue;
          const distance=Array.from(before ? part.slice(match.index+match[0].length) : part.slice(0,match.index)).length;
          if (strength>best || (strength===best && (adjacent<local || (adjacent===local && distance<nearest)))) {
            best=strength; local=adjacent; nearest=distance; outside=rank>0;
          }
        }
      }
    }
  }
  return outside;
}

function phoneFollowup(left,right,previous,following,rules) {
  const label=rules.label.exec(left),action=rules.action.exec(right);
  if(!label || !action)return false;
  // Ignore the adjacent contact's clause and look only one clause
  // beyond this request. Keep the action for "call back to me".
  const before=left.slice(0,label.index).split(/[.!?;,\r\n]+/);
  const after=right.slice(action[0].length).split(/[.!?;,\r\n]+/);
  if(previous)before.shift();
  if(following)after.pop();
  const parts=[...before.slice(-2),...after.slice(0,2)];
  if(before.length)parts.push(before.at(-1)+label[0]);
  if(after.length)parts.push(action[0].replace(/^[ \t,;]+/,'')+after[0]);
  for(const raw of parts) {
    const part=raw.replace(/^[ \t:=-]+|[ \t:=-]+$/g,'');
    if(rules.heading.test(part) || rules.source.test(part) || rules.denial.test(part))return false;
    for(const key of ['published','owner','example']) {
      for(const match of part.matchAll(rules[key])) {
        if(!rules.negated.test(part.slice(0,match.index)))return false;
      }
    }
  }
  return true;
}

function disclosureCue(left,right,contact,rules) {
  if(!rules)return null;
  if(contact && rules.attributed.test(left))return 'third_party_contact';
  const lead=left.replace(rules.field_break,'\n').split(/[.!?;]/).at(-1);
  const clause=lead+' # '+right.split(/[.!?;\r\n]/)[0];
  if(rules.published.test(clause)||(!contact&&!rules.private.test(clause)))return null;
  for(const action of clause.matchAll(rules.action)){
    if(rules.negated.test(clause.slice(0,action.index)))continue;
    const tail=clause.slice(action.index);
    if(rules.broadcast.test(tail)||(rules.external.test(tail)&&!rules.own.test(clause)))
      return 'external_disclosure';
  }
  return null;
}

function reviewCues(text, items, risk) {
  const spec=risk?.review_context;
  if (!items.length || !spec) return;
  const chars = Array.from(text);
  const rules=(risk.contact_rules ?? []).map(([n,s])=>[n,new RegExp(s,'ig')]);
  const disclosure=risk.disclosure && Object.fromEntries(
    Object.entries(risk.disclosure).map(([k,v])=>[k,new RegExp(v,['action','field_break'].includes(k)?'ig':'i')]));
  const followup=risk.phone_followup && Object.fromEntries(
    Object.entries(risk.phone_followup).map(([k,v])=>[k,new RegExp(v,['published','owner','example'].includes(k)?'ig':'i')]));
  const bounds=items.filter(f=>f.category==='email'||f.category==='phone');
  let index=0;
  const patterns = Object.fromEntries(Object.entries(spec).map(([k,v])=>[k,new RegExp(v,'i')]));
  const alias = f => f.evidence.some(e=>e.rule_id==='ner.support_alias');
  for (const [i,item] of items.entries()) {
    const {start,end,category:cat}=item;
    const contact = cat==='email' || cat==='phone';
    if (['person','organisation'].includes(cat) && item.evidence.some(e=>e.rule_id==='ner.work_'+cat))
      item.review_cue='private_matter';
    if (cat==='custom_term' && item.evidence.some(e=>e.rule_id==='support.sample_reference') &&
        item.evidence.every(e=>['support.sample_reference','support.customer_reference'].includes(e.rule_id) &&
          e.start===start && e.end===end)) item.review_cue='example_record';
    if (contact) {
      const lo=bounds[index-1]?.end ?? 0;
      const hi=bounds[++index]?.start ?? chars.length;
      const left=chars.slice(Math.max(lo,start-160),start).join('');
      const right=chars.slice(end,Math.min(hi,end+160)).join('');
      if (outsideOwner(left,right,rules))
        item.review_cue='third_party_contact';
      else if (cat==='phone' && followup && phoneFollowup(left,right,lo>0,hi<chars.length,followup))
        item.review_cue='phone_followup';
      const cue=disclosureCue(left,right,true,disclosure);
      if(cue&&!item.review_cue)item.review_cue=cue;
    } else if (['person','organisation'].includes(cat)&&!item.review_cue) {
      const cue=disclosureCue(chars.slice(Math.max(0,start-160),start).join(''),
        chars.slice(end,end+160).join(''),false,disclosure);
      if(cue)item.review_cue=cue;
    }
    const prev=items[i-1];
    if (!prev || start-prev.end>48) continue;
    const gap=chars.slice(prev.end,start).join('');
    const before=chars.slice(Math.max(0,prev.start-72),prev.start).join('');
    const prior=prev.category;
    if (items.length===2 && prior==='person' && !alias(prev) && contact && !item.review_cue &&
        patterns.signature.test(before) && patterns.separator.test(gap) && !/[^ \t\r\n]/.test(chars.slice(end).join('')) &&
        !patterns.forward.test(chars.slice(0,prev.start).join('')))
      item.review_cue='signature';
    if (patterns.colleague.test(before+gap) || /[.!?]/.test(gap)) continue;
    const identity=k=>k==='person'||k==='organisation';
    if (identity(cat) && identity(prior) && patterns.self) {
      const lead=before.split(/[.!?;\r\n]/).at(-1);
      const nearby=lead+gap+chars.slice(end,end+68).join('').split(/[.!?;\r\n]/)[0];
      if (patterns.self.test(lead) || patterns.background.test(nearby) ||
          (patterns.technical.test(nearby) && !patterns.private_role.test(nearby))) continue;
    }
    if (prior==='person' && cat==='person' && alias(prev)!==alias(item) && patterns.alias.test(gap))
      item.review_cue='name_alias';
    else if ((prior==='person' && cat==='organisation' && patterns.link.test(gap)) ||
             (prior==='organisation' && cat==='person' && patterns.reverse.test(gap)))
      item.review_cue='affiliation';
  }
}

export function scoreFindings(findings, config, options = {}) {
  validateOptions(options);
  const risk = config.risk;
  const threshold = options.threshold ?? risk.default_review_threshold;
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) invalid('Invalid review threshold');
  const context = options.context ?? {};
  if (typeof context !== 'object' || Array.isArray(context) ||
      Object.keys(context).some(k => !['is_https', 'cross_origin_destination'].includes(k)) ||
      Object.values(context).some(v => v !== null && typeof v !== 'boolean')) invalid('Invalid destination context');
  const counts = {}, contributions = [];
  let previousEnd = -1, raw = 0;
  for (const f of findings) {
    if (!Number.isInteger(f.start) || !Number.isInteger(f.end) || f.start < 0 || f.start < previousEnd || f.start >= f.end || !Array.isArray(f.evidence) || !f.evidence.length)
      invalid('Scoring requires sorted non-overlapping merged findings');
    previousEnd = f.end;
    if (!Object.hasOwn(risk.weights, f.category)) invalid('Unknown scoring category');
    if (typeof f.confidence !== 'number' || !Number.isFinite(f.confidence) || f.confidence < 0 || f.confidence > 1 || Math.abs(f.confidence * 1000 - Math.round(f.confidence * 1000)) > 1e-8)
      invalid('Invalid scoring confidence');
    if (f.confidence > 0) (counts[f.category] ??= []).push(Math.floor(f.confidence * 1000 + 0.5));
  }
  for (const category of Object.keys(counts).sort()) {
    const values = [...counts[category]].sort((a, b) => b - a).slice(0, risk.quantity_caps[category]);
    const units = values.reduce((a, b) => a + b, 0) * risk.weights[category];
    raw += units;
    contributions.push({category, count: counts[category].length, counted: values.length, points: units / 1000});
  }
  const bonuses = risk.bonuses.filter(b => b.categories.every(c => Object.hasOwn(counts, c))).map(b => ({...b, categories: [...b.categories]}));
  const modifiers = [];
  if (Object.keys(counts).length) {
    if (context.is_https === false) modifiers.push({id: 'non_https', points: risk.destination_modifiers.non_https});
    if (context.cross_origin_destination === true) modifiers.push({id: 'cross_origin', points: risk.destination_modifiers.cross_origin});
  }
  raw += [...bonuses, ...modifiers].reduce((sum, b) => sum + b.points, 0) * 1000;
  const score = Math.min(100, Math.floor((raw + 500) / 1000));
  const level = risk.levels.filter(x => score >= x.minimum).at(-1).label;
  let reason = score >= threshold ? 'threshold' : null;
  if (threshold===risk.default_review_threshold && score<risk.strong_confirmation_threshold) {
    const cues=new Set(findings.filter(f=>f.confidence>0).map(f=>f.review_cue));
    if (cues.has('signature') && findings.length===2) reason=null;
    else if (cues.has('example_record') && findings.every(f=>f.review_cue==='example_record' ||
      (['person','organisation'].includes(f.category) && !f.review_cue))) reason=null;
    else if (!reason) reason=['third_party_contact','name_alias','affiliation','private_matter','phone_followup','external_disclosure'].find(k=>cues.has(k)) ?? null;
  }
  return {provisional: true, score, level, review_threshold: threshold, review_recommended: Boolean(reason), review_reason: reason,
    strong_confirmation: score >= risk.strong_confirmation_threshold, contributions, bonuses, destination_modifiers: modifiers};
}

export function analyse(text, config, options = {}) {
  const candidates = detect(text, config, options);
  const findings = mergeFindings(text, candidates, config);
    const enabled = new Set(options.enabled_categories ?? Object.keys(config.rules.categories).filter(k => config.rules.categories[k].enabled));
  return {schema_version: 1, offset_unit: 'unicode_code_point', raw_finding_count: candidates.length,
    findings, risk: scoreFindings(findings, config, options),
      detector_status: {regex: Array.from(enabled).some(k => k !== 'custom_term') ? 'available' : 'disabled',
        rules: enabled.has('custom_term') ? 'available' : 'disabled', ner: 'unavailable'}};
}
