"""Copy the shared source of truth into the unpacked extension."""
from pathlib import Path
import ast
import json
import re
import shutil
ROOT = Path(__file__).resolve().parents[1]
ASSETS = ("structured_engine.mjs", "structured_rules.json", "risk_config.json", "explanations.json", "ner_config.json", "review_actions.js", "policy.json", "policy.mjs", "editor_text.js")

def validate_page_scripts(root=ROOT):
    """Preflight declarations/files, not proof that a running page executed them."""
    extension = root / 'extension'
    manifest = json.loads((extension / 'manifest.json').read_text(encoding='utf-8'))
    source = (extension / 'site_access.mjs').read_text(encoding='utf-8')
    match = re.search(r'export const files\s*=\s*(\[[^;]+\]);', source)
    try:
        files = ast.literal_eval(match[1]) if match else None
    except (ValueError, SyntaxError):
        files = None
    if not isinstance(files, list) or not files or any(not isinstance(v, str) for v in files):
        raise ValueError('page_script_declaration_invalid')
    if len(files) != len(set(files)):
        raise ValueError('page_script_duplicate')
    records = manifest.get('content_scripts')
    if not isinstance(records, list) or not records:
        raise ValueError('static_page_scripts_missing')
    for record in records:
        if record.get('js') != files:
            raise ValueError('page_script_lists_differ')
    required = ['integration_diagnostics.js', 'shared/review_actions.js', 'shared/editor_text.js',
                'chatgpt_adapter.js', 'web_adapters.js', 'adapters.js', 'ui-theme.js', 'editor_badge.js', 'content.js']
    if any(name not in files for name in required):
        raise ValueError('page_script_dependency_missing')
    if files[0] != required[0] or [files.index(name) for name in required] != sorted(files.index(name) for name in required):
        raise ValueError('page_script_order_invalid')
    for name in files:
        path = (extension / name).resolve()
        if not path.is_relative_to(extension.resolve()) or not path.is_file():
            raise ValueError('page_script_file_missing_or_outside_extension')
    # Matching filenames do not establish matching schemas. Check the known
    # producer/consumer declarations before asking Chrome to load the bundle.
    bootstrap=(extension/'integration_diagnostics.js').read_text(encoding='utf-8')
    protocol=(extension/'site_protocol.mjs').read_text(encoding='utf-8')
    page_match=re.search(r'const discovery\s*=\s*new Set\((\[[^\]]*\])\)',bootstrap)
    worker_match=re.search(r'\beditor\s*:\s*(\[[^\]]*\])',protocol)
    try:
        page_states=ast.literal_eval(page_match[1]) if page_match else None
        worker_states=ast.literal_eval(worker_match[1]) if worker_match else None
    except (ValueError,SyntaxError):
        page_states=worker_states=None
    if not isinstance(page_states,list) or not isinstance(worker_states,list) or set(page_states)!=set(worker_states)-{'unknown'}:
        raise ValueError('page_discovery_contract_differs')
    revision=re.search(r"DISCOVERY_REVISION\s*=\s*'([^']+)'",protocol)
    producer_sources=[bootstrap,(extension/'content.js').read_text(encoding='utf-8')]
    if not revision or any(re.findall(r"protocol_revision\s*:\s*'([^']+)'",s)!=[revision[1]] for s in producer_sources):
        raise ValueError('page_discovery_revision_differs')
    return files

def build():
    destination = ROOT / "extension" / "shared"
    destination.mkdir(parents=True, exist_ok=True)
    for name in ASSETS:
        shutil.copyfile(ROOT / "shared" / name, destination / name)
    validate_page_scripts()

if __name__ == "__main__":
    build()
    print("Built shared assets; page-script files and load-order preflight passed.")
    print(f"Reload the existing extension at {ROOT / 'extension'}, then refresh its website tabs. Running Chrome was not changed by this build.")
