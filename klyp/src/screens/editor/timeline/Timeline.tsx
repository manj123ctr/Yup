import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Eye, EyeOff, Lock, Music2, Plus, Trash2, Type, Unlock, Video, Volume2, VolumeX } from 'lucide-react';
import type { Clip, Track } from '../../../types/project';
import { isMain as isMainTrack, mainTrack, useEditor } from '../../../store/editor';
import { clipEnd } from '../../../engine/scene';
import { ClipView } from './ClipView';
import { pause, seek, usePanel } from '../runtime';
import { ActionSheet } from '../../../components/ui/Overlay';
import { cx } from '../../../components/ui/primitives';
import { clamp, haptic } from '../../../lib/util';

const RULER_H = 26;
const HEADER_W = 44;
const GAP = 6;
const LONG_PRESS = 360;

export const trackHeight = (t: Track, main: boolean) => (main ? 58 : t.kind === 'video' ? 46 : t.kind === 'audio' ? 40 : 30);

/** Display order: text (top-most first), overlays (top-most first), main, audio. */
function displayTracks(tracks: Track[]) {
  const vids = tracks.filter((t) => t.kind === 'video');
  const texts = tracks.filter((t) => t.kind === 'text');
  const audio = tracks.filter((t) => t.kind === 'audio');
  return [...texts.reverse(), ...vids.slice(1).reverse(), vids[0], ...audio].filter(Boolean);
}

function niceStep(pps: number) {
  const steps = [1 / 30, 1 / 15, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  return steps.find((s) => s * pps >= 64) ?? 600;
}

function labelFor(t: number, step: number) {
  if (step < 1) {
    const s = Math.floor(t);
    const frac = t - s;
    if (frac < 1e-3) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    return `${Math.round(frac * 30)}f`;
  }
  const m = Math.floor(t / 60);
  return `${m}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
}

type Gesture =
  | { kind: 'none' }
  | { kind: 'pending'; clip: Clip; id: number; x0: number; y0: number; timer: ReturnType<typeof setTimeout> | null; mouse: boolean }
  | { kind: 'move'; clip: Clip; id: number; grab: number }
  | { kind: 'trim'; clip: Clip; id: number; edge: 'start' | 'end'; grab: number }
  | { kind: 'pinch'; d0: number; pps0: number };

interface Ghost {
  clip: Clip;
  start: number;
  trackId: string;
  insertAt?: number;
}

export function Timeline({ onAddMedia }: { onAddMedia: () => void }) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const pps = useEditor((s) => s.pxPerSec);
  const selectedId = useEditor((s) => s.selectedId);
  const openPanel = usePanel((s) => s.open);
  const scroller = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLCanvasElement>(null);
  const [vw, setVw] = useState(360);
  const [scrollTop, setScrollTop] = useState(0);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [trackMenu, setTrackMenu] = useState<Track | null>(null);
  const gesture = useRef<Gesture>({ kind: 'none' });
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const autoScroll = useRef(0);

  const { tracks, clips } = project.timeline;
  const main = mainTrack(project.timeline);
  const ordered = useMemo(() => displayTracks(tracks), [tracks]);
  const rows = useMemo(() => {
    let y = RULER_H + 4;
    return ordered.map((t) => {
      const h = trackHeight(t, t.id === main.id);
      const r = { track: t, top: y, height: h };
      y += h + GAP;
      return r;
    });
  }, [ordered, main.id]);
  const contentH = (rows.at(-1)?.top ?? RULER_H) + (rows.at(-1)?.height ?? 0) + 40;
  const pad = vw / 2;
  const duration = project.duration;
  const contentW = Math.max(vw + 1, duration * pps + vw);

  // ── viewport size ──
  useLayoutEffect(() => {
    const el = scroller.current!;
    const ro = new ResizeObserver(() => setVw(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── ruler ──
  const drawRuler = useCallback(() => {
    const cv = ruler.current;
    const el = scroller.current;
    if (!cv || !el) return;
    const s = useEditor.getState();
    const p = s.pxPerSec;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = el.clientWidth;
    if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
    cv.height = Math.round(RULER_H * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, RULER_H);
    const step = niceStep(p);
    const minor = step / (step >= 1 ? 5 : step === 0.5 ? 5 : 2);
    const left = el.scrollLeft - w / 2;
    const t0 = Math.max(0, Math.floor(left / p / minor) * minor);
    const t1 = (left + w) / p;
    ctx.font = '500 10px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    for (let t = t0; t <= t1 + minor; t += minor) {
      const x = Math.round(t * p - left) + 0.5;
      const isMajor = Math.abs(t / step - Math.round(t / step)) < 1e-4;
      ctx.fillStyle = isMajor ? '#6E6E79' : '#3A3A43';
      ctx.fillRect(x, isMajor ? RULER_H - 9 : RULER_H - 5, 1, isMajor ? 9 : 5);
      if (isMajor) {
        ctx.fillStyle = '#8A8A95';
        ctx.fillText(labelFor(Math.round(t * 1000) / 1000, step), x + 4, 5);
      }
    }
  }, []);

  // ── time ⇄ scroll sync ──
  const expected = useRef(0);
  const syncScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const s = useEditor.getState();
    const x = Math.round(s.time * s.pxPerSec);
    if (Math.abs(el.scrollLeft - x) >= 1) {
      expected.current = x;
      el.scrollLeft = x;
    }
    drawRuler();
  }, [drawRuler]);

  useEffect(() => {
    syncScroll();
    return useEditor.subscribe((s, prev) => {
      if (s.time !== prev.time || s.pxPerSec !== prev.pxPerSec) syncScroll();
    });
  }, [syncScroll]);
  useLayoutEffect(() => {
    syncScroll();
  }, [vw, contentW, syncScroll]);

  const onScroll = () => {
    const el = scroller.current!;
    if (el.scrollTop !== scrollTop) setScrollTop(el.scrollTop);
    drawRuler();
    if (Math.abs(el.scrollLeft - expected.current) < 1.5) return;
    expected.current = el.scrollLeft;
    const s = useEditor.getState();
    if (s.playing) pause();
    seek(el.scrollLeft / s.pxPerSec);
  };

  // ── helpers ──
  const timeAtX = (clientX: number) => {
    const el = scroller.current!;
    const r = el.getBoundingClientRect();
    return (clientX - r.left + el.scrollLeft - pad) / useEditor.getState().pxPerSec;
  };
  const rowAtY = (clientY: number) => {
    const el = scroller.current!;
    const r = el.getBoundingClientRect();
    const y = clientY - r.top + el.scrollTop;
    return rows.find((row) => y >= row.top - GAP / 2 && y < row.top + row.height + GAP / 2);
  };
  const snapPoints = (exclude: string) => {
    const s = useEditor.getState();
    const pts = [0, s.time];
    for (const c of s.project!.timeline.clips) {
      if (c.id === exclude) continue;
      pts.push(c.start, clipEnd(c));
    }
    return pts;
  };
  const snap = (t: number, pts: number[]) => {
    const thr = 9 / useEditor.getState().pxPerSec;
    let best: number | null = null;
    for (const p of pts) if (Math.abs(p - t) < thr && (best === null || Math.abs(p - t) < Math.abs(best - t))) best = p;
    return best;
  };

  // ── drag / trim ──
  const updateMove = (clientX: number, clientY: number) => {
    const g = gesture.current;
    if (g.kind !== 'move') return;
    const c = g.clip;
    let start = Math.max(0, timeAtX(clientX) - g.grab);
    const pts = snapPoints(c.id);
    const sStart = snap(start, pts);
    const sEnd = snap(start + c.duration, pts);
    let snapped: number | null = null;
    if (sStart !== null) {
      start = sStart;
      snapped = sStart;
    } else if (sEnd !== null) {
      start = sEnd - c.duration;
      snapped = sEnd;
    }
    const row = rowAtY(clientY);
    const kind = c.kind === 'audio' ? 'audio' : c.kind === 'text' ? 'text' : 'video';
    const trackId = row && row.track.kind === kind && !row.track.locked ? row.track.id : ghost?.trackId ?? c.trackId;
    let insertAt: number | undefined;
    if (trackId === main.id) {
      const others = clips.filter((o) => o.trackId === main.id && o.id !== c.id).sort((a, b) => a.start - b.start);
      const centre = start + c.duration / 2;
      let acc = 0;
      for (const o of others) {
        if (centre < acc + o.duration / 2) break;
        acc += o.duration;
      }
      insertAt = acc;
    }
    setSnapAt((prev) => {
      if (snapped !== null && prev !== snapped) haptic(5);
      return snapped;
    });
    setGhost({ clip: c, start, trackId, insertAt });
  };

  const updateTrim = (clientX: number) => {
    const g = gesture.current;
    if (g.kind !== 'trim') return;
    let t = timeAtX(clientX) - g.grab;
    const s = snap(t, snapPoints(g.clip.id));
    if (s !== null) t = s;
    setSnapAt((prev) => {
      if (s !== null && prev !== s) haptic(5);
      return s;
    });
    useEditor.getState().trimClip(g.clip.id, g.edge, t, true, g.clip);
  };

  // Auto-scroll when dragging near the edges.
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const g = gesture.current;
      const el = scroller.current;
      const p = lastPointer.current;
      if (el && p && (g.kind === 'move' || g.kind === 'trim')) {
        const r = el.getBoundingClientRect();
        const edge = 44;
        let v = 0;
        if (p.x < r.left + edge) v = -((r.left + edge - p.x) / edge) * 12;
        else if (p.x > r.right - edge) v = ((p.x - (r.right - edge)) / edge) * 12;
        autoScroll.current = v;
        if (v) {
          el.scrollLeft += v;
          if (g.kind === 'move') updateMove(p.x, p.y);
          else updateTrim(p.x);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });

  const endGesture = () => {
    const g = gesture.current;
    if (g.kind === 'pending' && g.timer) clearTimeout(g.timer);
    gesture.current = { kind: 'none' };
    lastPointer.current = null;
    setSnapAt(null);
  };

  const onClipDown = useCallback(
    (e: React.PointerEvent, clip: Clip) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const track = useEditor.getState().project!.timeline.tracks.find((t) => t.id === clip.trackId);
      const mouse = e.pointerType === 'mouse';
      const id = e.pointerId;
      const target = e.currentTarget as HTMLElement;
      const startMove = () => {
        if (track?.locked) return;
        pause();
        haptic(12);
        try {
          target.setPointerCapture(id);
        } catch {
          /* ignore */
        }
        gesture.current = { kind: 'move', clip, id, grab: timeAtX(e.clientX) - clip.start };
        useEditor.getState().select(clip.id);
        setGhost({ clip, start: clip.start, trackId: clip.trackId });
      };
      gesture.current = { kind: 'pending', clip, id, x0: e.clientX, y0: e.clientY, mouse, timer: mouse ? null : setTimeout(startMove, LONG_PRESS) };
      if (mouse) (gesture.current as { start?: () => void }).start = startMove;
      lastPointer.current = { x: e.clientX, y: e.clientY };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, pad],
  );

  const onTrimDown = useCallback(
    (e: React.PointerEvent, clip: Clip, edge: 'start' | 'end') => {
      e.stopPropagation();
      pause();
      const st = useEditor.getState();
      st.checkpoint();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const edgeT = edge === 'start' ? clip.start : clipEnd(clip);
      gesture.current = { kind: 'trim', clip: structuredClone(clip), id: e.pointerId, edge, grab: timeAtX(e.clientX) - edgeT };
      lastPointer.current = { x: e.clientX, y: e.clientY };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pad],
  );

  // Pointer tracking at the container level (captured pointers bubble here).
  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    lastPointer.current = { x: e.clientX, y: e.clientY };
    if (g.kind === 'pending' && g.id === e.pointerId) {
      const d = Math.hypot(e.clientX - g.x0, e.clientY - g.y0);
      if (g.mouse && d > 4) (g as { start?: () => void }).start?.();
      else if (!g.mouse && d > 8) endGesture(); // it's a scroll
    } else if (g.kind === 'move' && g.id === e.pointerId) updateMove(e.clientX, e.clientY);
    else if (g.kind === 'trim' && g.id === e.pointerId) updateTrim(e.clientX);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    const st = useEditor.getState();
    if (g.kind === 'pending' && g.id === e.pointerId) {
      st.select(st.selectedId === g.clip.id ? null : g.clip.id);
      endGesture();
    } else if (g.kind === 'move' && g.id === e.pointerId) {
      if (ghost && (ghost.start !== g.clip.start || ghost.trackId !== g.clip.trackId)) st.moveClip(g.clip.id, ghost.start, ghost.trackId);
      setGhost(null);
      endGesture();
    } else if (g.kind === 'trim' && g.id === e.pointerId) {
      st.settle();
      endGesture();
    }
  };

  const onPointerCancel = (e: React.PointerEvent) => {
    const g = gesture.current;
    if ((g.kind === 'move' || g.kind === 'pending' || g.kind === 'trim') && g.id === e.pointerId) {
      if (g.kind === 'trim') useEditor.getState().settle();
      setGhost(null);
      endGesture();
    }
  };

  // Block native scrolling while dragging; pinch to zoom.
  useEffect(() => {
    const el = scroller.current!;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const g = gesture.current;
        if (g.kind === 'pending' && g.timer) clearTimeout(g.timer);
        const [a, b] = [e.touches[0], e.touches[1]];
        gesture.current = { kind: 'pinch', d0: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), pps0: useEditor.getState().pxPerSec };
        setGhost(null);
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      const g = gesture.current;
      if (g.kind === 'move' || g.kind === 'trim') e.preventDefault();
      else if (g.kind === 'pinch' && e.touches.length === 2) {
        e.preventDefault();
        const [a, b] = [e.touches[0], e.touches[1]];
        const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        useEditor.getState().setZoom(g.pps0 * (d / Math.max(20, g.d0)));
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (gesture.current.kind === 'pinch' && e.touches.length < 2) gesture.current = { kind: 'none' };
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const s = useEditor.getState();
        s.setZoom(s.pxPerSec * Math.exp(-e.deltaY * 0.01));
      }
    };
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  // ── render ──
  const byTrack = useMemo(() => {
    const m = new Map<string, Clip[]>();
    for (const c of clips) m.set(c.trackId, [...(m.get(c.trackId) ?? []), c]);
    return m;
  }, [clips]);

  const mainRow = rows.find((r) => r.track.id === main.id);
  const mainEnd = (byTrack.get(main.id) ?? []).reduce((m, c) => Math.max(m, clipEnd(c)), 0);

  const headerIcon = (t: Track) => {
    const isMain = t.id === main.id;
    if (t.kind === 'audio') return t.muted ? VolumeX : Music2;
    if (t.kind === 'text') return t.hidden ? EyeOff : Type;
    if (isMain) return t.muted ? VolumeX : Video;
    return t.hidden ? EyeOff : Video;
  };

  return (
    <div className="relative min-h-0 flex-1 select-none-all bg-ink-950">
      <div
        ref={scroller}
        onScroll={onScroll}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClick={(e) => {
          if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.row) useEditor.getState().select(null);
        }}
        className="no-scrollbar absolute inset-0 overflow-auto overscroll-contain"
      >
        <div className="relative" style={{ width: contentW, height: contentH }} data-row="1">
          <canvas ref={ruler} className="pointer-events-none sticky left-0 top-0 z-20 block bg-ink-950" style={{ width: vw, height: RULER_H }} />
          {rows.map(({ track, top, height }) => {
            const isMain = track.id === main.id;
            const list = byTrack.get(track.id) ?? [];
            const Icon = headerIcon(track);
            return (
              <div key={track.id} data-row="1" className={cx('absolute left-0', track.hidden && 'opacity-50')} style={{ top, height, width: contentW }}>
                {list.map((c) => (
                  <ClipView
                    key={c.id}
                    clip={c}
                    asset={c.assetId ? assets[c.assetId] : undefined}
                    left={pad + c.start * pps}
                    width={c.duration * pps}
                    height={height}
                    selected={c.id === selectedId}
                    dim={ghost?.clip.id === c.id}
                    isMain={isMain}
                    pps={pps}
                    onPointerDown={onClipDown}
                    onTrimDown={onTrimDown}
                  />
                ))}
                {/* transition junctions */}
                {track.kind === 'video' &&
                  list
                    .filter((c) => list.some((o) => o.id !== c.id && Math.abs(clipEnd(o) - c.start) < 0.05) && c.duration * pps > 28)
                    .map((c) => (
                      <button
                        key={'tr' + c.id}
                        aria-label="Transition"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => openPanel('transition', c.id)}
                        className={cx(
                          'absolute top-1/2 z-[5] flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[4px] border transition-colors',
                          c.transitionIn ? 'border-volt bg-volt text-white' : 'border-white/30 bg-ink-900/90 text-fg-muted hover:text-fg',
                        )}
                        style={{ left: pad + c.start * pps }}
                      >
                        <ArrowLeftRight size={11} strokeWidth={2.2} />
                      </button>
                    ))}
                {/* sticky header */}
                <button
                  className="sticky left-0 z-[6] flex h-full items-center justify-center bg-gradient-to-r from-ink-950 via-ink-950/95 to-transparent text-fg-muted"
                  style={{ width: HEADER_W }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setTrackMenu(track)}
                  aria-label={`${track.name} track options`}
                >
                  <span className={cx('flex h-7 w-7 items-center justify-center rounded-md', isMain ? 'bg-ink-800' : '')}>
                    <Icon size={15} strokeWidth={1.8} />
                  </span>
                  {track.locked && <Lock size={9} className="absolute bottom-1 right-2" />}
                </button>
              </div>
            );
          })}
          {/* ghost while moving */}
          {ghost && (
            <>
              {(() => {
                const row = rows.find((r) => r.track.id === ghost.trackId);
                if (!row) return null;
                return (
                  <div
                    className="pointer-events-none absolute z-30 rounded-[5px] border-2 border-white bg-white/15 shadow-xl shadow-black/50"
                    style={{ left: pad + ghost.start * pps, top: row.top, width: ghost.clip.duration * pps, height: row.height }}
                  />
                );
              })()}
              {ghost.insertAt !== undefined && mainRow && (
                <div className="pointer-events-none absolute z-30 w-[3px] -translate-x-1/2 rounded bg-volt" style={{ left: pad + ghost.insertAt * pps, top: mainRow.top - 3, height: mainRow.height + 6 }} />
              )}
            </>
          )}
          {snapAt !== null && <div className="pointer-events-none absolute bottom-0 z-30 w-px bg-volt" style={{ left: pad + snapAt * pps, top: RULER_H }} />}
        </div>
      </div>

      {/* playhead */}
      <div className="pointer-events-none absolute bottom-0 left-1/2 top-0 z-30 w-0">
        <div className="absolute -left-[5px] top-[3px] h-[10px] w-[10px] rounded-[2px] bg-white" />
        <div className="absolute -left-px top-[8px] bottom-0 w-[2px] bg-white shadow-[0_0_6px_rgba(0,0,0,.7)]" />
      </div>

      {/* add media to main track */}
      {mainRow && (
        <button
          onClick={onAddMedia}
          aria-label="Add media"
          className="absolute right-3 z-30 flex h-9 w-9 items-center justify-center rounded-lg bg-fg text-ink-950 shadow-lg shadow-black/40 transition-transform active:scale-95"
          style={{ top: clamp(mainRow.top - scrollTop + (mainRow.height - 36) / 2, RULER_H, 9999) }}
        >
          <Plus size={20} strokeWidth={2.2} />
        </button>
      )}
      {mainEnd === 0 && mainRow && (
        <div className="pointer-events-none absolute z-10 text-xs text-fg-faint" style={{ left: `calc(50% + 14px)`, top: mainRow.top - scrollTop + mainRow.height / 2 - 8 }}>
          Tap + to add clips
        </div>
      )}

      <ActionSheet
        open={!!trackMenu}
        onClose={() => setTrackMenu(null)}
        title={trackMenu?.name}
        actions={
          trackMenu
            ? [
                ...(trackMenu.kind !== 'text'
                  ? [{ label: trackMenu.muted ? 'Unmute track' : 'Mute track', icon: trackMenu.muted ? Volume2 : VolumeX, onSelect: () => useEditor.getState().updateTrack(trackMenu.id, { muted: !trackMenu.muted }) }]
                  : []),
                ...(trackMenu.kind !== 'audio'
                  ? [{ label: trackMenu.hidden ? 'Show track' : 'Hide track', icon: trackMenu.hidden ? Eye : EyeOff, onSelect: () => useEditor.getState().updateTrack(trackMenu.id, { hidden: !trackMenu.hidden }) }]
                  : []),
                { label: trackMenu.locked ? 'Unlock track' : 'Lock track', icon: trackMenu.locked ? Unlock : Lock, onSelect: () => useEditor.getState().updateTrack(trackMenu.id, { locked: !trackMenu.locked }) },
                {
                  label: isMainTrack(project.timeline, trackMenu.id) ? 'Clear main track' : 'Delete track',
                  icon: Trash2,
                  danger: true,
                  onSelect: () => useEditor.getState().deleteTrack(trackMenu.id),
                },
              ]
            : []
        }
      />
    </div>
  );
}
