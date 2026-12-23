"""What Jarvis can do besides the mouse and keyboard. Risky tools ask first, in code."""

import os
import platform
import shutil
import signal
import subprocess
import threading
import time
import webbrowser
from pathlib import Path
from urllib.parse import urlparse

from screen import load_gui
SYSTEM = platform.system()
OUTPUT_LIMIT = 6_000  # characters; local models have short memories
FILE_LIMIT = 20_000


class Denied(Exception):
    """The user said no."""


def clip(text, limit=OUTPUT_LIMIT):
    if len(text) <= limit:
        return text
    half = limit // 2
    return f"{text[:half]}\n[... {len(text) - limit} characters left out ...]\n{text[-half:]}"


# Apps


def _installed_apps():
    """Installed apps as {name: launcher}. Only these can be opened, never an arbitrary program."""
    apps = {}
    if SYSTEM == "Darwin":
        for root in ("/Applications", "/System/Applications", "/System/Applications/Utilities",
                     "/System/Library/CoreServices", Path.home() / "Applications"):
            for path in [*Path(root).glob("*.app"), *Path(root).glob("*/*.app")]:
                apps.setdefault(path.stem, ["open", str(path)])
    elif SYSTEM == "Windows":
        for root in (os.environ.get("ProgramData", ""), os.environ.get("APPDATA", "")):
            menu = Path(root) / "Microsoft/Windows/Start Menu/Programs"
            if root and menu.is_dir():
                for path in menu.rglob("*.lnk"):
                    apps.setdefault(path.stem, str(path))
        for name, program in (("Notepad", "notepad.exe"), ("Calculator", "calc.exe"),
                              ("File Explorer", "explorer.exe"), ("Paint", "mspaint.exe")):
            if shutil.which(program):
                apps.setdefault(name, program)
    else:
        for root in ("/usr/share/applications", "/usr/local/share/applications",
                     "/var/lib/flatpak/exports/share/applications", "/var/lib/snapd/desktop/applications",
                     Path.home() / ".local/share/applications"):
            for path in Path(root).glob("*.desktop"):
                for line in path.read_text(errors="replace").splitlines():
                    if line.startswith("Name="):
                        apps.setdefault(line[5:].strip(), ["gtk-launch", path.name])
                        break
    return apps


def find_app(query, apps):
    """Best match for a spoken app name: exact, then prefix, then contained; shortest wins."""
    query = query.strip().lower()
    if not query:
        return None
    for test in (lambda n: n == query, lambda n: n.startswith(query), lambda n: query in n):
        matches = [name for name in apps if test(name.lower())]
        if matches:
            return min(matches, key=len)
    return None


def _run_shell(command, timeout, stop):
    if SYSTEM == "Windows":
        argv = ["powershell", "-NoProfile", "-NonInteractive", "-Command", command]
        options = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP}
    else:
        argv = [os.environ.get("SHELL", "/bin/sh"), "-c", command]
        options = {"start_new_session": True}
    process = subprocess.Popen(argv, cwd=Path.home(), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, text=True, errors="replace", **options)
    deadline, why = time.monotonic() + timeout, None
    while True:
        try:
            output, _ = process.communicate(timeout=0.2)
            break
        except subprocess.TimeoutExpired:
            if stop.is_set():
                why = "Stopped by the user."
            elif time.monotonic() > deadline:
                why = f"Killed after {timeout} seconds."
            if why:
                _kill(process)
                output, _ = process.communicate()
                break
    return f"{why or f'Exit code {process.returncode}'}\n{clip(output)}"


def _kill(process):
    if SYSTEM == "Windows":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(process.pid)], capture_output=True)
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass


def build_tools(ask, publish, stop, memory_file):
    """ask(title, detail) blocks until the user answers and raises Denied on no."""

    def open_app(name: str) -> str:
        """Open an installed application by name.

        Args:
            name: The app's name as people say it, e.g. Spotify or Chrome.
        """
        apps = _installed_apps()
        match = find_app(name, apps)
        if match is None:
            raise ValueError(f"No installed app matches {name!r}")
        launcher = apps[match]
        if SYSTEM == "Windows":
            os.startfile(launcher)
        else:
            subprocess.Popen(launcher, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, start_new_session=True)
        return f"Launched {match}"

    def open_url(url: str) -> str:
        """Open a web page in the user's browser. For a search, build the site's search URL.

        Args:
            url: A full http or https address.
        """
        parts = urlparse(url)
        if parts.scheme not in ("http", "https") or not parts.netloc:
            raise ValueError("Only full http and https addresses can be opened")
        webbrowser.open(url)
        return f"Opened {url}"

    def media_control(action: str, times: int = 1) -> str:
        """Press a media key: control playback or the system volume.

        Args:
            action: One of play_pause, next, previous, volume_up, volume_down, mute.
            times: How many presses. One volume press is a small step.
        """
        keys = {"play_pause": "playpause", "next": "nexttrack", "previous": "prevtrack",
                "volume_up": "volumeup", "volume_down": "volumedown", "mute": "volumemute"}
        if action not in keys:
            raise ValueError(f"action must be one of {', '.join(keys)}")
        load_gui().press(keys[action], presses=max(1, min(times, 50)))
        return "OK"

    def system_status() -> str:
        """Battery, processor, memory and disk use of this computer."""
        import psutil

        memory, disk = psutil.virtual_memory(), shutil.disk_usage(Path.home())
        lines = [f"System: {platform.platform()}", f"Processor: {psutil.cpu_percent(0.3):.0f}% busy",
                 f"Memory: {memory.percent:.0f}% of {memory.total / 1e9:.0f} GB used",
                 f"Disk: {disk.free / 1e9:.0f} GB free of {disk.total / 1e9:.0f} GB"]
        battery = getattr(psutil, "sensors_battery", lambda: None)()
        if battery:
            lines.append(f"Battery: {battery.percent:.0f}%, {'charging' if battery.power_plugged else 'on battery'}")
        return "\n".join(lines)

    def set_timer(seconds: int, message: str) -> str:
        """Say something out loud after a delay. For timers and short reminders; lost if Jarvis is closed.

        Args:
            seconds: Delay from now, up to 86400.
            message: The sentence to speak when time is up.
        """
        if not 1 <= seconds <= 86_400:
            raise ValueError("seconds must be between 1 and 86400")
        timer = threading.Timer(seconds, publish, args=({"type": "announce", "text": message},))
        timer.daemon = True
        timer.start()
        return f"Set for {seconds} seconds from now"

    def find_files(name: str, folder: str = "~") -> str:
        """Find files and folders by part of their name. Returns paths, not contents.

        Args:
            name: Part of the file name, any case.
            folder: Where to look, including subfolders.
        """
        root = Path(folder).expanduser()
        if not root.is_dir():
            raise ValueError(f"No such folder: {root}")
        found, deadline = [], time.monotonic() + 10
        for where, folders, files in os.walk(root):
            folders[:] = [f for f in folders if not f.startswith(".") and f not in ("node_modules", "Library", "AppData")]
            found += [str(Path(where, f)) for f in folders + files if name.lower() in f.lower()]
            if len(found) >= 50 or time.monotonic() > deadline or stop.is_set():
                return "\n".join(found[:50]) + "\n(search ended early; there may be more)"
        return "\n".join(found) or "Nothing found"

    def read_file(path: str) -> str:
        """Read a text file. The user is asked to approve.

        Args:
            path: The file's path; ~ is the home folder.
        """
        target = Path(path).expanduser().resolve()
        if not target.is_file():
            raise ValueError(f"No such file: {target}")
        ask("Read this file?", str(target))
        with target.open(encoding="utf-8", errors="replace") as file:
            text = file.read(FILE_LIMIT + 1)
        return text if len(text) <= FILE_LIMIT else text[:FILE_LIMIT] + "\n[the file goes on; only its start is shown]"

    def write_file(path: str, content: str) -> str:
        """Create or replace a text file. The user is asked to approve.

        Args:
            path: The file's path; ~ is the home folder.
            content: The complete new content.
        """
        target = Path(path).expanduser().resolve()
        verb = "Replace" if target.exists() else "Create"
        ask(f"{verb} this file?", f"{target}\n\n{content}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        return f"Saved {target}"

    def run_command(command: str, timeout: int = 60) -> str:
        """Run a shell command in the home folder: PowerShell on Windows, the login shell elsewhere.
        The user is asked to approve each command. Use it when no other tool fits.

        Args:
            command: The command line. It gets no keyboard input.
            timeout: Seconds before it is killed, up to 600.
        """
        ask("Run this command?", command)
        return _run_shell(command, max(1, min(timeout, 600)), stop)

    def remember(fact: str) -> str:
        """Save a lasting fact or preference about the user. Never passwords or other secrets.

        Args:
            fact: One short sentence.
        """
        memory_file.parent.mkdir(parents=True, exist_ok=True)
        with memory_file.open("a", encoding="utf-8") as file:
            file.write("- " + " ".join(fact.split()) + "\n")
        return "Saved"

    def forget(words: str) -> str:
        """Delete saved facts that contain these words.

        Args:
            words: Text to look for in the saved facts.
        """
        lines = memory_file.read_text(encoding="utf-8").splitlines() if memory_file.exists() else []
        kept = [line for line in lines if not words.strip() or words.strip().lower() not in line.lower()]
        if len(kept) == len(lines):
            raise ValueError("No saved fact contains that")
        memory_file.write_text("".join(line + "\n" for line in kept), encoding="utf-8")
        return f"Forgot {len(lines) - len(kept)}"

    return [open_app, open_url, media_control, system_status, set_timer, find_files, read_file,
            write_file, run_command, remember, forget]
