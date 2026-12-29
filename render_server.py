"""Render hosting adapter. The original V58 frontend and API handlers are unchanged."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from importlib import import_module
from urllib.parse import urlsplit, unquote
from threading import BoundedSemaphore
import json
import os
import socket

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
scan = import_module("api.scan-email")
weather = import_module("api.weather")
NO_CACHE = {"/", "/sw.js", "/index.html", "/app.js", "/engine.js",
            "/style.css", "/manifest.json", "/workspace.js", "/city-skyline.js"}

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def setup(self):
        super().setup()
        self.connection.settimeout(40)

    def log_message(self, *_):
        # The original API logs only anonymous counters. Do not log query strings or request bodies.
        pass

    def end_headers(self):
        path = urlsplit(self.path).path
        if path in NO_CACHE:
            self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    _json = scan.handler._json
    _send = weather.handler._send

    def do_POST(self):
        if urlsplit(self.path).path != "/api/scan-email":
            self._json({"ok": False, "error": "not found"}, 404)
            return
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if n < 0 or n > 8 * 1024 * 1024:
                raise ValueError
        except ValueError:
            self._json({"ok": False, "error": "invalid body length"}, 400)
            return
        scan.handler.do_POST(self)

    def _get(self, head=False):
        path = urlsplit(self.path).path
        if path == "/healthz":
            body = b'{"ok":true,"version":58}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if not head:
                self.wfile.write(body)
            return
        if path == "/api/weather" and not head:
            weather.handler.do_GET(self)
            return
        # Only files below public are served, never the repository or other files.
        filename = (PUBLIC / unquote(path).lstrip("/")).resolve()
        if path == "/":
            filename = PUBLIC / "index.html"
        if not filename.is_relative_to(PUBLIC) or not filename.is_file():
            self.send_error(404)
            return
        if head:
            super().do_HEAD()
        else:
            super().do_GET()

    def do_GET(self):
        self._get()

    def do_HEAD(self):
        self._get(head=True)

class Server(ThreadingHTTPServer):
    daemon_threads = True
    def __init__(self, *args, **kwargs):
        self.slots = BoundedSemaphore(8)
        super().__init__(*args, **kwargs)
    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            try:
                request.sendall(b"HTTP/1.0 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
            finally:
                self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.slots.release()
            raise
    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.slots.release()

if __name__ == "__main__":
    server = Server((os.environ.get("HOST", "0.0.0.0"), int(os.environ.get("PORT", "10000"))), Handler)
    print("Invoice Assistant V58 ready", flush=True)
    server.serve_forever()
