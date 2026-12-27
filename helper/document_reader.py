"""One file per isolated interpreter. No extraction to disk, links or renderers."""
from io import BytesIO
import json
import re
import sys
import warnings
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED


class Limit(Exception):
    pass


def limits():
    memory = 256 * 1024 * 1024
    if sys.platform == 'win32':
        import win32api
        import win32job as job
        import uuid
        handle = job.CreateJobObject(None, str(uuid.uuid4()))
        kind = job.JobObjectExtendedLimitInformation
        info = job.QueryInformationJobObject(handle, kind)
        info['ProcessMemoryLimit'] = memory
        basic = info['BasicLimitInformation']
        basic['ActiveProcessLimit'] = 1
        basic['LimitFlags'] = job.JOB_OBJECT_LIMIT_PROCESS_MEMORY | job.JOB_OBJECT_LIMIT_ACTIVE_PROCESS
        job.SetInformationJobObject(handle, kind, info)
        job.AssignProcessToJobObject(handle, win32api.GetCurrentProcess())
        return handle
    import resource
    resource.setrlimit(resource.RLIMIT_AS, (memory, memory))


def bounded(text, maximum=10000):
    if len(text) > maximum:
        raise Limit()
    if '\x00' in text:
        raise ValueError()
    return text.replace('\r\n', '\n').replace('\r', '\n')


def office(raw, fmt, meta, notes):
    from defusedxml import ElementTree as safe
    with ZipFile(BytesIO(raw)) as archive:
        files = archive.infolist()
        names = set(archive.namelist())
        if (len(files) > 256 or len(names) != len(files)
                or sum(f.file_size for f in files) > 16*1024*1024
                or any(f.flag_bits & 1 or f.compress_type not in (ZIP_DEFLATED, ZIP_STORED)
                       or f.file_size > max(65536, 200*f.compress_size) for f in files)):
            raise Limit()
        def read(name):
            return safe.fromstring(archive.read(name), forbid_dtd=True)
        def local(node):
            return node.tag.rsplit('}', 1)[-1]
        def runs(node):
            return ''.join(t.text or '' for t in node.iter() if local(t)=='t')
        if '[Content_Types].xml' not in names:
            raise ValueError()
        types = read('[Content_Types].xml')
        if any('macroenabled' in x.get('ContentType','').lower() for x in types) or any(
                'vbaproject' in n.lower() for n in names):
            return None, 'macros'
        if 'docProps/core.xml' in names:
            for node in read('docProps/core.xml'):
                if local(node) in ('creator','lastModifiedBy','title','subject','description','keywords','created','modified'):
                    meta[local(node)] = node.text or ''
        flags = {'comments':'comments', 'embeddings/':'embedded objects', 'media/':'media',
                 'externallinks/':'external links', 'notesSlides/':'speaker notes',
                 'header':'headers', 'footer':'footers', 'custom.xml':'custom properties'}
        for marker, label in flags.items():
            if any(marker.lower() in n.lower() for n in names):
                notes.append('Present but not read · '+label)
        if any(any(r.get('TargetMode')=='External' for r in read(n)) for n in names if n.endswith('.rels')):
            notes.append('External targets present. Links were not followed.')
        if fmt in ('docx','pptx'):
            parts = ['word/document.xml'] if fmt=='docx' else sorted(
                (n for n in names if re.fullmatch(r'ppt/slides/slide[0-9]+\.xml',n)),
                key=lambda n:int(re.search(r'[0-9]+',n)[0]))
            if not parts:
                raise ValueError()
            lines = []
            for n in parts:
                xml = read(n)
                if any(local(t) in ('ins','del','moveTo','moveFrom') for t in xml.iter()):
                    notes.append('Tracked changes present. Revision history was not inspected.')
                lines.extend(runs(p) for p in xml.iter() if local(p)=='p')
            return '\n'.join(lines), ('Word document paragraphs' if fmt=='docx' else f'Text runs in {len(parts)} slide parts')
        sheets = sorted(n for n in names if re.fullmatch(r'xl/worksheets/sheet[0-9]+\.xml',n))
        if not sheets:
            raise ValueError()
        book = read('xl/workbook.xml')
        if any(x.get('state') in ('hidden','veryHidden') for x in book.iter()):
            notes.append('Hidden sheets present. Stored cells from all sheet parts are included.')
        strings = [runs(x) for x in read('xl/sharedStrings.xml')] if 'xl/sharedStrings.xml' in names else []
        lines, total, formulas = [], 0, 0
        for name in sheets:
            for row in read(name).iter():
                if local(row)!='row':
                    continue
                cells=[]
                for c in row:
                    if local(c)!='c':
                        continue
                    content = {local(x):x for x in c}
                    if 'f' in content:
                        formulas += 1
                        continue
                    value = content['v'].text or '' if 'v' in content else ''
                    if c.get('t')=='s':
                        if not value.isdecimal():
                            raise ValueError()
                        value = strings[int(value)]
                    elif c.get('t')=='inlineStr':
                        value = runs(c)
                    total += len(value)+1
                    if total>10000:
                        raise Limit()
                    cells.append(value)
                lines.append('\t'.join(cells))
        if formulas:
            notes.append(f'{formulas} formula cells skipped. No formulas evaluated.')
        return '\n'.join(lines), f'Stored non-formula cells in {len(sheets)} worksheet parts'


def pdf(raw, meta, notes):
    from pypdf import PdfReader
    if not raw.startswith(b'%PDF-'):
        raise ValueError()
    reader = PdfReader(BytesIO(raw), strict=True)
    if reader.is_encrypted:
        return None, 'encrypted'
    if not 1 <= len(reader.pages) <= 20:
        raise Limit()
    for key,value in (reader.metadata or {}).items():
        if key in ('/Author','/Title','/Subject','/Creator','/Producer','/Keywords','/CreationDate','/ModDate'):
            meta[key[1:]]=str(value)
    root = reader.root_object
    for key in ('/AcroForm','/OpenAction','/Names','/Metadata'):
        if key in root:
            notes.append('Not inspected · PDF '+key[1:])
    lines=[]
    for page in reader.pages:
        text=bounded(page.extract_text() or '')
        if '/Annots' in page and 'Annotations present. Contents not inspected.' not in notes:
            notes.append('Annotations present. Contents not inspected.')
        if not text.strip():
            notes.append(f'No extractable text on page {len(lines)+1}.')
        lines.append(text)
    return '\n'.join(lines), f'PDF text layer across {len(lines)} pages'


def image_info(raw,fmt,meta,notes):
    from PIL import Image, ExifTags
    Image.MAX_IMAGE_PIXELS=40000000
    with Image.open(BytesIO(raw), formats=[fmt.upper()]) as image:
        if image.width*image.height>Image.MAX_IMAGE_PIXELS:
            raise Limit()
        notes.append(f'{image.width} × {image.height} pixels. Image content was not checked.')
        exif=image.getexif()
        if 34853 in exif:
            notes.append('GPS metadata present. Coordinates have not been read or removed.')
        for tag in (270,271,272,305,306,315,33432):
            if tag in exif:
                meta[ExifTags.TAGS[tag]]=str(exif[tag])
        for key in ('Title','Author','Description','Software','Copyright','Comment','comment'):
            value=image.info.get(key)
            if isinstance(value,bytes):
                value=value.decode('utf-8',errors='replace')
            if isinstance(value,str):
                meta[key]=value
        if any('xmp' in k.lower() for k in image.info):
            notes.append('XMP present. Contents not inspected.')
        return '', fmt.upper()+' header and selected metadata only'


def extract(raw,fmt):
    meta,notes={},[]
    if fmt=='csv':
        import csv
        from io import StringIO
        source = bounded(raw.decode('utf-8-sig'))
        rows = csv.reader(StringIO(source), strict=True)
        header = next(rows)
        if not 1 <= len(header) <= 100:
            raise Limit()
        lines=[]
        size=0
        for index,row in enumerate(rows,2):
            if len(row)!=len(header):
                raise ValueError()
            for name,value in zip(header,row):
                if value:
                    pair = f'{name}: {value}'
                    size+=len(pair)+1
                    if size>10000:
                        raise Limit()
                    lines.append(pair)
        text,scope='\n'.join(lines),'CSV cells paired with first-row headers'
    elif fmt in ('docx','xlsx','pptx'):
        text,scope=office(raw,fmt,meta,notes)
    elif fmt=='pdf':
        text,scope=pdf(raw,meta,notes)
    elif fmt in ('jpeg','png'):
        text,scope=image_info(raw,fmt,meta,notes)
    else:
        raise ValueError()
    if text is None:
        return {'error':scope}
    metadata='\n'.join(f'{k}: {v}' for k,v in meta.items() if v)
    return dict(text=bounded(text),metadata=bounded(metadata,3000),scope=scope,notes=notes)


if __name__=='__main__':
    warnings.simplefilter('error')
    try:
        job_handle=limits()
        data=sys.stdin.buffer.read(4194305)
        if not 0<len(data)<=4194304:
            raise Limit()
        result=extract(data,sys.argv[1])
        encoded=json.dumps(result,ensure_ascii=False).encode('utf-8')
        if len(encoded)>110000:
            raise Limit()
    except (Limit,MemoryError):
        encoded=b'{"error":"limit"}'
    except ImportError:
        encoded=b'{"error":"dependencies"}'
    except Exception:
        encoded=b'{"error":"unreadable"}'
    sys.stdout.buffer.write(encoded)
