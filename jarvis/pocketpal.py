"""Uses the model in the PocketPal phone app, through its local API server, in place of Ollama.

PocketPal refuses tool calls, so the tools are described in the prompt and every reply is a small JSON
object naming one tool. "reply" is the tool for talking to the user.
"""

import json
from types import SimpleNamespace

import httpx

MAX_TOKENS = 1024

INSTRUCTIONS = """

Answer with one JSON object and nothing else: {"tool": "<name>", "args": {...}}
To talk to the user: {"tool": "reply", "args": {"text": "<what to say>"}}
To act, name one tool. You will be told its result, and then you act again or reply.
Example: "open Spotify" is {"tool": "open_app", "args": {"name": "Spotify"}}

Tools:
"""


class PocketPalError(Exception):
    """A problem to tell the user about, in words."""


class PocketPal:
    """Stands in for ollama.Client: chat() yields parts of the same shape."""

    def __init__(self, address, key=""):
        address = address.strip().rstrip("/").removesuffix("/v1")
        if "://" not in address:
            address = "http://" + address
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        # The first words can take a while on a phone, so allow long gaps.
        self.http = httpx.Client(base_url=address, headers=headers, timeout=httpx.Timeout(180, connect=8),
                                 trust_env=False)  # the phone is on this network; never go through a proxy

    def chat(self, messages, tools, **_):
        functions = [tool.function for tool in tools]
        names = [function.name for function in functions]
        body = {
            "messages": convert(messages, functions),
            "stream": True,
            "max_tokens": MAX_TOKENS,
            "chat_template_kwargs": {"enable_thinking": False},
            "response_format": {"type": "json_schema", "json_schema": {"schema": {
                "type": "object",
                "properties": {"tool": {"enum": ["reply", *names]}, "args": {"type": "object"}},
                "required": ["tool", "args"],
            }}},
        }
        text = ""
        with self.http.stream("POST", "/v1/chat/completions", json=body) as response:
            if response.status_code != 200:
                response.read()
                raise PocketPalError(explain(response))
            for line in response.iter_lines():
                if not line.startswith("data:") or line[5:].strip() == "[DONE]":
                    continue
                event = json.loads(line[5:])
                if "error" in event:
                    raise PocketPalError("PocketPal stopped partway. Keep it open on the phone's screen.")
                for choice in event.get("choices", []):
                    text += (choice.get("delta") or {}).get("content") or ""
                yield part()  # lets the caller notice Stop while the phone is still writing
        yield parse(text)


def part(content="", calls=()):
    calls = [SimpleNamespace(function=SimpleNamespace(name=n, arguments=a)) for n, a in calls]
    return SimpleNamespace(message=SimpleNamespace(content=content, tool_calls=calls))


def parse(text):
    """Turn the model's JSON into a reply or a tool call. Anything that isn't JSON is a plain reply."""
    start = text.find("{")
    if start < 0:
        return part(text.strip())
    try:
        data, _ = json.JSONDecoder().raw_decode(text[start:])
    except ValueError:
        raise PocketPalError("The phone's answer got garbled. Try again, or say it more simply.") from None
    name, args = data.get("tool"), data.get("args")
    args = args if isinstance(args, dict) else {}
    if name == "reply":
        return part(str(args.get("text") or ""))
    return part(calls=[(str(name), args)])


def convert(messages, functions):
    """PocketPal takes only text from system, user and assistant, and models expect the last two in turn."""
    result = []
    for message in messages:
        role, content = message["role"], message.get("content") or ""
        if role == "system":
            content += INSTRUCTIONS + "\n".join(map(describe_tool, functions))
        elif role == "tool":
            role, content = "user", f"Result of {message['tool_name']}: {content}"
        elif role == "assistant":
            calls = [call["function"] for call in message.get("tool_calls", [])]
            said = {"name": "reply", "arguments": {"text": content}}
            call = calls[0] if calls else said
            content = json.dumps({"tool": call["name"], "args": call["arguments"]}, ensure_ascii=False)
        if result and result[-1]["role"] == role:
            result[-1]["content"] += "\n" + content
        else:
            result.append({"role": role, "content": content})
    return result


def describe_tool(function):
    required = function.parameters.required or []
    args = "; ".join(f"{name} ({'' if name in required else 'optional, '}{value.type}): {value.description}"
                     for name, value in (function.parameters.properties or {}).items())
    return f"- {function.name}: {' '.join(function.description.split())} Args: {args or 'none'}"


def explain(response):
    if response.status_code == 401:
        return "PocketPal wants its API key. Set JARVIS_POCKETPAL_KEY to the key shown in the app."
    try:
        error = response.json()["error"]
        code, message = error.get("code"), error.get("message")
    except (ValueError, KeyError, TypeError, AttributeError):
        code, message = None, None
    if code == "no_model":
        return "PocketPal has no model loaded. Load one in the app."
    if code == "server_busy":
        return "PocketPal is busy with something else. Try again in a moment."
    return f"PocketPal returned an error: {message or response.status_code}"
