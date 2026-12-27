"""Loopback-only synthetic form fixture; no file writes or access/body logging."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from urllib.parse import parse_qs, urlencode
import argparse
import shutil
import ssl
import subprocess

ROOT = Path(__file__).resolve().parents[1] / "fixtures" / "browser"
PAGE_ORIGINS = ('http://127.0.0.1:8765', 'https://127.0.0.1:8765')

def local_certificate(directory):
    """Explicit dev setup only: a self-signed loopback cert, never a trust claim.

    No system certificate store changes. Generated private key stays ignored.
    Git for Windows supplies OpenSSL on this inspected machine.
    """
    directory = Path(directory); directory.mkdir(parents=True, exist_ok=True)
    certificate, key = directory/'fixture-cert.pem', directory/'fixture-key.pem'
    if certificate.exists() and key.exists(): return certificate, key
    if certificate.exists() or key.exists(): raise RuntimeError('Incomplete fixture TLS files; preserve and inspect them before replacing.')
    openssl = shutil.which('openssl') or r'C:\Program Files\Git\usr\bin\openssl.exe'
    if not Path(openssl).is_file(): raise RuntimeError('OpenSSL is required for optional HTTPS fixture setup (Git for Windows includes it).')
    subprocess.run([openssl, 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '7',
        '-keyout', str(key), '-out', str(certificate), '-subj', '/CN=Privacy Guardian local development fixture',
        '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return certificate, key

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, body, content_type="text/html; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/editor_text.js':
            self.reply(200,(ROOT.parents[1]/'shared/editor_text.js').read_bytes(),'text/javascript; charset=utf-8'); return
        if self.path in ("/fixture.html", "/fixture.js", "/fixture.css", "/adapters.html", "/adapters.js", "/writing.html"):
            file = ROOT / self.path[1:]
            kind = {".html": "text/html", ".js": "text/javascript", ".css": "text/css"}[file.suffix]
            self.reply(200, file.read_bytes(), kind + "; charset=utf-8")
        elif self.path == "/receipt":
            self.reply(200, b'<!doctype html><html lang="en"><title>Local receipt</title><p>No submission yet.</p></html>')
        elif self.path.startswith('/receipt?'):
            try:
                receipt=parse_qs(self.path.split('?',1)[1],keep_blank_values=True,strict_parsing=True)
                if set(receipt)!={'intent','source'} or any(len(v)!=1 for v in receipt.values()): raise ValueError()
                intent,source=receipt['intent'][0],receipt['source'][0]
                if intent not in ('send','save','quick','') or source not in ('0','1'): raise ValueError()
                payload=json.dumps({'type':'receipt','intent':intent})
                page='<!doctype html><html lang="en"><title>Local receipt</title><p>Received once by the local receiver.</p><script>parent.postMessage('+payload+', '+json.dumps(PAGE_ORIGINS[int(source)])+');</script></html>'
                self.reply(200,page.encode())
            except ValueError:self.reply(400,b'Invalid receipt','text/plain')
        else:
            self.reply(404, b"Not found", "text/plain")

    def do_POST(self):
        if self.path in ('/chat-receive','/chat-alternate'):
            try:
                size=int(self.headers.get('Content-Length','0'))
                if self.headers.get('Content-Type')!='application/x-www-form-urlencoded' or not 0<=size<=131072: raise ValueError()
                self.connection.settimeout(3)
                values=parse_qs(self.rfile.read(size).decode('utf-8'),keep_blank_values=True)
                if set(values)!={'message','intent'}: raise ValueError()
                values.clear()
                self.reply(200,b'{"ok":true}', 'application/json'); return
            except (ValueError,OSError):
                self.reply(400,b'Invalid request','text/plain'); return
        if self.path != "/receive" or self.headers.get("Content-Type") != "application/x-www-form-urlencoded":
            self.reply(400, b"Unsupported request", "text/plain"); return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 <= size <= 131072:
                raise ValueError()
            self.connection.settimeout(3)
            values = parse_qs(self.rfile.read(size).decode("utf-8"), keep_blank_values=True)
            intent = values.get("intent", [""])[0]
            if intent not in ("send", "save", "quick", ""):
                raise ValueError()
            # A committed POST navigation can retain its body in Chrome's own
            # session restore files even with no-store/autocomplete=off.
            # PRG keeps native POST unchanged, then commits a content-free GET.
            values.clear()
            origin = self.headers.get('Origin')
            if origin not in PAGE_ORIGINS: origin = PAGE_ORIGINS[0]
            self.send_response(303)
            self.send_header('Location','/receipt?'+urlencode({'intent':intent,'source':str(PAGE_ORIGINS.index(origin))}))
            self.send_header('Content-Length','0');self.send_header('Cache-Control','no-store');self.end_headers()
        except (ValueError, OSError):
            self.reply(400, b"Invalid request", "text/plain")

class FixtureServer(ThreadingHTTPServer):
    tls_context = None
    def get_request(self):
        connection, address = super().get_request()
        # Browsers can preconnect without starting TLS. Never let that block
        # the accept loop or server shutdown indefinitely.
        connection.settimeout(3)
        if self.tls_context is not None:
            try: connection = self.tls_context.wrap_socket(connection, server_side=True)
            except BaseException:
                connection.close(); raise
        return connection, address

def make_server(*, tls_directory=None):
    server = FixtureServer(("127.0.0.1", 8765), Handler)
    if tls_directory is not None:
        try:
            certificate, key = local_certificate(tls_directory)
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); context.load_cert_chain(certificate, key)
            server.tls_context = context
        except BaseException:
            server.server_close(); raise
    return server

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--https', action='store_true', help='Optional self-signed HTTPS fixture, same port; stop HTTP first.')
    args = parser.parse_args()
    server = make_server(tls_directory=ROOT.parents[1]/'.local' if args.https else None)
    print(f"Synthetic fixture: {'https' if args.https else 'http'}://127.0.0.1:8765/fixture.html (loopback; no submission storage)")
    print(f"Controlled chat/prompt: {'https' if args.https else 'http'}://127.0.0.1:8765/adapters.html")
    if args.https: print('Self-signed DEVELOPMENT certificate; browser warning expected. No system trust settings changed.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
