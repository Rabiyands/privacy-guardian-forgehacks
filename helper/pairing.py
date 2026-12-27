"""Installation configuration. No credential or content is logged."""
from dataclasses import dataclass
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PAIRING = ROOT / ".local" / "pairing.json"
FIXTURE_ORIGIN = "http://127.0.0.1:8765"
HELPER_ORIGIN = "http://127.0.0.1:8000"

@dataclass(frozen=True)
class Pairing:
    extension_id: str
    token: str

    @property
    def origin(self):
        return "chrome-extension://" + self.extension_id

    def export(self):
        return {"schema_version": 1, "extension_id": self.extension_id, "token": self.token,
                "helper_origin": HELPER_ORIGIN, "fixture_origin": FIXTURE_ORIGIN}

def parse_pairing(value):
    if not isinstance(value, dict) or set(value) != {"schema_version", "extension_id", "token", "helper_origin", "fixture_origin"}:
        raise ValueError("Invalid pairing configuration")
    if type(value["schema_version"]) is not int or value["schema_version"] != 1:
        raise ValueError("Invalid pairing configuration")
    if not isinstance(value["extension_id"], str) or not re.fullmatch(r"[a-p]{32}", value["extension_id"]):
        raise ValueError("Invalid pairing configuration")
    if not isinstance(value["token"], str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", value["token"]):
        raise ValueError("Invalid pairing configuration")
    if value["helper_origin"] != HELPER_ORIGIN or value["fixture_origin"] != FIXTURE_ORIGIN:
        raise ValueError("Invalid pairing configuration")
    return Pairing(value["extension_id"], value["token"])

def load_pairing(path=DEFAULT_PAIRING):
    path = Path(path)
    if not path.exists():
        return None
    try:
        return parse_pairing(json.loads(path.read_text(encoding="utf-8")))
    except (ValueError, OSError, TypeError):
        raise RuntimeError("Pairing configuration is invalid; pair again") from None
