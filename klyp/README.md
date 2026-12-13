# KLYP: create without limits

KLYP is a multi-track video editor built for phones, and it works on tablets and desktops too. It runs in the browser as an installable app (a PWA). Everything happens on the device: your clips are never uploaded anywhere, and finished videos are encoded on the device as MP4.

---

## Quick start (about 5 minutes)

You need **Node.js 20 or newer** (download it from nodejs.org).

```bash
cd klyp
npm install        # one time: downloads the libraries
npm run dev        # starts KLYP on http://localhost:5173
```

The terminal also prints a **Network** address, such as `http://192.168.1.20:5173`. Open it on your phone, connected to the same Wi-Fi, to try KLYP there.

> Phones only allow video encoding on secure pages (`https://` or `localhost`). Over the plain network address the editor runs, but **export may be blocked**. To test export on a phone, deploy the app (see below). That gives you a free `https://` link in a couple of minutes.

Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the finished app into `dist/` |
| `npm run preview` | Serves that build locally, so you can check it before deploying |
| `npm test` | Runs the unit tests (timeline editing, keyframes, subtitles) |
| `npm run typecheck` | Checks the TypeScript code for mistakes |

---

## Google sign-in (optional)

KLYP works without an account ("Continue without an account"). Signing in with Google labels your projects with your account and keeps them separate from other people who use the same device. When you sign in, projects you made as a guest move into your account.

1. Go to <https://console.firebase.google.com> → **Add project** (Google Analytics is not needed).
2. **Build → Authentication → Get started → Sign-in method → Google → Enable**, then Save.
3. **Project settings (gear icon) → Your apps → Web (`</>`)** → register an app. Firebase shows a `firebaseConfig` with your keys.
4. Copy `.env.example` to `.env` and fill in the values:
   ```
   VITE_FIREBASE_API_KEY=AIza...
   VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=your-project
   VITE_FIREBASE_APP_ID=1:123:web:abc
   ```
5. **Authentication → Settings → Authorized domains**: add every domain the app runs on, such as `localhost` (already there) and your deployed domain.
6. Restart `npm run dev`.

`.env` is git-ignored. These Firebase web keys aren't secret passwords, but keep the file out of git anyway.

---

## Deploying (getting a real https link)

Run `npm run build` and upload the `dist/` folder to any static host, such as Netlify, Vercel, Firebase Hosting, Cloudflare Pages or GitHub Pages. No server code is needed.

- **Firebase Hosting:** `npm i -g firebase-tools`, `firebase login`, `firebase init hosting` (public directory `dist`, single-page app **yes**), then `firebase deploy`.
- **Netlify / Vercel:** connect the repo, set the base directory to `klyp`, the build command to `npm run build` and the output directory to `dist`. Add the four `VITE_FIREBASE_*` values as environment variables.

Remember to add the deployed domain to Firebase **Authorized domains**.

### Installing it like an app
- **Android (Chrome):** open the site → menu → **Install app**, or use the Install button in KLYP's Settings.
- **iPhone (Safari):** Share → **Add to Home Screen**.

### Native Android / iOS apps (optional)
The project includes a [Capacitor](https://capacitorjs.com) config that wraps the same web app in a native shell:
```bash
npm run build
npx cap add android     # or: npx cap add ios   (needs a Mac with Xcode)
npm run cap:sync
npx cap open android    # opens Android Studio → Run
```
Google sign-in inside a native shell needs extra setup (the `@capacitor-firebase/authentication` plugin). The web/PWA version works without it.

---

## What's in it

**Projects:** dashboard with search, recent projects with thumbnails, rename, duplicate and delete. Formats are 16:9, 9:16, 1:1, 4:5, 21:9 or a custom resolution, at 24/30/60 fps. Projects autosave continuously, and if the app is closed mid-edit KLYP recovers the session.

**Timeline:** a magnetic main track (no gaps, clips ripple), plus overlay, text and audio tracks. You can:
- Drag clips (long-press), trim with handles, split, duplicate, copy and paste, and delete.
- Undo and redo up to 120 steps.
- Pinch to zoom, use snapping with haptics, and see filmstrip thumbnails and audio waveforms.
- Mute, hide or lock tracks.

**Preview:** real-time WebGL compositor, play/pause, frame stepping, fullscreen and a preview-quality setting. You can drag, pinch-scale and rotate clips directly on the preview.

**Clip tools:**
- **Motion:** speed (0.25×–4×), transform, opacity, and keyframes for position, scale, rotation, opacity and volume with easing.
- **Look:** 14 filters with intensity, and colour adjustments (exposure, brightness, contrast, highlights, shadows, saturation, temperature, tint, vignette, grain and sharpen).
- **Effects:** blur, zoom, pulse, shake, RGB split, glitch, flash, mirror and pixelate.
- **Green screen:** chroma key with pick-from-preview.
- **Transitions:** dissolve, dips, pushes, wipes, zoom and blur.
- **Sound:** fades, plus extract audio.

**Text and captions:** 12 presets, 15 Google fonts plus your own font files, stroke, shadow, background, spacing and in/out animations (fade, pop, slide, typewriter, wipe…). Captions can be typed in or imported from **SRT/VTT**, and exported back to SRT.

**Audio:** import music or record a voiceover while the video plays. Volume goes up to 200%, with fades and multiple audio tracks.

**Export:** MP4 at 720p, 1080p, 1440p or 4K and 24/30/60 fps, with a quality setting. It shows a progress ring with an ETA and can be cancelled. When it finishes you can save the file or share it, with a preview of the result. Export uses the exact same rendering code as the preview, so the file matches what you saw.

### How it works (short version)
- **React + TypeScript + Vite + Tailwind + Zustand** for the app.
- **Mediabunny (WebCodecs)** decodes and encodes video using the phone's **hardware** codecs. It is much faster than FFmpeg compiled to WebAssembly, which is too slow and memory-hungry on phones. KLYP picks H.264 when the device supports it (falling back to HEVC, VP9 or AV1), and AAC audio, using a WebAssembly AAC encoder where the browser has none.
- A **WebGL compositor** draws every frame for both preview and export.
- Audio is mixed in short chunks with `OfflineAudioContext`, so long projects don't run out of memory.
- Thumbnails and waveforms are generated in a **background worker**, so the UI never freezes.
- Projects and media are stored in **IndexedDB** on the device.

### Honest limits
- **No automatic speech-to-text.** Captions are typed in or imported from an SRT/VTT file.
- Changing speed also changes the **pitch** of the audio, like a tape (in preview and in export).
- Projects live on the device that made them. There is no cloud sync yet, so clearing the browser's site data deletes them. Use **Save to device** for finished videos.
- Export needs a browser with WebCodecs: Chrome/Edge/Samsung Internet on Android, Safari 16.4+ on iPhone, or desktop Chrome, Edge or Safari. 4K export depends on the phone's encoder, and KLYP greys out resolutions the device can't encode.
- Very old phones may preview large 4K clips slowly. Lower **Preview quality** in Settings if that happens.

---

## Project layout

```
klyp/
  src/
    engine/      compositor (WebGL), preview engine, exporter, scene evaluator, text renderer
    store/       app state: editor timeline + undo, auth, library, UI
    screens/     sign-in, home (dashboard), editor (preview, timeline, toolbar, sheets, export)
    lib/         storage (IndexedDB), media import, Firebase, fonts, PWA helpers
    workers/     background thumbnail / waveform analysis
  public/        icons, manifest, service worker (offline support)
```
