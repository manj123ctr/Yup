// Runs inside instagram.com. Kept as a string because the phone's JS engine
// (Hermes) can't turn a function back into source code.
//
// The rule: a reel opens only if you tapped it in a DM conversation, and only
// that one reel. Everything else that leads to reels sends you back.
export const pageScript = String.raw`
(function () {
  if (window.__unreel || window.top !== window) return;
  if (!/(^|\.)instagram\.com$/.test(location.hostname)) return;
  window.__unreel = true;

  var INBOX = '/direct/inbox/';
  var store = {
    get: function (k) { try { return sessionStorage.getItem('unreel.' + k); } catch (e) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem('unreel.' + k, v); } catch (e) {} }
  };
  var leaving = false;

  function decide(path) {
    // /reel/ID, /reels/ID, or /username/reel/ID
    var reel = /^\/(?:[^/]+\/)?reels?\/([\w-]+)\/?$/.exec(path);
    if (reel && reel[1] !== 'audio') {
      if (store.get('reel') === reel[1]) return { action: 'allow' };
      var fromChat = /^\/direct\/(t|requests)\//.test(store.get('last') || '');
      return fromChat ? { action: 'single', id: reel[1] } : { action: 'block' };
    }
    if (/^\/(?:[^/]+\/)?reels?(\/|$)/.test(path)) return { action: 'block' };
    if (/^\/explore(\/|$)/.test(path)) return { action: 'block' };
    return { action: 'allow' };
  }

  function leave(url, replace) {
    leaving = true;
    setTimeout(function () { leaving = false; }, 4000);
    if (replace) location.replace(url); else location.assign(url);
  }

  // Returns true if the page may show this path. Otherwise moves somewhere safe.
  function enforce(path, replace) {
    if (leaving) return false;
    var d = decide(path);
    if (d.action === 'allow') return true;
    if (d.action === 'single') {
      // The /p/ page shows one post. The /reels/ player would swipe on to more.
      store.set('reel', d.id);
      leave('/p/' + d.id + '/', replace);
    } else {
      var last = store.get('last');
      leave(last && decide(last).action === 'allow' ? last : INBOX, true);
    }
    return false;
  }

  function kind(path) {
    if (path === '/') return 'home';
    if (/^\/(?:[^/]+\/)?reels?\//.test(path)) return 'reel';
    return 'other';
  }

  // <html> may not exist yet when this first runs; the observer below marks it once it does.
  function mark(value) {
    if (document.documentElement) document.documentElement.setAttribute('data-unreel', value);
  }

  function arrived() {
    if (!enforce(location.pathname, true)) { mark('blocked'); return; }
    store.set('last', location.pathname);
    mark(kind(location.pathname));
  }

  function pathOf(url) {
    try {
      var u = new URL(url, location.href);
      return u.origin === location.origin ? u.pathname : null;
    } catch (e) { return null; }
  }

  ['pushState', 'replaceState'].forEach(function (name) {
    var original = history[name];
    history[name] = function (state, title, url) {
      var path = url == null ? null : pathOf(url);
      if (path && !enforce(path, name === 'replaceState')) return;
      var result = original.apply(this, arguments);
      arrived();
      return result;
    };
  });
  window.addEventListener('popstate', arrived);
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) { leaving = false; arrived(); }
  });

  // Stop taps on blocked links before Instagram starts loading them.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    var path = a && pathOf(a.href);
    if (path && decide(path).action === 'block') {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  // If Instagram insists on its swipeable player for an allowed reel, don't let it swipe.
  function stopSwipe(e) {
    if (document.documentElement.getAttribute('data-unreel') !== 'reel') return;
    if (e.target.closest && e.target.closest('[role="dialog"]')) return;
    if (e.type === 'keydown' && !/^(Arrow(Up|Down)|Page(Up|Down))$/.test(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  ['touchmove', 'wheel', 'keydown'].forEach(function (t) {
    window.addEventListener(t, stopSwipe, { capture: true, passive: false });
  });

  // Feed videos are hidden on the home screen, so keep them silent too.
  document.addEventListener('play', function (e) {
    var onHome = document.documentElement.getAttribute('data-unreel') === 'home';
    if (onHome && e.target.closest && e.target.closest('main article')) e.target.pause();
  }, true);

  var css =
    'a[href="/reels/"], a[href^="/reels/?"], a[href^="/explore/"], a[href$="/reels/"] { display: none !important; }' +
    'html[data-unreel="blocked"] body { visibility: hidden !important; }' +
    // Home keeps the stories row and the + button. The feed is invisible, not removed:
    // removing it would make Instagram endlessly load more posts to fill the gap.
    'html[data-unreel="home"], html[data-unreel="home"] body { overflow: hidden !important; }' +
    'html[data-unreel="home"] main article { opacity: 0 !important; pointer-events: none !important; }';

  function addStyle() {
    if (document.getElementById('unreel-style')) return;
    var parent = document.head || document.documentElement;
    if (!parent) return;
    var s = document.createElement('style');
    s.id = 'unreel-style';
    s.textContent = css;
    parent.appendChild(s);
  }

  try {
    // Not affected by the site's content security policy.
    var sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet);
  } catch (e) {
    addStyle();
    document.addEventListener('DOMContentLoaded', addStyle);
  }

  arrived();
  new MutationObserver(function () {
    var root = document.documentElement;
    if (root && !root.hasAttribute('data-unreel')) arrived();
  }).observe(document, { childList: true });
  // Safety net for any route change the hooks above missed.
  var seen = location.pathname;
  setInterval(function () {
    var changed = location.pathname !== seen;
    seen = location.pathname;
    if (changed || !(document.documentElement && document.documentElement.hasAttribute('data-unreel'))) arrived();
  }, 500);
})();
true;
`;
