import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ImagePlus, Minimize2, Pause, Pipette, Play } from 'lucide-react';
import { PreviewEngine } from '../../engine/preview';
import { selectedClip, useEditor } from '../../store/editor';
import { evaluateLayers, clipEnd, propAt, type Layer } from '../../engine/scene';
import { layerGeometry } from '../../engine/compositor';
import { measureText } from '../../engine/textRenderer';
import { onFontsChanged } from '../../lib/fonts';
import { clamp, formatTime, haptic } from '../../lib/util';
import { runtime, pause, togglePlay, usePanel } from './runtime';
import { toast } from '../../store/ui';
import { cx } from '../../components/ui/primitives';

const QUALITY_SCALE = { full: 1, balanced: 0.75, performance: 0.5 } as const;

interface Geo {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
}

function geometryFor(layer: Layer, boxW: number, boxH: number): Geo | null {
  const s = useEditor.getState();
  const c = layer.clip;
  let sw: number, sh: number;
  if (c.kind === 'text') {
    const m = measureText(c.text!, Math.min(boxW, boxH));
    sw = m.width;
    sh = m.height;
  } else {
    const a = c.assetId ? s.assets[c.assetId] : undefined;
    if (!a || !a.width) return null;
    sw = a.width;
    sh = a.height;
  }
  return layerGeometry(layer, sw, sh, boxW, boxH, c.kind === 'text');
}

function inside(g: Geo, x: number, y: number, pad = 0) {
  const dx = x - g.cx;
  const dy = y - g.cy;
  const cos = Math.cos(-g.rot);
  const sin = Math.sin(-g.rot);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= g.w / 2 + pad && Math.abs(ly) <= g.h / 2 + pad;
}

type Gesture =
  | { kind: 'idle' }
  | { kind: 'tap'; x: number; y: number; id: number }
  | { kind: 'move'; clipId: string; x0: number; y0: number; tx0: number; ty0: number; moved: boolean; id: number }
  | { kind: 'pinch'; clipId: string; d0: number; a0: number; s0: number; r0: number }
  | { kind: 'handle'; clipId: string; cx: number; cy: number; d0: number; a0: number; s0: number; r0: number; id: number };

export function Preview({ onAddMedia }: { onAddMedia: () => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const project = useEditor((s) => s.project)!;
  const quality = useEditor((s) => s.previewQuality);
  const hasClips = project.timeline.clips.length > 0;
  const fullscreen = usePanel((s) => s.fullscreen);
  const pickColor = usePanel((s) => s.pickColor);
  const { width: PW, height: PH } = project.settings;

  // Engine lifecycle
  useEffect(() => {
    let engine: PreviewEngine;
    try {
      engine = new PreviewEngine(canvas.current!);
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
      return;
    }
    runtime.engine = engine;
    const s0 = useEditor.getState();
    engine.setProject(s0.project!, s0.assets);
    engine.seekTo(s0.time);
    engine.setFocus(s0.selectedId);
    engine.onTime = (t) => useEditor.setState({ time: t });
    engine.onEnded = () => useEditor.getState().setPlaying(false);
    engine.onError = (m) => toast(m, 'error');
    const unsub = useEditor.subscribe((s, prev) => {
      if (s.project && (s.project !== prev.project || s.assets !== prev.assets)) engine.setProject(s.project, s.assets);
      if (s.selectedId !== prev.selectedId) engine.setFocus(s.selectedId);
    });
    const unfont = onFontsChanged(() => engine.requestRender());
    return () => {
      unsub();
      unfont();
      engine.destroy();
      if (runtime.engine === engine) runtime.engine = null;
    };
  }, []);

  // Fit the canvas box to the available space.
  useLayoutEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const pad = fullscreen ? 0 : 12;
      const aw = Math.max(1, r.width - pad * 2);
      const ah = Math.max(1, r.height - pad * 2);
      const k = Math.min(aw / PW, ah / PH);
      setBox({ w: Math.floor(PW * k), h: Math.floor(PH * k) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [PW, PH, fullscreen]);

  useEffect(() => {
    if (!box.w || !runtime.engine) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const k = QUALITY_SCALE[quality];
    const w = Math.min(PW, box.w * dpr * k);
    const h = (w / PW) * PH;
    runtime.engine.resize(w, h);
  }, [box.w, box.h, quality, PW, PH]);

  // Fullscreen API (falls back to the CSS overlay on iPhone)
  useEffect(() => {
    if (!fullscreen) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      return;
    }
    const el = wrap.current?.parentElement;
    el?.requestFullscreen?.().catch(() => {});
    const onChange = () => !document.fullscreenElement && usePanel.getState().setFullscreen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && usePanel.getState().setFullscreen(false);
    document.addEventListener('fullscreenchange', onChange);
    addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      removeEventListener('keydown', onKey);
    };
  }, [fullscreen]);

  return (
    <div className={cx('relative flex min-h-0 flex-1 flex-col', fullscreen && 'fixed inset-0 z-[55] bg-black')}>
      <div ref={wrap} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <div className="relative" style={{ width: box.w, height: box.h }}>
          <canvas ref={canvas} className="absolute inset-0 h-full w-full bg-black" style={{ width: box.w, height: box.h }} />
          {!fullscreen && <Interaction boxW={box.w} boxH={box.h} />}
          {!hasClips && !fullscreen && (
            <button onClick={onAddMedia} className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-fg-muted transition-colors hover:text-fg">
              <ImagePlus size={26} strokeWidth={1.5} />
              <span className="text-sm font-medium">Add media</span>
              <span className="text-2xs text-fg-faint">Videos, photos and audio</span>
            </button>
          )}
          {pickColor && (
            <div className="pointer-events-none absolute left-1/2 top-2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/75 px-3 py-1.5 text-2xs font-medium">
              <Pipette size={13} /> Tap the colour to remove
            </div>
          )}
        </div>
      </div>
      {fullscreen && <FullscreenControls />}
    </div>
  );
}

function FullscreenControls() {
  const playing = useEditor((s) => s.playing);
  const time = useEditor((s) => s.time);
  const dur = useEditor((s) => s.project?.duration ?? 0);
  return (
    <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/80 to-transparent px-4 pb-[calc(var(--sab)+14px)] pt-10">
      <button onClick={togglePlay} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white" aria-label={playing ? 'Pause' : 'Play'}>
        {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="translate-x-px" />}
      </button>
      <span className="tnum text-xs text-white/80">
        {formatTime(time)} / {formatTime(dur)}
      </span>
      <div className="relative h-1 flex-1 overflow-hidden rounded-full bg-white/20">
        <div className="absolute inset-y-0 left-0 bg-white" style={{ width: `${dur ? (time / dur) * 100 : 0}%` }} />
      </div>
      <button onClick={() => usePanel.getState().setFullscreen(false)} className="flex h-10 w-10 items-center justify-center rounded-lg text-white" aria-label="Exit full screen">
        <Minimize2 size={20} />
      </button>
    </div>
  );
}

/** Direct manipulation layer: tap to select, drag to move, pinch / handle to scale & rotate. */
function Interaction({ boxW, boxH }: { boxW: number; boxH: number }) {
  const sel = useEditor(selectedClip);
  const time = useEditor((s) => s.time);
  const playing = useEditor((s) => s.playing);
  const project = useEditor((s) => s.project)!;
  const pickColor = usePanel((s) => s.pickColor);
  const g = useRef<Gesture>({ kind: 'idle' });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [guides, setGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const layerRef = useRef<HTMLDivElement>(null);

  const selLayer = sel && sel.kind !== 'audio' && time >= sel.start && time < clipEnd(sel) ? evaluateLayers(project, time, playing ? null : sel.id).find((l) => l.clip.id === sel.id && !l.cover) : undefined;
  const geo = selLayer ? geometryFor(selLayer, boxW, boxH) : null;
  const locked = sel ? project.timeline.tracks.find((t) => t.id === sel.trackId)?.locked : false;

  const local = (e: { clientX: number; clientY: number }) => {
    const r = layerRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const hitTest = (x: number, y: number): string | null => {
    const s = useEditor.getState();
    const layers = evaluateLayers(s.project!, s.time, s.playing ? null : s.selectedId).filter((l) => !l.cover);
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      const tr = s.project!.timeline.tracks.find((t) => t.id === l.clip.trackId);
      if (tr?.locked) continue;
      const gg = geometryFor(l, boxW, boxH);
      if (gg && inside(gg, x, y, 6)) return l.clip.id;
    }
    return null;
  };

  const apply = (id: string, patch: Partial<Record<'x' | 'y' | 'scale' | 'rotation', number>>) => {
    const st = useEditor.getState();
    for (const [k, v] of Object.entries(patch)) st.setProp(id, k as 'x', v as number, false);
  };

  const onDown = (e: React.PointerEvent) => {
    const p = local(e);
    if (pickColor) {
      const src = runtime.engine?.compositor.canvas as HTMLCanvasElement | undefined;
      if (src) {
        runtime.engine!.render();
        const c = document.createElement('canvas');
        c.width = c.height = 1;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(src, (p.x / boxW) * src.width, (p.y / boxH) * src.height, 1, 1, 0, 0, 1, 1);
        const [r, gg, b] = ctx.getImageData(0, 0, 1, 1).data;
        pickColor('#' + [r, gg, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase());
      }
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, p);
    const st = useEditor.getState();
    if (pointers.current.size === 2 && st.selectedId && (g.current.kind === 'move' || g.current.kind === 'tap')) {
      const [a, b] = [...pointers.current.values()];
      const c = st.project!.timeline.clips.find((x) => x.id === st.selectedId);
      if (!c) return;
      if (g.current.kind === 'tap') {
        pause();
        st.checkpoint();
      }
      const lt = st.time - c.start;
      g.current = {
        kind: 'pinch',
        clipId: c.id,
        d0: Math.hypot(a.x - b.x, a.y - b.y),
        a0: Math.atan2(b.y - a.y, b.x - a.x),
        s0: propAt(c, 'scale', lt),
        r0: propAt(c, 'rotation', lt),
      };
      return;
    }
    if (pointers.current.size > 1) return;
    const hit = hitTest(p.x, p.y);
    if (hit && hit === st.selectedId) {
      pause();
      st.checkpoint();
      const c = st.project!.timeline.clips.find((x) => x.id === hit)!;
      const lt = st.time - c.start;
      g.current = { kind: 'move', clipId: hit, x0: p.x, y0: p.y, tx0: propAt(c, 'x', lt), ty0: propAt(c, 'y', lt), moved: false, id: e.pointerId };
    } else g.current = { kind: 'tap', x: p.x, y: p.y, id: e.pointerId };
  };

  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const gs = g.current;
    if (gs.kind === 'move' && gs.id === e.pointerId) {
      let x = gs.tx0 + (p.x - gs.x0) / boxW;
      let y = gs.ty0 + (p.y - gs.y0) / boxH;
      if (!gs.moved && Math.hypot(p.x - gs.x0, p.y - gs.y0) < 3) return;
      gs.moved = true;
      const sx = Math.abs(x) < 0.012;
      const sy = Math.abs(y) < 0.012;
      if (sx) x = 0;
      if (sy) y = 0;
      if ((sx && !guides.x) || (sy && !guides.y)) haptic(5);
      setGuides({ x: sx, y: sy });
      apply(gs.clipId, { x, y });
    } else if (gs.kind === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      let rot = gs.r0 + ((ang - gs.a0) * 180) / Math.PI;
      const snap = Math.round(rot / 90) * 90;
      if (Math.abs(rot - snap) < 3) rot = snap;
      apply(gs.clipId, { scale: clamp(gs.s0 * (d / Math.max(gs.d0, 1)), 0.05, 20), rotation: rot });
    } else if (gs.kind === 'handle' && gs.id === e.pointerId) {
      const d = Math.hypot(p.x - gs.cx, p.y - gs.cy);
      const ang = Math.atan2(p.y - gs.cy, p.x - gs.cx);
      let rot = gs.r0 + ((ang - gs.a0) * 180) / Math.PI;
      const snap = Math.round(rot / 90) * 90;
      if (Math.abs(rot - snap) < 3) rot = snap;
      apply(gs.clipId, { scale: clamp(gs.s0 * (d / Math.max(gs.d0, 1)), 0.05, 20), rotation: rot });
    }
  };

  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const gs = g.current;
    const st = useEditor.getState();
    if (gs.kind === 'tap' && gs.id === e.pointerId) {
      const p = local(e);
      if (Math.hypot(p.x - gs.x, p.y - gs.y) < 8) {
        const hit = hitTest(p.x, p.y);
        st.select(hit);
      }
      g.current = { kind: 'idle' };
    } else if (gs.kind === 'move' || gs.kind === 'handle') {
      if (gs.id === e.pointerId) {
        st.settle();
        g.current = { kind: 'idle' };
        setGuides({ x: false, y: false });
      }
    } else if (gs.kind === 'pinch' && pointers.current.size < 2) {
      st.settle();
      g.current = { kind: 'idle' };
    }
  };

  const onHandleDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!geo || !sel) return;
    pause();
    const st = useEditor.getState();
    st.checkpoint();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const lt = st.time - sel.start;
    g.current = {
      kind: 'handle',
      clipId: sel.id,
      cx: geo.cx,
      cy: geo.cy,
      d0: Math.hypot(p.x - geo.cx, p.y - geo.cy),
      a0: Math.atan2(p.y - geo.cy, p.x - geo.cx),
      s0: propAt(sel, 'scale', lt),
      r0: propAt(sel, 'rotation', lt),
      id: e.pointerId,
    };
  };

  return (
    <div
      ref={layerRef}
      className={cx('absolute inset-0 select-none-all', pickColor ? 'cursor-crosshair' : geo ? 'cursor-move' : 'cursor-default')}
      style={{ touchAction: 'none' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {guides.x && <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-volt" />}
      {guides.y && <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-volt" />}
      {geo && !pickColor && (
        <div
          className="pointer-events-none absolute border-[1.5px] border-white shadow-[0_0_0_1px_rgba(0,0,0,.35)]"
          style={{ left: geo.cx - geo.w / 2, top: geo.cy - geo.h / 2, width: geo.w, height: geo.h, transform: `rotate(${geo.rot}rad)` }}
        >
          {!locked && (
            <div
              onPointerDown={onHandleDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              className="pointer-events-auto absolute -bottom-3.5 -right-3.5 flex h-7 w-7 cursor-nwse-resize items-center justify-center"
              aria-label="Scale and rotate"
            >
              <span className="h-3.5 w-3.5 rounded-full border-2 border-ink-950 bg-white shadow" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
