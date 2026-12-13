// Live preview: drives one media element per nearby clip, keeps them in sync
// with the timeline clock, mixes audio through Web Audio (so volume > 100%,
// fades and keyframes work) and renders frames through the shared compositor.

import type { Clip, MediaAsset, Project } from '../types/project';
import { Compositor, type LayerSource } from './compositor';
import { audibleClips, audioGainAt, clipEnd, evaluateLayers, projectDuration, sourceTimeAt, type Layer } from './scene';
import { cachedImage, loadImage, mediaUrl } from '../lib/media';

interface Slot {
  clipId: string;
  assetId: string;
  el: HTMLVideoElement | HTMLAudioElement;
  url?: string;
  gain?: GainNode;
  node?: MediaElementAudioSourceNode;
  seeking: boolean;
  pendingSeek: number | null;
  lastUsed: number;
}

const PRELOAD_AHEAD = 1.5;
const DRIFT = 0.2;
const MAX_IDLE_SLOTS = 4;

export class PreviewEngine {
  readonly compositor: Compositor;
  private project: Project | null = null;
  private assets: Record<string, MediaAsset> = {};
  private slots = new Map<string, Slot>();
  private idle: Slot[] = [];
  private host: HTMLDivElement;
  private ctx: AudioContext | null = null;
  private raf = 0;
  private playing = false;
  private clockStart = 0;
  private timeStart = 0;
  private time = 0;
  private renderQueued = false;
  private destroyed = false;
  onTime: (t: number) => void = () => {};
  onEnded: () => void = () => {};
  onError: (msg: string) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.compositor = new Compositor(canvas);
    this.host = document.createElement('div');
    this.host.setAttribute('aria-hidden', 'true');
    this.host.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1';
    document.body.appendChild(this.host);
  }

  get isPlaying() {
    return this.playing;
  }

  setProject(p: Project, assets: Record<string, MediaAsset>) {
    this.project = p;
    this.assets = assets;
    if (!this.playing) {
      this.syncPaused();
      this.requestRender();
    }
  }

  /** Selected clip: a selected text clip is shown without its animation while paused. */
  private focusId: string | null = null;
  setFocus(id: string | null) {
    if (id === this.focusId) return;
    this.focusId = id;
    this.requestRender();
  }

  resize(w: number, h: number) {
    this.compositor.resize(w, h);
    this.requestRender();
  }

  // ───────────────────────── media slots ─────────────────────────

  private hasAudio = (id: string) => !!this.assets[id]?.hasAudio;

  private clipsNear(t: number, ahead: number): Clip[] {
    const p = this.project;
    if (!p) return [];
    const out: Clip[] = [];
    for (const c of p.timeline.clips) {
      if (c.kind !== 'video' && c.kind !== 'audio') continue;
      const tailEnd = clipEnd(c) + this.transitionTail(c);
      if (t < tailEnd && t + ahead >= c.start) out.push(c);
    }
    return out;
  }

  /** How long a clip must keep playing after its end because the next clip transitions out of it. */
  private transitionTail(c: Clip) {
    const p = this.project!;
    let tail = 0;
    for (const o of p.timeline.clips) {
      if (o.trackId === c.trackId && o.transitionIn && Math.abs(o.start - clipEnd(c)) < 0.05) tail = Math.max(tail, o.transitionIn.duration);
    }
    return tail;
  }

  private ensureAudioCtx() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      this.ctx = new AC({ latencyHint: 'playback' });
    } catch {
      this.ctx = null;
    }
    return this.ctx;
  }

  private connectAudio(slot: Slot) {
    if (slot.node || !this.ctx) return;
    try {
      slot.node = this.ctx.createMediaElementSource(slot.el);
      slot.gain = this.ctx.createGain();
      slot.node.connect(slot.gain).connect(this.ctx.destination);
    } catch {
      /* fall back to element volume */
    }
  }

  private async slotFor(c: Clip): Promise<Slot | null> {
    const existing = this.slots.get(c.id);
    if (existing) return existing;
    if (!c.assetId) return null;
    const asset = this.assets[c.assetId];
    if (!asset) return null;
    // reuse an idle element already holding this asset
    let slot = this.idle.find((s) => s.assetId === c.assetId && s.el.tagName.toLowerCase() === (c.kind === 'audio' ? 'audio' : 'video'));
    if (slot) this.idle = this.idle.filter((s) => s !== slot);
    else {
      const el = document.createElement(c.kind === 'audio' ? 'audio' : 'video') as HTMLVideoElement;
      el.preload = 'auto';
      el.playsInline = true;
      el.setAttribute('playsinline', '');
      el.crossOrigin = 'anonymous';
      (el as HTMLMediaElement & { preservesPitch?: boolean }).preservesPitch = false;
      (el as HTMLMediaElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
      this.host.appendChild(el);
      slot = { clipId: c.id, assetId: c.assetId, el, seeking: false, pendingSeek: null, lastUsed: performance.now() };
      el.addEventListener('seeked', () => this.onSeeked(slot!));
      el.addEventListener('loadeddata', () => this.requestRender());
      el.addEventListener('error', () => this.onError(`Couldn't play “${asset.name}”.`));
      try {
        slot.url = await mediaUrl(c.assetId);
      } catch (e) {
        this.onError((e as Error).message);
        el.remove();
        return null;
      }
      el.src = slot.url;
      if (this.ctx) this.connectAudio(slot);
    }
    if (this.destroyed) return null;
    slot.clipId = c.id;
    this.slots.set(c.id, slot);
    return slot;
  }

  private releaseSlot(id: string) {
    const s = this.slots.get(id);
    if (!s) return;
    this.slots.delete(id);
    s.el.pause();
    s.pendingSeek = null;
    this.idle.push(s);
    while (this.idle.length > MAX_IDLE_SLOTS) {
      const old = this.idle.shift()!;
      this.destroySlot(old);
    }
  }

  private destroySlot(s: Slot) {
    s.el.pause();
    try {
      s.node?.disconnect();
      s.gain?.disconnect();
    } catch {
      /* ignore */
    }
    s.el.removeAttribute('src');
    s.el.load();
    s.el.remove();
  }

  private seek(slot: Slot, t: number) {
    if (slot.seeking) {
      slot.pendingSeek = t;
      return;
    }
    if (Math.abs(slot.el.currentTime - t) < 1 / 240) return;
    slot.seeking = true;
    try {
      slot.el.currentTime = t;
    } catch {
      slot.seeking = false;
    }
  }

  private onSeeked(slot: Slot) {
    slot.seeking = false;
    if (slot.pendingSeek !== null) {
      const t = slot.pendingSeek;
      slot.pendingSeek = null;
      this.seek(slot, t);
    }
    this.requestRender();
  }

  private clampSource(c: Clip, st: number) {
    const a = c.assetId ? this.assets[c.assetId] : undefined;
    const max = a ? Math.max(0, a.duration - 0.04) : st;
    return Math.min(Math.max(0, st), max);
  }

  /** Paused: make sure every visible clip has its element seeked to the right frame. */
  private syncPaused() {
    const t = this.time;
    const near = this.clipsNear(t, 0.0001);
    const keep = new Set(near.map((c) => c.id));
    for (const id of [...this.slots.keys()]) if (!keep.has(id)) this.releaseSlot(id);
    for (const c of near) {
      void this.slotFor(c).then((slot) => {
        if (!slot || this.playing) return;
        slot.el.pause();
        if (c.kind === 'video') this.seek(slot, this.clampSource(c, sourceTimeAt(c, t)));
      });
    }
    for (const c of this.project?.timeline.clips ?? []) {
      if (c.kind === 'image' && c.assetId && !cachedImage(c.assetId) && t >= c.start - PRELOAD_AHEAD && t < clipEnd(c)) {
        void loadImage(c.assetId).then(() => this.requestRender(), () => {});
      }
    }
  }

  // ───────────────────────── transport ─────────────────────────

  seekTo(t: number) {
    this.time = Math.max(0, t);
    if (this.playing) {
      this.timeStart = this.time;
      this.clockStart = performance.now();
      for (const [id, s] of this.slots) {
        const c = this.project?.timeline.clips.find((x) => x.id === id);
        if (c) this.seek(s, this.clampSource(c, sourceTimeAt(c, this.time)));
      }
    } else {
      this.syncPaused();
      this.requestRender();
    }
  }

  async play() {
    if (this.playing || !this.project) return;
    const dur = projectDuration(this.project);
    if (dur <= 0) return;
    if (this.time >= dur - 0.02) this.time = 0;
    const ctx = this.ensureAudioCtx();
    if (ctx?.state === 'suspended') await ctx.resume().catch(() => {});
    for (const s of [...this.slots.values(), ...this.idle]) this.connectAudio(s);
    this.playing = true;
    this.timeStart = this.time;
    this.clockStart = performance.now();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    for (const s of this.slots.values()) s.el.pause();
    this.syncPaused();
    this.requestRender();
  }

  private tick = () => {
    if (!this.playing || !this.project) return;
    const p = this.project;
    const dur = projectDuration(p);
    let t = this.timeStart + (performance.now() - this.clockStart) / 1000;
    if (t >= dur) {
      t = dur;
      this.time = t;
      this.playing = false;
      for (const s of this.slots.values()) s.el.pause();
      this.render();
      this.onTime(t);
      this.onEnded();
      return;
    }
    this.time = t;
    this.syncPlaying(t);
    this.render();
    this.onTime(t);
    this.raf = requestAnimationFrame(this.tick);
  };

  private syncPlaying(t: number) {
    const p = this.project!;
    const near = this.clipsNear(t, PRELOAD_AHEAD);
    const keep = new Set(near.map((c) => c.id));
    for (const id of [...this.slots.keys()]) if (!keep.has(id)) this.releaseSlot(id);
    const audible = new Set(audibleClips(p, this.hasAudio).map((c) => c.id));
    for (const c of near) {
      const slot = this.slots.get(c.id);
      if (!slot) {
        void this.slotFor(c);
        continue;
      }
      slot.lastUsed = performance.now();
      const el = slot.el;
      const active = t >= c.start && t < clipEnd(c) + this.transitionTail(c);
      const st = this.clampSource(c, sourceTimeAt(c, t));
      if (!active) {
        // pre-roll upcoming clip to its in-point
        if (!el.paused) el.pause();
        this.seek(slot, this.clampSource(c, c.in));
        continue;
      }
      const rate = Math.min(4, Math.max(0.25, c.speed));
      if (el.playbackRate !== rate) el.playbackRate = rate;
      const inOwnRange = t < clipEnd(c);
      const gain = inOwnRange && audible.has(c.id) ? audioGainAt(c, t - c.start) : 0;
      if (slot.gain && this.ctx) {
        slot.gain.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.015);
        el.muted = gain === 0 && !slot.node;
      } else {
        el.volume = Math.min(1, gain);
        el.muted = gain === 0;
      }
      if (el.paused && !slot.seeking && st < (this.assets[c.assetId!]?.duration ?? Infinity) - 0.05) {
        if (Math.abs(el.currentTime - st) > 0.05) this.seek(slot, st);
        el.play().catch(() => {});
      } else if (!slot.seeking && Math.abs(el.currentTime - st) > DRIFT * Math.max(1, c.speed)) {
        this.seek(slot, st);
      }
    }
    // keep upcoming images decoded
    for (const c of p.timeline.clips) {
      if (c.kind === 'image' && c.assetId && !cachedImage(c.assetId) && t >= c.start - PRELOAD_AHEAD && t < clipEnd(c)) void loadImage(c.assetId).catch(() => {});
    }
  }

  // ───────────────────────── rendering ─────────────────────────

  private resolve = (layer: Layer): LayerSource | null => {
    const c = layer.clip;
    if (!c.assetId) return null;
    if (c.kind === 'image') {
      const img = cachedImage(c.assetId);
      return img ? { image: img, width: img.width, height: img.height, key: 'img:' + c.assetId, dynamic: false } : null;
    }
    if (c.kind === 'video') {
      const slot = this.slots.get(c.id);
      const v = slot?.el as HTMLVideoElement | undefined;
      if (!v || !v.videoWidth) return null;
      const key = 'vid:' + c.id + (layer.cover ? ':bg' : '');
      // Mid-seek the element has no fresh frame: keep showing the last one instead of flashing black.
      const stale = v.readyState < 2 || !!slot?.seeking;
      return { image: v, width: v.videoWidth, height: v.videoHeight, key, dynamic: !stale, keepOnly: stale };
    }
    return null;
  };

  requestRender() {
    if (this.renderQueued || this.playing) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      if (!this.playing) this.render();
    });
  }

  render() {
    if (!this.project || this.destroyed) return;
    const layers = evaluateLayers(this.project, this.time, this.playing ? null : this.focusId);
    this.compositor.render(layers, this.resolve, this.project.settings.background, this.time);
  }

  /** Small JPEG of the current frame for project thumbnails. */
  capture(maxW = 360): string | undefined {
    try {
      this.render();
      const src = this.compositor.canvas as HTMLCanvasElement;
      const s = Math.min(1, maxW / src.width);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(src.width * s));
      c.height = Math.max(1, Math.round(src.height * s));
      c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.72);
    } catch {
      return undefined;
    }
  }

  destroy() {
    this.destroyed = true;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    for (const s of this.slots.values()) this.destroySlot(s);
    for (const s of this.idle) this.destroySlot(s);
    this.slots.clear();
    this.idle = [];
    this.host.remove();
    void this.ctx?.close().catch(() => {});
    this.compositor.destroy(false);
  }
}
