"""Deterministic structured reference engine. Never logs or persists text."""

from copy import deepcopy
import json
import math
from pathlib import Path
import re
import unicodedata
from helper.structured.credentials import credential_family_matches


SHARED = Path(__file__).resolve().parents[2] / "shared"
# One character for one character. Only phone rules see this view, including
# their boundary checks. Every range still addresses the original draft.
PHONE_SEPARATORS = str.maketrans({**dict.fromkeys('\u00a0\u2007\u2009\u202f', ' '),
                                 **dict.fromkeys('\u2010\u2011\u2012\u2013\u2014\u2212\uff0d', '-')})


def load_config():
    return {
        "rules": json.loads((SHARED / "structured_rules.json").read_text(encoding="utf-8")),
        "risk": json.loads((SHARED / "risk_config.json").read_text(encoding="utf-8")),
        "explanations": json.loads((SHARED / "explanations.json").read_text(encoding="utf-8")),
    }


def _word(char):
    return bool(char) and (char == "_" or unicodedata.category(char)[0] in "LMN")


def _ascii_lower(text):
    return text.translate(str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz"))


def _credential_contexts(text, policy, contact_fields):
    """Bounded label/value grammar. Keep original characters and half-open spans."""
    if not policy:
        return [], []
    if policy.get('families'):
        matches,anchors=credential_family_matches(text,policy,contact_fields)
        return [(m['start'],m['end']) for m in matches],anchors
    evidence, anchors = [], []
    for match in re.finditer(policy['anchor_pattern'], text, re.ASCII | re.IGNORECASE):
        if match.start() and _word(text[match.start()-1]):
            continue
        start = match.end(); end = start
        limit = policy['max_value_code_points']
        quote = policy['quotes'].get(text[start:start+1])
        if quote:
            start += 1; end = start
            while end < len(text) and end-start <= limit:
                if text[end] in '\r\n' or text[end] == quote and (end == start or text[end-1] != '\\'):
                    break
                end += 1
            valid_close = end < len(text) and text[end] == quote
        else:
            while end < len(text) and end-start <= limit and text[end] not in policy['token_delimiters']:
                end += 1
            valid_close = not (end < len(text) and text[end] not in policy['token_delimiters'])
            while end > start and text[end-1] == '.':
                end -= 1
        # Do not allow a legacy rule to present a prefix as the entire value.
        anchors.append((match.start(), max(match.end()+1,end+1)))
        value = text[start:end]
        lower = _ascii_lower(value)
        if not valid_close or not policy['min_value_code_points'] <= len(value) <= limit or lower in policy['placeholders']:
            continue
        if any(c in value for c in '<>') or value.startswith('[') or not value or value[0] in ' \t' or value[-1] in ' \t':
            continue
        if not any(_word(c) for c in value):
            continue
        if not quote and not any(c in match.group(0) for c in ':='):
            # Natural prose needs stronger token structure than one lowercase word.
            classes = [bool(re.search(r'[A-Z]', value)), bool(re.search(r'[a-z]', value)), bool(re.search(r'[0-9]', value)), any(not _word(c) for c in value)]
            if sum(classes) < 2 and not re.fullmatch(r'[0-9]+',value):
                continue
        evidence.append((start, end))
    return evidence, anchors


def _validate_text(text, config):
    if not isinstance(text, str) or len(text) > config["rules"]["max_text_code_points"]:
        raise ValueError("Invalid text type or length")
    if any(0xD800 <= ord(c) <= 0xDFFF for c in text):
        raise ValueError("Invalid Unicode scalar value")


def _reference_validator(spec):
    """Compile shared bounded context expressions once per scan, never cache draft values."""
    def compile_pattern(expression):
        return re.compile(expression, re.I | re.ASCII).search

    owner, key, bridge = spec['owner'], spec['key'], spec['bridge']
    label = rf"(?:{owner}(?:(?:['’]s)?(?: internal)?{bridge}{key})?|{key}{bridge}(?:(?:for|utk|untuk) )?{owner})"
    left = compile_pattern(r"(?<![\w./-])(?:" + label + "|" + spec['otherLeft'] + r")\b" + spec['leftLink'])
    right = compile_pattern(spec['rightLink'] + "(?:" + label + "|" + spec['otherRight'] + r")\b")
    reject, before, after, prefix = (compile_pattern(spec[k]) for k in
                                     ('rejectValue','rejectLeft','rejectRight','prefix'))

    def check(text, start, end):
        value = text[start:end]
        a, b = text[max(0,start-96):start], text[end:end+96]
        return (not reject(value) and not before(a) and not after(b)
                and (prefix(value) or left(a) or right(b)))
    return check


def _valid(value, kind, phone_formats=None):
    if kind == 'basic_header':
        # Ignore header status words. Match the shape without decoding the secret.
        return len(value) % 4 == 0 and bool(re.search('[0-9+/=]',value) or
                                            re.search('[A-Z]',value) and re.search('[a-z]',value))
    if kind == 'bearer':
        # Only the literal documentation slot, never a token prefix or shape.
        return (bool(re.search('[A-Za-z0-9]', value)) and value != 'YOUR_TOKEN_HERE'
                and value.lower() not in {'missing','undefined','redacted','your-token'})
    if kind == 'my_landline':
        # With an explicit home/landline label, protect plausible local shapes
        # even if the selected numbering plan does not list the exchange.
        return _valid(value, 'phone_selected', phone_formats) or bool(re.fullmatch(
            r'03[ -]?[2-9][0-9]{3}[ -]?[0-9]{4}|0[4-79][ -]?[2-9][0-9]{2}[ -]?[0-9]{4}|'
            r'08[2-9][ -]?[2-9][0-9]{2}[ -]?[0-9]{3}', value))
    if kind == 'otp_numeric':
        return bool(re.fullmatch('[0-9]{4,12}', value))
    if kind == 'my_labelled':
        digits = value.replace('-', '')
        year, month, day = int(digits[:2]), int(digits[2:4]), int(digits[4:6])
        days = (0, 31, 29 if year % 4 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
        return month <= 12 and 0 < day <= days[month]
    if kind == 'us_ssn_labelled':
        area,group,serial=value.split('-')
        return area not in ('000','666') and int(area)<900 and group!='00' and serial!='0000'
    if kind == 'phone_selected':
        if value.count('(') != value.count(')') or value.count('(') > 1 or '(' in value and value.index(')') < value.index('('):
            return False
        number = re.sub(r'[ ().-]', '', value)
        if number.startswith('+'):
            options = [(r, number[1 + len(r['country_code']):]) for r in (phone_formats or {}).values()
                       if number[1:].startswith(r['country_code'])]
        elif number.startswith('0'):
            options = [(phone_formats['MY'], number[1:])] if phone_formats else []
        else:
            if len(number)==11 and number.startswith('1'):
                number=number[1:]
            options = [(phone_formats['US'], number)] if phone_formats else []
        return any(len(national) in region['possible_lengths'] and any(re.fullmatch(p, national, flags=re.ASCII) for p in region['patterns'])
                   for region, national in options)
    if kind == "email":
        local, domain = value.split("@")
        return len(value) <= 254 and len(local) <= 64 and not (
            local.startswith(".") or local.endswith(".") or ".." in local
        ) and all(len(label) <= 63 for label in domain.split("."))
    digits = re.sub(r"[^0-9]", "", value)
    if kind == "my_mobile":
        national = "0" + digits[2:] if value.startswith("+60") else digits
        return national.startswith("01") and len(national) == (11 if national.startswith("011") else 10)
    if kind == "luhn":
        if not 13 <= len(digits) <= 19 or len(set(digits)) == 1:
            return False
        total = 0
        for i, char in enumerate(reversed(digits)):
            number = int(char) * (2 if i % 2 else 1)
            total += number - 9 if number > 9 else number
        return total % 10 == 0
    if kind == "ipv4":
        parts = value.split(".")
        return all(int(p) <= 255 and (p == "0" or not p.startswith("0")) for p in parts)
    if kind in {"scenario_identity", "scenario_passport", "selected_passport"}:
        return len(set(digits)) > 1
    if kind == "credential":
        # No claim of entropy, credential validity, or password strength.
        return bool(re.search(r"[A-Za-z]", value)) and bool(re.search(r"[0-9]", value))
    raise ValueError("Unknown validator")


def _bounded(text, start, end, match_start, kind):
    before = text[start - 1] if start else ""
    after = text[end] if end < len(text) else ""
    if _word(before) or _word(after):
        return False
    # Labels must not be embedded in a longer word, e.g. notpassword=...
    if match_start and _word(text[match_start - 1]):
        return False
    if kind in {'passport','labelled_numeric'} and re.match(r'[A-Za-z][ \t]{1,8}[A-Za-z][ \t]',text[match_start:start]):
        previous=re.search(r'([A-Za-z])[ \t]{1,8}$',text[:match_start])
        if previous and (not previous.start() or not _word(text[previous.start()-1])):
            return False
    if kind == "email":
        if before in ".@+-" and before:
            return False
        if after in "@+-" and after:
            return False
        if after == "." and end + 1 < len(text) and (text[end + 1] == "." or _word(text[end + 1])):
            return False
    if kind == 'passport' and (after and after in '/=-'):
        return False
    if kind in {"numeric", "ipv4", "labelled_numeric", "passport"}:
        if before == "." or (after == "." and end + 1 < len(text) and text[end + 1] in "0123456789"):
            return False
        if re.search(r"[0-9][ -]$", text[:start]) or re.match(r"[ -][0-9]", text[end:]):
            return False
        if before in "+-" and before:
            return False
        if kind in {'labelled_numeric', 'passport'} and (
            re.search(r'[0-9][ \t\u00a0-]+$', text[:start]) or re.match(r'[ \t\u00a0-]+[0-9]', text[end:])
        ):
            return False
    if kind == "credential" and after and after in ".@+/=-":
        return False
    return True


def detect(text, *, config=None, enabled_categories=None, custom_terms=()):
    """Return candidate evidence at ORIGINAL code-point offsets; no text rewriting."""
    config = config if config is not None else load_config()
    _validate_text(text, config)
    rules = config["rules"]
    categories = rules["categories"]
    if enabled_categories is not None and (not isinstance(enabled_categories, (list, tuple)) or any(not isinstance(k, str) for k in enabled_categories)):
        raise ValueError("Invalid enabled categories")
    enabled = {k for k, v in categories.items() if v["enabled"]} if enabled_categories is None else set(enabled_categories)
    if not enabled <= categories.keys():
        raise ValueError("Unknown enabled category")
    if not isinstance(custom_terms, (list, tuple)) or len(custom_terms) > rules["max_custom_terms"]:
        raise ValueError("Invalid custom terms")
    for term in custom_terms:
        _validate_text(term, config)
        if not 2 <= len(term) <= rules["max_custom_term_code_points"]:
            raise ValueError("Invalid custom term length")
    candidates = []
    seen_spans = set()

    def add(category, start, end, confidence, source, rule_id, explanation=None):
        seen_spans.add((category, start, end))
        candidates.append({
            "category": category, "start": start, "end": end, "confidence": confidence,
            "source_detector": source, "rule_id": rule_id,
            "explanation_key": explanation or categories[category]["explanation_key"],
        })

    reference = rules.get("reference_pack", {})
    credential_policy = rules.get("credential_context")
    if credential_policy and reference.get("credential_aliases"):
        credential_policy = {**credential_policy, "reference_aliases": reference["credential_aliases"]}
    contact_fields = {}
    credential_spans, credential_anchors = _credential_contexts(text, credential_policy, contact_fields) if 'credential' in enabled else ([], [])
    reference_rules = reference.get("rules", [])
    phone_text = text.translate(PHONE_SEPARATORS) if 'phone' in enabled else text
    for index, rule in enumerate((*rules["rules"], *reference_rules)):
        if rule["category"] not in enabled:
            continue
        flags = re.ASCII | (re.IGNORECASE if "i" in rule["flags"] else 0)
        contextual = _reference_validator(rule['context']) if rule['validator']=='customer_reference' else None
        subject = phone_text if rule['category'] == 'phone' else text
        for match in re.finditer(rule["pattern"], subject, flags):
            start, end = match.span(rule["group"])
            # A qualified software version must directly label this dotted
            # value. Do not suppress another number in the same sentence.
            if rule['rule_id'] == 'phone.my_mobile_dotted' and not text.startswith('+', start) and re.search(
                    r'\b(?:software|firmware|application|app|package)[ \t]{1,8}version[ \t]{0,8}[:=]?[ \t]{0,8}\Z',
                    text[max(0, start-64):start], re.ASCII | re.IGNORECASE):
                continue
            if rule['category'] == 'credential' and any(a <= match.start() < b for a,b in credential_anchors):
                if (start,end) not in credential_spans:
                    continue
            if index >= len(rules["rules"]) and (rule["category"], start, end) in seen_spans:
                continue
            if not _bounded(subject, start, end, match.start(), rule["boundary"]):
                continue
            if (contextual(text,start,end) if contextual else _valid(subject[start:end], rule["validator"], rules.get('phone_formats'))):
                add(rule["category"], start, end, rule["confidence"], "regex", rule["rule_id"], rule.get("explanation_key"))
    contacts = {c['start'] for c in candidates if c['category'] in ('email','phone')} if contact_fields else set()
    for start,end in credential_spans:
        if contact_fields.get(start) in contacts:
            continue
        add('credential',start,end,0.9,'regex','credential.context','credential_context_disclosure')
    # Propagate only a complete, distinctive token already identified in
    # this request. Plain words and numbers can have unrelated meanings.
    if credential_policy and credential_policy.get('repeat_token'):
        values = {text[f['start']:f['end']] for f in candidates if f['category']=='credential'}
        strong = {v for v in values if len(v)>=8 and re.search('[A-Za-z]',v) and re.search('[0-9]',v)}
        # Short values require an explicit copy label on their own line.
        if credential_policy.get('labelled_copy'):
            for match in re.finditer(credential_policy['labelled_copy'], text, re.I | re.ASCII):
                start,end = match.span(1)
                if match[1] in values and re.search('[0-9]',match[1]) and ('credential',start,end) not in seen_spans:
                    add('credential',start,end,0.9,'regex','credential.repeat','credential_repeat')
        if strong:
            for match in re.finditer(credential_policy['repeat_token'],text):
                start,end = match.span(1)
                if match[1] in strong and ('credential',start,end) not in seen_spans:
                    add('credential',start,end,0.9,'regex','credential.repeat','credential_repeat')
    if "custom_term" in enabled:
        lowered = _ascii_lower(text)
        for term in custom_terms:
            needle = _ascii_lower(term)
            position = 0
            while (start := lowered.find(needle, position)) != -1:
                end = start + len(term)
                if _bounded(text, start, end, start, "word"):
                    add("custom_term", start, end, 1.0, "rule", "custom.literal")
                position = start + 1
    return candidates


def _evidence_key(item):
    return (item["start"], item["end"], item["category"], item["rule_id"], item["confidence"], item["explanation_key"], item["source_detector"])


def _forum_alias(text, group):
    """Resolve only the ambiguous 'listed as' inference. Keep both reasons."""
    a, b = group['start'], group['end']
    evidence = group['evidence']
    if (len(evidence) != 2 or any((e['start'], e['end']) != (a,b) for e in evidence)
            or {e['rule_id'] for e in evidence} != {'support.customer_reference','ner.support_alias'}):
        return None
    if (re.search(r"\b(?:i|he|she|we|they)(?:['’](?:m|s|re)| (?:am|is|are|was|were)) listed as $",
                  text[max(0,a-48):a], re.I | re.ASCII)
            and re.match(r" (?:on|in) (?:[a-z]{2,20} ){0,3}(?:forum|chat|leaderboard|guild)\b",
                         text[b:b+96], re.I | re.ASCII)):
        return next(e for e in evidence if e['rule_id']=='ner.support_alias')
    return None


def merge_findings(text, candidates, *, config=None):
    """Collapse intersecting spans; preserve all distinct evidence and reasons."""
    config = config if config is not None else load_config()
    _validate_text(text, config)
    categories = config["rules"]["categories"]
    unique = {}
    fields = {"category", "start", "end", "confidence", "source_detector", "rule_id", "explanation_key"}
    for candidate in candidates:
        if set(candidate) != fields:
            raise ValueError("Invalid evidence fields")
        c = deepcopy(candidate)
        if c["category"] not in categories or c["explanation_key"] not in config["explanations"]:
            raise ValueError("Unknown evidence category or explanation")
        if type(c["start"]) is not int or type(c["end"]) is not int or not 0 <= c["start"] < c["end"] <= len(text):
            raise ValueError("Invalid evidence offsets")
        confidence = c["confidence"]
        if type(confidence) not in (int, float) or not math.isfinite(confidence) or not 0 <= confidence <= 1 or abs(confidence * 1000 - round(confidence * 1000)) > 1e-8:
            raise ValueError("Invalid evidence confidence")
        if c["source_detector"] not in {"regex", "rule", "ner"} or not isinstance(c["rule_id"], str) or not re.fullmatch(r"[a-z0-9_.-]{1,64}", c["rule_id"]):
            raise ValueError("Invalid evidence provenance")
        unique[_evidence_key(c)] = c
    groups = []
    for c in sorted(unique.values(), key=_evidence_key):
        if groups and c["start"] < groups[-1]["end"]:
            group = groups[-1]
            group["end"] = max(group["end"], c["end"])
            group["evidence"].append(c)
        else:
            groups.append({"start": c["start"], "end": c["end"], "evidence": [c]})
    findings = []
    for group in groups:
        primary = _forum_alias(text, group) or min(group["evidence"], key=lambda c: (
            -categories[c["category"]]["priority"], -c["confidence"], -(c["end"] - c["start"]), c["category"], c["rule_id"], c["start"], c["end"]
        ))
        findings.append({
            "finding_id": f"f{len(findings) + 1}", "category": primary["category"],
            "start": group["start"], "end": group["end"],
            "masked_preview": f"[{primary['category'].upper()}]", "confidence": primary["confidence"],
            "source_detector": primary["source_detector"], "explanation_key": primary["explanation_key"],
            "evidence": group["evidence"],
            "explanation_keys": sorted({c["explanation_key"] for c in group["evidence"]}),
        })
    _review_cues(text, findings, config['risk'])
    return findings


def _outside_owner(left, right, rules):
    """Signed specificity, never risk points. Break ties by locality."""
    best = (0, 0, 0)
    outside = False
    for before, side in ((True, left), (False, right)):
        parts = re.split(r'[.!?;\r\n]+', side)
        for adjacent, part in enumerate((parts[::-1] if before else parts)[:2]):
            for rank, pattern in rules:
                strength = abs(rank) - 3 * adjacent
                if strength <= 0 or strength < best[0]:
                    continue
                for match in pattern.finditer(part):
                    if (rank > 0 and re.search(r'\bno $', part[:match.start()], re.I | re.ASCII)
                            and re.match(r'(?:customer|client|member|patient) (?:record|profile|data|file)s?\b',
                                         part[match.start():], re.I | re.ASCII)):
                        continue
                    if re.search(r"\b(?:not|isn't|bukan|bukannya) (?:(?:a|the|his|her|my) )?$",
                                 part[:match.start()], re.I | re.ASCII):
                        continue
                    distance = len(part)-match.end() if before else match.start()
                    key = (strength, -adjacent, -distance)
                    if key > best:
                        best, outside = key, rank > 0
    return outside


def _phone_followup(left, right, previous, following, rules):
    label, action = rules['label'].search(left), rules['action'].match(right)
    if not label or not action:
        return False
    # Exclude a neighbouring contact's own clause. Consider only the
    # request and its immediately adjacent context on either side.
    before = re.split(r'[.!?;,\r\n]+', left[:label.start()])
    after = re.split(r'[.!?;,\r\n]+', right[action.end():])
    if previous:
        before.pop(0)
    if following:
        after.pop()
    parts = before[-2:] + after[:2]
    if before:
        parts.append(before[-1] + label.group())
    if after:
        parts.append(action.group().lstrip(' \t,;') + after[0])
    for part in parts:
        part = part.strip(' \t:=-')
        if rules['heading'].fullmatch(part) or rules['source'].match(part) or rules['denial'].search(part):
            return False
        for key in ('published', 'owner', 'example'):
            for match in rules[key].finditer(part):
                if not rules['negated'].search(part[:match.start()]):
                    return False
    return True


def _disclosure(left, right, contact, rules):
    """Require a nearby affirmative action and audience, never infer a destination from a URL."""
    if not rules:
        return None
    if contact and rules['attributed'].search(left):
        return 'third_party_contact'
    lead = re.split(r'[.!?;]', rules['field_break'].sub('\n', left))[-1]
    clause = lead + ' # ' + re.split(r'[.!?;\r\n]', right)[0]
    if rules['published'].search(clause) or (not contact and not rules['private'].search(clause)):
        return None
    for action in rules['action'].finditer(clause):
        if rules['negated'].search(clause[:action.start()]):
            continue
        tail = clause[action.start():]
        if rules['broadcast'].search(tail) or (
                rules['external'].search(tail) and not rules['own'].search(clause)):
            return 'external_disclosure'
    return None


def _review_cues(text, items, risk):
    """Retain only cue IDs. Never add draft substrings to the scan response."""
    spec = risk.get('review_context')
    if not items or not spec:
        return
    patterns = {k: re.compile(v, re.ASCII | re.I) for k,v in spec.items()}
    contacts = {'email','phone'}
    rules = [(n, re.compile(s, re.ASCII | re.I)) for n,s in risk.get('contact_rules',[])]
    followup = {k: re.compile(v, re.ASCII | re.I) for k,v in risk.get('phone_followup',{}).items()}
    disclosure = {k: re.compile(v, re.ASCII | re.I) for k,v in risk.get('disclosure',{}).items()}
    bounds = [f for f in items if f['category'] in contacts]
    index = 0
    def alias(item):
        return any(e['rule_id']=='ner.support_alias' for e in item['evidence'])
    for i,item in enumerate(items):
        start,end = item['start'],item['end']
        cat = item['category']
        if cat in ('person','organisation') and any(e['rule_id']=='ner.work_'+cat for e in item['evidence']):
            item['review_cue']='private_matter'
        if cat == 'custom_term' and any(e['rule_id']=='support.sample_reference' for e in item['evidence']):
            if all(e['rule_id'] in {'support.sample_reference','support.customer_reference'}
                   and (e['start'],e['end'])==(start,end) for e in item['evidence']):
                item['review_cue']='example_record'
        if cat in contacts:
            lo = bounds[index-1]['end'] if index else 0
            index += 1
            hi = bounds[index]['start'] if index < len(bounds) else len(text)
            left, right = text[max(lo,start-160):start], text[end:min(hi,end+160)]
            if _outside_owner(left, right, rules):
                item['review_cue']='third_party_contact'
            elif cat=='phone' and followup and _phone_followup(left, right, lo>0, hi<len(text), followup):
                item['review_cue']='phone_followup'
        if cat in contacts or cat in ('person','organisation'):
            if cat not in contacts:
                left, right = text[max(0,start-160):start], text[end:end+160]
            cue = _disclosure(left, right, cat in contacts, disclosure)
            if cue and not item.get('review_cue'):
                item['review_cue'] = cue
        if not i:
            continue
        prev=items[i-1]
        if start-prev['end']>48:
            continue
        gap=text[prev['end']:start]
        before=text[max(0,prev['start']-72):prev['start']]
        prior=prev['category']
        if (len(items)==2 and prior=='person' and not alias(prev) and cat in contacts
                and not item.get('review_cue') and patterns['signature'].search(before)
                and patterns['separator'].search(gap) and not text[end:].strip(' \t\r\n')
                and not patterns['forward'].search(text[:prev['start']])):
            item['review_cue']='signature'
        if patterns['colleague'].search(before+gap) or re.search(r'[.!?]',gap):
            continue
        # Paired identities can also be the author, staff or display text.
        if cat in ('person','organisation') and prior in ('person','organisation') and 'self' in patterns:
            lead = re.split(r'[.!?;\r\n]',before)[-1]
            nearby = lead+gap+re.split(r'[.!?;\r\n]',text[end:end+68])[0]
            if (patterns['self'].search(lead) or patterns['background'].search(nearby)
                    or patterns['technical'].search(nearby) and not patterns['private_role'].search(nearby)):
                continue
        if prior==cat=='person' and alias(prev)!=alias(item) and patterns['alias'].search(gap):
            item['review_cue']='name_alias'
        elif ((prior=='person' and cat=='organisation' and patterns['link'].search(gap))
              or (prior=='organisation' and cat=='person' and patterns['reverse'].search(gap))):
            item['review_cue']='affiliation'


def score_findings(findings, *, config=None, context=None, threshold=None):
    """Score MERGED findings only; confidence uses integer thousandths for parity."""
    config = config if config is not None else load_config()
    risk = config["risk"]
    threshold = risk["default_review_threshold"] if threshold is None else threshold
    if type(threshold) is not int or not 1 <= threshold <= 100:
        raise ValueError("Invalid review threshold")
    context = {} if context is None else context
    if not isinstance(context, dict) or not set(context) <= {"is_https", "cross_origin_destination"} or any(v is not None and type(v) is not bool for v in context.values()):
        raise ValueError("Invalid destination context")
    counts = {}
    previous_end = -1
    for f in findings:
        if type(f["start"]) is not int or type(f["end"]) is not int or f["start"] < 0 or f["start"] < previous_end or f["start"] >= f["end"] or not f.get("evidence"):
            raise ValueError("Scoring requires sorted non-overlapping merged findings")
        previous_end = f["end"]
        if f["category"] not in risk["weights"]:
            raise ValueError("Unknown scoring category")
        confidence = f["confidence"]
        if type(confidence) not in (int, float) or not math.isfinite(confidence) or not 0 <= confidence <= 1 or abs(confidence * 1000 - round(confidence * 1000)) > 1e-8:
            raise ValueError("Invalid scoring confidence")
        if confidence > 0:
            counts.setdefault(f["category"], []).append(int(math.floor(confidence * 1000 + 0.5)))
    contributions = []
    raw = 0
    for category in sorted(counts):
        values = sorted(counts[category], reverse=True)[:risk["quantity_caps"][category]]
        units = sum(values) * risk["weights"][category]
        raw += units
        contributions.append({"category": category, "count": len(counts[category]), "counted": len(values), "points": units / 1000})
    bonuses = [deepcopy(b) for b in risk["bonuses"] if all(c in counts for c in b["categories"])]
    modifiers = []
    if counts:
        if context.get("is_https") is False:
            modifiers.append({"id": "non_https", "points": risk["destination_modifiers"]["non_https"]})
        if context.get("cross_origin_destination") is True:
            modifiers.append({"id": "cross_origin", "points": risk["destination_modifiers"]["cross_origin"]})
    raw += sum(b["points"] for b in bonuses + modifiers) * 1000
    score = min(100, (raw + 500) // 1000)
    level = [x["label"] for x in risk["levels"] if score >= x["minimum"]][-1]
    reason = 'threshold' if score >= threshold else None
    if threshold == risk['default_review_threshold'] and score < risk['strong_confirmation_threshold']:
        cues = {f.get('review_cue') for f in findings if f['confidence']>0}
        if 'signature' in cues and len(findings)==2:
            reason = None
        elif 'example_record' in cues and all(f.get('review_cue')=='example_record'
                or (f['category'] in ('person','organisation') and not f.get('review_cue'))
                for f in findings):
            reason = None
        elif not reason:
            reason = next((k for k in ('third_party_contact','name_alias','affiliation','private_matter','phone_followup','external_disclosure') if k in cues),None)
    return {"provisional": True, "score": score, "level": level, "review_threshold": threshold,
            "review_recommended": bool(reason), "review_reason": reason,
            "strong_confirmation": score >= risk["strong_confirmation_threshold"],
            "contributions": contributions, "bonuses": bonuses, "destination_modifiers": modifiers}


def analyse(text, *, config=None, enabled_categories=None, custom_terms=(), context=None, threshold=None):
    """In-memory development interface, not an HTTP scan endpoint."""
    config = config if config is not None else load_config()
    candidates = detect(text, config=config, enabled_categories=enabled_categories, custom_terms=custom_terms)
    findings = merge_findings(text, candidates, config=config)
    enabled = {k for k, v in config["rules"]["categories"].items() if v["enabled"]} if enabled_categories is None else set(enabled_categories)
    return {"schema_version": 1, "offset_unit": "unicode_code_point", "raw_finding_count": len(candidates),
            "findings": findings, "risk": score_findings(findings, config=config, context=context, threshold=threshold),
            "detector_status": {"regex": "available" if enabled - {"custom_term"} else "disabled",
                                "rules": "available" if "custom_term" in enabled else "disabled", "ner": "unavailable"}}
