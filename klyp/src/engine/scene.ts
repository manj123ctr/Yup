// Pure timeline evaluation. Given a project and a time, produce the ordered
// list of visual layers (with every animated parameter resolved) and the
// audio gain envelope for each clip. Both the live preview and the exporter
// consume this, which is what guarantees the export matches the preview.

import type { Clip, Easing, Keyframe, KeyframeProp, Project, Track, Transform, Transition } from '../types/project';
import { clamp, lerp } from '../lib/util';

export const TRANSITION_GAP_TOLERANCE = 0.05;

export const clipEnd = (c: Clip) => c.start + c.duration;
export const isVisual = (c: Clip) => c.kind === 'video' || c.kind === 'image' || c.kind === 'text';

export function projectDuration(p: { timeline: { clips: Clip[] } }): number {
  let d = 0;
  for (const c of p.timeline.clips) d = Math.max(d, clipEnd(c));
  return d;
}

/** Source media time for a clip at timeline time t (may extend past the clip for transitions). */
export const sourceTimeAt = (c: Clip, t: number) => c.in + (t - c.start) * c.speed;

// ───────────────────────────── Keyframes ─────────────────────────────

function ease(e: Easing, x: number): number {
  switch (e) {
    case 'easeIn':
      return x * x * x;
    case 'easeOut':
      return 1 - Math.pow(1 - x, 3);
    case 'easeInOut':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'hold':
      return 0;
    default:
      return x;
  }
}

export function interpolate(kfs: Keyframe[], t: number): number {
  if (kfs.length === 1 || t <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t || 1;
      return lerp(a.v, b.v, ease(a.ease, (t - a.t) / span));
    }
  }
  return last.v;
}

export function baseValue(c: Clip, prop: KeyframeProp): number {
  return prop === 'volume' ? c.volume : c.transform[prop];
}

/** Value of an animatable property at clip-local time. */
export function propAt(c: Clip, prop: KeyframeProp, local: number): number {
  const kfs = c.keyframes[prop];
  if (kfs && kfs.length) return interpolate(kfs, local);
  return baseValue(c, prop);
}

export function transformAt(c: Clip, local: number): Transform {
  return {
    x: propAt(c, 'x', local),
    y: propAt(c, 'y', local),
    scale: propAt(c, 'scale', local),
    rotation: propAt(c, 'rotation', local),
    opacity: propAt(c, 'opacity', local),
  };
}

export const KF_EPS = 1 / 120;
export function keyframeAt(c: Clip, prop: KeyframeProp, local: number): Keyframe | undefined {
  return c.keyframes[prop]?.find((k) => Math.abs(k.t - local) < KF_EPS);
}
export function hasAnyKeyframes(c: Clip) {
  return Object.values(c.keyframes).some((k) => k && k.length > 0);
}
export function allKeyframeTimes(c: Clip): number[] {
  const s = new Set<number>();
  for (const k of Object.values(c.keyframes)) k?.forEach((f) => s.add(Math.round(f.t * 1000) / 1000));
  return [...s].sort((a, b) => a - b);
}

// ───────────────────────────── Layers ─────────────────────────────

export interface Layer {
  clip: Clip;
  /** Clip-local time (seconds since clip start on the timeline). */
  local: number;
  /** Media time to show, for video clips. */
  sourceTime: number;
  transform: Transform;
  /** Final opacity including fades / transitions. */
  opacity: number;
  /** Blur radius as a fraction of the canvas short side. */
  blur: number;
  rgbSplit: number;
  glitch: number;
  pixelate: number;
  mirror: boolean;
  /** Mix the layer toward a flat colour (dip transitions, flash). */
  overlay: [number, number, number, number];
  /** Horizontal reveal window in canvas fractions, for wipes. */
  clipRect?: [number, number];
  /** Text reveal 0..1 (typewriter) */
  reveal: number;
  /** Cover-fit and ignore transform (used for the blurred background fill). */
  cover?: boolean;
  /** Seed time for grain/glitch noise. */
  time: number;
}

function smooth(x: number) {
  x = clamp(x, 0, 1);
  return x * x * (3 - 2 * x);
}

function fadeFactor(c: Clip, local: number, allowOut = true) {
  let f = 1;
  if (c.fadeIn > 0) f *= clamp(local / c.fadeIn, 0, 1);
  if (allowOut && c.fadeOut > 0) f *= clamp((c.duration - local) / c.fadeOut, 0, 1);
  return f;
}

function textAnimFactor(c: Clip, local: number) {
  const s = c.text!;
  const d = Math.max(0.05, Math.min(s.animDuration, c.duration / 2));
  const res = { alpha: 1, dy: 0, scale: 1, blur: 0, reveal: 1, wipe: 1 };
  const apply = (anim: string, p: number, entering: boolean) => {
    const e = smooth(p);
    switch (anim) {
      case 'fade':
        res.alpha *= e;
        break;
      case 'slideUp':
        res.alpha *= e;
        res.dy += (entering ? 1 : -1) * (1 - e) * 0.06;
        break;
      case 'slideDown':
        res.alpha *= e;
        res.dy += (entering ? -1 : 1) * (1 - e) * 0.06;
        break;
      case 'pop': {
        // overshoot on entry
        const o = entering ? 1 + Math.sin(e * Math.PI) * 0.18 * (1 - p * 0.3) : 1;
        res.scale *= (0.4 + 0.6 * e) * o;
        res.alpha *= Math.min(1, e * 2);
        break;
      }
      case 'zoom':
        res.scale *= entering ? 1.6 - 0.6 * e : 1 + 0.4 * (1 - e);
        res.alpha *= e;
        break;
      case 'typewriter':
        res.reveal = Math.min(res.reveal, p);
        break;
      case 'blur':
        res.blur += (1 - e) * 0.02;
        res.alpha *= e;
        break;
      case 'wipe':
        res.wipe = Math.min(res.wipe, e);
        break;
    }
  };
  if (s.animIn !== 'none' && local < d) apply(s.animIn, local / d, true);
  if (s.animOut !== 'none' && local > c.duration - d) apply(s.animOut, (c.duration - local) / d, false);
  return res;
}

function hash(n: number) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function baseLayer(c: Clip, t: number, inTransitionTail = false, still = false): Layer {
  const local = t - c.start;
  const tf = transformAt(c, Math.min(local, c.duration));
  const layer: Layer = {
    clip: c,
    local,
    sourceTime: sourceTimeAt(c, t),
    transform: { ...tf },
    opacity: tf.opacity * fadeFactor(c, Math.min(local, c.duration), !inTransitionTail),
    blur: 0,
    rgbSplit: 0,
    glitch: 0,
    pixelate: 0,
    mirror: false,
    overlay: [0, 0, 0, 0],
    reveal: 1,
    time: t,
  };
  const prog = clamp(local / Math.max(c.duration, 0.001), 0, 1);
  for (const fx of c.effects) {
    const a = fx.amount;
    switch (fx.type) {
      case 'blur':
        layer.blur += a * 0.03;
        break;
      case 'zoomIn':
        layer.transform.scale *= 1 + a * 0.4 * smooth(prog);
        break;
      case 'zoomOut':
        layer.transform.scale *= 1 + a * 0.4 * (1 - smooth(prog));
        break;
      case 'pulse': {
        const beat = Math.pow(Math.max(0, Math.cos(local * Math.PI * 2 * 1.25)), 8);
        layer.transform.scale *= 1 + a * 0.12 * beat;
        break;
      }
      case 'shake': {
        const k = local * 14;
        const n1 = Math.sin(k * 1.3) * 0.6 + Math.sin(k * 3.7) * 0.4;
        const n2 = Math.cos(k * 1.1) * 0.6 + Math.sin(k * 2.9 + 1) * 0.4;
        layer.transform.x += n1 * a * 0.02;
        layer.transform.y += n2 * a * 0.02;
        layer.transform.rotation += Math.sin(k * 0.9) * a * 1.5;
        layer.transform.scale *= 1 + a * 0.05;
        break;
      }
      case 'rgbSplit':
        layer.rgbSplit += a * 0.012 * (0.7 + 0.3 * Math.sin(local * 6));
        break;
      case 'glitch': {
        const seg = Math.floor(local * 12);
        const burst = hash(seg + c.start) > 0.55 ? 1 : 0.15;
        layer.glitch += a * burst;
        layer.rgbSplit += a * 0.008 * burst;
        break;
      }
      case 'flash': {
        const ph = (local * 2) % 1;
        const f = Math.pow(1 - ph, 6) * a;
        if (f > layer.overlay[3]) layer.overlay = [1, 1, 1, f];
        break;
      }
      case 'mirror':
        layer.mirror = a > 0.01;
        break;
      case 'pixelate':
        layer.pixelate = Math.max(layer.pixelate, a);
        break;
    }
  }
  if (c.kind === 'text' && c.text && !still) {
    const an = textAnimFactor(c, local);
    layer.opacity *= an.alpha;
    layer.transform.y += an.dy;
    layer.transform.scale *= an.scale;
    layer.blur += an.blur;
    layer.reveal = an.reveal;
    // Negative reveal = left-to-right wipe of the text box (see textRenderer).
    if (an.wipe < 1) layer.reveal = -an.wipe;
  }
  return layer;
}

function applyTransition(tr: Transition, p: number, a: Layer | null, b: Layer): Layer[] {
  const e = smooth(p);
  const out: Layer[] = [];
  switch (tr.type) {
    case 'crossfade':
      if (a) out.push(a);
      b.opacity *= e;
      out.push(b);
      break;
    case 'dipBlack':
    case 'dipWhite': {
      const col = tr.type === 'dipBlack' ? 0 : 1;
      if (p < 0.5) {
        if (a) {
          a.overlay = [col, col, col, Math.min(1, p * 2)];
          out.push(a);
        }
      } else {
        b.overlay = [col, col, col, (1 - p) * 2];
        out.push(b);
      }
      break;
    }
    case 'slideLeft':
    case 'slideRight': {
      const dir = tr.type === 'slideLeft' ? -1 : 1;
      if (a) {
        a.transform.x += dir * e;
        out.push(a);
      }
      b.transform.x += -dir * (1 - e);
      out.push(b);
      break;
    }
    case 'slideUp':
      if (a) {
        a.transform.y -= e;
        out.push(a);
      }
      b.transform.y += 1 - e;
      out.push(b);
      break;
    case 'wipeLeft':
      if (a) out.push(a);
      b.clipRect = [1 - e, 1];
      out.push(b);
      break;
    case 'wipeRight':
      if (a) out.push(a);
      b.clipRect = [0, e];
      out.push(b);
      break;
    case 'zoom':
      if (a) {
        a.transform.scale *= 1 + e * 1.2;
        a.opacity *= 1 - e;
        out.push(a);
      }
      b.transform.scale *= 0.8 + 0.2 * e;
      b.opacity *= e;
      out.push(b);
      break;
    case 'blur':
      if (a) {
        a.blur += e * 0.04;
        out.push(a);
      }
      b.blur += (1 - e) * 0.04;
      b.opacity *= e;
      out.push(b);
      break;
  }
  return out;
}

/** Visual draw order: video tracks bottom→top (array order), then text tracks. */
export function visualTrackOrder(tracks: Track[]): Track[] {
  return [...tracks.filter((t) => t.kind === 'video'), ...tracks.filter((t) => t.kind === 'text')];
}

export function previousClipOnTrack(clips: Clip[], c: Clip): Clip | undefined {
  let best: Clip | undefined;
  for (const o of clips) {
    if (o.trackId !== c.trackId || o.id === c.id) continue;
    if (Math.abs(clipEnd(o) - c.start) <= TRANSITION_GAP_TOLERANCE && (!best || o.start > best.start)) best = o;
  }
  return best;
}

export function maxTransitionDuration(clips: Clip[], c: Clip) {
  const prev = previousClipOnTrack(clips, c);
  const lim = Math.min(c.duration * 0.9, prev ? prev.duration : c.duration);
  return Math.max(0.1, Math.min(3, lim));
}

/** Clip-sorted per track, cached per timeline object identity. */
const trackCache = new WeakMap<Clip[], Map<string, Clip[]>>();
function clipsOfTrack(clips: Clip[], trackId: string): Clip[] {
  let m = trackCache.get(clips);
  if (!m) {
    m = new Map();
    for (const c of clips) {
      const arr = m.get(c.trackId) ?? [];
      arr.push(c);
      m.set(c.trackId, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => a.start - b.start);
    trackCache.set(clips, m);
  }
  return m.get(trackId) ?? [];
}

/**
 * @param still  id of a text clip to show without its in/out animation — used by the
 *               paused preview so the text you are editing is always visible.
 */
export function evaluateLayers(project: Project, t: number, still?: string | null): Layer[] {
  const { tracks, clips } = project.timeline;
  const out: Layer[] = [];
  const order = visualTrackOrder(tracks);
  // Blurred background fill from the main track's current clip.
  if (project.settings.backgroundMode === 'blur') {
    const main = tracks.find((x) => x.kind === 'video');
    if (main && !main.hidden) {
      const c = clipsOfTrack(clips, main.id).find((c) => t >= c.start && t < clipEnd(c) && c.kind !== 'text');
      if (c) {
        const l = baseLayer(c, t);
        l.cover = true;
        l.blur = 0.06;
        l.opacity = 1;
        l.transform = { x: 0, y: 0, scale: 1.08, rotation: 0, opacity: 1 };
        l.rgbSplit = l.glitch = l.pixelate = 0;
        l.mirror = false;
        l.overlay = [0, 0, 0, 0.15];
        out.push(l);
      }
    }
  }
  for (const track of order) {
    if (track.hidden) continue;
    const list = clipsOfTrack(clips, track.id);
    for (const c of list) {
      if (t < c.start || t >= clipEnd(c)) continue;
      const tr = c.transitionIn;
      if (tr && track.kind === 'video' && t < c.start + tr.duration) {
        const prev = previousClipOnTrack(list, c);
        const p = (t - c.start) / tr.duration;
        const a = prev ? baseLayer(prev, t, true) : null;
        out.push(...applyTransition(tr, p, a, baseLayer(c, t)));
      } else {
        out.push(baseLayer(c, t, false, c.id === still));
      }
    }
  }
  return out.filter((l) => l.opacity > 0.001 || l.overlay[3] > 0);
}

// ───────────────────────────── Audio ─────────────────────────────

export interface AudioPiece {
  clip: Clip;
  /** Timeline window */
  start: number;
  end: number;
}

export function audibleClips(project: Project, hasAudio: (assetId: string) => boolean): Clip[] {
  const muted = new Set(project.timeline.tracks.filter((t) => t.muted).map((t) => t.id));
  return project.timeline.clips.filter(
    (c) =>
      !muted.has(c.trackId) &&
      !c.muted &&
      (c.kind === 'audio' || (c.kind === 'video' && c.assetId && hasAudio(c.assetId))),
  );
}

/** Linear gain at clip-local time (volume keyframes × fades). */
export function audioGainAt(c: Clip, local: number): number {
  let g = Math.max(0, propAt(c, 'volume', local));
  if (c.audioFadeIn > 0) g *= clamp(local / c.audioFadeIn, 0, 1);
  if (c.audioFadeOut > 0) g *= clamp((c.duration - local) / c.audioFadeOut, 0, 1);
  return g;
}
