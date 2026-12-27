"""Bounded local credential-label grammar; original code-point spans only.

One insertion/deletion/substitution/adjacent swap on configured long labels.
No fuzzy values, learned private-value lists, external verification or logging.
Exact ASCII spaced-letter labels require a direct connector; no fuzzy spacing.
"""
import re
import unicodedata


def word(c):return bool(c) and (c=='_' or unicodedata.category(c)[0] in 'LMN')
def lower(s):return s.translate(str.maketrans('ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz'))
def compact(s):return re.sub(r'[ _\t\r\n-]','',lower(s))


def one_edit(a,b):
    if a==b:return True
    if abs(len(a)-len(b))>1:return False
    i=0
    while i<min(len(a),len(b)) and a[i]==b[i]:i+=1
    if len(a)>len(b):return a[i+1:]==b[i:]
    if len(b)>len(a):return a[i:]==b[i+1:]
    return a[i+1:]==b[i+1:] or i+1<len(a) and a[i]==b[i+1] and a[i+1]==b[i] and a[i+2:]==b[i+2:]


# Deliberately narrower than the ordinary qualified/reverse label grammar.
SPACED_CONNECTOR = r'''^["'`]?[ \t]{0,8}(?::|=|\bis(?:[ \t]{1,8}now)?\b|\bwas(?:[ \t]{1,8}set[ \t]{1,8}to)?\b|\bset[ \t]{1,8}to\b)[ \t\r\n]{0,8}'''


def spaced_label(text,tokens,index,p,exact,max_letters):
    """Consume one complete, bounded single-ASCII-letter run, never a suffix."""
    def letter(token):return bool(re.fullmatch('[A-Za-z]',token.group()))
    at=tokens[index].start()
    if not letter(tokens[index]) or index+1>=len(tokens) or not letter(tokens[index+1]):return False,None
    if not re.fullmatch('[ \t]{1,8}',text[tokens[index].end():tokens[index+1].start()]):return False,None
    if index and letter(tokens[index-1]) and re.fullmatch('[ \t]{1,8}',text[tokens[index-1].end():at]):return True,None
    normal='';end=at
    for current in tokens[index: index+max_letters+1]:
        if not letter(current) or end!=at and not re.fullmatch('[ \t]{1,8}',text[end:current.start()]):break
        if current.end()-at>p['max_label_code_points']:return True,None
        normal+=lower(current.group());end=current.end()
        if len(normal)>max_letters:return True,None
    if normal not in exact or end<len(text) and word(text[end]):return True,None
    if not re.match(SPACED_CONNECTOR,text[end:end+p['max_connector_code_points']],re.ASCII|re.IGNORECASE):return True,None
    return True,(0,-(end-at),exact[normal],end)


def fuzzy_context(text,start,end,p):
    """Spend edit comparisons only at a forward/reverse disclosure candidate."""
    if re.match(p['connector_pattern'],text[end:end+p['max_connector_code_points']],re.ASCII|re.IGNORECASE):return True
    before=text[max(0,start-p['max_value_code_points']-40):start]
    return bool(re.search(p['reverse_link_pattern']+'$',before,re.ASCII|re.IGNORECASE) and
                re.search(p['reverse_action_pattern'],before,re.ASCII|re.IGNORECASE))


def authentication_context(text,p):
    # Config regexes use portable ASCII boundaries; reject Unicode word infixes.
    return any(not (m.start() and word(text[m.start()-1])) and
               not (m.end()<len(text) and word(text[m.end()]))
               for m in re.finditer(p['authentication_context_pattern'],text,re.ASCII|re.IGNORECASE))


def possessive_context(text):
    match=re.search(r'\b(?:my|our|your)[ \t]*$',text,re.ASCII|re.IGNORECASE)
    return bool(match and (not match.start() or not word(text[match.start()-1])))


def value_at(text,at,p,family,wrapper=None):
    start=at;end=at;limit=p['max_value_code_points'];quote=p['quotes'].get(text[at:at+1]);newlines=0
    code=family in ('one_time_code','pin','recovery_code')
    if quote:
        start+=1;end=start
        while end<len(text) and end-start<=limit:
            if text[end] in '\r\n':
                newlines+=text[end]=='\n' or text[end]=='\r' and text[end+1:end+2]!='\n'
                if newlines>p['max_quoted_line_breaks']:return None,end+1
            if text[end]==quote:
                if (quote in "'’" and end>start and word(text[end-1]) and word(text[end+1:end+2])
                        and quote in text[end+1:start+limit+1]):
                    end+=1
                    continue
                slash=end-1
                while slash>=start and text[slash]=='\\':slash-=1
                if (end-1-slash)%2==0:break
            end+=1
        valid=end<len(text) and text[end]==quote
        consumed=end+1 if valid else end
    else:
        grouped=re.match(p['grouped_code'],text[start:start+32]) if code or family=='password' else None
        if grouped:
            end=start+grouped.end()
        else:
            # Preserve punctuation inside a password. A separator followed
            # by an assignment starts another field, not the secret's tail.
            while end<len(text) and end-start<=limit:
                c=text[end]
                if c in ',;&' and re.match(p['field_separator'],text[end:end+36]):break
                if c in p['token_delimiters'] or ord(c) in p['value_whitespace_code_points']:
                    if not (not code and c in ",;'’" and end>start and word(text[end+1:end+2])):break
                end+=1
        valid=end-start<=limit
        consumed=end
        if not grouped and end<len(text) and text[end] in p['quote_delimiters'] and text[end]!=wrapper and not code:
            return None,end+1
        while end>start and text[end-1] in ('.!?)' if code else '.'):end-=1
        if end>start and text[end-1]==wrapper and wrapper in (')','}',']'):end-=1
    value=text[start:end]
    if not valid or not value or end-start>limit:return None,consumed
    if value[0] in ' \t\r\n' or value[-1] in ' \t\r\n' or value.startswith(('[','<')):return None,consumed
    if compact(value) in {compact(v) for v in p['placeholders']} or not any(word(c) for c in value):return None,consumed
    return {'start':start,'end':end,'quoted':bool(quote),'value':value},consumed


def plausible(item,family,assignment,p,natural_password=False,label="",tail=""):
    value=item['value'];rule=p['families'][family];n=len(value)
    if re.fullmatch(p['grouped_code'],value):
        value=re.sub('[^0-9]','',value);n=len(value)
    if n < rule['min_length']:
        if family=='password' and n>=4 and (assignment or item['quoted'] or natural_password) and re.search('[0-9]',value) and re.search('[a-zA-Z]',value):
            return True
        short_numeric = p.get('short_numeric_password')
        return bool(
            family == 'password' and short_numeric and n >= short_numeric['min_length']
            and (label.endswith('password') or label in short_numeric['aliases'])
            and re.fullmatch('[0-9]+', value)
            and (assignment or item['quoted'] or natural_password)
            and (item['quoted'] or not re.match(short_numeric['unquoted_tail_denial'], tail, re.ASCII | re.IGNORECASE))
        )
    if n > rule['max_length']:return False
    kind=rule['value_kind']
    whitespace=any(ord(c) in p['value_whitespace_code_points'] for c in value)
    if kind in ('numeric','code','recovery') and whitespace:return False
    if kind=='numeric':return bool(re.fullmatch('[0-9]+',value))
    if kind=='code':return bool(re.fullmatch('[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*',value)) and (bool(re.search('[0-9]',value)) or bool(re.fullmatch('[A-Z]+',value)))
    if kind=='recovery':
        return bool(re.search('[0-9]',value)) or bool(re.search('[A-Z]',value)) and '-' in value
    if family=='access_secret' and whitespace and not item['quoted']:return False
    if item['quoted'] or assignment:return True
    # A possessive/authentication disclosure can contain a single plain word.
    # Do not infer this from arbitrary descriptive prose about passwords.
    if family=='password' and natural_password:return lower(value) not in p.get('natural_password_non_values',[])
    classes=[bool(re.search('[A-Z]',value)),bool(re.search('[a-z]',value)),bool(re.search('[0-9]',value)),any(not word(c) for c in value)]
    return sum(classes)>=2 or bool(re.fullmatch('[0-9]+',value))


def credential_family_matches(text,p,contact_fields=None):
    tokens=list(re.finditer('[A-Za-z0-9]+',text));matches=[];anchors=[];seen=set();skip=-1;work=0
    aliases=[];exact={};cross_line=set()
    for family,rule in p['families'].items():
        for label in rule['labels']:
            normal=compact(label);entry=(normal,family,label)
            aliases.append(entry);exact[normal]=entry
    for family, labels in p.get('reference_aliases', {}).items():
        for label in labels:
            normal=compact(label)
            exact.setdefault(normal, (normal,family,label))
    exclusions={compact(v) for v in p['fuzzy_label_exclusions']}
    max_letters=min(p['max_label_code_points'],max(map(len,exact),default=0))
    for index,token in enumerate(tokens):
        at=token.start()
        if at<skip or at and word(text[at-1]):continue
        spaced,choice=spaced_label(text,tokens,index,p,exact,max_letters)
        choices=[choice] if choice else [];normal=''
        for offset in range(0 if spaced else p['max_label_tokens']):
            if index+offset>=len(tokens):break
            current=tokens[index+offset]
            if current.end()-at>p['max_label_code_points']:break
            if offset and not re.fullmatch('[ _\t-]{1,8}',text[tokens[index+offset-1].end():current.start()]):break
            normal+=lower(current.group())
            if current.end()<len(text) and word(text[current.end()]):continue
            if normal in exact:choices.append((0,-(current.end()-at),exact[normal],current.end()))
            if len(normal)>=p['fuzzy_min_label_letters'] and normal not in exact and normal not in exclusions and fuzzy_context(text,at,current.end(),p):
                for label,family,original in aliases:
                    if len(label)<p['fuzzy_min_label_letters'] or abs(len(label)-len(normal))>1 or label==normal:continue
                    work+=1
                    if work>p['max_fuzzy_comparisons']:raise ValueError('credential_work_limit')
                    if one_edit(normal,label):choices.append((1,-(current.end()-at),(label,family,original),current.end()))
        if not choices:continue
        # Long qualified labels take precedence over inner short aliases.
        edit,_,(label,family,original),label_end=min(choices,key=lambda c:(c[0],c[1],c[2][1]))
        skip=label_end
        before=text[max(0,at-p['context_code_points']):at]
        before=re.split(r'[.;!?\r\n]',before)[-1]
        following=text[label_end:label_end+p['max_connector_code_points']]
        connector=None;bare_link=False
        if label in ('sid','sessionid') and not re.search(p['named_cookie'],before,re.ASCII|re.I):
            continue
        # A generic code needs a direct authentication purpose. Bind it to
        # the label, never to an arbitrary sign-in mention elsewhere.
        auth_link=False
        if not spaced and not edit:
            if label in ('code','kod'):
                connector=re.match(p['auth_code_link'],following,re.ASCII|re.I)
                auth_link=bool(connector)
                if auth_link and re.search(p['other_code'],before,re.ASCII|re.I):continue
            connector=connector or re.match(p['disclosure_connector'],following,re.ASCII|re.IGNORECASE)
        if label=='kod' and not auth_link:continue
        connector=connector or re.match(SPACED_CONNECTOR if spaced else p['connector_pattern'],following,re.ASCII|re.IGNORECASE)
        if not connector and not spaced and not edit and (label=='pin' or label not in p['ambiguous_labels']):
            if re.search(r'\b(?:set|change|reset|update)(?: the| my| your)?[ \t]+$',before,re.ASCII|re.I):
                connector=re.match(r'[ \t]{1,8}to[ \t]{1,8}',following,re.ASCII|re.I)
            if not connector:
                connector=re.match(p['bare_connector'],following,re.ASCII)
                bare_link=bool(connector)
        item=None;consumed=label_end;assignment=False
        if connector:
            wrapper=None
            if at and text[label_end:label_end+1] not in p['quotes']:
                wrapper={**p['quotes'],'(':')','[':']','{':'}'}.get(text[at-1])
                if not wrapper:
                    opening=re.search(p['quoted_lead'],before,re.ASCII|re.I)
                    if opening:wrapper=p['quotes'].get(opening[1])
            start=label_end+connector.end()
            if label in ('backupcodes','recoverycodes'):
                bullet=re.match(p['list_bullet'],text[start:start+8])
                if bullet:start+=bullet.end()
            item,consumed=value_at(text,start,p,family,wrapper)
            assignment=bool(re.search('[:=：]',connector.group()))
            anchors.append((at,max(label_end+1,consumed+1)))
        elif not spaced:
            # Bounded value-before-label disclosures, e.g. "enter X as my PIN".
            back=max(0,at-p['max_value_code_points']-40)
            for action in re.finditer(p['reverse_action_pattern'],text[back:at],re.ASCII|re.IGNORECASE):
                candidate,end=value_at(text,back+action.end(),p,family)
                if candidate and re.fullmatch(p['reverse_link_pattern'],text[end:at],re.ASCII|re.IGNORECASE):
                    item,consumed=candidate,end;assignment=True
                    anchors.append((back+action.start(),label_end+1));break
        if not item:continue
        if connector and not item['quoted']:
            if re.match(p['prose'],text[start:start+64],re.ASCII|re.I):continue
            if item['value'].startswith('$') and compact(item['value'][1:].strip('{}'))==label:continue
            if bare_link and family in ('password','access_secret') and not re.search('[a-zA-Z]',item['value']):continue
        # A cleared assignment can precede a contact field. Preserve actual
        # next-line passwords, quoted strings and inline values.
        if connector and not item['quoted'] and re.search(r'[\r\n]', connector.group()):
            line = text[start:start+96]
            if re.match(p['blank_field'],line,re.ASCII|re.I) or re.match(p['annotation_field'],line,re.ASCII|re.I):continue
            cross_line.add(start)
            field=re.match(r'([a-zA-Z][a-zA-Z0-9_-]{1,40})[:=]',line)
            if field:
                key=compact(field[1])
                contact=key in ('phone','mobile','telefon','tel','emel','email','customer')
                if (key in exact or contact) and re.match(r'\u2022{3}',line[field.end():]):continue
                if contact and contact_fields is not None:
                    contact_fields[start]=start+field.end()
            heading=re.match(r'([A-Za-z][A-Za-z_ \t-]{1,47})[:=](?=[ \t\r\n]|$)',line)
            if (heading and compact(heading[1]) in exact) or re.match(p['empty_assignment'],line):continue
            if re.match(p['next_field'],line,re.ASCII|re.I):continue
            if re.match(r'(?:customer[ \t]{1,8}(?:e-?mail|phone|mobile)[ \t]{0,8}[:=]|'
                        r'e-?mail[:=][ \t]{1,8}(?=[^ \t\r\n@]{1,64}@|\u2022{3}|\[EMAIL_\d+\]))',
                        line, re.ASCII | re.IGNORECASE):
                continue
            # Only the heading before a name or its redaction. The value
            # and any following assignments still get their own checks.
            if family=='password' and assignment and lower(item['value'])=='customer:':
                tail = text[item['end']:item['end']+96]
                if re.match(r"[ \t]{1,8}(?:[A-Z][A-Za-z'-]{1,31}[ \t]{1,8}[A-Z][A-Za-z'-]{1,31}|"
                            r"\[(?:PERSON|EMAIL|PHONE)_[0-9]{1,5}\]|\u2022{3,80})(?=[ \t\r\n,;.]|$)", tail):
                    continue
                # Defer to the enabled phone/email validators at this exact offset.
                gap = re.match(r'[ \t]{1,8}', tail)
                if contact_fields is not None and gap:
                    contact_fields[item['start']] = item['end'] + gap.end()
        bare=p['bare_label_value_overrides'].get(label)
        if bare and (not bare['min_length']<=len(item['value'])<=bare['max_length'] or
                     bare['require_ascii_letter_digit'] and not (re.search('[A-Za-z]',item['value']) and re.search('[0-9]',item['value']))):continue
        local=before+' '+text[label_end:min(len(text),consumed+40)]
        if label in p['ambiguous_labels'] and not auth_link:
            if re.search(p['ambiguity_denials'].get(label,'(?!)'),local,re.ASCII|re.IGNORECASE):continue
            auth=authentication_context(local,p)
            if label in ('code','key') and not auth:continue
            if label in ('token','secret') and not (assignment or auth):continue
            if label=='pass':
                possessive=possessive_context(before)
                if not (assignment or auth or possessive):continue
                # An explicit purpose qualifier on an ambiguous pass needs auth
                # context. This excludes ordinary event/venue passes generically.
                if re.match(r'^[ \t]{1,8}(?:for|on)\b',following,re.ASCII|re.IGNORECASE) and not auth:continue
                if re.fullmatch('[0-9]+',item['value']) and not auth:continue
            if label=='pin' and not (assignment or auth or bare_link or re.match(r'[ \t]+(?:saya|anda|dia|pelanggan)\b',following,re.ASCII|re.I) or re.search(r'\b(?:my|our|your|the)[ \t]*$',before,re.ASCII|re.IGNORECASE)):continue
        possessive=possessive_context(before)
        natural_password=possessive or authentication_context(before,p) or label.startswith(('login','account','signin'))
        if not plausible(item,family,assignment,p,natural_password,label,text[consumed:consumed+40]):continue
        for _ in range(12):
            key=(item['start'],item['end'])
            if key in seen:break
            seen.add(key);matches.append({'family':family,'start':key[0],'end':key[1],'label_start':at,'label_end':label_end,'label_edit_distance':edit})
            if not connector or edit or label in p['ambiguous_labels']:break
            join=re.match(p['list_separator'],text[consumed:consumed+16],re.I|re.ASCII)
            if not join:break
            # Singular assignments often precede another field or reference.
            if not label.endswith('s') and not re.search('[a-z]',join.group(),re.I|re.ASCII):break
            if re.match(p['next_assignment'],text[consumed+join.end():consumed+join.end()+64]):break
            item,consumed=value_at(text,consumed+join.end(),p,family)
            if not item or not plausible(item,family,False,p):break
            if not item['quoted'] and not re.search('[0-9]',item['value']):break
            if family in ('access_secret','password') and not re.search('[a-zA-Z]',item['value']):break
    # Only defer a compact next-line assignment when its own independently
    # validated secret starts under the heading. Preserve ambiguous strings.
    if cross_line:
        nested={m['label_start'] for m in matches if m['label_start'] in cross_line
                and m['start']>m['label_end'] and text[m['label_end']] in ':='}
        matches=[m for m in matches if m['start'] not in nested]
    return matches,anchors
