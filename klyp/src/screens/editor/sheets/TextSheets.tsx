import { useEffect, useMemo, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, CaseUpper, Download, FileUp, Italic, Plus, Trash2, Upload } from 'lucide-react';
import { Panel, Tabs, EmptyHint } from '../Panel';
import { useEditor } from '../../../store/editor';
import { CAPTION_STYLE, DEFAULT_TEXT, FONTS, TEXT_ANIMS, TEXT_PRESETS, makeClip } from '../../../engine/catalog';
import type { TextAnim, TextStyle } from '../../../types/project';
import { Slider } from '../../../components/ui/Slider';
import { Button, ColorRow, cx, IconButton, Label, Segmented } from '../../../components/ui/primitives';
import { useClipEdit, useSelected } from './common';
import { usePanel, seek } from '../runtime';
import { customFonts, ensureFont, onFontsChanged, registerCustomFont } from '../../../lib/fonts';
import { db } from '../../../lib/db';
import { pickFiles } from '../../../lib/pwa';
import { parseSubtitles, toSrt, toVtt } from '../../../engine/subtitles';
import { toast } from '../../../store/ui';
import { clipEnd } from '../../../engine/scene';
import { formatTime } from '../../../lib/util';
import { saveBlob } from '../../../lib/download';

function presetCss(s: Partial<TextStyle>): React.CSSProperties {
  const st = { ...DEFAULT_TEXT, ...s };
  return {
    fontFamily: `"${st.font}", Inter, sans-serif`,
    fontWeight: st.weight,
    fontStyle: st.italic ? 'italic' : 'normal',
    color: st.color,
    textTransform: st.uppercase ? 'uppercase' : 'none',
    letterSpacing: `${st.letterSpacing}em`,
    WebkitTextStroke: st.strokeWidth ? `${Math.max(1, st.strokeWidth * 14)}px ${st.strokeColor}` : undefined,
    paintOrder: 'stroke fill',
    background: st.background ? st.background + Math.round(st.backgroundOpacity * 255).toString(16).padStart(2, '0') : undefined,
    padding: st.background ? '2px 6px' : undefined,
    borderRadius: 4,
    textShadow: st.shadow ? `0 1px ${4 * st.shadow}px rgba(0,0,0,${0.7 * st.shadow})` : undefined,
  };
}

export function TextAddSheet() {
  const open = usePanel((s) => s.open);
  useEffect(() => {
    TEXT_PRESETS.forEach((p) => p.style.font && void ensureFont(p.style.font, p.style.weight ?? 400, !!p.style.italic));
  }, []);
  const add = (style: Partial<TextStyle>) => {
    useEditor.getState().addText({ ...style, content: 'Your text' });
    open('text', 'text');
  };
  return (
    <Panel title="Add text">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {TEXT_PRESETS.map((p) => (
          <button key={p.id} onClick={() => add(p.style)} className="flex aspect-[4/3] flex-col items-center justify-center gap-1 overflow-hidden rounded-lg bg-ink-850 px-1 hover:bg-ink-800">
            <span className="max-w-full truncate text-[17px] leading-tight" style={presetCss(p.style)}>
              {p.style.uppercase ? 'Title' : 'Aa Title'}
            </span>
            <span className="text-2xs text-fg-faint">{p.name}</span>
          </button>
        ))}
      </div>
    </Panel>
  );
}

type TextTab = 'text' | 'style' | 'font' | 'animation';

export function TextEditSheet() {
  const sel = useSelected();
  const initial = usePanel((s) => s.target) as TextTab | null;
  const [tab, setTab] = useState<TextTab>(initial && ['text', 'style', 'font', 'animation'].includes(initial) ? initial : 'text');
  const edit = useClipEdit(sel?.id);
  const [, force] = useState(0);
  useEffect(() => onFontsChanged(() => force((n) => n + 1)), []);
  if (!sel || sel.kind !== 'text' || !sel.text) return <Panel title="Text"><EmptyHint>Select a text clip to edit it.</EmptyHint></Panel>;
  const s = sel.text;
  const set = (patch: Partial<TextStyle>, history = true) => {
    const fn = (c: typeof sel) => {
      c.text = { ...c.text!, ...patch };
      if (patch.content !== undefined) c.name = patch.content.split('\n')[0].slice(0, 40) || 'Text';
    };
    if (history) edit.commit(fn);
    else edit.live(fn);
  };
  const slider = (label: string, key: keyof TextStyle, min: number, max: number, step: number, fmt: (v: number) => string, reset: number) => (
    <Slider label={label} value={s[key] as number} min={min} max={max} step={step} format={fmt} reset={reset} onStart={edit.start} onEnd={edit.end} onChange={(v) => set({ [key]: v } as Partial<TextStyle>, false)} />
  );

  return (
    <Panel
      title="Text"
      padded
      tabs={
        <Tabs<TextTab>
          value={tab}
          onChange={setTab}
          items={[
            { id: 'text', label: 'Text' },
            { id: 'style', label: 'Style' },
            { id: 'font', label: 'Font' },
            { id: 'animation', label: 'Animation' },
          ]}
        />
      }
    >
      {tab === 'text' && (
        <>
          <textarea
            autoFocus
            value={s.content}
            onFocus={edit.start}
            onBlur={edit.end}
            onChange={(e) => set({ content: e.target.value }, false)}
            rows={3}
            placeholder="Type something"
            className="w-full resize-none rounded-lg bg-ink-800 px-3 py-2.5 text-[15px] outline-none ring-volt focus:ring-1"
          />
          <Label>Quick styles</Label>
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
            {TEXT_PRESETS.map((p) => (
              <button key={p.id} onClick={() => set({ ...DEFAULT_TEXT, ...p.style, content: s.content, caption: s.caption })} className="flex h-12 shrink-0 items-center rounded-lg bg-ink-850 px-3 hover:bg-ink-800">
                <span className="text-sm" style={presetCss(p.style)}>
                  {p.name}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {tab === 'style' && (
        <>
          <Label>Colour</Label>
          <ColorRow value={s.color} onChange={(v) => set({ color: v })} />
          <div className="mt-3 flex gap-2">
            <IconButton icon={Bold} label="Bold" active={s.weight >= 700} onClick={() => set({ weight: s.weight >= 700 ? 400 : 700 })} />
            <IconButton icon={Italic} label="Italic" active={s.italic} onClick={() => set({ italic: !s.italic })} />
            <IconButton icon={CaseUpper} label="Uppercase" active={s.uppercase} onClick={() => set({ uppercase: !s.uppercase })} />
            <div className="flex-1" />
            <IconButton icon={AlignLeft} label="Align left" active={s.align === 'left'} onClick={() => set({ align: 'left' })} />
            <IconButton icon={AlignCenter} label="Align centre" active={s.align === 'center'} onClick={() => set({ align: 'center' })} />
            <IconButton icon={AlignRight} label="Align right" active={s.align === 'right'} onClick={() => set({ align: 'right' })} />
          </div>
          {slider('Size', 'size', 0.02, 0.3, 0.002, (v) => `${Math.round(v * 1000)}`, DEFAULT_TEXT.size)}
          {slider('Letter spacing', 'letterSpacing', -0.1, 0.6, 0.01, (v) => v.toFixed(2), 0)}
          {slider('Line height', 'lineHeight', 0.8, 2, 0.05, (v) => v.toFixed(2), 1.15)}
          {slider('Shadow', 'shadow', 0, 1, 0.01, (v) => `${Math.round(v * 100)}`, 0)}
          <Label>Outline</Label>
          <ColorRow value={s.strokeColor} onChange={(v) => set({ strokeColor: v, strokeWidth: s.strokeWidth || 0.08 })} />
          {slider('Outline width', 'strokeWidth', 0, 0.3, 0.005, (v) => `${Math.round(v * 100)}`, 0)}
          <div className="mt-2" />
          <Label>Background</Label>
          <ColorRow value={s.background} onChange={(v) => set({ background: v })} allowNone />
          {s.background && slider('Background opacity', 'backgroundOpacity', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`, 0.7)}
        </>
      )}
      {tab === 'font' && <FontPicker value={s.font} weight={s.weight} onPick={(font, weight) => set({ font, weight })} />}
      {tab === 'animation' && (
        <>
          <AnimRow label="In" value={s.animIn} onChange={(v) => set({ animIn: v })} />
          <AnimRow label="Out" value={s.animOut} onChange={(v) => set({ animOut: v })} />
          {slider('Animation length', 'animDuration', 0.1, 2, 0.05, (v) => `${v.toFixed(2)}s`, 0.35)}
        </>
      )}
    </Panel>
  );
}

function AnimRow({ label, value, onChange }: { label: string; value: TextAnim; onChange: (v: TextAnim) => void }) {
  return (
    <div className="mb-4">
      <Label>{label}</Label>
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
        {TEXT_ANIMS.map((a) => (
          <button
            key={a.id}
            onClick={() => onChange(a.id)}
            className={cx('h-9 rounded-md text-xs font-medium transition-colors', value === a.id ? 'bg-volt-soft text-volt-ink ring-1 ring-inset ring-volt/50' : 'bg-ink-850 text-fg-muted hover:text-fg')}
          >
            {a.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function FontPicker({ value, weight, onPick }: { value: string; weight: number; onPick: (f: string, w: number) => void }) {
  const [, force] = useState(0);
  useEffect(() => {
    FONTS.forEach((f) => void ensureFont(f.family, f.weights.includes(700) ? 700 : f.weights[0]));
    return onFontsChanged(() => force((n) => n + 1));
  }, []);
  const importFont = async () => {
    const [file] = await pickFiles('.ttf,.otf,.woff,.woff2,font/*', false);
    if (!file) return;
    try {
      const data = await file.arrayBuffer();
      const family = await registerCustomFont(file.name, data);
      await db.putFont(family, data);
      onPick(family, 400);
      toast(`Font “${family}” added`, 'success');
    } catch {
      toast("That font file couldn't be read", 'error');
    }
  };
  const pickWeight = (fam: string) => {
    const f = FONTS.find((x) => x.family === fam);
    if (!f) return 400;
    return f.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), f.weights[0]);
  };
  return (
    <>
      <Button size="sm" variant="secondary" icon={Upload} onClick={importFont} className="mb-3 w-full">
        Import font file (.ttf, .otf, .woff)
      </Button>
      <div className="-mx-2 flex flex-col">
        {[...customFonts.map((f) => ({ family: f, category: 'Imported' })), ...FONTS].map((f) => (
          <button
            key={f.family}
            onClick={() => onPick(f.family, f.category === 'Imported' ? 400 : pickWeight(f.family))}
            className={cx('flex h-12 items-center justify-between rounded-lg px-3 text-left', value === f.family ? 'bg-ink-800' : 'hover:bg-ink-850')}
          >
            <span className="text-[17px]" style={{ fontFamily: `"${f.family}", Inter` }}>
              {f.family}
            </span>
            <span className="text-2xs text-fg-faint">{f.category}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// ───────────────────────────── Captions ─────────────────────────────

export function CaptionsSheet() {
  const project = useEditor((s) => s.project)!;
  const st = useEditor.getState();
  const captions = useMemo(() => project.timeline.clips.filter((c) => c.kind === 'text' && c.text?.caption).sort((a, b) => a.start - b.start), [project.timeline.clips]);
  const [pos, setPos] = useState<'top' | 'middle' | 'bottom'>(() => {
    const y = captions[0]?.transform.y ?? 0.36;
    return y < -0.15 ? 'top' : y > 0.15 ? 'bottom' : 'middle';
  });

  const captionTrack = () => project.timeline.tracks.find((t) => t.kind === 'text' && t.name === 'Captions')?.id;

  const addCaption = () => {
    const t = useEditor.getState().time;
    let trackId = captionTrack();
    if (!trackId) {
      trackId = st.addTrack('text');
      st.updateTrack(trackId, { name: 'Captions' });
    }
    const next = captions.find((c) => c.start > t + 0.05);
    const dur = Math.max(0.5, Math.min(2.5, (next ? next.start : t + 2.5) - t));
    st.addText({ ...CAPTION_STYLE, content: 'Caption' }, { start: t, duration: dur, trackId, select: false });
  };

  const importSubs = async () => {
    const [file] = await pickFiles('.srt,.vtt,text/vtt,application/x-subrip', false);
    if (!file) return;
    const cues = parseSubtitles(await file.text());
    if (!cues.length) return toast('No subtitles found in that file', 'error');
    const trackId = st.addTrack('text');
    st.updateTrack(trackId, { name: 'Captions' });
    const y = pos === 'top' ? -0.36 : pos === 'middle' ? 0 : 0.36;
    st.commit((tl) => {
      for (const cue of cues) {
        tl.clips.push(makeCaption(trackId, cue.start, cue.end - cue.start, cue.text, y));
      }
    });
    toast(`Imported ${cues.length} captions`, 'success');
  };

  const exportSubs = (fmt: 'srt' | 'vtt') => {
    const cues = captions.map((c) => ({ start: c.start, end: clipEnd(c), text: c.text!.content }));
    if (!cues.length) return toast('No captions to export yet', 'info');
    const body = fmt === 'srt' ? toSrt(cues) : toVtt(cues);
    saveBlob(new Blob([body], { type: fmt === 'srt' ? 'application/x-subrip' : 'text/vtt' }), `${project.name}.${fmt}`);
  };

  const applyAll = (fn: (s: TextStyle, c: { transform: { y: number } }) => void) => {
    st.commit((tl) => {
      for (const c of tl.clips) if (c.kind === 'text' && c.text?.caption) fn(c.text, c);
    });
  };

  return (
    <Panel
      title="Captions"
      actions={
        <Button size="sm" variant="primary" icon={Plus} onClick={addCaption}>
          Add
        </Button>
      }
    >
      <div className="mb-4 grid grid-cols-3 gap-2">
        <Button size="sm" variant="secondary" icon={FileUp} onClick={importSubs}>
          Import
        </Button>
        <Button size="sm" variant="secondary" icon={Download} onClick={() => exportSubs('srt')}>
          .srt
        </Button>
        <Button size="sm" variant="secondary" icon={Download} onClick={() => exportSubs('vtt')}>
          .vtt
        </Button>
      </div>
      {captions.length > 0 && (
        <>
          <Label>Position (all captions)</Label>
          <Segmented
            className="mb-4"
            value={pos}
            onChange={(v) => {
              setPos(v);
              applyAll((_, c) => (c.transform.y = v === 'top' ? -0.36 : v === 'middle' ? 0 : 0.36));
            }}
            options={[
              { value: 'top', label: 'Top' },
              { value: 'middle', label: 'Middle' },
              { value: 'bottom', label: 'Bottom' },
            ]}
          />
        </>
      )}
      {captions.length === 0 ? (
        <EmptyHint>Add captions at the playhead, or import an .srt / .vtt subtitle file. Captions export with your video and as subtitle files.</EmptyHint>
      ) : (
        <div className="-mx-2 flex flex-col gap-1">
          {captions.map((c) => (
            <div key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-ink-850">
              <button onClick={() => (seek(c.start), st.select(c.id))} className="tnum w-12 shrink-0 text-left text-2xs text-fg-faint hover:text-fg">
                {formatTime(c.start)}
              </button>
              <input
                value={c.text!.content}
                onFocus={() => st.checkpoint()}
                onBlur={() => st.settle()}
                onChange={(e) => st.updateClip(c.id, (x) => void ((x.text = { ...x.text!, content: e.target.value }), (x.name = e.target.value.slice(0, 40))), false)}
                className="h-9 min-w-0 flex-1 rounded-md bg-transparent px-2 text-sm outline-none ring-volt focus:bg-ink-800 focus:ring-1"
              />
              <IconButton icon={Trash2} label="Delete caption" size={32} iconSize={15} className="text-fg-faint" onClick={() => st.deleteClip(c.id)} />
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function makeCaption(trackId: string, start: number, duration: number, content: string, y: number) {
  const c = makeClip({ kind: 'text', trackId, start, duration, name: content.split('\n')[0].slice(0, 40), text: { ...DEFAULT_TEXT, ...CAPTION_STYLE, content } });
  c.transform.y = y;
  return c;
}
