import { useState } from 'react';
import { Diamond, Pipette, RotateCcw, RotateCw, Trash2 } from 'lucide-react';
import { Panel, EmptyHint } from '../Panel';
import { useEditor } from '../../../store/editor';
import { allKeyframeTimes, clipEnd, maxTransitionDuration, propAt } from '../../../engine/scene';
import { DEFAULT_CHROMA, DEFAULT_TRANSFORM, FORMATS, SPEED_PRESETS, TRANSITIONS } from '../../../engine/catalog';
import type { Easing, KeyframeProp, TransitionType } from '../../../types/project';
import { Slider } from '../../../components/ui/Slider';
import { Button, ColorRow, cx, IconButton, Label, Segmented, Toggle } from '../../../components/ui/primitives';
import { useClipEdit, useSelected, pct, secs } from './common';
import { seek, usePanel } from '../runtime';
import { AspectGlyph } from '../../home/NewProjectSheet';
import { formatTime } from '../../../lib/util';

function Empty({ title, msg = 'Select a clip first.' }: { title: string; msg?: string }) {
  return (
    <Panel title={title}>
      <EmptyHint>{msg}</EmptyHint>
    </Panel>
  );
}

/** Slider bound to a keyframe-aware property at the playhead. */
function PropSlider({ id, prop, label, min, max, step, format, reset }: { id: string; prop: KeyframeProp; label: string; min: number; max: number; step?: number; format: (v: number) => string; reset: number }) {
  const clip = useSelected()!;
  const time = useEditor((s) => s.time);
  const st = useEditor.getState();
  const local = Math.min(Math.max(0, time - clip.start), clip.duration);
  const v = propAt(clip, prop, local);
  const animated = !!clip.keyframes[prop]?.length;
  return (
    <div className="relative">
      {animated && <Diamond size={9} className="absolute left-[-11px] top-[9px] text-volt-ink" fill="currentColor" />}
      <Slider label={label} value={v} min={min} max={max} step={step} format={format} reset={reset} origin={min < 0 ? 0 : undefined} onStart={() => st.checkpoint()} onEnd={() => st.settle()} onChange={(x) => st.setProp(id, prop, x, false)} />
    </div>
  );
}

export function TransformSheet() {
  const sel = useSelected();
  const assets = useEditor((s) => s.assets);
  const settings = useEditor((s) => s.project!.settings);
  const st = useEditor.getState();
  if (!sel || sel.kind === 'audio') return <Empty title="Transform" />;
  const a = sel.assetId ? assets[sel.assetId] : undefined;
  const fill = () => {
    if (!a?.width) return;
    const W = settings.width;
    const H = settings.height;
    const k = Math.max(W / a.width, H / a.height) / Math.min(W / a.width, H / a.height);
    st.checkpoint();
    st.setProp(sel.id, 'scale', k, false);
    st.setProp(sel.id, 'x', 0, false);
    st.setProp(sel.id, 'y', 0, false);
    st.settle();
  };
  return (
    <Panel
      title="Transform"
      actions={
        <IconButton
          icon={RotateCcw}
          label="Reset transform"
          size={34}
          iconSize={17}
          onClick={() =>
            st.updateClip(sel.id, (c) => {
              c.transform = { ...DEFAULT_TRANSFORM, y: c.text?.caption ? c.transform.y : 0 };
              for (const p of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) delete c.keyframes[p];
            })
          }
        />
      }
    >
      <div className="mb-2 flex gap-2">
        {sel.kind !== 'text' && (
          <>
            <Button size="sm" variant="secondary" onClick={() => (st.checkpoint(), st.setProp(sel.id, 'scale', 1, false), st.setProp(sel.id, 'x', 0, false), st.setProp(sel.id, 'y', 0, false), st.settle())}>
              Fit
            </Button>
            <Button size="sm" variant="secondary" onClick={fill}>
              Fill
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant="secondary"
          icon={RotateCw}
          onClick={() => {
            const r = propAt(sel, 'rotation', Math.max(0, useEditor.getState().time - sel.start));
            st.setProp(sel.id, 'rotation', (Math.round(r / 90) * 90 + 90) % 360);
          }}
        >
          90°
        </Button>
      </div>
      <p className="mb-2 text-2xs text-fg-faint">Tip: drag, pinch and twist directly on the preview. Values with ◆ are keyframed.</p>
      <PropSlider id={sel.id} prop="x" label="Position X" min={-1} max={1} format={(v) => `${Math.round(v * 100)}`} reset={0} step={0.001} />
      <PropSlider id={sel.id} prop="y" label="Position Y" min={-1} max={1} format={(v) => `${Math.round(v * 100)}`} reset={0} step={0.001} />
      <PropSlider id={sel.id} prop="scale" label="Scale" min={0.05} max={4} format={(v) => `${Math.round(v * 100)}%`} reset={1} step={0.005} />
      <PropSlider id={sel.id} prop="rotation" label="Rotation" min={-180} max={180} format={(v) => `${Math.round(v)}°`} reset={0} step={0.5} />
      <PropSlider id={sel.id} prop="opacity" label="Opacity" min={0} max={1} format={(v) => `${Math.round(v * 100)}%`} reset={1} />
    </Panel>
  );
}

export function SpeedSheet() {
  const sel = useSelected();
  const assets = useEditor((s) => s.assets);
  const edit = useClipEdit(sel?.id);
  if (!sel || (sel.kind !== 'video' && sel.kind !== 'audio')) return <Empty title="Speed" msg="Select a video or audio clip." />;
  const a = sel.assetId ? assets[sel.assetId] : undefined;
  const setSpeed = (v: number, live: boolean) => {
    const fn = (c: typeof sel) => {
      const old = c.speed;
      const srcLen = c.duration * old;
      let dur = srcLen / v;
      if (a) dur = Math.min(dur, (a.duration - c.in) / v);
      const k = dur / c.duration;
      for (const arr of Object.values(c.keyframes)) arr?.forEach((f) => (f.t *= k));
      c.speed = v;
      c.duration = Math.max(0.1, dur);
    };
    if (live) edit.live(fn);
    else edit.commit(fn);
  };
  return (
    <Panel title="Speed">
      <Slider label="Speed" value={sel.speed} min={0.25} max={4} step={0.05} format={(v) => `${v.toFixed(2)}×`} reset={1} accent onStart={edit.start} onEnd={edit.end} onChange={(v) => setSpeed(v, true)} />
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {SPEED_PRESETS.map((v) => (
          <button key={v} onClick={() => setSpeed(v, false)} className={cx('h-9 rounded-md text-xs font-medium', Math.abs(sel.speed - v) < 0.01 ? 'bg-volt-soft text-volt-ink ring-1 ring-inset ring-volt/50' : 'bg-ink-850 text-fg-muted hover:text-fg')}>
            {v}×
          </button>
        ))}
      </div>
      <p className="tnum mt-4 text-xs text-fg-muted">
        Duration {formatTime(sel.duration)} · source {formatTime(sel.duration * sel.speed)}
      </p>
      <p className="mt-1 text-2xs text-fg-faint">Audio pitch follows speed, in the preview and the export alike.</p>
    </Panel>
  );
}

export function VolumeSheet() {
  const sel = useSelected();
  const edit = useClipEdit(sel?.id);
  if (!sel || (sel.kind !== 'video' && sel.kind !== 'audio')) return <Empty title="Volume" msg="Select a clip with sound." />;
  const maxFade = Math.min(10, sel.duration / 2);
  return (
    <Panel title="Volume">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm">Mute clip</span>
        <Toggle label="Mute clip" checked={sel.muted} onChange={(v) => edit.commit((c) => void (c.muted = v))} />
      </div>
      <PropSlider id={sel.id} prop="volume" label="Volume" min={0} max={2} format={(v) => `${Math.round(v * 100)}%`} reset={1} />
      <Slider label="Fade in" value={sel.audioFadeIn} min={0} max={maxFade} step={0.05} format={secs} reset={0} onStart={edit.start} onEnd={edit.end} onChange={(v) => edit.live((c) => void (c.audioFadeIn = v))} />
      <Slider label="Fade out" value={sel.audioFadeOut} min={0} max={maxFade} step={0.05} format={secs} reset={0} onStart={edit.start} onEnd={edit.end} onChange={(v) => edit.live((c) => void (c.audioFadeOut = v))} />
      <p className="mt-2 text-2xs text-fg-faint">Use the ◆ button next to the playhead to keyframe volume (ducking, swells).</p>
    </Panel>
  );
}

const EASINGS: { id: Easing; label: string }[] = [
  { id: 'linear', label: 'Linear' },
  { id: 'easeInOut', label: 'Smooth' },
  { id: 'easeIn', label: 'Ease in' },
  { id: 'easeOut', label: 'Ease out' },
  { id: 'hold', label: 'Hold' },
];

export function AnimationSheet() {
  const sel = useSelected();
  const time = useEditor((s) => s.time);
  const edit = useClipEdit(sel?.id);
  if (!sel || (sel.kind !== 'video' && sel.kind !== 'image')) return <Empty title="Animate" />;
  const maxFade = Math.min(5, sel.duration / 2);
  const times = allKeyframeTimes(sel);
  const local = time - sel.start;
  return (
    <Panel title="Animate">
      <Label>Fade</Label>
      <Slider label="Fade in" value={sel.fadeIn} min={0} max={maxFade} step={0.05} format={secs} reset={0} onStart={edit.start} onEnd={edit.end} onChange={(v) => edit.live((c) => void (c.fadeIn = v))} />
      <Slider label="Fade out" value={sel.fadeOut} min={0} max={maxFade} step={0.05} format={secs} reset={0} onStart={edit.start} onEnd={edit.end} onChange={(v) => edit.live((c) => void (c.fadeOut = v))} />
      <div className="mt-4" />
      <Label
        right={
          times.length > 0 && (
            <button className="flex items-center gap-1 text-2xs text-fg-muted hover:text-danger" onClick={() => edit.commit((c) => void (c.keyframes = {}))}>
              <Trash2 size={12} /> Clear all
            </button>
          )
        }
      >
        Keyframes
      </Label>
      {times.length === 0 ? (
        <p className="rounded-lg bg-ink-850 p-3 text-xs leading-relaxed text-fg-muted">
          Move the playhead, then tap <Diamond size={11} className="inline -translate-y-px" /> to set a keyframe. Change position, scale, rotation or opacity at another time and KLYP animates between them.
        </p>
      ) : (
        <div className="-mx-2 flex flex-col gap-1">
          {times.map((t) => {
            const ease = (Object.values(sel.keyframes).flatMap((a) => a ?? []).find((k) => Math.abs(k.t - t) < 1e-3)?.ease ?? 'linear') as Easing;
            const here = Math.abs(local - t) < 1 / 60;
            return (
              <div key={t} className={cx('flex items-center gap-2 rounded-lg px-2 py-1.5', here ? 'bg-ink-800' : 'hover:bg-ink-850')}>
                <button onClick={() => seek(sel.start + t)} className="flex items-center gap-2 text-xs">
                  <Diamond size={12} className="text-volt-ink" fill={here ? 'currentColor' : 'none'} />
                  <span className="tnum w-12 text-left">{formatTime(t, true, useEditor.getState().project!.settings.fps)}</span>
                </button>
                <select
                  value={ease}
                  onChange={(e) =>
                    edit.commit((c) => {
                      for (const arr of Object.values(c.keyframes)) arr?.forEach((k) => Math.abs(k.t - t) < 1e-3 && (k.ease = e.target.value as Easing));
                    })
                  }
                  className="h-8 flex-1 rounded-md bg-ink-850 px-2 text-xs outline-none"
                  aria-label="Easing to next keyframe"
                >
                  {EASINGS.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
                <IconButton
                  icon={Trash2}
                  label="Delete keyframe"
                  size={30}
                  iconSize={14}
                  className="text-fg-faint"
                  onClick={() =>
                    edit.commit((c) => {
                      for (const k of Object.keys(c.keyframes) as KeyframeProp[]) c.keyframes[k] = c.keyframes[k]!.filter((f) => Math.abs(f.t - t) >= 1e-3);
                    })
                  }
                />
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

let cancelPick: (() => void) | null = null;

export function ChromaSheet() {
  const sel = useSelected();
  const edit = useClipEdit(sel?.id);
  const picking = usePanel((s) => !!s.pickColor);
  const setPick = usePanel((s) => s.setPickColor);
  if (!sel || (sel.kind !== 'video' && sel.kind !== 'image')) return <Empty title="Green screen" />;
  const k = sel.chroma;
  const startPick = () => {
    const was = k.enabled;
    edit.start();
    edit.live((c) => void (c.chroma.enabled = false));
    cancelPick = () => {
      edit.live((c) => void (c.chroma.enabled = was));
      edit.end();
    };
    setPick((hex) => {
      cancelPick = null;
      setPick(null);
      edit.live((c) => void (c.chroma = { ...c.chroma, color: hex, enabled: true }));
      edit.end();
    });
  };
  return (
    <Panel
      title="Green screen"
      actions={k.enabled ? <IconButton icon={RotateCcw} label="Reset" size={34} iconSize={17} onClick={() => edit.commit((c) => void (c.chroma = { ...DEFAULT_CHROMA }))} /> : undefined}
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-sm">Remove background colour</span>
        <Toggle label="Enable chroma key" checked={k.enabled} onChange={(v) => edit.commit((c) => void (c.chroma.enabled = v))} />
      </div>
      <Label>Key colour</Label>
      <div className="mb-2 flex items-center gap-2">
        <Button size="sm" variant={picking ? 'primary' : 'secondary'} icon={Pipette} onClick={() => {
            if (picking) {
              setPick(null);
              cancelPick?.();
              cancelPick = null;
            } else startPick();
          }}>
          {picking ? 'Tap the preview…' : 'Pick from preview'}
        </Button>
        <span className="h-7 w-7 rounded-full border border-white/10" style={{ background: k.color }} />
      </div>
      <ColorRow value={k.color} onChange={(v) => edit.commit((c) => void (c.chroma = { ...c.chroma, color: v, enabled: true }))} />
      <div className={cx('mt-2', !k.enabled && 'pointer-events-none opacity-40')}>
        <Slider label="Strength" value={k.similarity} min={0} max={1} format={pct} reset={DEFAULT_CHROMA.similarity} onStart={edit.start} onEnd={edit.end} onChange={(v) => edit.live((c) => void (c.chroma.similarity = v))} />
        <Slider label="Edge softness" value={k.smoothness} min={0} max={1} format={pct} reset={DEFAULT_CHROMA.smoothness} onStart={edit.start} onEnd={edit.end} onChange={(v) => edit.live((c) => void (c.chroma.smoothness = v))} />
        <Slider label="Spill removal" value={k.spill} min={0} max={1} format={pct} reset={DEFAULT_CHROMA.spill} onStart={edit.start} onEnd={edit.end} onChange={(v) => edit.live((c) => void (c.chroma.spill = v))} />
      </div>
      <p className="mt-2 text-2xs text-fg-faint">Put green-screen footage on an overlay track above your background clip.</p>
    </Panel>
  );
}

export function TransitionSheet() {
  const target = usePanel((s) => s.target);
  const project = useEditor((s) => s.project)!;
  const clip = project.timeline.clips.find((c) => c.id === target);
  const st = useEditor.getState();
  const [dur, setDur] = useState(clip?.transitionIn?.duration ?? 0.6);
  if (!clip) return <Empty title="Transition" msg="Tap a ⇄ marker between two clips." />;
  const max = maxTransitionDuration(project.timeline.clips, clip);
  const cur = clip.transitionIn?.type ?? null;
  const pick = (t: TransitionType | null) => {
    st.setTransition(clip.id, t, Math.min(dur, max));
    if (t) seek(Math.max(0, clip.start - 0.4));
  };
  return (
    <Panel
      title="Transition"
      actions={
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            for (const c of project.timeline.clips) if (c.trackId === clip.trackId && c.start > 0.01) st.setTransition(c.id, cur ?? 'crossfade', Math.min(dur, maxTransitionDuration(project.timeline.clips, c)));
          }}
        >
          Apply to all
        </Button>
      }
    >
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
        <button onClick={() => pick(null)} className={cx('h-11 rounded-lg text-xs font-medium', !cur ? 'bg-volt-soft text-volt-ink ring-1 ring-inset ring-volt/50' : 'bg-ink-850 text-fg-muted hover:text-fg')}>
          None
        </button>
        {TRANSITIONS.map((t) => (
          <button key={t.type} onClick={() => pick(t.type)} className={cx('h-11 rounded-lg px-1 text-xs font-medium', cur === t.type ? 'bg-volt-soft text-volt-ink ring-1 ring-inset ring-volt/50' : 'bg-ink-850 text-fg-muted hover:text-fg')}>
            {t.name}
          </button>
        ))}
      </div>
      <div className={cx('mt-3', !cur && 'opacity-40')}>
        <Slider
          label="Duration"
          value={Math.min(dur, max)}
          min={0.1}
          max={max}
          step={0.05}
          format={secs}
          onStart={() => st.checkpoint()}
          onEnd={() => st.settle()}
          onChange={(v) => {
            setDur(v);
            if (cur) st.updateClip(clip.id, (c) => void (c.transitionIn = { type: cur, duration: v }), false);
          }}
        />
      </div>
      <p className="mt-1 text-2xs text-fg-faint">
        Plays over the start of this clip ({formatTime(clip.start)}–{formatTime(Math.min(clipEnd(clip), clip.start + dur))}).
      </p>
    </Panel>
  );
}

export function FormatSheet() {
  const settings = useEditor((s) => s.project!.settings);
  const st = useEditor.getState();
  const current = FORMATS.find((f) => f.w === settings.width && f.h === settings.height)?.id;
  return (
    <Panel title="Format">
      <Label>Canvas</Label>
      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4">
        {FORMATS.map((f) => (
          <button key={f.id} onClick={() => st.updateSettings({ width: f.w, height: f.h })} className={cx('flex w-[72px] shrink-0 flex-col items-center gap-1 rounded-lg py-2', current === f.id ? 'bg-ink-800' : 'hover:bg-ink-850')}>
            <AspectGlyph w={f.w} h={f.h} active={current === f.id} />
            <span className="text-xs font-medium">{f.id}</span>
            <span className="text-[10px] text-fg-faint">{f.label}</span>
          </button>
        ))}
      </div>
      <Label>Background</Label>
      <Segmented
        className="mb-3"
        value={settings.backgroundMode}
        onChange={(v) => st.updateSettings({ backgroundMode: v })}
        options={[
          { value: 'color', label: 'Colour' },
          { value: 'blur', label: 'Blur fill' },
        ]}
      />
      {settings.backgroundMode === 'color' ? (
        <ColorRow value={settings.background} onChange={(v) => st.updateSettings({ background: v })} />
      ) : (
        <p className="text-2xs text-fg-faint">Empty space around the main clip is filled with a blurred copy of it.</p>
      )}
      <div className="mt-4" />
      <Label>Frame rate</Label>
      <Segmented
        value={settings.fps}
        onChange={(v) => st.updateSettings({ fps: v })}
        options={[
          { value: 24, label: '24' },
          { value: 25, label: '25' },
          { value: 30, label: '30' },
          { value: 60, label: '60' },
        ]}
      />
      <p className="tnum mt-3 text-2xs text-fg-faint">
        {settings.width} × {settings.height} · {settings.fps} fps
      </p>
    </Panel>
  );
}
