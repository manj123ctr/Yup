import { FONTS } from '../engine/catalog';

let linkInjected = false;
const listeners = new Set<() => void>();
const loaded = new Set<string>();
export const customFonts: string[] = [];

/** Inject the Google Fonts stylesheet for every bundled text font (once). */
export function injectFontCatalog() {
  if (linkInjected || typeof document === 'undefined') return;
  linkInjected = true;
  const fam = FONTS.filter((f) => f.family !== 'Inter' && f.family !== 'JetBrains Mono')
    .map((f) => {
      const name = f.family.replace(/ /g, '+');
      const w = f.weights.length > 1 || f.weights[0] !== 400 ? `:ital,wght@${[0, 1].flatMap((i) => f.weights.map((x) => `${i},${x}`)).join(';')}` : '';
      return `family=${name}${w}`;
    })
    .join('&');
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?${fam}&family=Inter:ital,wght@0,400;0,600;0,700;0,800;1,400;1,700&family=JetBrains+Mono:wght@400;700&display=swap`;
  document.head.appendChild(link);
}

export const fontKey = (family: string, weight: number, italic: boolean) => `${italic ? 'italic ' : ''}${weight} 32px "${family}"`;

/** Ensure a font face is ready for canvas drawing. Resolves even if it fails. */
export async function ensureFont(family: string, weight: number, italic = false): Promise<void> {
  const k = fontKey(family, weight, italic);
  if (loaded.has(k)) return;
  injectFontCatalog();
  try {
    await document.fonts.load(k);
  } catch {
    /* fall back to system font */
  }
  loaded.add(k);
  listeners.forEach((l) => l());
}

export function isFontReady(family: string, weight: number, italic: boolean) {
  const k = fontKey(family, weight, italic);
  if (loaded.has(k)) return true;
  try {
    if (document.fonts.check(k)) {
      loaded.add(k);
      return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

export function onFontsChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Register a user-imported font file. Returns the family name. */
export async function registerCustomFont(name: string, data: ArrayBuffer): Promise<string> {
  const family = name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[^\w\s-]/g, '').trim() || 'Custom';
  const face = new FontFace(family, data);
  await face.load();
  document.fonts.add(face);
  if (!customFonts.includes(family)) customFonts.push(family);
  listeners.forEach((l) => l());
  return family;
}
