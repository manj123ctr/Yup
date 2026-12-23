# Unreel

Instagram without the reels feed, for iPhone and Android.

The app opens Instagram's real website inside it and blocks reels on top. You log in on
Instagram's own page; the app never reads or stores your password.

| Works | Blocked |
| --- | --- |
| Messages | Reels tab and swiping between reels |
| A reel tapped in a chat (that one only) | Reels on profiles, in stories and in notifications |
| Notifications, stories, profiles, posts | Explore (it's mostly reels) and the home feed |
| Making stories and posts (Instagram's + button) | Links that jump into the real Instagram app |

## Try it on your phone

1. Install [Node.js](https://nodejs.org) on a computer and **Expo Go** on your phone.
2. In this folder, run `npm install`, then `npx expo start`.
3. Scan the QR code with your phone (same Wi-Fi as the computer).

If Expo Go says the project's SDK version isn't supported, update Expo Go first.

## Web version

`web/` is a static page for Vercel with setup steps, shortcuts and a browser script that applies
the same blocking on instagram.com. The script is required: Instagram doesn't let other
websites show it inside themselves. After changing `src/pageScript.js`, run `npm run build:web`.

## Good to know

- Unofficial. Instagram's official API doesn't offer personal messages or friends' stories,
  and Instagram may restrict apps like this. App stores may reject it too.
- Instagram can change its site at any time. The blocking rules are in `src/pageScript.js`.
- You only get what Instagram's mobile website offers, so some story tools are missing.
- No push notifications; you see them when you open the app.

## Tests

`npm test` runs the blocking rules in a browser against a stand-in for Instagram.
It needs Playwright (`npm i -g playwright`, with `NODE_PATH=$(npm root -g)`).
