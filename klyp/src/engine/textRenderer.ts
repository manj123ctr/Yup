// Renders a text clip's style into a canvas. Used by the WebGL compositor for
// both preview and export so text looks identical in the final file.
import type { TextStyle } from '../types/project';
import { ensureFont, isFontReady } from '../lib/fonts';

export interface RenderedText {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  width: number;
  height: number;
  key: string;
}

const cache = new Map<string, RenderedText>();
const MAX_CACHE = 48;

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

let measureCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
function mctx() {
  if (!measureCtx) measureCtx = makeCanvas(8, 8).getContext('2d') as CanvasRenderingContext2D;
  return measureCtx!;
}

function hexA(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16) || 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function textLines(s: TextStyle) {
  const content = s.uppercase ? s.content.toUpperCase() : s.content;
  return content.split('\n');
}

/**
 * @param shortSide  short side of the target canvas in pixels.
 * @param reveal     1 = full; 0..1 typewriter fraction; negative = wipe fraction.
 */
export function renderText(s: TextStyle, shortSide: number, reveal = 1): RenderedText {
  const ready = isFontReady(s.font, s.weight, s.italic);
  if (!ready) void ensureFont(s.font, s.weight, s.italic);
  const q = reveal === 1 ? 1 : Math.round(reveal * 200) / 200;
  const key = JSON.stringify([s, Math.round(shortSide), q, ready]);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }

  const fontPx = Math.max(4, s.size * shortSide);
  const font = `${s.italic ? 'italic ' : ''}${s.weight} ${fontPx}px "${s.font}", Inter, system-ui, sans-serif`;
  const lines = textLines(s);
  const m = mctx();
  m.font = font;
  const spacing = s.letterSpacing * fontPx;
  const supportsLS = 'letterSpacing' in m;
  if (supportsLS) (m as CanvasRenderingContext2D).letterSpacing = `${spacing}px`;
  const widths = lines.map((l) => m.measureText(l || ' ').width + (supportsLS ? 0 : 0));
  const maxW = Math.max(1, ...widths);
  const lh = fontPx * s.lineHeight;
  const hasBg = !!s.background && s.backgroundOpacity > 0;
  const pad = hasBg ? fontPx * 0.38 : fontPx * 0.12;
  const stroke = s.strokeWidth > 0 ? s.strokeWidth * fontPx : 0;
  const shadowPad = s.shadow > 0 ? fontPx * 0.4 : 0;
  const margin = Math.ceil(stroke + shadowPad + 2);
  const boxW = maxW + pad * 2;
  const boxH = lh * lines.length + pad * 2 - (lh - fontPx) * 0.5;
  const W = Math.ceil(boxW + margin * 2);
  const H = Math.ceil(boxH + margin * 2);
  const cv = makeCanvas(W, H);
  const ctx = cv.getContext('2d') as CanvasRenderingContext2D;
  ctx.font = font;
  if (supportsLS) ctx.letterSpacing = `${spacing}px`;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  if (reveal < 0) {
    ctx.beginPath();
    ctx.rect(0, 0, W * -reveal, H);
    ctx.clip();
  }

  if (hasBg) {
    ctx.fillStyle = hexA(s.background, s.backgroundOpacity);
    const r = fontPx * 0.2;
    ctx.beginPath();
    if ('roundRect' in ctx) ctx.roundRect(margin, margin, boxW, boxH, r);
    else (ctx as CanvasRenderingContext2D).rect(margin, margin, boxW, boxH);
    ctx.fill();
  }

  // Typewriter: reveal characters across all lines.
  const total = lines.reduce((n, l) => n + l.length, 0);
  let budget = reveal >= 0 && reveal < 1 ? Math.floor(total * reveal) : Infinity;

  lines.forEach((line, i) => {
    const visible = budget === Infinity ? line : line.slice(0, Math.max(0, budget));
    if (budget !== Infinity) budget -= line.length;
    if (!visible) return;
    const y = margin + pad + lh * i + fontPx * 0.5 + (lh - fontPx) * 0.25;
    let x: number;
    const lw = widths[i];
    if (s.align === 'left') x = margin + pad;
    else if (s.align === 'right') x = margin + pad + maxW - lw;
    else x = margin + pad + (maxW - lw) / 2;
    ctx.textAlign = 'left';
    if (stroke > 0) {
      ctx.save();
      if (s.shadow > 0) {
        ctx.shadowColor = `rgba(0,0,0,${0.55 * s.shadow})`;
        ctx.shadowBlur = fontPx * 0.25 * s.shadow;
        ctx.shadowOffsetY = fontPx * 0.04;
      }
      ctx.strokeStyle = s.strokeColor;
      ctx.lineWidth = stroke * 2;
      ctx.strokeText(visible, x, y);
      ctx.restore();
    } else if (s.shadow > 0) {
      ctx.shadowColor = `rgba(0,0,0,${0.6 * s.shadow})`;
      ctx.shadowBlur = fontPx * 0.25 * s.shadow;
      ctx.shadowOffsetY = fontPx * 0.04;
    }
    ctx.fillStyle = s.color;
    ctx.fillText(visible, x, y);
    ctx.shadowColor = 'transparent';
  });

  const out: RenderedText = { canvas: cv, width: W, height: H, key };
  cache.set(key, out);
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
  return out;
}

/** Size of the rendered text box without rendering (for hit testing). */
export function measureText(s: TextStyle, shortSide: number) {
  const r = renderText(s, shortSide, 1);
  return { width: r.width, height: r.height };
}
