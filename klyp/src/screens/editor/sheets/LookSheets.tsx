import { useEffect, useState } from 'react';
import { Activity, Copy, Droplet, FlipHorizontal2, Grid3x3, Layers, RotateCcw, Sun, Vibrate, Zap, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react';
import { Panel, EmptyHint } from '../Panel';
import { useEditor } from '../../../store/editor';
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, EFFECTS, FILTERS } from '../../../engine/catalog';
import { Compositor } from '../../../engine/compositor';
import type { Layer } from '../../../engine/scene';
import type { Clip, ColorAdjust, EffectType } from '../../../types/project';
import { Slider } from '../../../components/ui/Slider';
import { Button, cx, IconButton, Label } from '../../../components/ui/primitives';
import { useClipEdit, useSelected, signed, pct } from './common';
import { uid } from '../../../lib/util';
import { toast } from '../../../store/ui';

function NeedsVisual({ title }: { title: string }) {
  return (
    <Panel title={title}>
      <EmptyHint>Select a video or photo clip first.</EmptyHint>
    </Panel>
  );
}

// ───────────────────────────── Effects ─────────────────────────────

const FX_ICON: Record<EffectType, LucideIcon> = {
  blur: Droplet,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  pulse: Activity,
  shake: Vibrate,
  rgbSplit: Layers,
  glitch: Zap,
  flash: Sun,
  mirror: FlipHorizontal2,
  pixelate: Grid3x3,
};

export function EffectsSheet() {
  const sel = useSelected();
  const edit = useClipEdit(sel?.id);
  if (!sel || (sel.kind !== 'video' && sel.kind !== 'image')) return <NeedsVisual title="Effects" />;
  const applied = new Map(sel.effects.map((e) => [e.type, e]));
  const toggle = (type: EffectType, amount: number) =>
    edit.commit((c) => {
      if (c.effects.some((e) => e.type === type)) c.effects = c.effects.filter((e) => e.type !== type);
      else c.effects.push({ id: uid('fx'), type, amount });
    });
  return (
    <Panel
      title="Effects"
      actions={
        sel.effects.length > 0 && (
          <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => edit.commit((c) => void (c.effects = []))}>
            Clear
          </Button>
        )
      }
    >
      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
        {EFFECTS.map((fx) => {
          const on = applied.has(fx.type);
          const Icon = FX_ICON[fx.type];
          return (
            <button
              key={fx.type}
              onClick={() => toggle(fx.type, fx.amount)}
              className={cx('flex aspect-square flex-col items-center justify-center gap-1 rounded-lg px-1 transition-colors', on ? 'bg-volt-soft text-volt-ink ring-1 ring-inset ring-volt/60' : 'bg-ink-850 text-fg hover:bg-ink-800')}
              title={fx.desc}
            >
              <Icon size={20} strokeWidth={1.7} />
              <span className="text-center text-[10.5px] font-medium leading-tight">{fx.name}</span>
            </button>
          );
        })}
      </div>
      {sel.effects.length > 0 && (
        <div className="mt-4">
          <Label>Intensity</Label>
          {sel.effects.map((e) => (
            <Slider
              key={e.id}
              label={EFFECTS.find((x) => x.type === e.type)?.name ?? e.type}
              value={e.amount}
              min={0}
              max={1}
              format={pct}
              onStart={edit.start}
              onEnd={edit.end}
              onChange={(v) => edit.live((c) => void (c.effects.find((x) => x.id === e.id)!.amount = v))}
            />
          ))}
        </div>
      )}
    </Panel>
  );
}

// ───────────────────────────── Filters ─────────────────────────────

function useFilterThumbs(clip: Clip | null) {
  const asset = useEditor((s) => (clip?.assetId ? s.assets[clip.assetId] : undefined));
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!asset?.poster) return;
    let cancelled = false;
    (async () => {
      const img = new Image();
      img.src = asset.poster!;
      await img.decode().catch(() => {});
      if (cancelled || !img.naturalWidth) return;
      const bmp = await createImageBitmap(img);
      const cv = document.createElement('canvas');
      let comp: Compositor;
      try {
        comp = new Compositor(cv);
      } catch {
        return;
      }
      comp.resize(112, 112);
      const out: Record<string, string> = {};
      for (const f of FILTERS) {
        const c: Clip = { ...clip!, filter: { id: f.id, intensity: 1 }, color: { ...DEFAULT_COLOR }, effects: [], chroma: { ...clip!.chroma, enabled: false }, transform: { ...DEFAULT_TRANSFORM } };
        const layer: Layer = { clip: c, local: 0, sourceTime: 0, transform: { ...DEFAULT_TRANSFORM }, opacity: 1, blur: 0, rgbSplit: 0, glitch: 0, pixelate: 0, mirror: false, overlay: [0, 0, 0, 0], reveal: 1, cover: true, time: 0 };
        comp.render([layer], () => ({ image: bmp, width: bmp.width, height: bmp.height, key: 'thumb', dynamic: false }), '#000000');
        out[f.id] = cv.toDataURL('image/jpeg', 0.8);
      }
      comp.destroy();
      bmp.close();
      if (!cancelled) setThumbs(out);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset?.poster]);
  return thumbs;
}

export function FiltersSheet() {
  const sel = useSelected();
  const edit = useClipEdit(sel?.id);
  const thumbs = useFilterThumbs(sel && sel.kind !== 'text' && sel.kind !== 'audio' ? sel : null);
  if (!sel || (sel.kind !== 'video' && sel.kind !== 'image')) return <NeedsVisual title="Filters" />;
  return (
    <Panel
      title="Filters"
      actions={
        <IconButton
          icon={Copy}
          label="Apply to all clips"
          size={34}
          iconSize={17}
          onClick={() => {
            useEditor.getState().commit((tl) => tl.clips.forEach((c) => (c.kind === 'video' || c.kind === 'image') && (c.filter = { ...sel.filter })));
            toast('Filter applied to all clips', 'success');
          }}
        />
      }
    >
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {FILTERS.map((f) => {
          const on = sel.filter.id === f.id;
          return (
            <button key={f.id} onClick={() => edit.commit((c) => void (c.filter = { id: f.id, intensity: on ? c.filter.intensity : 1 }))} className="w-[68px] shrink-0 text-center">
              <div className={cx('aspect-square overflow-hidden rounded-lg', on ? 'ring-2 ring-white ring-offset-2 ring-offset-ink-900' : 'ring-1 ring-white/5')}>
                {thumbs[f.id] ? <img src={thumbs[f.id]} alt="" className="h-full w-full object-cover" /> : <div className="h-full w-full" style={{ background: f.swatch }} />}
              </div>
              <div className={cx('mt-1.5 truncate text-[10.5px] font-medium', on ? 'text-fg' : 'text-fg-muted')}>{f.name}</div>
            </button>
          );
        })}
      </div>
      {sel.filter.id !== 'none' && (
        <div className="mt-3">
          <Slider label="Intensity" value={sel.filter.intensity} min={0} max={1} format={pct} reset={1} onStart={edit.start} onEnd={edit.end} onChange={(v) => edit.live((c) => void (c.filter.intensity = v))} />
        </div>
      )}
    </Panel>
  );
}

// ───────────────────────────── Adjust ─────────────────────────────

const GROUPS: { title: string; items: { key: keyof ColorAdjust; label: string; min: number; max: number; bipolar: boolean }[] }[] = [
  {
    title: 'Light',
    items: [
      { key: 'exposure', label: 'Exposure', min: -2, max: 2, bipolar: true },
      { key: 'brightness', label: 'Brightness', min: -1, max: 1, bipolar: true },
      { key: 'contrast', label: 'Contrast', min: -1, max: 1, bipolar: true },
      { key: 'highlights', label: 'Highlights', min: -1, max: 1, bipolar: true },
      { key: 'shadows', label: 'Shadows', min: -1, max: 1, bipolar: true },
    ],
  },
  {
    title: 'Colour',
    items: [
      { key: 'saturation', label: 'Saturation', min: -1, max: 1, bipolar: true },
      { key: 'temperature', label: 'Temperature', min: -1, max: 1, bipolar: true },
      { key: 'tint', label: 'Tint', min: -1, max: 1, bipolar: true },
    ],
  },
  {
    title: 'Detail',
    items: [
      { key: 'sharpen', label: 'Sharpen', min: 0, max: 1, bipolar: false },
      { key: 'vignette', label: 'Vignette', min: 0, max: 1, bipolar: false },
      { key: 'grain', label: 'Grain', min: 0, max: 1, bipolar: false },
    ],
  },
];

export function AdjustSheet() {
  const sel = useSelected();
  const edit = useClipEdit(sel?.id);
  if (!sel || (sel.kind !== 'video' && sel.kind !== 'image')) return <NeedsVisual title="Adjust" />;
  const changed = (Object.keys(DEFAULT_COLOR) as (keyof ColorAdjust)[]).some((k) => sel.color[k] !== DEFAULT_COLOR[k]);
  return (
    <Panel
      title="Adjust"
      actions={
        <>
          <IconButton
            icon={Copy}
            label="Apply to all clips"
            size={34}
            iconSize={17}
            onClick={() => {
              useEditor.getState().commit((tl) => tl.clips.forEach((c) => (c.kind === 'video' || c.kind === 'image') && (c.color = { ...sel.color })));
              toast('Adjustments applied to all clips', 'success');
            }}
          />
          {changed && <IconButton icon={RotateCcw} label="Reset adjustments" size={34} iconSize={17} onClick={() => edit.commit((c) => void (c.color = { ...DEFAULT_COLOR }))} />}
        </>
      }
    >
      {GROUPS.map((g) => (
        <div key={g.title} className="mb-3">
          <Label>{g.title}</Label>
          {g.items.map((it) => (
            <Slider
              key={it.key}
              label={it.label}
              value={sel.color[it.key]}
              min={it.min}
              max={it.max}
              origin={it.bipolar ? 0 : undefined}
              reset={0}
              format={it.key === 'exposure' ? (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}` : it.bipolar ? signed : pct}
              onStart={edit.start}
              onEnd={edit.end}
              onChange={(v) => edit.live((c) => void (c.color[it.key] = v))}
            />
          ))}
        </div>
      ))}
    </Panel>
  );
}
