"""Validated persistent policy and bounded custom matching; no content logging."""
from copy import deepcopy
import ipaddress
import json
from pathlib import Path
import re
import unicodedata

POLICY=json.loads((Path(__file__).resolve().parents[1]/'shared/policy.json').read_text(encoding='utf-8'))
BLANK_CODE_POINTS=frozenset(POLICY['blank_code_points'])

def nonblank(value):
    # Explicit shared policy; never strip or rewrite saved labels/patterns.
    return any(ord(c) not in BLANK_CODE_POINTS for c in value)

def scalar(value, minimum, maximum):
    return isinstance(value,str) and minimum<=len(value)<=maximum and not any(0xD800<=ord(c)<=0xDFFF for c in value)

def settings(value):
    if not isinstance(value,dict) or set(value)!=set(POLICY['defaults']): raise ValueError('invalid_settings')
    if type(value['warning_threshold']) is not int or not 1<=value['warning_threshold']<=100: raise ValueError('threshold_1_to_100')
    cats=value['enabled_categories']
    if not isinstance(cats,list) or any(not isinstance(c,str) for c in cats) or len(set(cats))!=len(cats) or not set(cats)<=set(POLICY['categories']): raise ValueError('invalid_categories')
    if any(type(value[k]) is not bool for k in ('ner_enabled','event_storage_enabled')): raise ValueError('invalid_boolean')
    return {**value,'enabled_categories':sorted(cats)}

def hostname(value):
    if not isinstance(value,str) or not value.isascii() or not 1<=len(value)<=253: raise ValueError('hostname_only')
    value=value.lower()
    if re.fullmatch(r'[0-9.]+',value):
        try: return str(ipaddress.IPv4Address(value))
        except ValueError: raise ValueError('hostname_only') from None
    if not all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?',label) for label in value.split('.')): raise ValueError('hostname_only')
    return value

def compile_pattern(pattern):
    if not scalar(pattern,1,POLICY['max_pattern_code_points']) or not pattern.isascii(): raise ValueError('unsupported_regex')
    atoms=[]; i=0
    classes={'[A-Z]':('range','AZ'),'[a-z]':('range','az'),'[0-9]':('range','09'),'[A-Za-z]':('range','AZaz'),'[A-Za-z0-9]':('range','AZaz09')}
    while i<len(pattern):
        if pattern[i]=='[':
            key=next((k for k in classes if pattern.startswith(k,i)),None)
            if key is None: raise ValueError('unsupported_regex')
            kind,chars=classes[key]; i+=len(key)
        elif pattern[i]=='\\':
            i+=1
            if i>=len(pattern): raise ValueError('unsupported_regex')
            if pattern[i]=='d': kind,chars='range','09'
            elif pattern[i] in r'\.^$*+?{}[]()|-/': kind,chars='literal',pattern[i]
            else: raise ValueError('unsupported_regex')
            i+=1
        else:
            if pattern[i] in '.^$*+?{}]()|(' or ord(pattern[i])<32: raise ValueError('unsupported_regex')
            kind,chars='literal',pattern[i]; i+=1
        lo=hi=1
        if i<len(pattern) and pattern[i]=='{':
            match=re.match(r'\{([1-9][0-9]?)(?:,([1-9][0-9]?))?\}',pattern[i:])
            if not match: raise ValueError('unsupported_regex')
            lo=int(match[1]); hi=int(match[2] or match[1]); i+=len(match[0])
            if not 1<=lo<=hi<=POLICY['max_regex_repeat']: raise ValueError('unsupported_regex')
        atoms.append((kind,chars,lo,hi))
        if len(atoms)>POLICY['max_regex_atoms'] or sum(a[3] for a in atoms)>POLICY['max_regex_span']: raise ValueError('unsupported_regex')
    return atoms

def rule(value):
    if not isinstance(value,dict) or set(value)!={'label','pattern','rule_type','enabled'}: raise ValueError('invalid_rule')
    if not scalar(value['label'],1,POLICY['max_label_code_points']) or not nonblank(value['label']) or any(ord(c)<32 for c in value['label']): raise ValueError('label_1_to_64')
    if not scalar(value['pattern'],2,POLICY['max_pattern_code_points']) or not nonblank(value['pattern']): raise ValueError('pattern_2_to_128')
    if value['rule_type'] not in ('literal','keyword','regex') or type(value['enabled']) is not bool: raise ValueError('invalid_rule_type')
    if value['rule_type']=='regex': compile_pattern(value['pattern'])
    return deepcopy(value)

def custom_candidates(text,rules,enabled=True):
    if not scalar(text,0,10000) or not isinstance(rules,list) or len(rules)>POLICY['max_rules']: raise ValueError('invalid_custom_scan')
    result=[]; steps=0
    def word(c): return bool(c) and (c=='_' or unicodedata.category(c)[0] in 'LMN')
    def lower(s): return s.translate(str.maketrans('ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz'))
    for item in rules:
        parsed=rule({k:item[k] for k in ('label','pattern','rule_type','enabled')})
        if not parsed['enabled'] or not enabled: continue
        if type(item['rule_id']) is not int or not 1<=item['rule_id']<=2147483647: raise ValueError('invalid_rule_id')
        pattern=parsed['pattern']; atoms=compile_pattern(pattern) if parsed['rule_type']=='regex' else None
        haystack=lower(text) if parsed['rule_type']=='keyword' else text
        needle=lower(pattern) if parsed['rule_type']=='keyword' else pattern
        start=0
        while start<len(text):
            if atoms:
                positions={start}
                for kind,chars,lo,hi in atoms:
                    next_positions=set()
                    for position in positions:
                        for n in range(1,hi+1):
                            steps+=1
                            if steps>POLICY['max_match_steps']: raise ValueError('custom_rule_budget_exceeded')
                            at=position+n-1
                            if at>=len(text): break
                            c=text[at]
                            matches=c==chars if kind=='literal' else any(chars[k]<=c<=chars[k+1] for k in range(0,len(chars),2))
                            if not matches: break
                            if n>=lo: next_positions.add(position+n)
                    positions=next_positions
                    if not positions: break
                end=max(positions) if positions else start
            else:
                start=haystack.find(needle,start)
                if start<0: break
                end=start+len(pattern)
                if parsed['rule_type']=='keyword' and (word(text[start-1] if start else '') or word(text[end] if end<len(text) else '')):
                    start+=1; continue
            if end>start:
                result.append({'category':'custom_term','start':start,'end':end,'confidence':1.0,'source_detector':'rule',
                    'rule_id':'custom.'+str(item['rule_id']),'explanation_key':'custom_term_disclosure'})
                if len(result)>POLICY['max_candidates']: raise ValueError('custom_candidate_limit')
                start=end
            else: start+=1
    return result
