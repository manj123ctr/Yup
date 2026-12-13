import { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Image as ImageIcon, Mic, Music, Plus, Square, Upload } from 'lucide-react';
import { Panel, EmptyHint } from '../Panel';
import { useEditor } from '../../../store/editor';
import { importToProject } from '../importer';
import { pickFiles } from '../../../lib/pwa';
import { ACCEPT } from '../../../lib/media';
import { formatDuration, formatTime } from '../../../lib/util';
import { Button, Segmented } from '../../../components/ui/primitives';
import { usePanel, pause, play } from '../runtime';
import { toast } from '../../../store/ui';
import type { MediaAsset } from '../../../types/project';

function useBin(kinds: MediaAsset['kind'][]) {
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  return useMemo(() => {
    const ids = new Set([...(project.media ?? []), ...project.timeline.clips.map((c) => c.assetId).filter(Boolean)] as string[]);
    return [...ids]
      .map((id) => assets[id])
      .filter((a): a is MediaAsset => !!a && kinds.includes(a.kind))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [project.media, project.timeline.clips, assets, kinds]);
}

export function MediaSheet({ mode }: { mode: 'main' | 'overlay' }) {
  const [filter, setFilter] = useState<'all' | 'video' | 'image'>('all');
  const kinds = useMemo<MediaAsset['kind'][]>(() => ['video', 'image'], []);
  const bin = useBin(kinds);
  const clips = useEditor((s) => s.project!.timeline.clips);
  const used = useMemo(() => new Set(clips.map((c) => c.assetId)), [clips]);
  const close = usePanel((s) => s.close);
  const list = bin.filter((a) => filter === 'all' || a.kind === filter);

  const doImport = async () => {
    const files = await pickFiles(mode === 'overlay' ? 'video/*,image/*,.mov,.mkv' : ACCEPT);
    if (!files.length) return;
    close();
    await importToProject(files, mode);
  };
  const add = (a: MediaAsset) => {
    const st = useEditor.getState();
    const id = st.addMedia(a, mode);
    if (id) st.select(id);
    close();
  };

  return (
    <Panel
      title={mode === 'overlay' ? 'Add overlay' : 'Media'}
      actions={
        <Button size="sm" variant="primary" icon={Upload} onClick={doImport}>
          Import
        </Button>
      }
    >
      {bin.length === 0 ? (
        <button onClick={doImport} className="flex h-full min-h-[150px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-ink-700 text-fg-muted hover:border-ink-600 hover:text-fg">
          <Upload size={22} strokeWidth={1.6} />
          <span className="text-sm font-medium">Import from your device</span>
          <span className="text-2xs text-fg-faint">MP4, MOV, WebM, JPG, PNG, HEIC and more</span>
        </button>
      ) : (
        <>
          <Segmented
            className="mb-3"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'video', label: 'Videos' },
              { value: 'image', label: 'Photos' },
            ]}
          />
          {mode === 'overlay' && <p className="mb-3 text-2xs text-fg-faint">Overlays sit above the main track — picture-in-picture, logos, green-screen footage.</p>}
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {list.map((a) => (
              <button key={a.id} onClick={() => add(a)} className="group relative aspect-square overflow-hidden rounded-md bg-ink-850" aria-label={`Add ${a.name}`}>
                {a.poster ? <img src={a.poster} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" draggable={false} /> : <div className="flex h-full items-center justify-center text-fg-faint">{a.kind === 'video' ? <Film size={18} /> : <ImageIcon size={18} />}</div>}
                {a.kind === 'video' && <span className="tnum absolute bottom-1 right-1 rounded bg-black/70 px-1 text-[9.5px] font-medium">{formatDuration(a.duration)}</span>}
                {used.has(a.id) && <span className="absolute left-1 top-1 h-1.5 w-1.5 rounded-full bg-volt" title="Used in timeline" />}
                <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                  <Plus size={22} />
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </Panel>
  );
}

export function AudioSheet() {
  const kinds = useMemo<MediaAsset['kind'][]>(() => ['audio'], []);
  const bin = useBin(kinds);
  const close = usePanel((s) => s.close);
  const [rec, setRec] = useState<{ start: number; at: number } | null>(null);
  const [now, setNow] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    if (!rec) return;
    const i = setInterval(() => setNow(performance.now()), 200);
    return () => clearInterval(i);
  }, [rec]);
  useEffect(
    () => () => {
      if (recorder.current?.state === 'recording') recorder.current.stop();
    },
    [],
  );

  const doImport = async () => {
    const files = await pickFiles('audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac,.opus');
    if (!files.length) return;
    close();
    await importToProject(files, 'audio');
  };

  const startRec = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return toast('Recording is not supported in this browser', 'error');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return toast('Microphone permission was denied', 'error');
    }
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    const at = useEditor.getState().time;
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      pause();
      const type = mr.mimeType || mime || 'audio/webm';
      const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
      const n = bin.filter((a) => a.name.startsWith('Voiceover')).length + 1;
      const file = new File(chunks, `Voiceover ${n}.${ext}`, { type });
      setRec(null);
      close();
      await importToProject([file], 'audio', { at });
    };
    recorder.current = mr;
    mr.start(250);
    setRec({ start: performance.now(), at });
    setNow(performance.now());
    void play();
  };
  const stopRec = () => recorder.current?.state === 'recording' && recorder.current.stop();

  const add = (a: MediaAsset) => {
    const st = useEditor.getState();
    const id = st.addMedia(a);
    if (id) st.select(id);
    close();
  };

  return (
    <Panel title="Audio">
      <div className="mb-4 grid grid-cols-2 gap-2">
        <button onClick={doImport} className="flex h-16 items-center gap-3 rounded-xl bg-ink-850 px-3 text-left hover:bg-ink-800">
          <Music size={19} className="text-clip-wave" />
          <span>
            <span className="block text-sm font-medium">Import audio</span>
            <span className="block text-2xs text-fg-faint">Music, sound effects</span>
          </span>
        </button>
        {rec ? (
          <button onClick={stopRec} className="flex h-16 items-center gap-3 rounded-xl bg-danger/15 px-3 text-left text-danger">
            <Square size={17} fill="currentColor" />
            <span>
              <span className="block text-sm font-semibold">Stop</span>
              <span className="tnum block text-2xs">{formatTime((now - rec.start) / 1000)} recording</span>
            </span>
          </button>
        ) : (
          <button onClick={startRec} className="flex h-16 items-center gap-3 rounded-xl bg-ink-850 px-3 text-left hover:bg-ink-800">
            <Mic size={19} className="text-volt-ink" />
            <span>
              <span className="block text-sm font-medium">Voiceover</span>
              <span className="block text-2xs text-fg-faint">Record over the video</span>
            </span>
          </button>
        )}
      </div>
      {bin.length === 0 ? (
        <EmptyHint>Imported audio appears here. Tip: select a video clip and use “Extract audio” to edit its sound separately.</EmptyHint>
      ) : (
        <div className="-mx-2 flex flex-col">
          {bin.map((a) => (
            <div key={a.id} className="flex h-14 items-center gap-3 rounded-lg px-2 hover:bg-ink-850">
              <div className="flex h-10 w-10 shrink-0 items-end justify-center gap-[2px] overflow-hidden rounded-md bg-clip-audio px-1 pb-1.5">
                {(a.peaks ?? []).filter((_, i, arr) => i % Math.max(1, Math.floor(arr.length / 7)) === 0).slice(0, 7).map((v, i) => (
                  <span key={i} className="w-[3px] rounded-full bg-clip-wave" style={{ height: `${Math.max(12, Math.sqrt(v) * 100)}%` }} />
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{a.name}</div>
                <div className="tnum text-2xs text-fg-faint">{formatTime(a.duration)}</div>
              </div>
              <Button size="sm" variant="secondary" icon={Plus} onClick={() => add(a)}>
                Add
              </Button>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

export function ImportProgress({ label }: { label: string }) {
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-ink-700 bg-ink-850/95 px-3 py-1.5 text-2xs font-medium shadow-lg">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-volt" />
      {label}
    </div>
  );
}
