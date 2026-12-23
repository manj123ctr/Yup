"""Jarvis: run this file, and talk to it in the browser window that opens."""

import hmac
import json
import os
import queue
import secrets
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from brain import Brain

PORT = int(os.environ.get("JARVIS_PORT", "8765"))
PAGE = Path(__file__).parent / "static" / "index.html"
MAX_BODY = 100_000


class Bus:
    """Sends events to the open page. A new page takes over from the old one, so only one speaks."""

    def __init__(self):
        self.lock = threading.Lock()
        self.current = None

    def subscribe(self):
        mine = queue.Queue()
        with self.lock:
            if self.current is not None:
                self.current.put({"type": "replaced"})
                self.current.put(None)
            self.current = mine
        return mine

    def unsubscribe(self, mine):
        with self.lock:
            if self.current is mine:
                self.current = None

    def publish(self, event):
        with self.lock:
            if self.current is not None:
                self.current.put(event)


class Handler(BaseHTTPRequestHandler):
    # This server can control the computer, so other websites and programs must not reach it:
    # it listens on this machine only, checks the Host header, and needs a secret made at startup.

    def log_message(self, *args):
        pass

    def _host_ok(self):
        port = self.server.server_address[1]
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def _token_ok(self):
        given = self.headers.get("X-Jarvis-Token", "")
        return hmac.compare_digest(given.encode(), self.server.token.encode())

    def _send(self, status, body=b"", kind="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self._host_ok():
            return self._send(403)
        if self.path == "/":
            return self._send(200, PAGE.read_bytes(), "text/html; charset=utf-8")
        if self.path != "/api/events":
            return self._send(404)
        if not self._token_ok():
            return self._send(403)
        self._stream()

    def _stream(self):
        """One JSON object per line, for as long as the page is open."""
        brain, bus = self.server.brain, self.server.bus
        events = bus.subscribe()
        try:
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self._line({"type": "state", "state": "thinking" if brain.busy.locked() else "idle"})
            pending = brain.pending
            if pending:
                self._line(pending["event"])
            while True:
                try:
                    event = events.get(timeout=15)
                except queue.Empty:
                    event = {"type": "ping"}
                if event is None:
                    return
                self._line(event)
        except OSError:
            pass  # the page was closed
        finally:
            bus.unsubscribe(events)

    def _line(self, event):
        self.wfile.write(json.dumps(event).encode() + b"\n")
        self.wfile.flush()

    def do_POST(self):
        if not (self._host_ok() and self._token_ok()):
            return self._send(403)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 <= length <= MAX_BODY:
                return self._send(413)
            body = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return self._send(400)
        brain = self.server.brain
        if self.path == "/api/say":
            text = body.get("text")
            if not isinstance(text, str) or not text.strip():
                return self._send(400)
            return self._send(202 if brain.say(text.strip()) else 409)
        if self.path == "/api/approve":
            approval_id, approved = body.get("id"), body.get("approved")
            if not isinstance(approval_id, str) or not isinstance(approved, bool):
                return self._send(400)
            return self._send(200 if brain.answer(approval_id, approved) else 409)
        if self.path == "/api/stop":
            brain.interrupt()
            return self._send(200)
        if self.path == "/api/reset":
            return self._send(200 if brain.reset() else 409)
        self._send(404)


def make_server(port=PORT, client=None, **brain_options):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    server.token = secrets.token_urlsafe(32)
    server.bus = Bus()
    server.brain = Brain(server.bus.publish, client=client, **brain_options)
    return server


def main():
    try:
        server = make_server()
    except OSError as error:
        sys.exit(f"Can't use port {PORT} ({error}). Is Jarvis already running? JARVIS_PORT picks another.")
    # The part after # stays in the browser and is never sent over the network.
    url = f"http://127.0.0.1:{PORT}/#{server.token}"
    print(f"Jarvis is up. If no window opened, use Chrome or Edge to open:\n\n  {url}\n\nCtrl+C quits.")
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.brain.interrupt()


if __name__ == "__main__":
    main()
