// Decides what the app's web view does with a page load.
// 'allow' = open in the app, 'external' = open in the phone's browser, 'deny' = ignore.
// Reels themselves are handled inside the page by pageScript.js.
const LOGIN_HOSTS = ['facebook.com', 'accountscenter.instagram.com'];
const APP_HOSTS = ['instagram.com', 'www.instagram.com', 'm.instagram.com', 'help.instagram.com'];

export function decideLoad(url, isTopFrame = true) {
  if (!isTopFrame || url.startsWith('about:') || url.startsWith('blob:')) return 'allow';
  const match = /^https?:\/\/([^/?#:]+)/i.exec(url);
  // instagram://, intent:// etc. would jump into the real Instagram app, reels and all.
  if (!match) return 'deny';
  const host = match[1].toLowerCase();
  if (APP_HOSTS.includes(host)) return 'allow';
  if (LOGIN_HOSTS.some((h) => host === h || host.endsWith('.' + h))) return 'allow';
  return 'external';
}
