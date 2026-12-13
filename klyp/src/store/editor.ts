import { create } from 'zustand';
import type { Clip, Keyframe, KeyframeProp, MediaAsset, Project, ProjectSettings, TextStyle, Timeline, Track, TrackKind, TransitionType } from '../types/project';
import { DEFAULT_TEXT, IMAGE_DEFAULT_DURATION, TEXT_DEFAULT_DURATION, makeClip, makeTrack } from '../engine/catalog';
import { clipEnd, keyframeAt, maxTransitionDuration, previousClipOnTrack, projectDuration, propAt } from '../engine/scene';
import { clamp, deepClone, uid } from '../lib/util';

export const MIN_CLIP = 0.1;
const HISTORY_LIMIT = 120;

export const TRANSFORM_PROPS: KeyframeProp[] = ['x', 'y', 'scale', 'rotation', 'opacity'];

export type PreviewQuality = 'full' | 'balanced' | 'performance';

interface EditorState {
  project: Project | null;
  assets: Record<string, MediaAsset>;
  time: number;
  playing: boolean;
  selectedId: string | null;
  pxPerSec: number;
  past: Timeline[];
  future: Timeline[];
  clipboard: Clip | null;
  previewQuality: PreviewQuality;
  /** Bumps whenever the project changes (autosave trigger). */
  revision: number;

  open(p: Project, assets: MediaAsset[]): void;
  close(): void;
  setTime(t: number): void;
  setPlaying(p: boolean): void;
  select(id: string | null): void;
  setZoom(pxPerSec: number): void;
  setPreviewQuality(q: PreviewQuality): void;
  upsertAsset(a: MediaAsset): void;
  addToBin(assets: MediaAsset[]): void;
  removeFromBin(id: string): void;

  /** Mutate the timeline, recording an undo step. */
  commit(fn: (tl: Timeline) => void): void;
  /** Mutate without recording (live drags). Call checkpoint() first. */
  mutate(fn: (tl: Timeline) => void): void;
  checkpoint(): void;
  /** Drop the last checkpoint if the gesture changed nothing. */
  settle(): void;
  undo(): void;
  redo(): void;

  renameProject(name: string): void;
  updateSettings(s: Partial<ProjectSettings>): void;

  addMedia(asset: MediaAsset, mode?: 'main' | 'overlay'): string | null;
  addText(style?: Partial<TextStyle>, opts?: { start?: number; duration?: number; trackId?: string; select?: boolean }): string;
  splitAt(clipId?: string): boolean;
  deleteClip(id: string): void;
  duplicateClip(id: string): void;
  copyClip(id: string): void;
  pasteClip(): void;
  moveClip(id: string, start: number, trackId: string, live?: boolean): void;
  /** `origin` is the clip as it was when the trim gesture began. */
  trimClip(id: string, edge: 'start' | 'end', time: number, live?: boolean, origin?: Clip): void;
  updateClip(id: string, fn: (c: Clip) => void, history?: boolean): void;
  setProp(id: string, prop: KeyframeProp, value: number, history?: boolean): void;
  toggleKeyframe(id: string): void;
  setTransition(id: string, type: TransitionType | null, duration?: number): void;
  addTrack(kind: TrackKind): string;
  updateTrack(id: string, patch: Partial<Track>): void;
  deleteTrack(id: string): void;
  detachAudio(id: string): void;
}

// ───────────────────────────── helpers ─────────────────────────────

export const mainTrack = (tl: Timeline) => tl.tracks.find((t) => t.kind === 'video')!;
export const isMain = (tl: Timeline, trackId: string) => mainTrack(tl)?.id === trackId;

function trackKindFor(c: Clip): TrackKind {
  return c.kind === 'audio' ? 'audio' : c.kind === 'text' ? 'text' : 'video';
}

/** Keep the main track gap-free (magnetic), clamp transitions. */
export function normalize(tl: Timeline) {
  const main = mainTrack(tl);
  if (main) {
    const list = tl.clips.filter((c) => c.trackId === main.id).sort((a, b) => a.start - b.start);
    let cursor = 0;
    for (const c of list) {
      c.start = cursor;
      cursor += c.duration;
    }
  }
  for (const c of tl.clips) {
    if (c.start < 0) c.start = 0;
    if (c.transitionIn) {
      const prev = previousClipOnTrack(tl.clips, c);
      const max = Math.min(3, c.duration * 0.9, prev ? prev.duration : c.duration);
      if (max < 0.1) delete c.transitionIn;
      else c.transitionIn.duration = clamp(c.transitionIn.duration, 0.1, max);
    }
    for (const k of Object.keys(c.keyframes) as KeyframeProp[]) {
      const arr = c.keyframes[k];
      if (!arr || !arr.length) delete c.keyframes[k];
    }
  }
}

function overlaps(tl: Timeline, trackId: string, start: number, end: number, exclude?: string) {
  return tl.clips.some((c) => c.trackId === trackId && c.id !== exclude && start < clipEnd(c) - 1e-4 && end > c.start + 1e-4);
}

function insertTrack(tl: Timeline, kind: TrackKind): Track {
  const n = tl.tracks.filter((t) => t.kind === kind).length;
  const t = makeTrack(kind, kind === 'video' ? `Overlay ${n}` : kind === 'audio' ? `Audio ${n + 1}` : `Text ${n + 1}`);
  // keep tracks grouped by kind: video…, text…, audio…
  const order: TrackKind[] = ['video', 'text', 'audio'];
  const idx = tl.tracks.findIndex((x) => order.indexOf(x.kind) > order.indexOf(kind));
  if (idx === -1) tl.tracks.push(t);
  else tl.tracks.splice(idx, 0, t);
  return t;
}

/** Find a track of `kind` free over [start,end) (excluding main), else create one. */
function freeTrack(tl: Timeline, kind: TrackKind, start: number, end: number, prefer?: string, exclude?: string): string {
  const main = mainTrack(tl).id;
  if (prefer && prefer !== main && !overlaps(tl, prefer, start, end, exclude)) return prefer;
  for (const t of tl.tracks) {
    if (t.kind !== kind || t.id === main || t.locked) continue;
    if (!overlaps(tl, t.id, start, end, exclude)) return t.id;
  }
  return insertTrack(tl, kind).id;
}

/** Insert point on the main track nearest to t (a clip boundary). */
function mainInsertTime(tl: Timeline, t: number) {
  const main = mainTrack(tl).id;
  const list = tl.clips.filter((c) => c.trackId === main).sort((a, b) => a.start - b.start);
  for (const c of list) {
    if (t < clipEnd(c)) return t < c.start + c.duration / 2 ? c.start : clipEnd(c);
  }
  return list.length ? clipEnd(list[list.length - 1]) : 0;
}

/** Place `c` into the main track at time `at`, shifting later clips (ripple insert). */
function rippleInsert(tl: Timeline, c: Clip, at: number) {
  const main = mainTrack(tl).id;
  c.trackId = main;
  for (const o of tl.clips) if (o.trackId === main && o.id !== c.id && o.start >= at - 1e-4) o.start += c.duration;
  c.start = at;
  if (!tl.clips.includes(c)) tl.clips.push(c);
}

function splitKeyframes(kfs: Clip['keyframes'], c: Clip, at: number) {
  const left: Clip['keyframes'] = {};
  const right: Clip['keyframes'] = {};
  for (const [prop, arr] of Object.entries(kfs) as [KeyframeProp, Keyframe[]][]) {
    if (!arr?.length) continue;
    const v = propAt(c, prop, at);
    const l = arr.filter((k) => k.t < at - 1e-4);
    const r = arr.filter((k) => k.t > at + 1e-4).map((k) => ({ ...k, t: k.t - at }));
    l.push({ t: at, v, ease: 'linear' });
    r.unshift({ t: 0, v, ease: arr.find((k) => k.t <= at)?.ease ?? 'linear' });
    left[prop] = l;
    right[prop] = r;
  }
  return [left, right];
}

const save = (s: EditorState) => s.project!.timeline;

function storedQuality(): PreviewQuality {
  try {
    return (localStorage.getItem('klyp.previewQuality') as PreviewQuality) || 'balanced';
  } catch {
    return 'balanced';
  }
}

export const useEditor = create<EditorState>((set, get) => {
  const apply = (fn: (tl: Timeline) => void, record: boolean) => {
    const s = get();
    if (!s.project) return;
    const prev = s.project.timeline;
    const next = deepClone(prev);
    fn(next);
    normalize(next);
    const project = { ...s.project, timeline: next, duration: projectDuration({ timeline: next }) };
    set({
      project,
      past: record ? [...s.past, prev].slice(-HISTORY_LIMIT) : s.past,
      future: record ? [] : s.future,
      revision: s.revision + 1,
      selectedId: s.selectedId && next.clips.some((c) => c.id === s.selectedId) ? s.selectedId : null,
    });
  };

  return {
    project: null,
    assets: {},
    time: 0,
    playing: false,
    selectedId: null,
    pxPerSec: 60,
    past: [],
    future: [],
    clipboard: null,
    previewQuality: storedQuality(),
    revision: 0,

    open(p, assets) {
      const tl = deepClone(p.timeline);
      if (!tl.tracks.some((t) => t.kind === 'video')) tl.tracks.unshift(makeTrack('video', 'Main'));
      normalize(tl);
      set({
        project: { ...p, timeline: tl },
        assets: Object.fromEntries(assets.map((a) => [a.id, a])),
        time: 0,
        playing: false,
        selectedId: null,
        past: [],
        future: [],
        revision: 0,
        pxPerSec: 60,
      });
    },
    close() {
      set({ project: null, assets: {}, playing: false, selectedId: null, past: [], future: [] });
    },
    setTime(t) {
      const d = get().project?.duration ?? 0;
      set({ time: clamp(t, 0, Math.max(0, d)) });
    },
    setPlaying(p) {
      set({ playing: p });
    },
    select(id) {
      set({ selectedId: id });
    },
    setZoom(px) {
      set({ pxPerSec: clamp(px, 4, 600) });
    },
    setPreviewQuality(q) {
      try {
        localStorage.setItem('klyp.previewQuality', q);
      } catch {
        /* storage blocked: keep it for this session only */
      }
      set({ previewQuality: q });
    },
    upsertAsset(a) {
      set((s) => ({ assets: { ...s.assets, [a.id]: a } }));
    },

    addToBin(list) {
      const s = get();
      if (!s.project) return;
      const media = [...new Set([...list.map((a) => a.id), ...(s.project.media ?? [])])];
      set({
        project: { ...s.project, media },
        assets: { ...s.assets, ...Object.fromEntries(list.map((a) => [a.id, a])) },
        revision: s.revision + 1,
      });
    },
    removeFromBin(id) {
      const s = get();
      if (!s.project) return;
      set({ project: { ...s.project, media: (s.project.media ?? []).filter((m) => m !== id) }, revision: s.revision + 1 });
    },

    commit: (fn) => apply(fn, true),
    mutate: (fn) => apply(fn, false),
    checkpoint() {
      const s = get();
      if (!s.project) return;
      set({ past: [...s.past, s.project.timeline].slice(-HISTORY_LIMIT), future: [] });
    },
    settle() {
      const s = get();
      const last = s.past[s.past.length - 1];
      if (last && s.project && JSON.stringify(last) === JSON.stringify(s.project.timeline)) set({ past: s.past.slice(0, -1) });
    },
    undo() {
      const s = get();
      if (!s.project || !s.past.length) return;
      const prev = s.past[s.past.length - 1];
      set({
        project: { ...s.project, timeline: prev, duration: projectDuration({ timeline: prev }) },
        past: s.past.slice(0, -1),
        future: [save(s), ...s.future],
        revision: s.revision + 1,
        selectedId: prev.clips.some((c) => c.id === s.selectedId) ? s.selectedId : null,
      });
    },
    redo() {
      const s = get();
      if (!s.project || !s.future.length) return;
      const next = s.future[0];
      set({
        project: { ...s.project, timeline: next, duration: projectDuration({ timeline: next }) },
        past: [...s.past, save(s)],
        future: s.future.slice(1),
        revision: s.revision + 1,
        selectedId: next.clips.some((c) => c.id === s.selectedId) ? s.selectedId : null,
      });
    },

    renameProject(name) {
      const s = get();
      if (!s.project) return;
      set({ project: { ...s.project, name: name.trim() || 'Untitled' }, revision: s.revision + 1 });
    },
    updateSettings(patch) {
      const s = get();
      if (!s.project) return;
      set({ project: { ...s.project, settings: { ...s.project.settings, ...patch } }, revision: s.revision + 1 });
    },

    addMedia(asset, mode = 'main') {
      const s = get();
      if (!s.project) return null;
      const id = uid('c');
      const kind = asset.kind;
      const duration = kind === 'image' ? IMAGE_DEFAULT_DURATION : asset.duration;
      s.upsertAsset(asset);
      apply((tl) => {
        const clip = makeClip({ id, kind, trackId: '', start: 0, duration, assetId: asset.id, name: asset.name.replace(/\.[^.]+$/, '') });
        if (kind === 'audio') {
          clip.trackId = freeTrack(tl, 'audio', s.time, s.time + duration);
          clip.start = s.time;
          tl.clips.push(clip);
        } else if (mode === 'overlay') {
          clip.trackId = freeTrack(tl, 'video', s.time, s.time + duration);
          clip.start = s.time;
          clip.transform.scale = 0.6;
          tl.clips.push(clip);
        } else {
          rippleInsert(tl, clip, mainInsertTime(tl, s.time));
        }
      }, true);
      return id;
    },

    addText(style, opts = {}) {
      const s = get();
      const id = uid('c');
      const start = opts.start ?? s.time;
      const duration = opts.duration ?? TEXT_DEFAULT_DURATION;
      apply((tl) => {
        const st: TextStyle = { ...DEFAULT_TEXT, ...style };
        const clip = makeClip({ id, kind: 'text', trackId: '', start, duration, name: st.content.split('\n')[0].slice(0, 40), text: st });
        clip.trackId = opts.trackId && !overlaps(tl, opts.trackId, start, start + duration) ? opts.trackId : freeTrack(tl, 'text', start, start + duration);
        if (st.caption) clip.transform.y = 0.36;
        tl.clips.push(clip);
      }, true);
      if (opts.select !== false) set({ selectedId: id });
      return id;
    },

    splitAt(clipId) {
      const s = get();
      if (!s.project) return false;
      const t = s.time;
      const tl = s.project.timeline;
      const target =
        tl.clips.find((c) => c.id === (clipId ?? s.selectedId)) ??
        tl.clips.find((c) => c.trackId === mainTrack(tl).id && t > c.start && t < clipEnd(c));
      if (!target) return false;
      const at = t - target.start;
      if (at < MIN_CLIP / 2 || target.duration - at < MIN_CLIP / 2) return false;
      const newId = uid('c');
      apply((tl2) => {
        const a = tl2.clips.find((c) => c.id === target.id)!;
        const b: Clip = deepClone(a);
        b.id = newId;
        const [kl, kr] = splitKeyframes(a.keyframes, a, at);
        a.keyframes = kl;
        b.keyframes = kr;
        b.start = a.start + at;
        b.in = a.in + at * a.speed;
        b.duration = a.duration - at;
        a.duration = at;
        b.fadeIn = 0;
        b.audioFadeIn = 0;
        a.fadeOut = 0;
        a.audioFadeOut = 0;
        delete b.transitionIn;
        tl2.clips.push(b);
      }, true);
      set({ selectedId: newId });
      return true;
    },

    deleteClip(id) {
      apply((tl) => {
        tl.clips = tl.clips.filter((c) => c.id !== id);
      }, true);
      if (get().selectedId === id) set({ selectedId: null });
    },

    duplicateClip(id) {
      const s = get();
      const src = s.project?.timeline.clips.find((c) => c.id === id);
      if (!src) return;
      const newId = uid('c');
      apply((tl) => {
        const c: Clip = { ...deepClone(src), id: newId };
        delete c.transitionIn;
        if (isMain(tl, src.trackId)) rippleInsert(tl, c, clipEnd(src));
        else {
          c.start = clipEnd(src);
          c.trackId = freeTrack(tl, trackKindFor(c), c.start, c.start + c.duration, src.trackId);
          tl.clips.push(c);
        }
      }, true);
      set({ selectedId: newId });
    },

    copyClip(id) {
      const c = get().project?.timeline.clips.find((x) => x.id === id);
      if (c) set({ clipboard: deepClone(c) });
    },

    pasteClip() {
      const s = get();
      if (!s.clipboard || !s.project) return;
      const newId = uid('c');
      apply((tl) => {
        const c: Clip = { ...deepClone(s.clipboard!), id: newId };
        delete c.transitionIn;
        const kind = trackKindFor(c);
        if (kind === 'video' && isMain(tl, s.clipboard!.trackId)) rippleInsert(tl, c, mainInsertTime(tl, s.time));
        else {
          c.start = s.time;
          c.trackId = freeTrack(tl, kind, c.start, c.start + c.duration);
          tl.clips.push(c);
        }
      }, true);
      set({ selectedId: newId });
    },

    moveClip(id, start, trackId, live = false) {
      apply((tl) => {
        const c = tl.clips.find((x) => x.id === id);
        const track = tl.tracks.find((t) => t.id === trackId);
        if (!c || !track || track.kind !== trackKindFor(c) || track.locked) return;
        start = Math.max(0, start);
        if (isMain(tl, trackId)) {
          // Reorder within the magnetic main track by clip centre.
          const others = tl.clips.filter((o) => o.trackId === trackId && o.id !== id).sort((a, b) => a.start - b.start);
          const centre = start + c.duration / 2;
          let idx = others.findIndex((o) => centre < o.start + o.duration / 2);
          if (idx === -1) idx = others.length;
          tl.clips = tl.clips.filter((o) => o.id !== id);
          c.trackId = trackId;
          let cursor = 0;
          const ordered = [...others.slice(0, idx), c, ...others.slice(idx)];
          for (const o of ordered) {
            o.start = cursor;
            cursor += o.duration;
          }
          tl.clips.push(c);
        } else {
          if (live) {
            c.start = start;
            c.trackId = trackId;
          } else {
            c.start = start;
            c.trackId = overlaps(tl, trackId, start, start + c.duration, id) ? freeTrack(tl, track.kind, start, start + c.duration, undefined, id) : trackId;
          }
        }
      }, !live);
    },

    trimClip(id, edge, time, live = false, origin) {
      const s = get();
      apply((tl) => {
        const c = tl.clips.find((x) => x.id === id);
        if (!c) return;
        if (origin) {
          c.start = origin.start;
          c.duration = origin.duration;
          c.in = origin.in;
          c.keyframes = deepClone(origin.keyframes);
        }
        const asset = c.assetId ? s.assets[c.assetId] : undefined;
        const hasSource = c.kind === 'video' || c.kind === 'audio';
        const srcDur = asset?.duration ?? Infinity;
        const main = isMain(tl, c.trackId);
        if (edge === 'start') {
          const end = clipEnd(c);
          let ns = Math.min(time, end - MIN_CLIP);
          if (hasSource) ns = Math.max(ns, c.start - c.in / c.speed);
          if (!main) {
            // don't run into the previous clip on free tracks
            const prev = tl.clips.filter((o) => o.trackId === c.trackId && o.id !== c.id && clipEnd(o) <= c.start + 1e-4).sort((a, b) => clipEnd(b) - clipEnd(a))[0];
            if (prev) ns = Math.max(ns, clipEnd(prev));
          }
          if (!main) ns = Math.max(0, ns);
          const d = ns - c.start;
          if (hasSource) c.in = Math.max(0, c.in + d * c.speed);
          // keep keyframes anchored to the same source moment
          for (const arr of Object.values(c.keyframes)) arr?.forEach((k) => (k.t -= d));
          if (main) {
            c.duration = end - ns;
            // In the magnetic track the clip stays put and shortens from the left.
          } else {
            c.start = ns;
            c.duration = end - ns;
          }
        } else {
          let ne = Math.max(time, c.start + MIN_CLIP);
          if (hasSource) ne = Math.min(ne, c.start + (srcDur - c.in) / c.speed);
          if (!main) {
            const next = tl.clips.filter((o) => o.trackId === c.trackId && o.id !== c.id && o.start >= clipEnd(c) - 1e-4).sort((a, b) => a.start - b.start)[0];
            if (next) ne = Math.min(ne, next.start);
          }
          c.duration = Math.max(MIN_CLIP, ne - c.start);
        }
        for (const [k, arr] of Object.entries(c.keyframes)) {
          if (arr) c.keyframes[k as KeyframeProp] = arr.filter((f) => f.t >= -1e-3 && f.t <= c.duration + 1e-3);
        }
      }, !live);
    },

    updateClip(id, fn, history = true) {
      apply((tl) => {
        const c = tl.clips.find((x) => x.id === id);
        if (c) fn(c);
      }, history);
    },

    setProp(id, prop, value, history = true) {
      const s = get();
      apply((tl) => {
        const c = tl.clips.find((x) => x.id === id);
        if (!c) return;
        const kfs = c.keyframes[prop];
        const local = s.time - c.start;
        if (kfs && kfs.length) {
          const lc = clamp(local, 0, c.duration);
          const k = kfs.find((f) => Math.abs(f.t - lc) < 1 / 120);
          if (k) k.v = value;
          else {
            kfs.push({ t: lc, v: value, ease: 'easeInOut' });
            kfs.sort((a, b) => a.t - b.t);
          }
        } else if (prop === 'volume') c.volume = value;
        else c.transform[prop] = value;
      }, history);
    },

    toggleKeyframe(id) {
      const s = get();
      const c = s.project?.timeline.clips.find((x) => x.id === id);
      if (!c) return;
      const local = clamp(s.time - c.start, 0, c.duration);
      const props: KeyframeProp[] = c.kind === 'audio' ? ['volume'] : c.kind === 'video' ? [...TRANSFORM_PROPS, 'volume'] : TRANSFORM_PROPS;
      const existing = props.some((p) => keyframeAt(c, p, local));
      apply((tl) => {
        const cc = tl.clips.find((x) => x.id === id)!;
        for (const p of props) {
          const arr = cc.keyframes[p] ?? [];
          if (existing) cc.keyframes[p] = arr.filter((k) => Math.abs(k.t - local) >= 1 / 120);
          else {
            const v = propAt(cc, p, local);
            arr.push({ t: local, v, ease: 'easeInOut' });
            arr.sort((a, b) => a.t - b.t);
            cc.keyframes[p] = arr;
          }
        }
      }, true);
    },

    setTransition(id, type, duration) {
      apply((tl) => {
        const c = tl.clips.find((x) => x.id === id);
        if (!c) return;
        if (!type) delete c.transitionIn;
        else c.transitionIn = { type, duration: Math.min(duration ?? c.transitionIn?.duration ?? 0.6, maxTransitionDuration(tl.clips, c)) };
      }, true);
    },

    addTrack(kind) {
      let id = '';
      apply((tl) => {
        id = insertTrack(tl, kind).id;
      }, true);
      return id;
    },
    updateTrack(id, patch) {
      apply((tl) => {
        const t = tl.tracks.find((x) => x.id === id);
        if (t) Object.assign(t, patch);
      }, true);
    },
    deleteTrack(id) {
      apply((tl) => {
        if (isMain(tl, id)) {
          tl.clips = tl.clips.filter((c) => c.trackId !== id);
          return;
        }
        tl.tracks = tl.tracks.filter((t) => t.id !== id);
        tl.clips = tl.clips.filter((c) => c.trackId !== id);
      }, true);
    },

    detachAudio(id) {
      const s = get();
      const c = s.project?.timeline.clips.find((x) => x.id === id);
      if (!c || c.kind !== 'video' || !c.assetId || !s.assets[c.assetId]?.hasAudio) return;
      const newId = uid('c');
      apply((tl) => {
        const v = tl.clips.find((x) => x.id === id)!;
        const a = makeClip({
          id: newId,
          kind: 'audio',
          trackId: '',
          start: v.start,
          duration: v.duration,
          in: v.in,
          speed: v.speed,
          assetId: v.assetId,
          name: v.name + ' (audio)',
          volume: v.volume,
          audioFadeIn: v.audioFadeIn,
          audioFadeOut: v.audioFadeOut,
          keyframes: v.keyframes.volume ? { volume: deepClone(v.keyframes.volume) } : {},
        });
        a.trackId = freeTrack(tl, 'audio', a.start, a.start + a.duration);
        tl.clips.push(a);
        v.muted = true;
        delete v.keyframes.volume;
      }, true);
      set({ selectedId: newId });
    },
  };
});

export const selectedClip = (s: EditorState) => s.project?.timeline.clips.find((c) => c.id === s.selectedId) ?? null;
