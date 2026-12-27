"""Create a local pairing file for import through the extension's onboarding."""
import argparse
import json
import re
import secrets
from helper.pairing import DEFAULT_PAIRING, Pairing

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extension-id", required=True)
    parser.add_argument("--rotate", action="store_true", help="Replace pairing; restart and import again")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-p]{32}", args.extension_id):
        parser.error("Use the 32-letter extension ID from chrome://extensions")
    if DEFAULT_PAIRING.exists() and not args.rotate:
        parser.exit(0, "Pairing already exists. Import .local/pairing.json, or use --rotate to replace it.\n")
    DEFAULT_PAIRING.parent.mkdir(exist_ok=True)
    DEFAULT_PAIRING.write_text(json.dumps(Pairing(args.extension_id, secrets.token_urlsafe(32)).export(), indent=2) + "\n", encoding="utf-8")
    DEFAULT_PAIRING.chmod(0o600)
    print("Created .local/pairing.json. Import it in the extension, then start/restart the helper.")

if __name__ == "__main__":
    main()
