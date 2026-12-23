// Runs the real page script in a mobile browser against a stand-in for instagram.com.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pageScript } from '../src/pageScript.js';
import { decideLoad } from '../src/navigation.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const HTML = `<!doctype html><html><head></head><body><nav>
<a id="reelsTab" href="/reels/">Reels</a><a id="explore" href="/explore/">Explore</a></nav>
<main><div id="stories"><a id="story" href="/stories/friend/1/">story</a></div>
<article id="post" style="height:3000px">feed</article></main>
<a id="full" href="/reel/AAA/">full load</a>
<a id="blank" href="/friend/reel/CCC/">profile reel</a>
<script>window.spa = (p) => history.pushState({}, '', p);</script></body></html>`;

const browser = await chromium.launch();
after(() => browser.close());

// Each browser test gets its own private session, so they can all run at once.
const cases = [];
const check = (name, fn) => cases.push([name, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
  await ctx.addInitScript(pageScript);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fn({
    page,
    open: (p) => page.goto('https://www.instagram.com' + p).catch(() => {}),
    endsAt: (p) => page.waitForURL('https://www.instagram.com' + p, { timeout: 5000 }),
    settle: () => page.waitForTimeout(700),
    path: () => new URL(page.url()).pathname,
    spa: (p) => page.evaluate((x) => window.spa(x), p),
  });
  assert.deepEqual(errors, []);
  await ctx.close();
}]);

check('reels feed and explore bounce to the inbox', async ({ page, open, endsAt, settle, path, spa }) => {
  for (const p of ['/reels/', '/reels/XYZ/', '/reel/XYZ/', '/explore/', '/reels/audio/123/', '/friend/reels/']) {
    await open(p);
    await endsAt('/direct/inbox/');
  }
});

check('in-page navigation to reels is blocked outside chats', async ({ page, open, endsAt, settle, path, spa }) => {
  for (const from of ['/', '/direct/inbox/', '/friend/', '/notifications/', '/stories/friend/1/']) {
    await open(from);
    await spa('/reels/XYZ/');
    await settle();
    assert.equal(path(), from);
  }
});

check('a reel from a chat opens on its own (in-page navigation), and back returns to the chat', async ({ page, open, endsAt, settle, path, spa }) => {
  await open('/direct/t/42/');
  await spa('/reels/AAA/');
  await endsAt('/p/AAA/');
  await page.goBack();
  await endsAt('/direct/t/42/');
});

check('a reel from a chat opens on its own (full page load)', async ({ page, open, endsAt, settle, path, spa }) => {
  await open('/direct/t/42/');
  await page.click('#full');
  await endsAt('/p/AAA/');
});

check('no moving on from a friend\'s reel to another one', async ({ page, open, endsAt, settle, path, spa }) => {
  await open('/direct/t/42/');
  await spa('/reel/AAA/');
  await endsAt('/p/AAA/');
  await spa('/reels/BBB/');
  await settle();
  assert.equal(path(), '/p/AAA/');
});

check('if Instagram redirects to its reel player: no loop, no swiping, no next reel', async ({ page, open, endsAt, settle, path, spa }) => {
  await open('/direct/t/42/');
  await spa('/reel/AAA/');
  await endsAt('/p/AAA/');
  await spa('/reels/AAA/');
  await settle();
  assert.equal(path(), '/reels/AAA/');
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 800);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => scrollY), 0);
  await spa('/reels/BBB/');
  await settle();
  assert.equal(path(), '/reels/AAA/');
});

check('the reels tab from inside a chat stays blocked, even if it picks a reel itself', async ({ page, open, endsAt, settle, path, spa }) => {
  await open('/direct/t/42/');
  await page.evaluate(() => { window.spa('/reels/'); window.spa('/reels/ZZZ/'); });
  await settle();
  assert.equal(path(), '/direct/t/42/');
});

check('tapping a reel on a profile does nothing', async ({ page, open, endsAt, settle, path, spa }) => {
  await open('/friend/');
  await page.click('#blank');
  await settle();
  assert.equal(path(), '/friend/');
});

check('messages, notifications, stories, create, posts, login and profiles all open', async ({ page, open, endsAt, settle, path, spa }) => {
  for (const p of ['/direct/inbox/', '/direct/t/42/', '/notifications/', '/stories/friend/1/',
    '/create/story/', '/create/select/', '/p/ABC/', '/accounts/login/', '/friend/', '/reelsfan/']) {
    await open(p);
    await settle();
    assert.equal(path(), p);
  }
});

check('home shows stories but no feed or reels links', async ({ page, open, endsAt, settle, path, spa }) => {
  await open('/');
  assert.equal(await page.isVisible('#story'), true);
  assert.equal(await page.isVisible('#reelsTab'), false);
  assert.equal(await page.isVisible('#explore'), false);
  assert.equal(await page.$eval('#post', (e) => getComputedStyle(e).opacity), '0');
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 800);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => scrollY), 0);
});

describe('in the browser', { concurrency: 4 }, () => {
  for (const [name, fn] of cases) test(name, fn);
});

test('links leaving Instagram', () => {
  assert.equal(decideLoad('https://www.instagram.com/direct/inbox/'), 'allow');
  assert.equal(decideLoad('https://m.facebook.com/login'), 'allow');
  assert.equal(decideLoad('instagram://reels'), 'deny');
  assert.equal(decideLoad('intent://instagram.com/#Intent;end'), 'deny');
  assert.equal(decideLoad('https://l.instagram.com/?u=x'), 'external');
  assert.equal(decideLoad('https://instagram.com.evil.example/'), 'external');
  assert.equal(decideLoad('https://ads.example/', false), 'allow');
});

test('the published browser script matches the current rules', () => {
  const file = readFileSync(new URL('../web/unreel.user.js', import.meta.url), 'utf8');
  assert.ok(file.endsWith(pageScript), 'run: npm run build:web');
});
