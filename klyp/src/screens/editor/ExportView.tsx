import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, Download, FolderDown, Share2, X } from 'lucide-react';
import { useEditor } from '../../store/editor';
import { exportProject, estimateBitrate, outputSize, videoCodecFor, ExportCancelled, type ExportProgress, type ExportQuality, type ExportResolution, type ExportResult } from '../../engine/exporter';
import { Button, cx, IconButton, Label, Segmented, Spinner } from '../../components/ui/primitives';
import { formatBytes, formatTime } from '../../lib/util';
import { safeFileName, saveBlob, shareFile } from '../../lib/download';
import { usePanel, pause } from './runtime';
import { toast } from '../../store/ui';

type Phase = 'settings' | 'running' | 'done' | 'error';
const RESOLUTIONS: { value: ExportResolution; label: string }[] = [
  { value: 720, label: '720p' },
  { value: 1080, label: '1080p' },
  { value: 1440, label: '2K' },
  { value: 2160, label: '4K' },
];
const hasSavePicker = typeof window !== 'undefined' && 'showSaveFilePicker' in window;

export function ExportView() {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const setExporting = usePanel((s) => s.setExporting);
  const [phase, setPhase] = useState<Phase>('settings');
  const [res, setRes] = useState<ExportResolution>(() => (Number(localStorage.getItem('klyp.exportRes')) as ExportResolution) || 1080);
  const [fps, setFps] = useState<24 | 30 | 60>(() => ([24, 30, 60].includes(project.settings.fps) ? project.settings.fps : 30) as 24 | 30 | 60);
  const [quality, setQuality] = useState<ExportQuality>('high');
  const [name, setName] = useState(project.name);
  const [pickLocation, setPickLocation] = useState(false);
  const [support, setSupport] = useState<Record<number, boolean>>({});
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState('');
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const url = useMemo(() => (result?.blob ? URL.createObjectURL(result.blob) : null), [result]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  useEffect(() => {
    pause();
    let alive = true;
    (async () => {
      const out: Record<number, boolean> = {};
      for (const r of RESOLUTIONS) {
        const { width, height } = outputSize(project, r.value);
        out[r.value] = !!(await videoCodecFor(width, height).catch(() => null));
      }
      if (alive) setSupport(out);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { width, height } = outputSize(project, res);
  const estSize = (estimateBitrate(width, height, fps, quality) * 0.75 + 192_000) * project.duration / 8;

  const start = async () => {
    localStorage.setItem('klyp.exportRes', String(res));
    let writable: FileSystemWritableFileStream | undefined;
    const fileName = `${safeFileName(name)}.mp4`;
    if (pickLocation && hasSavePicker) {
      try {
        const handle = await (window as unknown as { showSaveFilePicker: (o: unknown) => Promise<FileSystemFileHandle> }).showSaveFilePicker({
          suggestedName: fileName,
          types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }],
        });
        writable = await handle.createWritable();
        setSavedTo(handle.name);
      } catch {
        return; // picker cancelled
      }
    }
    setPhase('running');
    setProgress(null);
    abort.current = new AbortController();
    let lock: WakeLockSentinel | null = null;
    try {
      lock = await navigator.wakeLock?.request('screen');
    } catch {
      /* optional */
    }
    try {
      const r = await exportProject(project, assets, { resolution: res, fps, quality, writable }, setProgress, abort.current.signal);
      setResult(r);
      setPhase('done');
    } catch (e) {
      if (e instanceof ExportCancelled) {
        setPhase('settings');
        toast('Export cancelled');
      } else {
        console.error(e);
        setError((e as Error).message || 'Export failed');
        setPhase('error');
      }
    } finally {
      void lock?.release().catch(() => {});
    }
  };

  const close = () => {
    if (phase === 'running') return;
    setExporting(false);
  };

  return (
    <div className="fixed inset-0 z-[58] flex flex-col bg-ink-950 pt-safe pb-safe">
      <header className="flex h-12 shrink-0 items-center gap-2 px-2">
        {phase !== 'running' && <IconButton icon={phase === 'done' ? X : ArrowLeft} label="Close" onClick={close} />}
        <h2 className="flex-1 text-[15px] font-semibold">{phase === 'done' ? 'Export complete' : 'Export'}</h2>
      </header>
      <div className="thin-scroll mx-auto flex w-full max-w-md flex-1 flex-col overflow-y-auto px-5 pb-6">
        {phase === 'settings' && (
          <>
            <div className="mb-6 mt-2 rounded-xl bg-ink-850 p-4">
              <div className="truncate text-sm font-medium">{project.name}</div>
              <div className="tnum mt-1 text-xs text-fg-muted">
                {formatTime(project.duration)} · {width}×{height} · {fps} fps · MP4
              </div>
            </div>
            <Label>Resolution</Label>
            <Segmented value={res} onChange={setRes} options={RESOLUTIONS.map((r) => ({ ...r, disabled: support[r.value] === false }))} />
            {Object.values(support).some((v) => !v) && <p className="mt-1.5 text-2xs text-fg-faint">Greyed-out sizes aren't supported by this device's video encoder.</p>}
            <div className="mt-5" />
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
            <div className="mt-5" />
            <Label>Quality</Label>
            <Segmented
              value={quality}
              onChange={setQuality}
              options={[
                { value: 'standard', label: 'Smaller file' },
                { value: 'high', label: 'Recommended' },
                { value: 'max', label: 'Maximum' },
              ]}
            />
            <div className="mt-5" />
            <Label>File name</Label>
            <div className="flex h-11 items-center rounded-lg bg-ink-800 pr-3 ring-volt focus-within:ring-1">
              <input value={name} onChange={(e) => setName(e.target.value)} className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" maxLength={80} />
              <span className="text-xs text-fg-faint">.mp4</span>
            </div>
            {hasSavePicker && (
              <label className="mt-3 flex items-center gap-3 text-sm">
                <input type="checkbox" checked={pickLocation} onChange={(e) => setPickLocation(e.target.checked)} className="h-4 w-4 accent-[#8A6BFF]" />
                Choose where to save (writes directly to disk)
              </label>
            )}
            <div className="tnum mt-6 flex items-center justify-between text-xs text-fg-muted">
              <span>Estimated size</span>
              <span>~{formatBytes(estSize)}</span>
            </div>
            <div className="flex-1" />
            <Button variant="primary" className="mt-6 h-12 w-full text-[15px]" onClick={start} disabled={project.duration <= 0 || support[res] === false}>
              Export video
            </Button>
          </>
        )}

        {phase === 'running' && <Running p={progress} onCancel={() => abort.current?.abort()} />}

        {phase === 'done' && result && (
          <div className="flex flex-1 flex-col">
            {url && (
              <div className="mt-2 flex max-h-[46vh] justify-center overflow-hidden rounded-xl bg-black">
                <video src={url + "#t=0.1"} controls playsInline preload="metadata" className="max-h-[46vh] w-full object-contain" />
              </div>
            )}
            <div className="mt-4 flex items-center gap-2 text-sm font-medium">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-volt text-white">
                <Check size={13} strokeWidth={3} />
              </span>
              {savedTo ? `Saved as ${savedTo}` : 'Your video is ready'}
            </div>
            <div className="tnum mt-2 grid grid-cols-2 gap-y-1 text-xs text-fg-muted">
              <span>Resolution</span>
              <span className="text-right text-fg">
                {result.width}×{result.height}
              </span>
              <span>Duration</span>
              <span className="text-right text-fg">{formatTime(result.duration)}</span>
              <span>File size</span>
              <span className="text-right text-fg">{result.size ? formatBytes(result.size) : '—'}</span>
              <span>Codecs</span>
              <span className="text-right text-fg">
                {result.videoCodec.toUpperCase()}
                {result.audioCodec ? ` · ${result.audioCodec.toUpperCase()}` : ''}
              </span>
              <span>Render time</span>
              <span className="text-right text-fg">{formatTime(result.seconds)}</span>
            </div>
            <div className="flex-1" />
            {result.blob && (
              <div className="mt-6 grid grid-cols-2 gap-2">
                <Button variant="secondary" icon={Download} className="h-12" onClick={() => saveBlob(result.blob!, `${safeFileName(name)}.mp4`)}>
                  Save to device
                </Button>
                <Button
                  variant="primary"
                  icon={Share2}
                  className="h-12"
                  onClick={async () => {
                    const r = await shareFile(result.blob!, `${safeFileName(name)}.mp4`);
                    if (r === 'unsupported') {
                      saveBlob(result.blob!, `${safeFileName(name)}.mp4`);
                      toast('Sharing isn’t available here — downloaded instead');
                    }
                  }}
                >
                  Share
                </Button>
              </div>
            )}
            {!result.blob && (
              <div className="mt-6 flex items-center gap-2 rounded-xl bg-ink-850 p-3 text-xs text-fg-muted">
                <FolderDown size={16} /> Written directly to the file you chose.
              </div>
            )}
            <Button variant="ghost" className="mt-2 w-full" onClick={close}>
              Back to editing
            </Button>
          </div>
        )}

        {phase === 'error' && (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <AlertTriangle size={28} className="text-danger" />
            <p className="mt-3 text-sm font-medium">Export failed</p>
            <p className="mt-1 max-w-xs text-xs text-fg-muted">{error}</p>
            <Button variant="secondary" className="mt-5" onClick={() => setPhase('settings')}>
              Try again
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Running({ p, onCancel }: { p: ExportProgress | null; onCancel: () => void }) {
  const pctv = Math.round((p?.progress ?? 0) * 100);
  const R = 62;
  const C = 2 * Math.PI * R;
  return (
    <div className="flex flex-1 flex-col items-center justify-center">
      <div className="relative h-40 w-40">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
          <circle cx="70" cy="70" r={R} fill="none" stroke="#2A2A31" strokeWidth="5" />
          <circle cx="70" cy="70" r={R} fill="none" stroke="#8A6BFF" strokeWidth="5" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - (p?.progress ?? 0))} className="transition-[stroke-dashoffset] duration-300" />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="tnum text-3xl font-semibold">{pctv}%</span>
          <span className="mt-0.5 text-2xs text-fg-faint">{p?.phase === 'finalizing' ? 'Finalising' : p?.phase === 'rendering' ? 'Rendering' : 'Preparing'}</span>
        </div>
      </div>
      <div className="tnum mt-6 grid w-full max-w-[260px] grid-cols-2 gap-y-1.5 text-xs">
        <span className="text-fg-muted">Frames</span>
        <span className="text-right">{p ? `${p.frame} / ${p.totalFrames}` : '—'}</span>
        <span className="text-fg-muted">Elapsed</span>
        <span className="text-right">{p ? formatTime(p.elapsed) : '—'}</span>
        <span className="text-fg-muted">Time remaining</span>
        <span className="text-right">{p?.eta != null ? `~${formatTime(Math.ceil(p.eta))}` : p?.phase === 'finalizing' ? 'Almost done' : 'Estimating…'}</span>
      </div>
      <p className={cx('mt-6 flex items-center gap-2 text-2xs text-fg-faint')}>
        <Spinner size={12} /> Keep KLYP open until the export finishes.
      </p>
      <Button variant="ghost" className="mt-6" onClick={onCancel}>
        Cancel export
      </Button>
    </div>
  );
}
