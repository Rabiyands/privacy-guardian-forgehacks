"""Run from the project root with .venv/Scripts/python.exe -m helper."""

import uvicorn
from helper.http_protocol import ClosingAwareH11Protocol


if __name__ == "__main__":
    uvicorn.run(
        "helper.main:app",
        host="127.0.0.1",
        port=8000,
        workers=1,
        access_log=False,
        proxy_headers=False,
        http=ClosingAwareH11Protocol,
    )
