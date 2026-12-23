// Writes web/unreel.user.js from the same blocking rules the phone app uses.
import { writeFileSync } from 'node:fs';
import { pageScript } from '../src/pageScript.js';

writeFileSync(new URL('../web/unreel.user.js', import.meta.url), `// ==UserScript==
// @name         Unreel
// @description  Instagram without the reels feed. Reels sent to you in a chat still open.
// @version      1.0.0
// @match        https://www.instagram.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @noframes
// ==/UserScript==
${pageScript}`);
