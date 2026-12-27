"""Recipient files. The age library owns all cryptographic and file-format operations."""
import base64
import json
import re
from helper import vault

FORMAT = 'privacy-guardian-fields-v1'
MAX_CLEAR = 8192
MAX_FILE = 24576
ADDRESS = re.compile(r'age1[a-z0-9]{58}')
CONTROL = re.compile(r'[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]')


def unique(items):
    obj = dict(items)
    if len(obj) != len(items):
        raise ValueError()
    return obj


def validate(fields):
    if not isinstance(fields, list) or not 1 <= len(fields) <= 12:
        raise ValueError()
    labels = set()
    for row in fields:
        if not isinstance(row, dict) or set(row) != {'label', 'value'}:
            raise ValueError()
        label, value = row['label'], row['value']
        if (not isinstance(label, str) or not isinstance(value, str)
                or not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,39}', label)
                or label != label.strip() or label.lower() in labels
                or not value.strip() or len(value) > 2048 or CONTROL.search(value)):
            raise ValueError()
        labels.add(label.lower())


def export(recipient, fields):
    from pyrage import x25519, encrypt
    try:
        if not isinstance(recipient, str) or not ADDRESS.fullmatch(recipient):
            raise ValueError()
        target = x25519.Recipient.from_str(recipient)
        if str(target) != recipient:
            raise ValueError()
    except Exception:
        return {'error': 'address'}
    try:
        validate(fields)
        payload = json.dumps({'format': FORMAT, 'fields': fields},
                             separators=(',', ':'), ensure_ascii=False).encode()
        if len(payload) > MAX_CLEAR:
            raise ValueError()
    except ValueError:
        return {'error': 'fields'}
    encrypted = encrypt(payload, [target])
    if not 0 < len(encrypted) <= MAX_FILE:
        raise ValueError()
    return {'content': base64.b64encode(encrypted).decode()}


def view(identity, content):
    from pyrage import decrypt
    try:
        data = base64.b64decode(content, validate=True)
        # Only binary X25519 exports. Never request a password or invoke plugins.
        if len(data) > MAX_FILE or not data.startswith(b'age-encryption.org/v1\n-> X25519 '):
            raise ValueError()
        raw = decrypt(data, [identity])
        if not 0 < len(raw) <= MAX_CLEAR:
            raise ValueError()
        obj = json.loads(raw.decode('utf-8'), object_pairs_hook=unique)
        if not isinstance(obj, dict) or set(obj) != {'format', 'fields'} or obj['format'] != FORMAT:
            raise ValueError()
        validate(obj['fields'])
        return {'fields': obj['fields']}
    except Exception:
        return {'error': 'cannot_open'}


def _operate(repo, request):
    from pyrage import x25519
    op = request['operation']
    args = {'export': {'recipient', 'fields'}, 'status': {'id'}, 'create': {'id'},
            'open': {'id', 'address', 'content'}, 'delete': {'id', 'address'}}
    if op not in args or set(request) != args[op] | {'operation'}:
        raise ValueError()
    if op == 'export':
        return export(request['recipient'], request['fields'])

    # A distinct profile handle and a separate table from Composer recovery.
    vault._windows()
    key = request['id']
    if key is None and op == 'status':
        return {'address': None}
    if not isinstance(key, str) or not re.fullmatch('[a-f0-9]{32}', key):
        raise ValueError()
    with repo.transaction(write=op in ('create', 'delete')) as db:
        if op == 'create':
            db.execute('CREATE TABLE IF NOT EXISTS recipient_keys '
                       '(id TEXT PRIMARY KEY, sealed BLOB NOT NULL) WITHOUT ROWID')
            if db.execute('SELECT COUNT(*) FROM recipient_keys').fetchone()[0] >= 128:
                raise ValueError()
            identity = x25519.Identity.generate()
            private = json.dumps({'age_identity_v1': str(identity), 'id': key}).encode()
            db.execute('INSERT INTO recipient_keys VALUES (?, ?)', (key, vault._dpapi(private)))
            return {'address': str(identity.to_public())}
        exists = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='recipient_keys'").fetchone()
        record = exists and db.execute('SELECT sealed FROM recipient_keys WHERE id=?', (key,)).fetchone()
        if not record:
            return {'address': None} if op == 'status' else {'error': 'missing'}
        try:
            sealed = record[0]
            if not isinstance(sealed, bytes) or not 0 < len(sealed) <= 4096:
                raise ValueError()
            secret = json.loads(vault._dpapi(sealed, decrypt=True), object_pairs_hook=unique)
            if set(secret) != {'age_identity_v1', 'id'} or secret['id'] != key:
                raise ValueError()
            identity = x25519.Identity.from_str(secret['age_identity_v1'])
            address = str(identity.to_public())
        except Exception:
            if op != 'delete' or request['address'] is not None:
                return {'error': 'locked'}
            address = None  # Explicit removal of an unreadable record.
        if op == 'status':
            return {'address': address}
        if address != request['address']:
            return {'error': 'changed'}
        if op == 'delete':
            db.execute('DELETE FROM recipient_keys WHERE id=?', (key,))
            return {'deleted': True}
    return view(identity, request['content'])


def operate(repo, request):
    try:
        return _operate(repo, request)
    except Exception:
        # Do not expose library exceptions, file bytes or identity material.
        return {'error': 'unavailable'}
