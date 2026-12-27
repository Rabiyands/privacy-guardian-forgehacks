"""Bounded organisation phrases in commercial and mixed-language prose."""
import re

_ROLE = re.compile(
    r'(?<![\w./-])(?:(?:company|business|vendor|shop|dealer|firm|employer|agency|'
    r'supplier|organisation|organization) (?:called|named|is)(?: itself)?|'
    r'(?:trading as|billed through|contracted to|represented by the firm|'
    r'berniaga sebagai|bertugas di syarikat|di bawah syarikat|nama perniagaan)|'
    r'(?:our|my|the) (?:business|firm|provider|supplier|company|vendor) (?:is|was)|'
    r'(?:our|my) (?:(?:business|shop|firm)(?: down as)?|office is listed as)|'
    r'company|organisation|organization|employer|syarikat|organisasi|'
    r'provider|vendor|supplier|contractor|merchant|operator|agency|firm|caterer|'
    r'(?:pembekal|syarikat|majikan|firma)(?: [a-z]{2,16})? (?:baharu |baru )?(?:kami |saya |kita )?(?:ialah|adalah)|'
    r'pembekal|pengedar|kontraktor|majikan|firma|wakil|pihak|'
    r'(?:invoice|quote|receipt|bills?|letter|contract|supply|delivery|statement|shipment) from|'
    r'(?:contract|plan|account|membership|deal|subscription) with|'
    r'(?:on behalf of|bagi pihak|run by|issued by|supplied by|sold through|'
    r'kakitangan|penyelia|diselenggara oleh|subsidiary of|trades as|'
    r'operated by|managed by|sponsored by|employed by|reseller of|provided by|'
    r'diurus oleh|dibekalkan oleh|dikeluarkan oleh|signed off by|installed by|'
    r'disewa oleh|dipasang oleh|diusahakan oleh|charity|buy as|registered with|'
    r'recorded with|insured through|insure \w{1,20} through|penyata|'
    r'(?:peserta|wakil|petugas|staff|delegates?|someone|nobody) (?:from|at|dari)))'
    r'(?:[ \t]+(?:name|baru|baharu|kami|saya|kita|tersebut))?(?: (?:ialah|adalah))?'
    r'(?:[ \t]{0,6}[:=][ \t]{0,6}|[ \t]{1,6})[“"]?', re.I)
_PUBLIC = re.compile(
    r'(?<![\w./-])(?:persatuan|koperasi|yayasan|gabungan|pertubuhan|pusat|makmal|'
    r'kedai|klinik|sekolah|akademi|universiti|institut|pejabat|majlis|kilang|'
    r'maktab|jabatan|syndicate|bank|university|institute|association|kelab|'
    r'taska|tadika|studio|bengkel|kolej)\b', re.I)
_PART = re.compile(r"(?:[^\W_][^\W_]*(?:[&’'-][^\W_]+){0,3}|&|(?:[A-Z]\.){2,5})(?![\w@/=]|\.\w)")
_END = set("""
    the this that is was were could should can please you unable when why am who new my
    which some it its i we our us them they their now says said say had have has use
    again still sends supplies provides gave took uses sent needs need found
    does doesn't hasn't won't accepts accept or but files shipments kiosks shops website
    charges lists opens shows selling offers returns delivers return key record pays quoted
    details status billed provides sold refuses agree agreed already send received
    pay just currently fleet billing said want for ask ordered since email only
    today yesterday also told wants want on off by for from at and then to in as with
    did not no longer required field page screen app data id number code key list only
    support customer login profile settings button service account missing invalid display
    status client portal token details email phone test example sample error retry select
    form name address column value failed api file demo lookup none unknown null undefined
    dropdown configuration setup setting permissions integration sign sign-in unable logo
    identifier account lookup update record reference sign-up search type policy contact
    banner code section dropdown text example modal tabs tab terms invitation enrolment
    should must registration access master import editor console log sample code
    kita aku dia sy saya tu ni sahaja ya pihak yang yg dari daripada di dalam ada ialah
    adalah ke dah sudah nak tak kata boleh belum masih utk untuk akan ini itu atau sebab
    tolong minta perlu akan sekarang hari ambil takde salah atas jam bila hilang lepas
    juga semula guna saja dalam mana dari pada dengan oleh sampai kenapa baru mahu
    gagal hantar ada sudah tidak semak telah kata bagitahu boleh dulu lagi isu
    selesai sedang pernah mesti hendak berjaya acct driver pemandu stor
    baharu dapat beri pun sejak mahu sila nak belum masukkan sistem tiada dari
    twice buys sells purchased licence closed hours opening open opens location
    down isn't named listed tax rate size kami order work default mode preview automatically
    printer machine system folder directory archive zip cli exe admin command package
    files device software extension plugins plugin browser staff subscription plan manual
    products product equipment computer laptop network email payment invoice password
    bulan lepas semalam lama hilang tutup buka harga penyata cawangan transaksi
    wants called asked requesting needs awaiting replied paid changed rang asking
    regarding about will would today located near bekerja telefon emel bertanya
    memohon meminta menunggu bolehkah hubungi aduan kosong sekarang
    """.split())
_LINK = {'of','&','dan','and'}
_LEGAL = re.compile(r'\b(?:sdn\.? +bhd|pte\.? +ltd|berhad|bhd|plt|llp|ltd|limited|inc|llc|corp)\b',re.I)
_TRADE = re.compile(r'\b(?:Gallery|Guild|Holdings|Industries|Technologies|'
                    r'Logistics|Enterprises|Repairs|Books|Works|Foundation|'
                    r'Solutions|Cooperative|Associates|Partners|Co-op|Co|'
                    r'Studio|Press|Bindery|Foundry|Bakery|Workshop)(?![\w/-])')
_START = re.compile(r"(?<![\w./@-])([A-Z][\w'-]{1,31}|&|\d{1,2})[ \t]+$")
_LEAD = set('adakah apakah can did will would how does who where mr ms dr encik puan hai'.split())
_AFFILIATION = re.compile(
    r'(?<![\w./-])(?:[A-Z][a-z]{1,24} [A-Z][a-z]{1,24}|'
    r'(?i:attendee|agent|contact|peserta|staff) @?[\w.-]{2,30}) (?:from|dari) '
    r'([A-Z][\w-]{1,25}(?: [A-Z][\w-]{1,25}){1,3})\b')
_BRAND = re.compile(
    r'(?<![\w./-])(?:(?i:from|dari|daripada|oleh|by|under|uses|referred by) '
    r'([A-Z]{3,8}|[a-zA-Z]{2,16}[A-Z][a-z]{2,16}|[A-Za-z]{2,20}&[A-Za-z]{2,20})'
    r'|([A-Z]{3,8}|[A-Za-z]{2,16}[A-Z][a-z]{2,16})'
    r'(?= (?:supplying|delivering|invoiced|sponsored|ambil alih|membekalkan)\b))'
    r'(?![\w/@-]|\.\w)')


def has_business_ending(value):
    return any(m.end()==len(value) for suffix in (_TRADE,_LEGAL) for m in suffix.finditer(value))


def _named_businesses(text, blocked):
    """Read left from a distinctive ending before generic name cues can claim it."""
    stop = _END | blocked | _LEAD
    for suffix in (_LEGAL, _TRADE):
        for match in suffix.finditer(text):
            if re.match(r' (?:edition|version|access|time|offer)\b',text[match.end():],re.I):
                continue
            pos = match.start()
            start = None
            for i in range(5):
                word = _START.search(text,max(0,pos-38),pos)
                if not word:
                    break
                token = word[1]
                if (_ROLE.fullmatch(token+' ') or token.lower() in stop
                        and not (i == 0 and token in {'Key','Field','Data'})):
                    break
                pos = word.start()
                if token[0].isalpha():
                    start = pos
            # Common workshop and software labels need a multi-word brand.
            if match[0] in {'Studio','Press','Bindery','Foundry','Bakery','Workshop'} and (
                    start is None or len(text[start:match.start()].split()) < 2):
                continue
            if start is not None:
                yield start,match.end()
    for m in _AFFILIATION.finditer(text):
        if not set(m[1].lower().split()) & stop and not re.match(
                r'(Kuala|Kota|Bandar|Bukit|Sungai|Pulau|New|San|George|Johor|Petaling|Shah) ',m[1]):
            yield m.span(1)
    for m in _BRAND.finditer(text):
        if m[m.lastindex].lower() not in stop:
            yield m.span(m.lastindex)
_BUSINESS_ACTION = re.compile(
    r'(?<![\w./-])([A-Z][A-Za-z0-9&-]{2,32})(?= (?:has two records|'
    r'supplies|charges|provides|says|bills|offers|mengurus|membekal)\b)')
_SERVICE_PROVIDER = re.compile(
    r'(?i:\b(?:use|using|chose|picked|(?:fibre|fiber|voice|broadband|hosting|internet) and|switched to) )'
    r'([A-Z]{3,8}|[a-z]{2,20} [a-z]{2,20})(?= for (?:fibre|fiber|voice|broadband|'
    r'hosting|internet|telephony|mobile service)\b)')

# A named party on commercial paperwork, or the provider keeping the ID.
# Require closed fields. Never consume an arbitrary sentence after "at".
_MERCHANT = re.compile(
    r'(?i:\b(?:payer|billing|subscriber|merchant|vendor|supplier|provider) '
    r'(?:id|number|account|ref) (?:at|with) )([a-z]{5,28})'
    r'(?=[,;!?\r\n]|\.(?!\w)|$| (?:is|was) (?=[A-Za-z0-9/_-]{0,12}\d))')
_TRADE_ACCOUNT = re.compile(
    r'(?:^|[\n:;|] {0,6})'
    r'([A-Z][a-z]{1,24}(?: [A-Z][a-z]{1,24}){1,3})'
    r'(?= (?i:fleet|corporate|business|trade|wholesale) (?:a/c|acct|account)'
    r'[ \t]{0,4}[:=#][ \t]{0,4}(?=[\w./-]{0,12}\d))')
_DOC_FIRM = re.compile(
    r'(?i:\b(?:sebut harga|invois|resit|pesanan belian) (?:atas nama|untuk syarikat) )'
    r'([a-z]{2,22} (?:dan|&) [a-z]{2,22})(?=[,.;!?\r\n]|$)')
_ACCOUNT_NOTE = re.compile(
    r'(?i:\b(?:pelanggan|pembekal|syarikat|vendor|supplier|merchant|company)'
    r'(?: (?:id|no|ref))?[ \t]{0,4}[:=][ \t]{0,4})'
    r'(?=[A-Za-z0-9/_-]{0,20}\d)[A-Za-z0-9/_-]{4,24} '
    r'\(([a-z]{2,22}(?: [a-z]{2,22}){1,2})\)')
_DOCUMENT = re.compile(r'(?i)\b(?:invoice|invois|quotation|sebut harga|purchase order|pesanan belian)\b')
_DESCRIPTIVE = set("""
    waiting pending approval approved review cancelled inactive paid overdue duplicate
    cash only closed entry active billing office school home counter branch present
    checkout midnight noon night first second under current system test demo order
    details general balance terms with without your vendor user customer client guest
    new latest previous payment pending correct wrong revision changes copy original
    belum dibayar tunggu sudah bayar bayaran tunai sahaja baru aktif lama batal
    tertunggak bukan pelanggan dalam sedang proses semakan semula salah betul
    """.split())


def document_businesses(text, blocked):
    stop = blocked | _END | _DESCRIPTIVE | _LEAD
    for pattern in (_MERCHANT, _TRADE_ACCOUNT, _DOC_FIRM, _ACCOUNT_NOTE):
        for match in pattern.finditer(text):
            if pattern is _ACCOUNT_NOTE and not _DOCUMENT.search(text[max(0,match.start()-96):match.start()]):
                continue
            parts = match[1].lower().split()
            if pattern is _DOC_FIRM:
                parts.pop(1)  # Allow the internal conjunction.
            if pattern is _TRADE_ACCOUNT and parts[-1] == 'line':
                parts.pop()  # A transport name before a commercial account field.
            if not set(parts) & stop:
                yield match.span(1)


def businesses(text, blocked):
    yield from _named_businesses(text, blocked)
    for match in _SERVICE_PROVIDER.finditer(text):
        if not set(match[1].lower().split()) & (_END | blocked | {
                'a', 'an', 'our', 'my', 'mobile', 'hotspot', 'wireless', 'phone', 'phones',
                'one', 'two', 'both', 'another', 'different', 'same', 'wifi', 'vpn',
                'dns', 'sms', 'sim', 'usb', 'voip', 'lte', 'cable', 'line', 'router'}):
            yield match.span(1)
    for cue, public in [(_PUBLIC,True), (_ROLE,False)]:
        for match in cue.finditer(text):
            a = match.start() if public else match.end()
            if public and not text[a].isupper() and a and not re.search(
                    r'\b(?:by|oleh|wakil|pihak|dari|di|daripada|untuk|at|with|from) $',
                    text[max(0,a-20):a],re.I):
                continue
            pos, end, n = a, a, 0
            titled = text[a:a+1].isupper()
            for i in range(6):
                legal = i and _LEGAL.match(text,pos)
                if legal:
                    end = legal.end()
                    break
                word = _PART.match(text,pos)
                if not word or len(word[0])>32:
                    break
                value = word[0].lower()
                if i and value in _LINK:
                    if value in ('and','dan') and text[word.end():word.end()+2].istitle():
                        break
                elif (i and titled and word[0][0].islower()
                      or (value in _END or value in blocked) and not (
                          i and word[0] in {'Key','Data','Field','Group','Systems','Solutions','Bulan'})
                      or (word[0].isdigit() and (not i or len(value)>2))):
                    break
                else:
                    n += 1
                    end = word.end()
                if text[word.end():word.end()+1] != ' ':
                    break
                pos = word.end()+1
            if n < (2 if public else 1):
                continue
            if not public and not text[a].isupper() and n==1 and len(text[a:end]) < 4:
                continue
            if text[a:end].lower() in {'or','of','and','dan','&'}:
                continue
            yield a,end
    for m in _BUSINESS_ACTION.finditer(text):
        if m[1].isupper() or any(c.isupper() for c in m[1][1:]):
            yield m.span(1)
