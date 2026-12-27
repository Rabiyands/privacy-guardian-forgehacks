"""Bounded local extraction. Input is bytes only, never a path or URL."""
import base64
import json
from pathlib import Path
import subprocess
import sys
import threading

MAX_BYTES = 4 * 1024 * 1024
FORMATS = {'docx', 'xlsx', 'pptx', 'pdf', 'png', 'jpeg', 'csv'}
_slot = threading.BoundedSemaphore(1)


def inspect(payload):
    if (not isinstance(payload, dict) or set(payload) != {'format', 'content'}
            or not isinstance(payload['format'], str) or payload['format'] not in FORMATS
            or not isinstance(payload['content'], str)):
        return {'error': 'invalid_file'}
    if not _slot.acquire(blocking=False):
        return {'error': 'busy'}
    try:
        data = base64.b64decode(payload['content'], validate=True)
        if not 0 < len(data) <= MAX_BYTES:
            return {'error': 'size'}
        result = subprocess.run(
            [sys.executable, '-I', '-B', str(Path(__file__).with_name('document_reader.py')), payload['format']],
            input=data, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=8, check=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        if len(result.stdout) > 110000:
            return {'error': 'limit'}
        return json.loads(result.stdout)
    except subprocess.TimeoutExpired:
        return {'error': 'timeout'}
    except Exception:
        return {'error': 'unreadable'}
    finally:
        _slot.release()
