# Jarvis

A voice assistant that runs on your own computer, using a free local AI model through
[Ollama](https://ollama.com/download). Say "Jarvis" and what you need; it answers out loud and can open apps
and websites, control music and volume, set timers, find, read and write files, run commands, see your screen,
use your mouse and keyboard, and remember things about you. There is no API key and nothing to pay per use.

## Start it

You need a Mac, Windows or Linux computer, Python 3.10 or newer, and Chrome or Edge.

1. Install Ollama from https://ollama.com/download and start it.
2. Get the model, a download of about 1 GB: `ollama pull qwen3.5:0.8b`
3. Run `./start.sh` on Mac or Linux, or double-click `start.bat` on Windows. The first run installs what it needs.
4. In the page that opens, click the circle and allow the microphone. If another browser opened, copy the address
   from the terminal into Chrome or Edge.

On a Mac, also allow your terminal under System Settings > Privacy & Security > Accessibility and Screen
Recording, or it can't use the mouse or see the screen. On Linux, screen control needs an X11 session, not Wayland.

Things to try: "Jarvis, open Spotify." "Jarvis, turn it down a bit." "Jarvis, set a timer for ten minutes."
"Jarvis, remember that I take my coffee black."

## What to expect

The default model, `qwen3.5:0.8b`, is about as small as they come. It runs on nearly anything, but it will often
misunderstand, pick the wrong tool or make things up. Opening apps, music and timers are its best chance; don't
count on it to click around the screen. It can't search the web itself, but it can open a search page for you.

If your computer has about 8 GB of graphics memory, or is a Mac with 16 GB, a bigger model is much better:

```
ollama pull qwen3-vl:8b
JARVIS_MODEL=qwen3-vl:8b ./start.sh
```

On Windows, run `set JARVIS_MODEL=qwen3-vl:8b` and then `start.bat` in the same Command Prompt. Any Ollama model
that supports tools works; it needs vision too to see the screen.

## Using PocketPal on a phone

There are two ways, and they do different things.

**Jarvis inside PocketPal.** Free, needs no computer, but it can only talk. See [pocketpal-pal.md](pocketpal-pal.md).

**PocketPal as the brain for Jarvis on the computer.** The model runs on the phone in place of Ollama; Jarvis
still runs on the computer, and that is what it controls.

1. In PocketPal, load a model and give it a context size of at least 4096 in its settings.
2. Turn on the local API server, which is part of the paid PocketPal Plus in the App Store and Google Play. Allow
   other devices on the network, and set a long random API key.
3. On the computer, on the same Wi-Fi, use the address the app shows (yours will differ):

   ```
   JARVIS_POCKETPAL=192.168.1.20:8080 JARVIS_POCKETPAL_KEY=your-key ./start.sh
   ```

   On Windows, in Command Prompt: `set JARVIS_POCKETPAL=192.168.1.20:8080`, `set JARVIS_POCKETPAL_KEY=your-key`,
   then `start.bat`.
4. Keep PocketPal open on the phone's screen. An iPhone pauses the server a few seconds after you leave the app.

In this mode Jarvis can't see the screen or click, because PocketPal's server doesn't take pictures. Everything
else works, though a phone-sized model will get it wrong more often. What you say travels over your Wi-Fi
unencrypted, so use it at home and not on public Wi-Fi.

## What it asks first

Reading a file, writing a file, every command, seeing your screen, and using your mouse and keyboard each need
your OK, by click or by saying "confirm". The two screen permissions last for one request. Read a command before
you confirm it.

To stop it: the Stop button, Esc in its page, or push the mouse into a corner of the screen while it is
controlling it.

## Where your data goes

- Your requests, files and screenshots go only to Ollama on this computer, or to your phone if you use PocketPal.
- The browser turns speech into text, and Chrome sends the audio to Google to do it. While the circle is lit,
  the microphone is on. Typing avoids this.
- Saved facts are a plain text file, `~/.jarvis/memory.md`. Edit or delete it whenever you like.

## Settings

Environment variables: `JARVIS_MODEL`, `JARVIS_PORT` (`8765`), `JARVIS_HOME` (`~/.jarvis`),
`JARVIS_POCKETPAL`, `JARVIS_POCKETPAL_KEY`, and Ollama's own
`OLLAMA_HOST` if it runs somewhere else.

## Tests

```
pip install -r requirements.txt pytest
python -m pytest tests
```

They use a stand-in for the model, so Ollama isn't needed.
