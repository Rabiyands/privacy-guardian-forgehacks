"""In-draft human aliases. All ranges are unmasked Python code-point offsets."""
import re


_CUE = re.compile(
    r'(?<![\w./-])(?:'
    r'(?P<field>alias|aka|a\.k\.a\.?|nick[ -]?name|nama (?:samaran|pengguna|panggilan)|handle|username|'
    r'(?:sign[- ]?in|login)(?=[ \t]{0,8}[:=][ \t]{0,8}@))'
    r'(?:[ \t]+(?:saya|dia|beliau|pelanggan))?(?:[ \t]+(?:is|was|ialah|adalah))?|'
    r'(?P<preference>prefers?|preferred name)(?: (?:to be called|the name|being called|is))?|'
    r'(?:also )?(?:known as|go(?:es)? by)|(?:dikenali|dikenal) sebagai|'
    r'(?:di)?panggil(?: (?:dia|saya|beliau|aku))?|guna nama(?: samaran| panggilan| pengguna)?|'
    r'calls? (?:me|him|her|them)|(?:whom?|member|client|guest|customer|friend) (?:we|they) call(?= (?-i:[A-Z]))|'
    r'(?:plays?|posts?|appears?) (?:online )?as|'
    r'(?:sign(?:s|ed)?|log(?:s|ged)?) in as)'
    r'(?:[ \t]{0,8}[:=][ \t]{0,8}|[ \t]{1,8})', re.I)
_HANDLE = r'@?\w[\w.-]{0,38}\w'
_END = r"(?![\w@/=-]|\.\w|[ \t]{0,4}=)"
_ONE = re.compile(_HANDLE + _END)
_FAMILIAR = re.compile(r"(?:Kak|Abang|Pak|Mak|Aunty|Uncle|Bang|Cik|Tok|Along|Angah|Adik) [A-Z][^\W\d_]{1,24}" + _END)
_AT = re.compile(r'(?<![\w@./+-])@\w[\w.-]{0,38}\w' + _END)
_OPEN = {'"':'"', "'":"'", '“':'”', '‘':'’', '(':')', '[':']'}
_WRAPPED = re.compile(r"""["'“‘(\[](?P<name>""" + _HANDLE + r'(?: [^\W\d_][\w-]{0,18})?)' + r"""["'”’)\]]""")
_SUBJECT = re.compile(r'(?<![\w./-])((?:[A-Z][^\W\d_]{1,24}[ \t]+){1,3}[A-Z][^\W\d_]{1,24})'
                      r'(?:,?[ \t]+|\s*[,–-][ \t]*)$')
_TECH = re.compile(
    r'\b(?:projects?|product|produk|projek|codename|code name|nama kod|build|module|package|'
    r'release|feature|branch|repository|library|plugin|bot|device|sensor|router|server|host|'
    r'endpoint|command|shell|git|const|(?<!please )let|var|def|SELECT|npm|config|fixture|sample|example|'
    r'environment|column|variable|flag|field|setting|button|menu|butang|medan|'
    r'sql|firmware|scanner|printer|model|equipment|peranti|mesin|produk|template|'
    r'telefon demo|demo unit|akaun contoh|watak|nama kod)\b', re.I)
_DEMO = re.compile(r'(?i)(?:^|[._-])(?:demo|sample|dummy|example|fixture|test)(?:[._-]|$)')
_SAMPLE_CONTEXT = re.compile(r'(?i)\b(?:example|sample|demo|template|fixture|contoh|tutorial|config)\b')
_SHAPED = re.compile(
    r'(?<![\w@./-])(?:[a-z][a-z0-9]{1,18}[._-][a-z0-9]{1,18}|[a-z]{2,16}\d{1,6})' + _END)
_BEFORE = re.compile(r'\b(?:under|using|uses|for|from|with|by|untuk|oleh|guna|'
                     r'hubungi|invite|ask|can|could|does|why|is|wants|contact|account of|'
                     r'attendee|participant|pemandu|player|i[’\x27]m|saya|as|dia|gerai|'
                     r'sign in as|badge says|janji temu)[ \t]+$', re.I)
_AFTER = re.compile(r'[ \t]+(?:says|needs|can|cannot|wants|asked|reported|chose|logged|'
                    r'tried|mahu|tak|cuba|perlukan|gagal|minta|kata|listed as)\b', re.I)
_INVALID = set("""
    email emails mail sms phone calls text chat support contact mobile dark light mode cash
    english malay bahasa messages paper online pdf lowercase uppercase name names real true false
    back only again later asap also first last my your his their saya dia aku beliau pelanggan
    called biasa sebagai ialah adalah dan to be being using lewat semula semalam username
    admin root default test guest example demo field here there required optional redacted_person
    error failed set empty syntax not found available unknown prefer login must should does how
    billing finance operations sales admin owner manager support staff engineering main work
    code api debug product project projek produk release version password online delivery
    instead option choose optional different legal official full real unique only new required
    juruteknik kucing anjing nombor peranti mesin teknikal pemandu pekerja doktor haiwan
    samaran panggilan stesen unik untuk atau belum jika sendiri pilihan wajib contoh kerja map
    prefers known nickname aka
    """.split())
_FILE = re.compile(r'\.(?:js|ts|css|py|json|sql|csv|log|xml|com|org|test)$', re.I)
_OBJECT = re.compile(
    r'\b(?i:(?:nama panggilan |nama kod )?(?:project|projek|product|produk|module|codename|code name)'
    r'(?: (?:is|ialah|named|called|codename|code name|nickname))?)[ \t:=]{1,5}'
    r'[A-Z][\w-]{1,24}(?: [A-Z][\w-]{1,24}){0,2}\b')


def _technical(text, start):
    # Keep exclusions local to the current clause, not the rest of a ticket.
    prefix = re.split(r'[.!?;,\n]', text[max(0, start-66):start])[-1]
    return bool(_TECH.search(prefix) or re.search(r'[\x60{=]|::|->', prefix)
                or text[max(0, start-1):start] in {'.', '/', '='})


def mark_aliases(text, occupied, add, stop):
    """Reserve cue/technical ranges before the statistical and role passes."""
    def reserve(a, b):
        occupied[a:b] = b'\x01' * (b-a)

    def accept(a, b):
        value = text[a:b]
        words = value.lower().split()
        return (any(c.isalpha() for c in value) and not _FILE.search(value)
                and not (_DEMO.search(value) and _SAMPLE_CONTEXT.search(text[max(0,a-40):a]+text[b:b+54]))
                and not any(w in stop or w in _INVALID for w in words)
                and not re.match(r'(?:err|http|tkt|build|bug|ticket)[_-]?\d', value, re.I))

    def subject(start):
        match = _SUBJECT.search(text[max(0, start-96):start])
        if not match or any(w.lower() in stop or w.lower() in _INVALID
                            for w in match[1].split()):
            return None
        a = start - len(match[0])
        if re.match(r'(?:Rider|Trainer|Technician|Driver|Passenger|Penyelia|Attendee|Agent|Pemandu) ',match[1]):
            return None  # Role-aware name reader handles these without the title.
        return a, a + len(match[1])

    for match in _OBJECT.finditer(text):
        reserve(*match.span())

    for cue in _CUE.finditer(text):
        pos = cue.end()
        wrap = _WRAPPED.match(text, pos)
        if wrap and _OPEN[wrap[0][0]] == wrap[0][-1]:
            a, b = wrap.span('name')
        else:
            token = _FAMILIAR.match(text, pos) or _ONE.match(text, pos)
            if not token:
                continue
            a, b = token.span()
        reserve(cue.start(), pos)
        if (_technical(text, cue.start()) or not accept(a, b)
                or (wrap and '=' in cue[0] and cue['field'] and cue['field'].lower() == 'username')
                or (cue['preference'] and not wrap and text[a:b].isalpha() and text[a].islower())):
            reserve(a, b)
            continue
        if not cue['field']:
            name = subject(cue.start())
            if name and not re.search(r'\b(?:Bhd|Berhad|PLT|Ltd|Sdn|Pte|Inc|LLC)\b',text[slice(*name)]):
                add('SUPPORT_NAME', *name)
        add('SUPPORT_ALIAS', a, b)

    # A title alone is not evidence that the person uses an alias.
    for match in _FAMILIAR.finditer(text):
        if (not any(occupied[match.start():match.end()]) and accept(*match.span())
                and re.match(r' (?:yang|dah|belum|mahu|minta|nak|asked|wants|says)\b',text[match.end():])):
            add('PERSON', *match.span())

    for match in _WRAPPED.finditer(text):
        a, b = match.span('name')
        if _OPEN[match[0][0]] != match[0][-1] or any(occupied[a:b]):
            continue
        if _technical(text, match.start()):
            reserve(a, b)
            continue
        name = subject(match.start())
        if name and accept(a, b):
            add('SUPPORT_NAME', *name)
            add('SUPPORT_ALIAS', a, b)

    for match in _AT.finditer(text):
        a, b = match.span()
        if _technical(text, a) or not accept(a, b):
            reserve(a, b)
        else:
            add('SUPPORT_ALIAS', a, b)

    # Unlabelled, handle-shaped tokens require a nearby human context.
    for match in _SHAPED.finditer(text):
        a, b = match.span()
        if any(occupied[a:b]) or _technical(text, a) or not accept(a, b):
            continue
        if re.search(r'(?i)\b(?:managed by|operated by|diselenggara oleh|provided by|issued by) $',
                     text[max(0,a-32):a]):
            continue
        human_action = _AFTER.match(text, b)
        if '-' in match[0] and not human_action and not any(c.isdigit() for c in match[0]):
            continue
        if _BEFORE.search(text[max(0, a-32):a]) or human_action:
            add('SUPPORT_ALIAS', a, b)
