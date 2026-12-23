"""Mouse, keyboard and screenshots. Positions run from 0 to 1000 across and down the screen."""

import io
import platform
import sys
import time

MAX_EDGE = 1280  # long edge of a screenshot; bigger is sharper but much slower on a local model
IS_MAC = platform.system() == "Darwin"
SUPER = "command" if IS_MAC else "win"
KEYS = {"return": "enter", "escape": "esc", "control": "ctrl", "page_up": "pageup", "page_down": "pagedown",
        "super": SUPER, "cmd": SUPER, "command": SUPER, "windows": SUPER, "win": SUPER, "meta": SUPER,
        "alt": "option" if IS_MAC else "alt", "option": "option" if IS_MAC else "alt"}


class Stopped(Exception):
    """The user pressed stop."""


def load_gui():
    """pyautogui, imported late because it needs a display."""
    if platform.system() == "Linux":
        # An optional part of pyautogui that quits the whole program when tkinter is missing.
        sys.modules.setdefault("mouseinfo", None)
    import pyautogui

    pyautogui.FAILSAFE = True  # push the mouse into a screen corner to abort
    pyautogui.PAUSE = 0.05
    return pyautogui


def screenshot():
    """The main screen as PNG bytes."""
    import mss
    from PIL import Image

    with mss.mss() as grabber:
        monitors = grabber.monitors[1:]
        # The main monitor is the one at the origin.
        monitor = next((m for m in monitors if m["left"] == 0 and m["top"] == 0), monitors[0])
        shot = grabber.grab(monitor)
    image = Image.frombytes("RGB", shot.size, shot.rgb)
    image.thumbnail((MAX_EDGE, MAX_EDGE))
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def to_pixels(gui, x, y):
    if not (0 <= x <= 1000 and 0 <= y <= 1000):
        raise ValueError("x and y must be between 0 and 1000")
    width, height = gui.size()
    return min(round(x * width / 1000), width - 1), min(round(y * height / 1000), height - 1)


def build_screen_tools(need, stop):
    """need("view" or "control") asks the user and raises if they say no."""

    def look_at_screen() -> str:
        """Take a screenshot to see what is on the user's screen. Use it before and after clicking or typing."""
        need("view")
        return "Here is the screen."  # brain.py attaches the picture

    def click(x: int, y: int, button: str = "left", double: bool = False) -> str:
        """Click on the screen. Look at the screen first.

        Args:
            x: Across, from 0 at the left edge to 1000 at the right edge.
            y: Down, from 0 at the top edge to 1000 at the bottom edge.
            button: left or right.
            double: true for a double click.
        """
        if button not in ("left", "right"):
            raise ValueError("button must be left or right")
        need("control")
        gui = load_gui()
        gui.click(*to_pixels(gui, x, y), clicks=2 if double else 1, interval=0.08, button=button)
        return "Clicked"

    def type_text(text: str) -> str:
        """Type text where the cursor is, as if on the keyboard.

        Args:
            text: The exact text to type.
        """
        need("control")
        gui = load_gui()
        if text.isascii():
            for start in range(0, len(text), 40):  # in pieces, so stop works mid-sentence
                if stop.is_set():
                    raise Stopped()
                gui.write(text[start:start + 40], interval=0.005)
            return "Typed"
        # pyautogui cannot type accents or emoji, so paste them and put the clipboard back.
        import pyperclip

        before = pyperclip.paste()
        pyperclip.copy(text)
        try:
            gui.hotkey("command" if IS_MAC else "ctrl", "v")
            time.sleep(0.3)
        finally:
            pyperclip.copy(before)
        return "Typed"

    def press_keys(keys: str) -> str:
        """Press a key or a key combination.

        Args:
            keys: Joined with +, for example enter, ctrl+s or alt+tab.
        """
        gui = load_gui()
        names = [KEYS.get(k.strip().lower(), k.strip().lower()) for k in keys.split("+")]
        unknown = [name for name in names if name not in gui.KEYBOARD_KEYS]
        if unknown:
            raise ValueError(f"Unknown key: {unknown[0]!r}")
        need("control")
        gui.hotkey(*names)
        return "Pressed"

    def scroll(direction: str, amount: int = 5) -> str:
        """Scroll the window under the mouse.

        Args:
            direction: up or down.
            amount: Wheel clicks, 1 to 50.
        """
        if direction not in ("up", "down"):
            raise ValueError("direction must be up or down")
        need("control")
        clicks = max(1, min(amount, 50)) * (120 if platform.system() == "Windows" else 1)
        load_gui().scroll(clicks if direction == "up" else -clicks)
        return "Scrolled"

    return [look_at_screen, click, type_text, press_keys, scroll]
