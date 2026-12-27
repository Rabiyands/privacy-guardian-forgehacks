"""Prepare the foreground Windows helper. No browser automation or token output."""
import re
import socket
import subprocess
import sys
import sysconfig
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if __name__ == '__main__':
    sys.path.insert(0, str(ROOT))

from helper.pairing import DEFAULT_PAIRING, load_pairing
from scripts.setup_check import PYTHON, check_path


class LaunchError(Exception):
    """Only fixed, non-sensitive messages may reach the console."""


def prepare_environment():
    check = [sys.executable, '-I', str(ROOT / 'scripts/setup_check.py')]
    if PYTHON.is_file():
        print('Checking the existing installation and local model. No downloads.')
        if subprocess.run([*check, '--check-only'], cwd=ROOT).returncode == 0:
            return
        print('The check failed. If dependencies are missing, setup can repair them.')
    print('Setup installs the pinned Python packages and English language model in')
    print('this folder under .venv. It may download them from PyPI and GitHub.')
    print('Allow several minutes. No browser settings are changed.')
    if input('Install or repair now? [y/N] ').strip().lower() not in ('y', 'yes'):
        raise LaunchError('Cancelled. No installation was requested.')
    if subprocess.run(check, cwd=ROOT).returncode:
        raise LaunchError('Setup failed. Check Internet access, free space and write access. '
                          'Use Python 3.12 x64 and a fresh short folder if the environment is damaged. '
                          'Keep your existing folder and its .local data.')


def prepare_pairing():
    try:
        existing = load_pairing()
    except RuntimeError:
        raise LaunchError('The pairing file is invalid or unreadable. It was left unchanged. '
                          'See the manual pairing instructions in START_HERE.md.') from None
    if existing:
        print('Using the existing pairing. No need to paste the ID again.')
        return
    print('In Chrome, open chrome://extensions and turn on Developer mode.')
    print('Choose Load unpacked and select this folder:')
    print(ROOT / 'extension')
    print('Copy the 32-letter ID on the Privacy Guardian card.')
    while True:
        extension_id = input('Paste the Chrome extension ID here (Enter alone cancels): ').strip()
        if not extension_id:
            raise LaunchError('Cancelled before pairing. Run the launcher again when ready.')
        if re.fullmatch('[a-p]{32}', extension_id):
            break
        print('Invalid ID. Copy just the 32 lowercase letters from a through p.')
    # Keep user input out of cmd.exe. The standard pair command owns token creation.
    result = subprocess.run([str(PYTHON), '-m', 'helper.pair', '--extension-id', extension_id],
                            cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if result.returncode:
        raise LaunchError('Pairing failed. Check write access to this folder and try again.')
    try:
        saved = load_pairing()
    except RuntimeError:
        saved = None
    if not saved or saved.extension_id != extension_id:
        raise LaunchError('Could not confirm the pairing. Check the existing pairing before retrying.')


def prepare():
    if sys.platform != 'win32' or sys.version_info[:2] != (3, 12) or sysconfig.get_platform() != 'win-amd64':
        raise LaunchError('Install Python 3.12 x64 with the Python launcher from python.org, then retry.')
    check_path(ROOT)
    for name in ('requirements.txt', 'requirements-ner.txt', 'extension/manifest.json',
                 'helper/models/support-epoch6.bin'):
        if not (ROOT / name).is_file():
            raise LaunchError('Missing ' + name + '. Extract the complete project and retry.')
    # Reserve the loopback address during setup, including concurrent double clicks.
    # Never send credentials to, identify, or terminate an existing listener.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as reservation:
        try:
            reservation.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            reservation.bind(('127.0.0.1', 8000))
        except OSError:
            raise LaunchError('Port 8000 is busy or unavailable. If your helper is already running, '
                              'keep its window open and use Check helper connection in the extension. '
                              'Otherwise stop only your own previous helper with Ctrl+C and retry.') from None
        prepare_environment()
        prepare_pairing()
    print('\nStarting the local helper. Wait for "Uvicorn running" on 127.0.0.1:8000.')
    print('Keep this window open. To stop the helper, press Ctrl+C here.')
    print('In Privacy Guardian > Setup & connection, import this file if not already paired:')
    print(DEFAULT_PAIRING)
    print('Keep this file private. Do not share or paste its contents.')
    print('Check helper connection > Turn protection on > Run protection check.')


if __name__ == '__main__':
    try:
        prepare()
    except (EOFError, KeyboardInterrupt):
        sys.exit('\nCancelled. No helper started.')
    except LaunchError as error:
        sys.exit(str(error))
    except OSError:
        sys.exit('Could not run setup. Check the extracted folder, Python installation and write access.')
