"""Optional local recovery. Only opaque IDs and current-user DPAPI blobs reach SQLite."""
import ctypes
import json
import re
import sys
from ctypes import wintypes

from helper.policy import POLICY


class VaultUnavailable(Exception):
    pass


class Blob(ctypes.Structure):
    _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_ubyte))]


def _windows():
    if sys.platform != 'win32':
        raise VaultUnavailable()
    return ctypes.WinDLL('crypt32.dll'), ctypes.WinDLL('kernel32.dll')


def _dpapi(data, *, decrypt=False):
    """Win32 dpapi.h. No optional entropy, description, prompt or machine scope."""
    crypt, kernel = _windows()
    function = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    ptr = ctypes.POINTER(Blob)
    function.argtypes = [ptr, ctypes.POINTER(wintypes.LPWSTR) if decrypt else wintypes.LPCWSTR,
                         ptr, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ptr]
    function.restype = wintypes.BOOL
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    buffer = (ctypes.c_ubyte * len(data)).from_buffer_copy(data)
    source, output = Blob(len(data), buffer), Blob()
    try:
        ui_forbidden = 0x1  # CRYPTPROTECT_UI_FORBIDDEN only
        if not function(ctypes.byref(source), None, None, None, None, ui_forbidden, ctypes.byref(output)):
            raise VaultUnavailable()
        if not output.data or not 0 < output.size <= 131072:
            raise VaultUnavailable()
        return ctypes.string_at(output.data, output.size)
    finally:
        ctypes.memset(buffer, 0, len(data))
        if output.data:
            ctypes.memset(output.data, 0, output.size)
            kernel.LocalFree(output.data)


def _validate(entries):
    if not isinstance(entries, list) or not 1 <= len(entries) <= 100:
        raise VaultUnavailable()
    labels = set()
    total = 0
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != {'label', 'value'}:
            raise VaultUnavailable()
        label, value = entry['label'], entry['value']
        match = re.fullmatch(r'\[([A-Z_]+)_[1-9][0-9]{0,4}\]', label) if isinstance(label, str) else None
        if not match or match[1].lower() not in (*POLICY['categories'], 'reference') or label in labels:
            raise VaultUnavailable()
        if not isinstance(value, str) or not value or re.search(r'[\ud800-\udfff]', value):
            raise VaultUnavailable()
        total += len(value)
        labels.add(label)
    if total > 10000:
        raise VaultUnavailable()


def operate(repo, request):
    """Immutable records. Never accept raw ciphertext or provide a general decryption API."""
    op = request.get('operation')
    fields = {'list': set(), 'save': {'id', 'entries'}, 'open': {'id'}, 'forget': {'id'}}
    if op not in fields or set(request) != fields[op] | {'operation'}:
        raise VaultUnavailable()
    key = request.get('id')
    if op != 'list' and (not isinstance(key, str) or not re.fullmatch('[a-f0-9]{32}', key)):
        raise VaultUnavailable()
    if op == 'save':
        _validate(request['entries'])
        payload = json.dumps({'version': 1, 'id': key, 'entries': request['entries']},
                             ensure_ascii=False, separators=(',', ':')).encode()
        encrypted = _dpapi(payload)
    with repo.transaction(write=op in ('save', 'forget')) as db:
        if op == 'save':
            db.execute('CREATE TABLE IF NOT EXISTS recovery (id TEXT PRIMARY KEY, sealed BLOB NOT NULL) WITHOUT ROWID')
            if db.execute('SELECT COUNT(*) FROM recovery').fetchone()[0] >= 256:
                raise VaultUnavailable()
            db.execute('INSERT INTO recovery VALUES (?, ?)', (key, encrypted))
            return {'saved': True}
        if op == 'list':
            _windows()
            exists = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='recovery'").fetchone()
            ids = [row[0] for row in db.execute('SELECT id FROM recovery LIMIT 256')] if exists else []
            if any(not re.fullmatch('[a-f0-9]{32}', i) for i in ids):
                raise VaultUnavailable()
            return {'ids': ids}
        if op == 'forget':
            return {'forgotten': db.execute('DELETE FROM recovery WHERE id=?', (key,)).rowcount == 1}
        record = db.execute('SELECT sealed FROM recovery WHERE id=? AND length(sealed) BETWEEN 1 AND 131072',
                            (key,)).fetchone()
        if not record or not isinstance(record[0], bytes):
            raise VaultUnavailable()
        decoded = json.loads(_dpapi(record[0], decrypt=True))
        if set(decoded) != {'version', 'id', 'entries'} or decoded['version'] != 1 or decoded['id'] != key:
            raise VaultUnavailable()
        _validate(decoded['entries'])
        return {'entries': decoded['entries']}
