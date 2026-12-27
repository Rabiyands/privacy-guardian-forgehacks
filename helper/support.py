"""Bounded support-report cues for the local NER worker. Offsets are code points."""
import re
from helper.aliases import mark_aliases
from helper.business import businesses, document_businesses, has_business_ending


_FIELD = re.compile(
    r'(?<![\w./-])(?:'
    r'(?P<org>company|organisation|organization|org|employer|syarikat|organisasi)|'
    r'(?P<name>(?:customer|client|contact|user|pelanggan|pengguna)(?:[ _-]+name)?|'
    r'nama(?:[ \t]+(?:pelanggan|pengguna))?|name|reported[ \t]+by|dilaporkan[ \t]+oleh|'
    r'hubungi|kata|(?:tolong|sila)[ \t]+bantu))'
    r'(?:[ \t]{0,8}[:=][ \t]{0,8}|[ \t]{1,8})["“\x27]?', re.I)
_WORD = re.compile(r'(?:[aA]/[lLpP]|[^\W\d_][^\W_]{0,39}(?:[-’\x27][^\W\d_]{1,20})?)')
_EMPLOYMENT = re.compile(r'\b(?:(?:works?|working|employed)[ \t]+(?:at|for)|bekerja[ \t]+di)\b', re.I)
_AFFILIATION = re.compile(r'[ \t]+(?:at|from|of|dari|di)[ \t]+', re.I)
_LOWER_FIRM = re.compile(
    r"(?i:\b(?:customer|client|pelanggan|wakil|agent|pegawai|contact)[: ]{1,3})"
    r"([A-Z][a-z'-]{1,24} [A-Z][a-z'-]{1,24}) (?:from|dari|at|with) "
    r"([a-z]{2,22}(?: [a-z]{2,22}){1,2}?)(?=[,.!?\r\n]|$| (?:asked|said|called|wants|"
    r"needs|has|is|reported|minta|kata|nak|dah|telefon|mahu|ada|tak|belum|masih)\b)")
_GENERIC_FIRM = set('our your new old town centre office branch school shop department sales '
                    'online local another same last next rumah pejabat kedai kelas bahagian '
                    'pihak tempat cawangan sekolah customer service team technical support'.split())
_SPACE = re.compile(r'[ \t]{1,8}')
_OWNER_NAME = re.compile(
    r'(?<![\w./-])(?:authori[sz]ed (?:collector|recipient|representative)|'
    r'account (?:owner|holder)|pemilik akaun|pemegang akaun|nama penuh)'
    r'(?:[ \t]{0,6}[:=][ \t]{0,6}| (?:is|ialah|adalah) )', re.I)
_APOSTROPHE_SURNAME = re.compile(r" [A-Z][’'][A-Z][a-z]{1,24}(?![\w@/-]|\.\w)")
_MAP_TARGET = re.compile(
    r'(?i:\bpeta(?: kawasan| daerah| bandar)? |map of )'
    r'([A-Z][a-z]{2,26}(?: [A-Z][a-z]{2,26}){0,2})'
    r'(?= (?i:kosong|hilang|tak muncul|tak keluar|gagal dimuat|'
    r'is blank|is missing|won.t load|does not load)\b)')
_MAP_UI = set('mind concept site route jalan laluan lokasi laman dunia halaman navigasi '
              'minda konsep sistem tapak proses utama menu aliran'.split())
_ROLE_STATUS = set("""
    not unavailable available yet assigned defined specified listed found set
    currently active inactive online offline disabled authorised authorized
    administrator admin default primary secondary another someone responsible
    pending approval blocked verified selected waiting verification confirmation
    belum ditetapkan tiada diketahui disahkan diluluskan dipilih aktif
    """.split())
_SUFFIX = re.compile(
    r'\b(?:sdn\.?[ \t]+bhd|pte\.?[ \t]+ltd|berhad|bhd|llc|ltd|limited|inc|corp|'
    r'corporation|cooperative|labs|systems|technologies|solutions|holdings|group|networks|plt|llp)\b', re.I)
_STOP = set("""
    it's that's we're i'm these those whose either neither myself sendiri
    a an the is are was has had can cannot could can't unable failed fails failure error err
    reported reports report opened tried retried submitted says said needs received sees sent
    requests called using after before at from in for of on and with to by via works working
    di dari pada untuk dan yang tidak tak gagal cuba lapor melaporkan aduan masalah ralat
    id ref reference number no kod rujukan account ticket case code status log login request
    service support portal dashboard database table test example sample unknown null none
    missing empty value field required invalid name customer client pelanggan user alias
    email phone password company organisation org syarikat api http https get post retry
    timeout server build version trace debug exception token key session config file path
    me us you them him her home it this that they we she he i everyone today yesterday
    now still again help team manager app data field button please has have will would
    sedang telah masih dah mahu sudah baru dengan dalam ke tak boleh mohon minta
    known also goes prefers panggil dipanggil dikenali nama nickname aka handle
    saya ada untuk selepas pengguna pemilik malay english bahasa
    master import export csv row table records line route field type header column demo logo
    yg sy ni tu ya kena kekal talian lebih itu ini masa semalam lagi baru tersedia
    pada sejak tadi sama sahaja walaupun pertama atau pun kosong boleh cara jika
    """.split())
_JOIN = {'bin', 'binti', 'bt', 'a/l', 'a/p', 'de', 'van', 'von'}
_TECH = re.compile(r'(?:HTTP|GET|POST|PUT|PATCH|DELETE|ERROR|DEBUG|WARN|TRACE|ERR|TKT|BUG|TICKET|BUILD|STATUS)(?:\b|[_-])', re.I)
_MASK = re.compile(r'•|REDACTED_')
_FEATURE = re.compile(r'the (?:[A-Z][\w-]* ){1,4}(?:Ocean|Sea|River|Islands|Mountains|Desert|Peninsula)$')
_ACTION = re.compile(r'[ \t]+(?:reported|reports|cannot|failed|says|gagal|tak|tidak|mahu|dah|melaporkan)\b', re.I)
_HUMAN = re.compile(
    r'\b(?i:rider|technician|trainer|instructor|attendee|recipient|participant|driver|passenger|agent|'
    r'card for|parcel for|seats? for|check untuk|beg|bahasa paparan|'
    r'reach|ask|call|tell|notify|tanya|beritahu|patutnya|penerima|penumpang|juruteknik|pemandu|'
    r'pegawai|peserta|pengirim|pemohon|nama penuh|display name|nama paparan|encik|puan|mr|ms|dr)'
    r'\.?[ :\t]{1,5}(?=[A-Z])')
_LINKED = re.compile(
    r'(?<![\w/])(?:[A-Z][a-z]{1,24} ){1,3}(?:a/[lp]|bin|binti|bt) [A-Z][a-z]{1,24}\b')
_SUBJECT_NAME = re.compile(
    r'(?:^|[.!?]\s+|\n[ \t]*)([A-Z][a-z]{1,24}(?: [A-Z][a-z]{1,24}){1,2})'
    r'(?= (?:sent|called|asked|wants|uses|submitted|tried|told|read|enters|arrived|'
    r'minta|cuba|telefon|tak boleh|nak|kata|dari|kat|datang|report|lapor)\b)')
_LOWER_SUBJECT = re.compile(
    r'(?:^|\n)([a-z]{2,20}(?: [a-z]{2,20}){1,2}) (?=(?:nak|mahu|minta) (?:tukar|batal|ubah|bayar|daftar)\b)')
_NONHUMAN = re.compile(
    r'\b(?:nicknamed|code[- ]?named|heading called|words|(?:button|menu|screen|tab|page) (?:now )?says|field called|'
    r'(?:printer|scanner|device|product|feature|project|app|machine|projector) (?:is )?(?:called|named)) '
    r'["“\x27]?$', re.I)
_CALENDAR = re.compile(r'(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|'
                       r'January|February|March|April|May|June|July|August|September|October|November|December)$')
_PLACE = re.compile(r'(?:Kuala|Kota|Pulau|Bandar|Bukit|Sungai) [A-Z][a-z]+(?: [A-Z][a-z]+)?$')
_FUNCTION = set("""
    kalau apabila tetapi kerana bila siapa bagaimana kenapa memang setiap sambil bahawa
    apakah katanya adakah sini sana dia anda beliau kawan anak mereka kalian boleh
    hari pagi petang malam kelmarin ini esok lusa minggu bulan tahun
    isnin selasa rabu khamis jumaat sabtu ahad hai salam selamat assalamualaikum
    encik cik puan saudara saudari kak abang pak tuan doktor cikgu terima kasih
    """.split())
_MALAY_PHRASE = re.compile(
    r'(?:^(?:dan|atau|tetapi|yang|jika|kalau|tu|ni|butang|medan|baris|menu|paparan) '
    r'| (?:ke|tu|ni|ini|dah|juga|ada|sahaja|borang|perlu|tadi|lepas|saya)$'
    r'| (?:dah|sudah|masih|akan) )',re.I)
_UI_PREFIX = re.compile(r'\b(?:baris|butang|paparan|skrin|menu|medan|heading|tajuk|'
                        r'watak dalam contoh ialah|contoh nama ialah) [“"‘\x27]?$',re.I)
_UI_ACTION = re.compile(r'(?:Beli|Tambah|Buang|Tukar|Buka|Cari|Pilih|Semak|Hantar|Simpan|Kemas Kini)\b',re.I)
_TITLE = re.compile(r'(?i:encik|puan|saudara|saudari|tuan|doktor|cikgu|salam|hai|assalamualaikum)'
                    r'[, ]{1,3}(?=[A-Z][a-z]+ [A-Z])')
_PERSON_SHAPE = re.compile(r"[A-Z][a-z'-]{1,25} [A-Z][a-z'-]{1,25}")
_STORAGE_SLOT = re.compile(r"(?i)\b(?:bin|rack|shelf|aisle)[ \t]{1,4}[0-9]{1,5}\b")
_RECIPIENT = re.compile(r'\b(?:kepada|utk|(?:kelas|bilik|tempat) (?:ini |ni )?untuk|dear|message|call|ask|'
                        r'contact|tell|attn|recipient|encik|puan|mr|ms|dr)[.:]? $',re.I)
_WHERE = re.compile(r'\b(?:tiba di|berada di|tinggal di|based in|arrived in|'
                    r'lives in|located in|aktif di|in) $',re.I)
_PROTOCOL = set("""
    api css csv dns ftp html http https json jwt oauth oauth2 otp pdf png sdk smtp sql ssh ssl
    sso tcp tls udp url utf vpn xml yaml cors csrf xhr ajax npm git uuid cache
    """.split())
_UI = set("""
    profile preferences settings display dark light mode dialog menu save cancel reload refresh
    details number form screen page panel customer client user account alias company name id
    data no after button support service reset change password dashboard
    credit note primary owner delivery address invalid font show labels choose language
    master import export api debug log file editor view text data type preview example
    demo add submit request status response screen message select test field missing
    """.split())
_MALAY_UI = set("""
    laman web pautan isi isikan dan atau tekan salah saiz macam mana nak tukar ya
    semua salam sejahtera selamat pagi petang terima kasih pilih pilihan tanya tahu
    adakah bolehkah dah masih cuba buka tutup semak daftar harga bayar jumlah barangan
    lepas belum nak kenapa untuk boleh kalau macam mana sahaja dengan kami sudah
    aplikasi ralat kod nombor semak tolong mohon sila bantu hubungi dapat log keluar masuk
    kata laluan nama pengguna pelanggan butang paparan kosong kini kemas borang daftar sekarang
    teruskan simpan cuba lagi gagal berjaya tidak boleh muat turun akses akaun pembayaran
    baris terakhir jumlah tak mesin telefon walaupun tutup dan buka semula aktif tekan janji temu medan
    saya ada ruang lebih kos hantar fail baru masih merah kena bawa sekali tu tadi dah
    tertolak dua tiga kali boleh mohon ini itu atas salah nombor dah betul untuk semalam
    dekat tetapi paras sama nak bila dikemas tersedia kat tukar halaman rekod keahlian
    yang dua rosak kelab kurungan kulit sini sudah bagaimana sekejap macam boleh perlu
    """.split())
_CODE = re.compile(
    r'(?:[A-Z][A-Z0-9]{0,10}[-_]\d{2,}|'
    r'\w+(?:Exception|Error|Controller|Service)\b|E(?:CONN|HOST|TIME|ADDR|PIPE|ACCES|INVAL)[A-Z]+|'
    r'(?:Content|Cache|Access|Accept|Transfer|Request|Response)-[A-Za-z-]+|ETag)\Z')


def _non_entity(value):
    """Discard technical identifiers and UI phrases, preserving unfamiliar names."""
    if (not any(c.isalpha() for c in value) or _CODE.fullmatch(value)
            or '&&' in value or any(c in value for c in '_=\\{};')
            or re.search(r'\.\w{1,5}:\d+', value)):
        return True
    words = value.lower().split()
    if not words or any('/' in word and word not in _JOIN for word in words):
        return True
    return (all(word in _PROTOCOL or word in _UI for word in words)
            or all(word in _MALAY_UI for word in words))


# Only constrain unanchored model guesses. Role-labelled lowercase names
# and business fields are handled independently by support_spans.
_MS_GRAMMAR = _FUNCTION | _MALAY_UI | set("""
    kan je lah ni tu pun dah cuma kat tak kena akibat amat hingga dgn yg dari
    atas ke antara bagi tentang masa semasa seperti lepas dalam orang bila
    boleh jadi sangat benar mungkin sana sini semua nanti dengan tengah oleh
    atau bukan jika ini itu anda beliau tetapi untuk ialah memang sebab
    serta ikut bagi kerana supaya kami kita melalui mana apa siapa
    """.split())
_UI_NOUN = re.compile(r'(?i)\b(?:department|team|operations|supervisor|inbox|outbox|'
                      r'attach|attachment|dropdown|toolbar|shortcut|upload|download|'
                      r'duty (?:engineer|officer|registrar|manager)|network (?:watch|monitor))\b')
_ADDRESS_CONTEXT = re.compile(r'(?i)\b(?:directions?|map|entrance|signage|peta|laluan|stesen)\b')
_WAYPOINT = re.compile(r'(?i)\b(?:gate|quay|walk|street|square|market|masjid|pasar|dewan|gerbang)\b')
_MS_DESCRIPTIVE = re.compile(
    r'(?i)(?:(?:pada|hari|dekat|hingga|sampai|setiap) (?:isnin|selasa|rabu|khamis|jumaat|sabtu|ahad)'
    r'|(?:pegawai|petugas|staf|kakitangan|doktor|jururawat) (?:bertugas|bertanggungjawab|bertindak))')
_KINSHIP = re.compile(r'(?:Kak|Abang|Pak|Mak|Tok|Bang|Aunty|Uncle) [A-Z][a-z]{1,24}')


def _prose_guess(label,value,context):
    if label not in ('ORG','PERSON'):
        return False
    if (re.fullmatch(r'(?i)(?:site|system|app|user|account) (?:navigation|settings|preferences)',value)
            and re.search(r'(?i)\b(?:map of|peta)\b',context)):
        return True
    if (_UI_NOUN.search(value) or _MS_DESCRIPTIVE.fullmatch(value) or '>' in value
            or re.fullmatch(r'(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)s',value)):
        return True
    if (_WAYPOINT.search(value) or value.startswith('jalan ')) and _ADDRESS_CONTEXT.search(context):
        return True
    if re.search(r'\d(?:[ ()+.-]*\d){6}',value):
        return True
    if re.fullmatch(r'(?i)([a-z]+)-\1',value):
        return True
    tokens=value.strip(" ’'“”").split()
    if not tokens:
        return True
    if len(tokens)>1 and any(t.islower() and t in _MS_GRAMMAR for t in tokens):
        return True
    if tokens[0].lower() in _MS_GRAMMAR and len(tokens)>1 and not tokens[1].istitle():
        return True
    # English NER often assigns Malay clauses a proper-name tag. For
    # uncapitalised guesses, require separate support in mixed prose.
    if value.islower() and len(re.findall(r'(?i)\b(?:di|ke|dan|yang|nak|tak|dah|'
            r'untuk|dengan|kalau|lepas|ini|itu|tu|ni|saya|ada|dari|kena|kat|dia|kita|'
            r'juga|boleh|dalam|masih|tapi|sebab|kami|bila|atas|pada|tolong)\b',context))>=2:
        return True
    return False


def _value(text, start, explicit):
    """Read at most six name parts. Do not consume the rest of a log line."""
    pos = start
    end = None
    for index in range(6):
        suffix = _SUFFIX.match(text, pos)
        if index and suffix:
            return suffix.end(), True
        match = _WORD.match(text, pos)
        if not match or re.match(r'[\w@/=-]|\.\w', text[match.end():match.end()+2]):
            break
        part = match[0].lower()
        if (part in _STOP and not (index and part == 'data')) or _CODE.fullmatch(match[0]):
            break
        if not explicit and not match[0][0].isupper() and part not in _JOIN:
            break
        if part not in _JOIN:
            end = match.end()
        gap = _SPACE.match(text, match.end())
        if not gap:
            break
        pos = gap.end()
    return end, False


# Delimit the instruction words, never the value or a free-form recipient.
# Some mixed-language instructions produce short person or place guesses
# inside the verb, preposition, phone label or relationship.
_DIRECT_PHONE = re.compile(
    r"(?i)\b(?:(?:beri(?:kan)?|kirim(?:kan)?|hantar(?:kan)?|kongsi(?:kan)?|bagi) "
    r"(?:(?:kepada|dengan|ke) (?:vendor|ejen|agensi|pembekal|kontraktor)(?: luar)? )?|"
    r"(?:vendor|ejen|agensi|pembekal|kontraktor) luar )?"
    r"(?:(?:nombor(?: telefon)?|telefon|talian|no[.]? tel) (?:terus|langsung)|direct (?:line|number))"
    r"(?: (?:rakan (?:sekerja|setugas)|saya|kami|dia|beliau|pelanggan))?"
    r"(?=[ \t:=]{1,8}(?:[+(]?[0-9][0-9 ()\t\u00a0\u2010-\u2013-]{6,24}[0-9]"
    r"|\u2022{8,26}|\[(?:REDACTED_PHONE|PHONE_\d{1,5})\]"
    r"|[ \t]+(?:untuk|kepada|dengan|ke)\b|[.,;!?]|$))")


def _contact_instruction(text, start, end):
    end = start + len(text[start:end].rstrip(' \t'))
    return any(m.start() <= start and end <= m.end() for m in
               _DIRECT_PHONE.finditer(text, max(0,start-112), end+132))


def _field_description(text, start, end):
    """Only complete, lowercase field statuses and role qualifiers, never prefixes of names."""
    before, value, after = text[max(0,start-64):start], text[start:end], text[end:end+32]
    if _contact_instruction(text,start,end):
        return True
    if (value.lower() in ('my','our','your') and re.search(r'[:=][ \t]*[“"‘\']$',before)
            and re.match(r'(?i) (?:phone|email|number|mobile|contact) (?:is|was)\b',after)):
        return True
    if (value in {'pending','unavailable','not available','not provided','not supplied','not entered',
                  'not recorded','belum diisi','belum diberi','belum diberikan','tidak tersedia','tiada'}
            and re.search(r'[:=][ \t]{0,8}$', before) and re.match(r'[ \t]*(?:[\r\n]|$)', after)):
        return True
    return (value in {'luar','dalaman','tempatan'} and
            re.search(r'(?i)\b(?:vendor|pembekal|ejen|agensi|kontraktor)[ \t]{1,4}$', before) and
            re.match(r'[ \t]*(?:[.,;:!?\r\n]|$)', after))


def support_spans(text):
    """Prefer explicit field boundaries over model spans crossing those fields."""
    occupied = bytearray(len(text))
    found = []
    repeats = {}

    def add(label, start, end):
        if not end or any(occupied[start:end]):
            return
        if label in ('SUPPORT_NAME','SUPPORT_ORG') and _field_description(text,start,end):
            return
        value = text[start:end]
        prior = repeats.get(value)
        if prior and prior[0]=='SUPPORT_ALIAS' and start>=prior[1] and label=='SUPPORT_NAME':
            label = 'SUPPORT_ALIAS'
        occupied[start:end] = b'\x01' * (end-start)
        found.append((label, start, end))
        if len(repeats) < 32 and (' ' in value or label == 'SUPPORT_ALIAS'):
            repeats.setdefault(value, (label, end if label == 'SUPPORT_ALIAS' else 0))

    # Resolve distinctive business endings before alias introductions can
    # claim the preceding organisation as a personal name.
    firms=list(businesses(text,_STOP))
    for start,end in firms:
        if has_business_ending(text[start:end]) and not _non_entity(text[start:end]):
            add('SUPPORT_ORG',start,end)
    # Parenthesised billing parties would otherwise be reserved as handles.
    for start,end in document_businesses(text, _STOP | _UI | _MALAY_UI):
        if not _non_entity(text[start:end]):
            add('SUPPORT_ORG',start,end)
    mark_aliases(text, occupied, add, _STOP)
    for start,end in firms:
        if not _non_entity(text[start:end]):
            add('SUPPORT_ORG',start,end)
    for target in _MAP_TARGET.finditer(text):
        if not set(target[1].lower().split()) & (_MAP_UI | _STOP | _UI | _MALAY_UI):
            add('GPE', *target.span(1))
    for cue in _OWNER_NAME.finditer(text):
        a = cue.end()
        b, company = _value(text, a, True)
        if (b and not company and 2 <= len(text[a:b].split()) <= 5
                and not _non_entity(text[a:b])
                and not set(text[a:b].lower().split()) & (_MS_GRAMMAR | _UI | _ROLE_STATUS)):
            add('SUPPORT_NAME', a, b)
            occupied[cue.start():a] = b'\x01' * (a-cue.start())
    for cue in _HUMAN.finditer(text):
        a = cue.end()
        b,company = _value(text,a,False)
        if b and ' ' in text[a:b] and not _non_entity(text[a:b]):
            add('SUPPORT_ORG' if company else 'SUPPORT_NAME',a,b)
    for match in _LINKED.finditer(text):
        a,b = match.span()
        if len(match[0].split())>3 and match[0].split()[0].lower() in _STOP | {'did','has','can','is','will','does'}:
            a += len(match[0].split()[0])+1
        add('PERSON',a,b)
    for match in _SUBJECT_NAME.finditer(text):
        if (not _UI_ACTION.match(match[1]) and not _UI_NOUN.search(match[1])
                and not _non_entity(match[1]) and not set(match[1].lower().split()) & _STOP):
            add('SUPPORT_NAME',*match.span(1))
    for match in _LOWER_SUBJECT.finditer(text):
        if not set(match[1].split()) & (_STOP | _MS_GRAMMAR | _GENERIC_FIRM):
            add('SUPPORT_NAME',*match.span(1))
    for m in _LOWER_FIRM.finditer(text):
        if (not set(m[2].split()) & (_STOP | _GENERIC_FIRM | _FUNCTION)
                and not _non_entity(m[2]) and not _non_entity(m[1])):
            add('SUPPORT_ORG',*m.span(2))
            add('SUPPORT_NAME',*m.span(1))
    for m in re.finditer(r'(?:^|\n)([A-Z][a-z]{1,24} [A-Z][a-z]{1,24}) (?:from|dari) (?=[A-Z])',text):
        if not _non_entity(m[1]) and not set(m[1].lower().split()) & _STOP:
            add('SUPPORT_NAME',*m.span(1))
    for cue in _FIELD.finditer(text):
        start = cue.end()
        explicit = ':' in cue[0] or '=' in cue[0]
        if not any(occupied[cue.start():start]):
            end, company = _value(text, start, explicit)
            # A lowercase name in prose needs both a role and a following
            # reporting verb. Never expand an arbitrary phrase after "user".
            if not end and not explicit and cue[0].strip().lower() in {'customer','client','pelanggan'}:
                proposal, _ = _value(text, start, True)
                if proposal and len(text[start:proposal].split()) >= 2 and _ACTION.match(text, proposal):
                    end = proposal
            if not end or _non_entity(text[start:end]):
                continue
            if cue.lastgroup == 'org' or company:
                add('SUPPORT_ORG', start, end)
            else:
                add('SUPPORT_NAME', start, end)
                affiliation = _AFFILIATION.match(text, end)
                if affiliation:
                    org = affiliation.end()
                    finish, suffix = _value(text, org, False)
                    if suffix or (finish and affiliation[0].strip().lower() == 'at'):
                        add('SUPPORT_ORG', org, finish)
        occupied[cue.start():start] = b'\x01' * (start-cue.start())

    for cue in _EMPLOYMENT.finditer(text):
        gap = _SPACE.match(text, cue.end())
        if gap:
            # Lowercase subjects are often missed by the English model.
            subject = re.search(r'(?:^|\n)((?:[^\W\d_]{2,30}[ \t]){2,4})\Z', text[max(0, cue.start()-128):cue.start()])
            named = subject and not set(subject[1].lower().split()) & _STOP
            end, _ = _value(text, gap.end(), bool(named))
            if end and (named or cue[0].lower() != 'works for'):
                add('SUPPORT_ORG', gap.end(), end)
                if named:
                    add('SUPPORT_NAME', cue.start()-len(subject[1]), cue.start()-1)

    # Exact, whole mentions within this draft only. No dynamic regex cache.
    for value, (label, first) in repeats.items():
        at = text.find(value, first)
        while at >= 0:
            end = at + len(value)
            if (not at or not re.match(r'[\w@./-]', text[at-1])) and not re.match(r'[\w@/-]|\.\w', text[end:end+2]):
                add(label, at, end)
            at = text.find(value, end)
    return found, occupied


def contextual_spans(doc, text):
    found, occupied = support_spans(text)
    yield from found
    for entity in doc.ents:
        label, start, end = entity.label_, entity.start_char, entity.end_char
        if label not in {'PERSON', 'ORG', 'LOC', 'GPE'}:
            continue
        # spaCy sometimes includes a leading reaction emoji in the name.
        if label in ('PERSON','ORG') and not text[start].isalnum():
            prefix = re.match(r'[^\w\s]+[ \t]+(?=[^\W\d_])', text[start:end])
            if prefix:
                start += prefix.end()
        value = text[start:end]
        prefix = text[max(0,start-68):start]
        suffix = text[end:end+48]
        if label in ('GPE','LOC') and _contact_instruction(text,start,end):
            continue
        if label in ('PERSON','ORG'):
            if _field_description(text,start,end):
                continue
            if (value.lower() in ('cookie','set-cookie') and
                    re.match(r'[ \t]*:[ \t]*[a-zA-Z0-9_-]+=',suffix)):
                continue
            # Require evidence on both sides of a model-only guess. A
            # field-labelled name or the same word inside a name survives.
            if re.search(r'(?:^|\n)[^\w\r\n]*$',prefix):
                if (re.fullmatch(r'(?i)(?:copied|forwarded|pasted|sent|received|quoted)',value)
                        and re.match(r'(?i)[ \t]+(?:from|off|by|dari|daripada|oleh)\b',suffix)):
                    continue
                if value.lower() in _MS_GRAMMAR and re.match(r' (?:saya|kita|kami|aku) \w+',suffix):
                    continue
        # Only discard statistical role and instruction guesses near an OTP cue.
        if label in ('PERSON','ORG') and re.search(
                r'(?i)\b(?:otp|kod (?:pengesahan|keselamatan))\b[^\r\n]{0,68}$', prefix):
            if re.fullmatch(r'(?i)jangan (?:kongsi(?:kan)?|hantar|dedahkan|sebarkan|forward)', value):
                continue
            if re.fullmatch(r'(?i)(?:pelanggan|pengguna|pembeli|penyewa|pemohon|pesakit|penerima) (?:ialah|adalah)(?: [0-9]{4,12})?', value):
                continue
        # The field heading is not a person, even after its value is masked.
        if (label=='PERSON' and re.fullmatch(r'(?i)telefon[ \t]{0,4}[:=]', value)
                and re.match(r'[ \t]{0,8}(?:\+?[0-9]{2,4}[- .0-9]{5,16}|\u2022{6})', text[end:end+28])):
            continue
        if value.lower() in ('mykad', 'kad pengenalan') and re.match(r'[ \t]{0,6}[:=]', text[end:]):
            continue
        if _prose_guess(label,value,text[max(0,start-90):end+90]):
            continue
        if label in ('PERSON','ORG') and re.match(r' (?:v\d+\b|bawah kategori\b)',text[end:]):
            continue
        # A location prefix can fall just outside the model's entity span.
        place = re.search(r'\b(?:di|ke|dari|from|in|near|to) (Kuala|Kota|Bandar|Pulau|Johor|Sungai|Bukit) $',prefix)
        if place and re.fullmatch('[A-Z][a-z]{2,24}',value):
            start -= len(place[1])+1
            label,value='GPE',text[start:end]
        # Only filter statistical guesses. Explicit names, aliases and
        # organisations already have their own bounded evidence above.
        if value.lower() in _FUNCTION or _UI_PREFIX.search(prefix):
            continue
        if _UI_ACTION.match(value) and re.search(r'\b(?:tekan|klik|pilih) [“"]?$',prefix,re.I):
            continue
        if _MALAY_PHRASE.search(value) and (value.islower() or value.lower().startswith('butang ')):
            continue
        if label=='PERSON':
            title = _TITLE.match(value)
            if title:
                start += title.end()
            if value.endswith(("'s","’s")):
                end -= 2
            surname = _APOSTROPHE_SURNAME.match(text, end)
            if surname and text[start:end].istitle() and not any(occupied[end:surname.end()]):
                end = surname.end()
            value = text[start:end]
        if (label in {'PERSON','ORG'}
                and re.search(r'(?i)\b(?:updating|installing|uninstalling|restarting) $',prefix)
                and re.search(r'\b(?:Control|Manager|Settings|Viewer|Service|Driver|Tools)$',value)):
            continue
        if label in {'PERSON','ORG'} and (_NONHUMAN.search(prefix) or
                _CALENDAR.fullmatch(value) and (re.search(r'(?i)\b(?:on|until|till|move to|moved to|next|last|in|due by) $',prefix)
                                               or re.match(r' (?:statement|invoice|report|bill)\b',text[end:]))):
            continue
        if label in {'PERSON','ORG'} and _PLACE.fullmatch(value) and re.search(
                r'(?i)\b(?:dari|di|ke|from|in|near|to) $',prefix):
            label = 'GPE'
        if label in {'ORG','PERSON'} and (re.fullmatch(r'[\w.-]*\d[\w.-]*', value)
                or re.search(r'(?i)(?:\b(?:column|button|placeholder|menu|header|function|method|'
                             r'syntax|exception)|\.json|\.csv|\.js|\.py)\b',value)):
            continue
        if label == 'ORG':
            if _WHERE.search(prefix) and re.fullmatch(r'[A-Z][a-z]+(?: [A-Z][a-z]+)?',value):
                label = 'GPE'
            elif _PERSON_SHAPE.fullmatch(value) and re.match(
                    r'(?i).{0,42}\b(?:what|how) (?:we|they|people) call\b',text[end:end+78]):
                label = 'SUPPORT_ALIAS'
            elif _KINSHIP.fullmatch(value) or re.search(r'\b(?:binti|bin|bt|a/l|a/p)\b', value) or (
                    _PERSON_SHAPE.fullmatch(value) and (
                        _RECIPIENT.search(prefix) or re.match(
                            r' (?:\[|(?:aka|goes by|prefers|yang bertugas)\b)',text[end:]))):
                label = 'PERSON'
        if label == 'ORG' and re.search(r'\b(?:Ltd|Bhd|Inc)\.$',value):
            end -= 1
            value = value[:-1]
        if (any(occupied[start:end]) or '\n' in value or '\r' in value or _MASK.search(value)
                or _TECH.match(value) or value.lower() in _STOP or _non_entity(value)):
            continue
        if label == 'ORG' and _FEATURE.fullmatch(value):
            label = 'LOC'
        if label == 'LOC' and value.lower().startswith('the '):
            start += 4
        if label in {'PERSON', 'ORG'}:
            # A company suffix can be inside the model span or immediately after it.
            gap = _SPACE.match(text, end)
            suffix = gap and _SUFFIX.match(text, gap.end())
            if suffix and not any(occupied[end:suffix.end()]) and entity[0].is_title:
                label, end = 'ORG', suffix.end()
            elif any(m.end() == len(value) and m.start() for m in _SUFFIX.finditer(value)):
                label = 'ORG'
        # Only a whole statistical PERSON span naming a numbered storage
        # position. Keep longer names (including bin/binti), companies,
        # and independent field, alias and structured evidence.
        if label == entity.label_ == 'PERSON':
            slot = _STORAGE_SLOT.match(text, entity.start_char)
            if slot and slot.end() == entity.end_char:
                continue
        yield label, start, end
