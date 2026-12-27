"""Show a fixed synthetic M2 example; never accepts private user input."""

import json

from .engine import analyse


if __name__ == "__main__":
    example = "\U0001f642 api_key=DemoToken1234"
    print("Fixed synthetic development input: " + json.dumps(example))
    print(json.dumps(analyse(example), indent=2, ensure_ascii=True))
