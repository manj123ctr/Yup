import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, Cloud, CloudOff } from 'lucide-react';
import { useEditor } from '../../store/editor';
import { db } from '../../lib/db';
import { session, useLibrary } from '../../store/library';
import { useUI, toast } from '../../store/ui';
import { useAuth } from '../../store/auth';
import { Splash } from '../../components/ui/Splash';
import { Preview } from './Preview';
import { Transport } from './Transport';
import { Timeline } from './timeline/Timeline';
import { Toolbar } from './Toolbar';
import { ExportView } from './ExportView';
import { runtime, pause, togglePlay, stepFrame, jumpToEdge, usePanel, type PanelId } from './runtime';
import { importToProject, useImporting } from './importer';
import { ImportProgress, MediaSheet, AudioSheet } from './sheets/MediaSheets';
import { TextAddSheet, TextEditSheet, CaptionsSheet } from './sheets/TextSheets';
import { EffectsSheet, FiltersSheet, AdjustSheet } from './sheets/LookSheets';
import { TransformSheet, SpeedSheet, VolumeSheet, AnimationSheet, ChromaSheet, TransitionSheet, FormatSheet } from './sheets/ClipSheets';
import { Button, IconButton } from '../../components/ui/primitives';
import { Modal } from '../../components/ui/Overlay';
import { pendingImport, pickFiles } from '../../lib/pwa';
import { ACCEPT } from '../../lib/media';
import { debounce } from '../../lib/util';
import type { Project } from '../../types/project';

function useWide() {
  const q = '(min-width: 960px) and (min-height: 600px)';
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setWide(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return wide;
}

function PanelContent({ id }: { id: PanelId }) {
  switch (id) {
    case 'media':
      return <MediaSheet mode="main" />;
    case 'overlay':
      return <MediaSheet mode="overlay" />;
    case 'audio':
      return <AudioSheet />;
    case 'textAdd':
      return <TextAddSheet />;
    case 'text':
      return <TextEditSheet />;
    case 'captions':
      return <CaptionsSheet />;
    case 'effects':
      return <EffectsSheet />;
    case 'filters':
      return <FiltersSheet />;
    case 'adjust':
      return <AdjustSheet />;
    case 'transform':
      return <TransformSheet />;
    case 'speed':
      return <SpeedSheet />;
    case 'volume':
      return <VolumeSheet />;
    case 'animation':
      return <AnimationSheet />;
    case 'chroma':
      return <ChromaSheet />;
    case 'transition':
      return <TransitionSheet />;
    case 'format':
      return <FormatSheet />;
  }
}

type SaveState = 'saved' | 'saving' | 'error';

export default function Editor({ projectId }: { projectId: string }) {
  const project = useEditor((s) => s.project);
  const go = useUI((s) => s.go);
  const user = useAuth((s) => s.user);
  const [missing, setMissing] = useState(false);
  const [save, setSave] = useState<SaveState>('saved');
  const panel = usePanel((s) => s.panel);
  const exporting = usePanel((s) => s.exporting);
  const importing = useImporting();
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const wide = useWide();
  const saves = useRef(0);

  // ── load ──
  useEffect(() => {
    let alive = true;
    (async () => {
      const p = await db.getProject(projectId);
      if (!alive) return;
      if (!p || (user && p.ownerId !== user.uid)) {
        setMissing(true);
        return;
      }
      const ids = [...new Set([...(p.media ?? []), ...p.timeline.clips.map((c) => c.assetId).filter(Boolean)] as string[])];
      const assets = await db.getAssets(ids);
      if (!alive) return;
      useEditor.getState().open(p, assets);
      usePanel.setState({ panel: null, target: null, exporting: false, fullscreen: false, pickColor: null });
      session.begin(p.id, p.name);
      const lost = p.timeline.clips.filter((c) => c.assetId && !assets.some((a) => a.id === c.assetId));
      if (lost.length) toast(`${lost.length} clip${lost.length > 1 ? 's are' : ' is'} missing media on this device`, 'error', 6000);
      if (pendingImport.files) {
        const files = pendingImport.files;
        pendingImport.files = null;
        void importToProject(files, 'main', { adaptFormat: true });
      }
    })();
    return () => {
      alive = false;
    };
  }, [projectId, user]);

  // ── autosave ──
  const persist = useCallback(async () => {
    const s = useEditor.getState();
    if (!s.project) return;
    setSave('saving');
    try {
      saves.current++;
      let thumbnail = s.project.thumbnail;
      if (s.project.timeline.clips.length && (!thumbnail || saves.current % 6 === 1) && !s.playing) thumbnail = runtime.engine?.capture() ?? thumbnail;
      const p: Project = { ...s.project, thumbnail, updatedAt: Date.now() };
      useEditor.setState({ project: { ...s.project, thumbnail } });
      await db.saveProject(p);
      setSave('saved');
    } catch (e) {
      console.error(e);
      setSave('error');
    }
  }, []);

  useEffect(() => {
    const d = debounce(() => void persist(), 600);
    const unsub = useEditor.subscribe((s, prev) => {
      if (s.revision !== prev.revision && s.project) {
        setSave('saving');
        d();
      }
    });
    const flush = () => {
      if (document.visibilityState === 'hidden') d.flush();
    };
    document.addEventListener('visibilitychange', flush);
    addEventListener('pagehide', d.flush);
    return () => {
      unsub();
      d.flush();
      document.removeEventListener('visibilitychange', flush);
      removeEventListener('pagehide', d.flush);
    };
  }, [persist]);

  // ── leave ──
  const leave = async () => {
    pause();
    await persist();
    session.end();
    const owner = useEditor.getState().project?.ownerId;
    useEditor.getState().close();
    if (owner) void useLibrary.getState().load(owner);
    if (history.state?.name === 'editor' && history.length > 1) history.back();
    else go({ name: 'home' }, true);
  };
  useEffect(() => {
    // Browser back from the editor: still save + clear the session marker.
    return () => {
      session.end();
      useEditor.getState().close();
    };
  }, []);

  // ── keyboard shortcuts ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (usePanel.getState().exporting) return;
      const st = useEditor.getState();
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (k === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (k === 'arrowleft') {
        e.preventDefault();
        if (e.shiftKey) jumpToEdge(-1);
        else stepFrame(-1);
      } else if (k === 'arrowright') {
        e.preventDefault();
        if (e.shiftKey) jumpToEdge(1);
        else stepFrame(1);
      } else if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        st.redo();
      } else if (mod && k === 'c' && st.selectedId) st.copyClip(st.selectedId);
      else if (mod && k === 'v') st.pasteClip();
      else if (mod && k === 'd' && st.selectedId) {
        e.preventDefault();
        st.duplicateClip(st.selectedId);
      } else if ((mod && k === 'b') || (!mod && k === 's')) {
        e.preventDefault();
        st.splitAt();
      } else if ((k === 'delete' || k === 'backspace') && st.selectedId) {
        e.preventDefault();
        st.deleteClip(st.selectedId);
      } else if (k === '=' || k === '+') st.setZoom(st.pxPerSec * 1.3);
      else if (k === '-') st.setZoom(st.pxPerSec / 1.3);
      else if (k === 'escape') {
        if (usePanel.getState().panel) usePanel.getState().close();
        else st.select(null);
      } else if (k === 'home') jumpToEdge(-1);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const addMedia = async () => {
    const files = await pickFiles(ACCEPT);
    if (files.length) await importToProject(files, 'main');
  };

  if (missing)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-ink-950 px-6 text-center">
        <p className="text-sm font-medium">This project isn't on this device.</p>
        <Button variant="secondary" onClick={() => go({ name: 'home' }, true)}>
          Back to projects
        </Button>
      </div>
    );
  if (!project) return <Splash label="Opening project" />;

  const panelEl = panel ? <PanelContent id={panel} /> : null;

  return (
    <div className="flex h-full flex-col bg-ink-950 pt-safe">
      {/* top bar */}
      <header className="flex h-12 shrink-0 items-center gap-1 px-1.5">
        <IconButton icon={ChevronLeft} label="Back to projects" onClick={leave} />
        <button
          onClick={() => {
            setNameDraft(project.name);
            setRenaming(true);
          }}
          className="flex min-w-0 flex-1 flex-col items-start px-1 text-left"
        >
          <span className="max-w-full truncate text-sm font-semibold leading-tight">{project.name}</span>
          <span className="flex items-center gap-1 text-[10.5px] leading-tight text-fg-faint">
            {save === 'error' ? <CloudOff size={11} className="text-danger" /> : <Cloud size={11} />}
            {save === 'saving' ? 'Saving…' : save === 'error' ? 'Not saved — storage full?' : 'Saved on device'}
          </span>
        </button>
        <span className="tnum mr-1 hidden rounded-md border border-ink-700 px-1.5 py-0.5 text-2xs text-fg-muted sm:inline">
          {project.settings.width}×{project.settings.height}
        </span>
        <Button size="sm" variant="primary" className="mr-1.5" onClick={() => (pause(), usePanel.getState().setExporting(true))} disabled={project.duration <= 0}>
          Export
        </Button>
      </header>

      {/* preview + (wide) side panel */}
      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {importing.count > 0 && <ImportProgress label={importing.label} />}
          <Preview onAddMedia={addMedia} />
          <Transport wide={wide} />
        </div>
        {wide && (
          <aside className="flex w-[360px] shrink-0 flex-col border-l border-ink-850 bg-ink-900">
            {panelEl ?? (
              <div className="flex h-full items-center justify-center px-8 text-center text-xs leading-relaxed text-fg-faint">
                Choose a tool below. Select a clip in the timeline to edit its properties.
              </div>
            )}
          </aside>
        )}
      </div>

      {/* timeline + tools, or a tool panel on phones */}
      <div className="flex shrink-0 flex-col pb-safe" style={{ height: wide ? 'clamp(260px, 36dvh, 380px)' : 'clamp(250px, 43dvh, 400px)' }}>
        {!wide && panelEl ? (
          <div className="min-h-0 flex-1 animate-sheet-in">{panelEl}</div>
        ) : (
          <>
            <Timeline onAddMedia={addMedia} />
            <Toolbar />
          </>
        )}
      </div>

      {exporting && <ExportView />}

      <Modal open={renaming} onClose={() => setRenaming(false)} title="Rename project">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            useEditor.getState().renameProject(nameDraft);
            session.begin(project.id, nameDraft);
            setRenaming(false);
          }}
        >
          <input autoFocus value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} maxLength={80} className="h-11 w-full rounded-lg bg-ink-800 px-3 text-sm outline-none ring-volt focus:ring-1" />
          <Button variant="primary" type="submit" className="mt-3 w-full">
            Save
          </Button>
        </form>
      </Modal>
    </div>
  );
}
