import http.client
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace as NS

import ollama
import pytest

import brain as brain_module
import screen
import tools
from brain import Brain
from pocketpal import PocketPal, PocketPalError, parse
from server import make_server


def reply(content="", *calls):
    """One model reply: some text and any (tool name, arguments) calls."""
    return content, calls


class FakeOllama:
    """An HTTP server that plays back scripted replies, used through the real ollama library."""

    def __init__(self, *replies, status=200):
        self.replies, self.requests, self.status = list(replies), [], status
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                fake.requests.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                self.send_response(fake.status)
                self.end_headers()
                if fake.status != 200:
                    return self.wfile.write(b'{"error": "model not found"}')
                content, calls = fake.replies.pop(0)
                messages = [{"role": "assistant", "content": word} for word in content.split("|") if word]
                messages += [{"role": "assistant", "content": "", "tool_calls": [
                    {"function": {"name": n, "arguments": a}}]} for n, a in calls]
                for message in messages:
                    self.wfile.write(json.dumps({"model": "m", "message": message, "done": False}).encode() + b"\n")
                self.wfile.write(b'{"model": "m", "message": {"role": "assistant", "content": ""}, "done": true}\n')

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.client = ollama.Client(host=f"http://127.0.0.1:{server.server_address[1]}")


def run(tmp_path, *replies, answer=None, status=200):
    """Run one turn; answer decides approvals."""
    events, fake = [], FakeOllama(*replies, status=status)

    def publish(event):
        events.append(event)
        if event["type"] == "approval" and answer is not None:
            threading.Thread(target=jarvis.answer, args=(event["id"], answer)).start()

    jarvis = Brain(publish, client=fake.client, home=tmp_path)
    assert jarvis.say("hello")
    finish(jarvis)
    return jarvis, events, fake


def finish(jarvis):
    assert jarvis.busy.acquire(timeout=10)
    jarvis.busy.release()


def results(jarvis):
    return [m["content"] for m in jarvis.messages if m["role"] == "tool"]


def kinds(events):
    return [e["type"] for e in events]


def test_plain_reply(tmp_path):
    jarvis, events, fake = run(tmp_path, reply("Good |evening."))
    assert [e["text"] for e in events if e["type"] == "text"] == ["Good ", "evening."]
    assert [m["role"] for m in jarvis.messages] == ["user", "assistant"]
    assert events[-1] == {"type": "state", "state": "idle"}
    sent = {t["function"]["name"]: t["function"] for t in fake.requests[0]["tools"]}
    assert set(sent) == set(jarvis.tools)
    assert sent["click"]["parameters"]["required"] == ["x", "y"]
    assert all(p["description"] for f in sent.values() for p in f["parameters"].get("properties", {}).values())


def test_command_runs_only_after_yes(tmp_path):
    target = tmp_path / "made"
    step = reply("", ("run_command", {"command": f"touch '{target}'"}))
    jarvis, _, _ = run(tmp_path, step, reply("OK."), answer=False)
    assert not target.exists() and "declined" in results(jarvis)[0]
    jarvis, _, fake = run(tmp_path, step, reply("Done."), answer=True)
    assert target.exists() and results(jarvis)[0].startswith("Exit code 0")
    assert fake.requests[1]["messages"][-1]["role"] == "tool"


def test_unanswered_approval_is_a_no(tmp_path, monkeypatch):
    monkeypatch.setattr(brain_module, "APPROVAL_SECONDS", 0.1)
    target = tmp_path / "f"
    jarvis, _, _ = run(tmp_path, reply("", ("write_file", {"path": str(target), "content": "x"})), reply("OK."))
    assert not target.exists() and "did not answer" in results(jarvis)[0]


def test_file_tools_ask(tmp_path):
    target = tmp_path / "sub" / "note.txt"
    jarvis, events, _ = run(tmp_path, reply("", ("write_file", {"path": str(target), "content": "héllo"})),
                            reply("", ("read_file", {"path": str(target)})), reply("Done."), answer=True)
    assert results(jarvis)[1] == "héllo" and kinds(events).count("approval") == 2


def test_bad_calls_go_back_as_errors(tmp_path):
    jarvis, events, _ = run(tmp_path, reply("", ("run_command", {}), ("no_such_tool", {}),
                                            ("open_url", {"url": "file:///etc/passwd"})), reply("Hm."))
    assert all(r.startswith("Error") for r in results(jarvis)) and len(results(jarvis)) == 3
    assert "approval" not in kinds(events)


def test_screen_permissions(tmp_path, monkeypatch):
    gui = NS(size=lambda: (1920, 1080), clicked=[])
    gui.click = lambda x, y, **options: gui.clicked.append((x, y))
    monkeypatch.setattr(screen, "load_gui", lambda: gui)
    monkeypatch.setattr(screen, "screenshot", lambda: b"\x89PNG picture")
    look, click = ("look_at_screen", {}), ("click", {"x": 500, "y": 1000})
    jarvis, events, fake = run(tmp_path, reply("", look, click, click, look), reply("Done."), answer=True)
    assert [e["title"] for e in events if e["type"] == "approval"] == [
        "Let me see your screen?", "Let me use your mouse and keyboard?"]
    assert gui.clicked == [(960, 1079)] * 2
    assert [bool(m.get("images")) for m in fake.requests[1]["messages"] if m["role"] == "tool"] == [
        False, False, False, True]
    _, _, fake = run(tmp_path, reply("", click), reply("OK."), answer=False)
    assert len(gui.clicked) == 2


def test_stop_kills_a_running_command(tmp_path):
    began, events = threading.Event(), []

    def publish(event):
        events.append(event)
        if event["type"] == "approval":
            jarvis.answer(event["id"], True)
        if event["type"] == "approval_closed":
            began.set()

    fake = FakeOllama(reply("", ("run_command", {"command": "sleep 30"}), ("system_status", {})), reply("Hello again."))
    jarvis = Brain(publish, client=fake.client, home=tmp_path)
    started = time.monotonic()
    jarvis.say("go")
    assert began.wait(5)
    time.sleep(0.3)
    jarvis.interrupt()
    finish(jarvis)
    assert time.monotonic() - started < 5 and len(results(jarvis)) == 2
    assert jarvis.say("still there?")
    finish(jarvis)
    assert {"type": "text", "text": "Hello again."} in events


def test_missing_model_and_missing_ollama(tmp_path):
    _, events, _ = run(tmp_path, status=404)
    assert "ollama pull" in next(e["text"] for e in events if e["type"] == "error")
    events = []
    jarvis = Brain(events.append, client=ollama.Client(host="http://127.0.0.1:1"), home=tmp_path)
    jarvis.say("hi")
    finish(jarvis)
    assert "can't reach Ollama" in next(e["text"] for e in events if e["type"] == "error")


def test_memory(tmp_path):
    run(tmp_path, reply("", ("remember", {"fact": "Takes coffee black"})), reply("Noted."))
    _, _, fake = run(tmp_path, reply("", ("forget", {"words": "COFFEE"})), reply("Gone."))
    assert "Takes coffee black" in fake.requests[0]["messages"][0]["content"]
    assert (tmp_path / "memory.md").read_text() == ""


def test_long_history_is_trimmed_at_a_turn(tmp_path):
    jarvis = Brain(lambda e: None, home=tmp_path)
    for number in range(5):
        jarvis.messages += [{"role": "user", "content": str(number)}, {"role": "tool", "content": "x" * 7000}]
    jarvis._trim()
    assert jarvis.messages[0] == {"role": "user", "content": "2"}


def fake_phone(*replies, key="secret", error=None):
    """Behaves like PocketPal's documented server, down to refusing what it doesn't support."""
    requests, replies = [], list(replies)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            requests.append(body)
            allowed = {"messages", "stream", "max_tokens", "chat_template_kwargs", "response_format"}
            fine = (self.path == "/v1/chat/completions" and set(body) <= allowed and all(
                m["role"] in ("system", "user", "assistant") and isinstance(m["content"], str)
                for m in body["messages"]))
            status = 401 if self.headers["Authorization"] != f"Bearer {key}" else 503 if error else 200 if fine else 400
            self.send_response(status)
            self.end_headers()
            if status != 200:
                return self.wfile.write(json.dumps({"error": {"code": error, "message": "no"}}).encode())
            for piece in replies.pop(0).split("|"):
                chunk = {"choices": [{"index": 0, "delta": {"content": piece}}]}
                self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
            self.wfile.write(b"data: [DONE]\n\n")

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"127.0.0.1:{server.server_address[1]}", requests


def phone_turn(tmp_path, client):
    events = []

    def publish(event):
        events.append(event)
        if event["type"] == "approval":
            jarvis.answer(event["id"], True)

    jarvis = Brain(publish, client=client, home=tmp_path)
    jarvis.say("make a file")
    finish(jarvis)
    return jarvis, events


def test_pocketpal_runs_tools(tmp_path):
    target = tmp_path / "made"
    act = json.dumps({"tool": "run_command", "args": {"command": f"touch '{target}'"}})
    address, requests = fake_phone(act[:9] + "|" + act[9:], '{"tool": "reply", "args": {"text": "Done, sir."}}')
    jarvis, events = phone_turn(tmp_path, PocketPal(address, "secret"))
    assert target.exists() and kinds(events).count("approval") == 1
    assert {"type": "text", "text": "Done, sir."} in events
    sent = requests[1]["messages"]
    assert [m["role"] for m in sent] == ["system", "user", "assistant", "user"]
    assert json.loads(sent[2]["content"])["tool"] == "run_command" and "Exit code 0" in sent[3]["content"]
    assert "volume_down" in sent[0]["content"] and "- click" not in sent[0]["content"]
    assert "look_at_screen" not in jarvis.tools
    assert len(sent[0]["content"]) < 7000


def test_pocketpal_problems_are_explained(tmp_path):
    address, _ = fake_phone(error="no_model")
    for client, words in ((PocketPal(address, "wrong"), "API key"), (PocketPal(address, "secret"), "no model loaded"),
                          (PocketPal("127.0.0.1:1"), "can't reach PocketPal")):
        _, events = phone_turn(tmp_path, client)
        assert words in next(e["text"] for e in events if e["type"] == "error")


def test_pocketpal_parsing():
    assert parse("Just words.").message.content == "Just words."
    fenced = parse('```json\n{"tool": "open_app", "args": {"name": "Notes"}}\n```').message.tool_calls[0].function
    assert (fenced.name, fenced.arguments) == ("open_app", {"name": "Notes"})
    with pytest.raises(PocketPalError):
        parse('{"tool": "run_command", "args": {"command": "rm')


def test_app_matching():
    apps = {"Google Chrome": 1, "Chrome Remote Desktop": 2, "Spotify": 3}
    assert tools.find_app("spotify", apps) == "Spotify"
    assert tools.find_app("google", apps) == "Google Chrome"
    assert tools.find_app("rm -rf", apps) is None and tools.find_app(" ", apps) is None


def test_timer_announces(tmp_path):
    _, events, _ = run(tmp_path, reply("", ("set_timer", {"seconds": 1, "message": "Tea."})), reply("Set."))
    time.sleep(1.3)
    assert {"type": "announce", "text": "Tea."} in events


@pytest.fixture
def server(tmp_path):
    server = make_server(0, client=FakeOllama(reply("Hi.")).client, home=tmp_path)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


def request(server, method, path, body=None, **headers):
    connection = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=5)
    connection.request(method, path, body, headers)
    return connection.getresponse()


def test_server_refuses_strangers(server):
    port, body = server.server_address[1], json.dumps({"text": "hi"})
    good = {"X-Jarvis-Token": server.token}
    assert request(server, "GET", "/").status == 200
    assert request(server, "POST", "/api/say", body).status == 403
    assert request(server, "GET", "/api/events").status == 403
    assert request(server, "GET", "/", Host=f"evil.example:{port}").status == 403
    assert request(server, "POST", "/api/say", body, Host=f"evil.example:{port}", **good).status == 403
    assert request(server, "POST", "/api/say", "[]", **good).status == 400


def test_server_streams_a_turn(server):
    good = {"X-Jarvis-Token": server.token}
    stream = request(server, "GET", "/api/events", **good)
    assert json.loads(stream.readline()) == {"type": "state", "state": "idle"}
    assert request(server, "POST", "/api/say", json.dumps({"text": "hi"}), **good).status == 202
    seen = []
    while {"type": "state", "state": "idle"} not in seen:
        seen.append(json.loads(stream.readline()))
    assert {"type": "text", "text": "Hi."} in seen
