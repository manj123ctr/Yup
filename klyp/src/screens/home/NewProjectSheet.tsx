import { useState } from 'react';
import { Modal } from '../../components/ui/Overlay';
import { Button, cx, Label, Segmented } from '../../components/ui/primitives';
import { FORMATS } from '../../engine/catalog';
import { useLibrary } from '../../store/library';
import { useUI } from '../../store/ui';
import { clamp } from '../../lib/util';

export function AspectGlyph({ w, h, active }: { w: number; h: number; active?: boolean }) {
  const box = 26;
  const s = box / Math.max(w, h);
  return (
    <span className="flex h-8 w-8 items-center justify-center">
      <span className={cx('rounded-[3px] border-[1.5px]', active ? 'border-volt' : 'border-fg-muted')} style={{ width: Math.max(8, w * s), height: Math.max(8, h * s) }} />
    </span>
  );
}

export function NewProjectSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useLibrary((s) => s.create);
  const projects = useLibrary((s) => s.projects);
  const go = useUI((s) => s.go);
  const [format, setFormat] = useState<string>('9:16');
  const [cw, setCw] = useState(1280);
  const [ch, setCh] = useState(720);
  const [fps, setFps] = useState<number>(() => Number(localStorage.getItem('klyp.fps')) || 30);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    let w: number, h: number;
    if (format === 'custom') {
      w = clamp(Math.round(cw / 2) * 2, 128, 4096);
      h = clamp(Math.round(ch / 2) * 2, 128, 4096);
    } else {
      const f = FORMATS.find((x) => x.id === format)!;
      w = f.w;
      h = f.h;
    }
    const n = projects.filter((p) => /^Untitled/.test(p.name)).length + 1;
    const p = await create(name.trim() || `Untitled ${n}`, w, h, fps);
    setBusy(false);
    onClose();
    go({ name: 'editor', projectId: p.id });
  };

  return (
    <Modal open={open} onClose={onClose} title="New project">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Project name"
        maxLength={80}
        className="mb-5 h-11 w-full rounded-lg bg-ink-800 px-3 text-sm outline-none ring-volt placeholder:text-fg-faint focus:ring-1"
      />
      <Label>Format</Label>
      <div className="-mx-1 mb-5 flex flex-col">
        {FORMATS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFormat(f.id)}
            className={cx('flex h-12 items-center gap-3 rounded-lg px-2 text-left transition-colors', format === f.id ? 'bg-ink-800' : 'hover:bg-ink-850')}
          >
            <AspectGlyph w={f.w} h={f.h} active={format === f.id} />
            <span className="flex-1">
              <span className="text-sm font-medium">{f.label}</span>
              <span className="ml-2 text-xs text-fg-faint">{f.id}</span>
            </span>
            <span className="text-2xs text-fg-faint">{f.hint}</span>
          </button>
        ))}
        <button
          onClick={() => setFormat('custom')}
          className={cx('flex h-12 items-center gap-3 rounded-lg px-2 text-left transition-colors', format === 'custom' ? 'bg-ink-800' : 'hover:bg-ink-850')}
        >
          <AspectGlyph w={cw || 1} h={ch || 1} active={format === 'custom'} />
          <span className="flex-1 text-sm font-medium">Custom</span>
          <span className="text-2xs text-fg-faint">Any resolution</span>
        </button>
        {format === 'custom' && (
          <div className="mt-2 flex items-center gap-2 px-2">
            <input type="number" inputMode="numeric" value={cw} onChange={(e) => setCw(Number(e.target.value))} aria-label="Width" className="tnum h-10 w-full rounded-lg bg-ink-800 px-3 text-sm outline-none ring-volt focus:ring-1" />
            <span className="text-fg-faint">×</span>
            <input type="number" inputMode="numeric" value={ch} onChange={(e) => setCh(Number(e.target.value))} aria-label="Height" className="tnum h-10 w-full rounded-lg bg-ink-800 px-3 text-sm outline-none ring-volt focus:ring-1" />
          </div>
        )}
      </div>
      <Label>Frame rate</Label>
      <Segmented
        value={fps}
        onChange={setFps}
        options={[
          { value: 24, label: '24 fps' },
          { value: 30, label: '30 fps' },
          { value: 60, label: '60 fps' },
        ]}
      />
      <Button variant="primary" className="mt-6 w-full" onClick={submit} disabled={busy}>
        Create project
      </Button>
    </Modal>
  );
}
