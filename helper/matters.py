"""Additional local-worker evidence for records and attributed service matters.

The browser-only scanner has no access to these features. Neither fragments
nor feature vectors leave this process.
"""
import re


def _cue(expression):
    return re.compile(r'\b(?:'+expression+r')\b', re.I | re.ASCII).search


_OWNER = _cue(
    r'customers?|clients?|subscribers?|members?|patients?|pupils?|students?|travell?ers?|'
    r'passengers?|tenants?|residents?|applicants?|beneficiar(?:y|ies)|recipients?|guests?|'
    r'buyers?|donors?|claimants?|policy ?holder|card ?holder|(?:account|ticket|pass) holder|'
    r'pelanggan|klien|pemegang|pemilik|penerima|penyewa|penderma|pembeli|pesakit|pelajar|'
    r'penumpang|penghantar|pemohon|ahli|murid|tetamu|penghuni')
_RECORD = _cue(
    r'account|claim|subscription|booking|reservation|renewal|appointment|itinerary|'
    r'settlement|arrears|reimbursement|payment|refund|balance|invoice|instalm?ent|'
    r'order|delivery|parcel|shipment|benefit|policy|pickup|replacement|dispute|'
    r'rekod|akaun|polisi|tempahan|pesanan|hantaran|bungkusan|tuntutan|bayaran|'
    r'kiriman|permohonan|pendaftaran|janji temu|kes|langganan|pemulangan')
_TECH = _cue(
    r'error|fault|exception|stack|trace|http|firmware|debug|compiler|release notes|'
    r'err_\w+|version|patch|serial|product code|build|endpoint|ralat|versi|kod produk')
_EXAMPLE = _cue(
    r'sandbox|mock|dummy|sample|placeholder|example|training|demo|fictional|'
    r'simulation|simulated|exercise|tutorial|prototype|illustration|test data|'
    r'contoh|rekaan|latihan|simulasi|ujian|ilustrasi')
_PUBLIC = _cue(
    r'public|published|directory|sponsor|poster|flyer|brochure|website|advert(?:ising|isement)?|'
    r'banner|signage|heading|label text|template|screenshot|button|menu|layout|dropdown|'
    r'job title|shift schedule|jawatan|syif|tukar shift|roster|duty rota|'
    r'awam|umum|iklan|papan|direktori|borang kosong|butang|tajuk|templat')
_ID = re.compile(
    r'(?<![\w@./+&=-])(?!(?:err(?:or)?|http|bug|tkt|ticket|case|req|trace|log|tmp|sku|'
    r'ver|build|status|myr|usd|rm|tax|inv|invoice|bill|api|zip|pin)[_-])'
    r'[a-z]{2,8}[-_](?:[a-z]{1,6}[-_])?(?=[a-z0-9]{0,11}\d)[a-z0-9]{5,12}(?![\w@/+_-]|\.\w)',
    re.I | re.ASCII)
_DEMO_ID = re.compile(
    r'(?<![\w@./+-])(?:[A-Z]{2,8}[-_])?(?:DEMO|SIM|EX|DUMMY|SAMPLE|TEST|MOCK)'
    r'(?:[-_][A-Z]{1,8})?[-_]\d{2,8}(?![\w@/+_-]|\.\w)')
_WRONG_KEY = re.compile(
    r'(?:\b(?:ticket|case|error|trace|bug|log|code|status|issue|version|build|serial|sku|'
    r'coupon|promo|notice|invoice|model|order|tracking|ralat|kod|versi)'
    r'(?: (?:id|number|no|code|ref))?[\t :=#.-]{0,8}|[?&/]\S*)$', re.I)


def records(text):
    """Require a segmented identifier and independent evidence of a live matter."""
    for match in _DEMO_ID.finditer(text):
        a,b = match.span()
        if _EXAMPLE(text[max(0,a-140):a]+' '+text[b:b+140]):
            yield a,b,'support.sample_reference'
    for match in _ID.finditer(text):
        a,b = match.span()
        left,right = text[max(0,a-140):a],text[b:b+140]
        if (_DEMO_ID.fullmatch(match[0]) or _WRONG_KEY.search(left)
                or _TECH(left[-48:]+' '+right[:48]) or _EXAMPLE(left[-48:]+' '+right[:48])):
            continue
        area = left+' '+right
        if (_OWNER(area) or (_RECORD(left[-60:]+' '+right[:60])
                and (_HUMAN(area) or _REQUEST(area) or _PROBLEM(area) or _OWNER_ACTION(area)))
                or re.search(r'(?i)\b(?:received|ordered|bought|purchased|got|terima|beli)\b.{0,36}$',left)):
            yield a,b,'support.matter_reference'


_REQUEST = _cue(
    r'asked|asks|requested|wants|called|reported|reports|says|said|complained|needs|'
    r'minta|mahu|nak|kata|lapor|report|mengadu|tanya|tunggu|menunggu|perlukan')
_TRANSACTION = _cue(
    r'paid|pays|owes|charged|credited|arrears|debit|renewal|refund|payment|settlement|'
    r'withdrawal|claim|deposit|invoice|estimate|reschedule|appointment|check[ -]?in|'
    r'repair|replacement|return|signed for|collected|delivered|booked|ordered|'
    r'absent|attendance|attendance record|admitted|discharged|follow[ -]?up|'
    r'bayar|dibayar|hutang|baki|caj|kredit|janji temu|temujanji|tuntutan|rawatan|'
    r'tukar|batal|daftar|terima|hantar|serah|pulang|ambil|kehadiran|tidak hadir')
_PROBLEM = _cue(
    r'missing|damaged|broken|leak(?:s|ing)?|lost|defective|wrong|delayed|overdue|'
    r'locked out|rejected|disconnected|not received|unable to enter|denied|'
    r'rosak|hilang|bocor|pecah|tersangkut|tergantung|lewat|putus|belum dapat|tak boleh masuk|'
    r'belum masuk|belum sampai|tak sampai|tertunggak|tak dapat')
_HUMAN = _cue(r'he|she|his|her|him|they|their|them|dia|beliau|mereka')
_BELONGS = re.compile(
    r"\b(?:belongs? to|owned by|billed to|delivered to|booked by|"
    r"milik|kepunyaan|atas nama|bayaran untuk|barang) *$",re.I)
_STAFF = re.compile(
    r"\b(?:our|my) (?:colleague|co[- ]?worker|team(?:mate)?|staff|manager|supervisor|"
    r"agent|driver|technician|nurse|teacher|caretaker) *$|\b(?:rakan sekerja|staf kami|"
    r"pegawai kita|saya|i am|i['’]m|regards,|thanks,) *$",re.I)
_INTERNAL = _cue(
    r'our (?:\w+ ){0,2}(?:lead|supervisor|manager|agent|representative|clerk|staff)|'
    r'(?:from|on|at|with) our (?:\w+ ){0,2}(?:team|office|desk|department|staff)|'
    r'(?:team|pejabat|office|desk|kaunter|meja|staf|staff|bahagian|unit|jabatan) (?:\w+ )?(?:kita|kami)|'
    r'(?:staff|teammate|colleague|co-worker|rakan sekerja|on duty|on shift|bertugas)')
_EXTERNAL = _cue(r'external|third.party|agency (?:worker|driver|staff)|outside contractor|pihak luar')
_NICKNAME = _cue(r'nickname|calls? (?:him|her|them)|(?:they|we) call|known as|panggil|dipanggil')
_OWNER_ACTION = _cue(
    r'submitted|collected|ordered|charged|paid|signed|received|filed|approved|pending|'
    r'dibayar|diluluskan|tertangguh|dihantar|menunggu|mohon|didaftarkan')
_SENSITIVE = _cue(
    r'diagnos(?:ed|is)|medical|hospitalised|admitted|discharged|overcharged|arrears|'
    r'insurance claim|charged twice|absent|illness|prescription|paid|unpaid|'
    r'rawatan|ubat|diagnosis|tidak hadir|tunggakan|dah bayar|caj berganda')
_ACTION = re.compile(
    r"^['’]?(?:s )? *(?:is|got|has|had|was|wants|says|said|read|came|asked|reported|"
    r"report|nak|mahu|masih|kata|yang|minta|dah|belum|tak|datang|baru|lapor|bayar)\b",re.I)


def attributes(text, item, identities):
    """Only booleans, scoped to the current participant and nearby event."""
    a,b = item['start'],item['end']
    left = text[max(0,a-100):a]
    right = text[b:b+170]
    # A colleague in the next clause is not the owner of this name.
    local = re.split(r'[.!?;\r\n]',right[:72])[0]
    context = left+' '+right
    staff = _STAFF.search(left[-48:]) or _INTERNAL(local)
    return dict(
        person=item['category']=='person', alias=item['rule_id']=='ner.support_alias',
        multiple=len(identities)>1, owner=bool(_OWNER(context)), staff=bool(staff),
        public=bool(_PUBLIC(context)), example=bool(_EXAMPLE(context)), tech=bool(_TECH(context)),
        direct=bool(_BELONGS.search(left)), subject=bool(_ACTION.match(right)),
        service=bool(_RECORD(context)), transaction=bool(_TRANSACTION(context)),
        problem=bool(_PROBLEM(context)), request=bool(_REQUEST(context)),
        pronoun=bool(_HUMAN(context)), external=bool(_EXTERNAL(context)),
        nickname=bool(_NICKNAME(context)), sensitive=bool(_SENSITIVE(context)),
        continuation=bool(re.search(r'(?:[.!?;|] +|\n *)[A-Za-z].{12,}',right)),
        followup=bool(re.match(r' (?i:asked|wants|needs|minta|nak|mahu) (?:an? )?(?i:update|status|confirmation|callback|pengesahan|kepastian)\b',right)))


def private(f):
    if f['staff'] or f['example'] or f['public'] or f['tech']:
        return False
    matter = f['transaction'] or f['problem']
    # A role plus a generic request could be an ordinary helpdesk message.
    # Require an attributed event, or corroboration in a follow-up clause.
    if f['sensitive'] and (f['owner'] or f['subject'] or f['continuation']):
        return True
    if not f['continuation']:
        return False
    if f['external'] and f['alias']:
        return True
    if f['direct'] or f['followup']:
        return f['pronoun'] or f['owner'] or matter
    corroborated = f['pronoun'] or f['owner'] or f['nickname'] or (
        f['multiple'] and (f['problem'] or f['request']))
    return matter and corroborated and (f['subject'] or f['request'] or f['alias'] or f['owner'])


def participants(text, candidates):
    people = [x for x in candidates if x['category'] in {'person','organisation'}]
    for item in people:
        yield item,attributes(text,item,people)
