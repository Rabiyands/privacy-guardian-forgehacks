"""Prepare and check a Windows demo environment without pairing or starting listeners."""
from pathlib import Path
import asyncio
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PYTHON = ROOT/'.venv/Scripts/python.exe'
# Longest observed dependency path adds 117 UTF-16 units. Allow space
# for temporary names created while pip writes files under MAX_PATH.
MAX_ROOT = 120


def check_path(root):
    units = len(str(root).encode('utf-16-le')) // 2
    if units > MAX_ROOT:
        raise SystemExit(
            f'This project folder is too long for a reliable Windows install '
            f'({units} path units, recommended maximum {MAX_ROOT}). '
            r'Extract a fresh copy to a short folder such as C:\PG, '
            'open PowerShell there and run py -3.12 scripts/setup_check.py again. '
            'Do not copy an existing .venv.')


async def check():
    sys.path.insert(0,str(ROOT))
    from scripts.build_extension import ASSETS, validate_page_scripts
    from helper.ner import NERService
    from helper.structured.engine import detect, merge_findings

    try:
        import fastapi, uvicorn
        import defusedxml.ElementTree, PIL.Image, pypdf
        from pyrage import x25519, encrypt, decrypt
        if sys.platform == 'win32':
            import win32api, win32job
    except ImportError:
        raise SystemExit('Helper dependencies missing. Run setup_check.py without --check-only.')
    validate_page_scripts()
    for name in ASSETS:
        if (ROOT/'shared'/name).read_bytes() != (ROOT/'extension/shared'/name).read_bytes():
            raise SystemExit('Extension files differ. Run .venv\\Scripts\\python.exe scripts/build_extension.py')
    print('Extension files match. Checking the local model...',flush=True)
    service = NERService()
    try:
        await service.start()
        if service.reason != 'ready':
            raise SystemExit('Local model unavailable or missing support weights: '+service.reason)
        text = 'Customer: Mira Zafri\nAlias: @mira_77\nCompany: Bayu Cloud Sdn Bhd\nCustomer ID: CX-90813'
        candidates, state = await service.detect(text)
        results = merge_findings(text,detect(text)+candidates)
        if state['reason'] != 'completed' or [r['category'] for r in results] != [
                'person','person','organisation','custom_term']:
            raise SystemExit('Fictional scan did not return all four expected findings: '+state['reason'])
    finally:
        await service.close()
    print('Ready: 4 fictional findings. No servers started. Next, load the extension folder in Chrome.')


def setup():
    if sys.platform!='win32' or sys.version_info[:2]!=(3,12) or sys.maxsize<2**32:
        raise SystemExit('Use 64-bit Python 3.12 on Windows: py -3.12 scripts/setup_check.py')
    if '--check-only' not in sys.argv or not PYTHON.exists():
        check_path(ROOT)
    if not PYTHON.exists():
        subprocess.run([sys.executable,'-m','venv',str(ROOT/'.venv')],check=True)
    pip = [str(PYTHON),'-m','pip','--disable-pip-version-check']
    if '--check-only' not in sys.argv:
        subprocess.run([*pip,'install','-r','requirements-ner.txt'],cwd=ROOT,check=True)
    subprocess.run([*pip,'check'],cwd=ROOT,check=True)
    subprocess.run([str(PYTHON),str(Path(__file__).resolve()),'--verify'],cwd=ROOT,check=True)


if __name__=='__main__':
    if sys.argv[1:]==['--verify']:
        asyncio.run(check())
    else:
        try:
            setup()
        except subprocess.CalledProcessError as exc:
            raise SystemExit(exc.returncode)
