import { create } from 'zustand';
import type { PreviewEngine } from '../../engine/preview';
import { useEditor } from '../../store/editor';
import { clipEnd } from '../../engine/scene';

/** Non-reactive handles shared by editor components. */
export const runtime = {
  engine: null as PreviewEngine | null,
};

export function seek(t: number) {
  const s = useEditor.getState();
  s.setTime(t);
  runtime.engine?.seekTo(useEditor.getState().time);
}

export async function play() {
  const e = runtime.engine;
  if (!e) return;
  const s = useEditor.getState();
  if (!s.project || s.project.duration <= 0) return;
  if (s.time >= s.project.duration - 0.02) seek(0);
  await e.play();
  useEditor.getState().setPlaying(e.isPlaying);
}

export function pause() {
  runtime.engine?.pause();
  const s = useEditor.getState();
  s.setPlaying(false);
}

export function togglePlay() {
  if (useEditor.getState().playing) pause();
  else void play();
}

export function stepFrame(dir: number) {
  pause();
  const s = useEditor.getState();
  const fps = s.project?.settings.fps ?? 30;
  const f = Math.round(s.time * fps) + dir;
  seek(Math.max(0, f / fps));
}

export function jumpToEdge(dir: -1 | 1) {
  pause();
  const s = useEditor.getState();
  const t = s.time;
  const pts = new Set<number>([0, s.project?.duration ?? 0]);
  for (const c of s.project?.timeline.clips ?? []) {
    pts.add(c.start);
    pts.add(clipEnd(c));
  }
  const sorted = [...pts].sort((a, b) => a - b);
  const next = dir > 0 ? sorted.find((p) => p > t + 1e-3) : [...sorted].reverse().find((p) => p < t - 1e-3);
  if (next !== undefined) seek(next);
}

export type PanelId =
  | 'media'
  | 'overlay'
  | 'audio'
  | 'text'
  | 'textAdd'
  | 'captions'
  | 'effects'
  | 'filters'
  | 'adjust'
  | 'transform'
  | 'speed'
  | 'volume'
  | 'animation'
  | 'chroma'
  | 'transition'
  | 'format';

interface PanelState {
  panel: PanelId | null;
  /** Clip the panel targets (e.g. transition target). */
  target: string | null;
  open(p: PanelId, target?: string | null): void;
  close(): void;
  pickColor: ((hex: string) => void) | null;
  setPickColor(fn: ((hex: string) => void) | null): void;
  fullscreen: boolean;
  setFullscreen(v: boolean): void;
  exporting: boolean;
  setExporting(v: boolean): void;
}

export const usePanel = create<PanelState>((set) => ({
  panel: null,
  target: null,
  open: (panel, target = null) => set({ panel, target, pickColor: null }),
  close: () => set({ panel: null, target: null, pickColor: null }),
  pickColor: null,
  setPickColor: (fn) => set({ pickColor: fn }),
  fullscreen: false,
  setFullscreen: (v) => set({ fullscreen: v }),
  exporting: false,
  setExporting: (v) => set({ exporting: v }),
}));

/** Selected clip, or the main-track clip under the playhead (for tools that need a target). */
export function targetClipId(): string | null {
  const s = useEditor.getState();
  if (s.selectedId) return s.selectedId;
  const p = s.project;
  if (!p) return null;
  const visual = p.timeline.clips
    .filter((c) => c.kind !== 'audio' && c.kind !== 'text' && s.time >= c.start && s.time < clipEnd(c))
    .sort((a, b) => p.timeline.tracks.findIndex((t) => t.id === b.trackId) - p.timeline.tracks.findIndex((t) => t.id === a.trackId));
  return visual[0]?.id ?? null;
}
