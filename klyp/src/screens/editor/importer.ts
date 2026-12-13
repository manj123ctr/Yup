import { create } from 'zustand';
import type { MediaAsset } from '../../types/project';
import { importFiles } from '../../lib/media';
import { useEditor } from '../../store/editor';
import { useAuth } from '../../store/auth';
import { FORMATS } from '../../engine/catalog';
import { clipEnd } from '../../engine/scene';
import { toast } from '../../store/ui';
import { seek } from './runtime';

export const useImporting = create<{ count: number; label: string }>(() => ({ count: 0, label: '' }));

/** Pick the preset canvas closest to the media's aspect ratio. */
function formatFor(a: MediaAsset) {
  const ar = a.width / a.height;
  let best: (typeof FORMATS)[number] = FORMATS[0];
  for (const f of FORMATS) if (Math.abs(Math.log(f.w / f.h / ar)) < Math.abs(Math.log(best.w / best.h / ar))) best = f;
  return best;
}

export async function importToProject(files: File[], mode: 'main' | 'overlay' | 'audio' | 'bin', opts: { adaptFormat?: boolean; at?: number } = {}) {
  const owner = useAuth.getState().user?.uid ?? 'guest';
  if (!files.length) return [];
  useImporting.setState({ count: files.length, label: files.length > 1 ? `Importing ${files.length} files` : `Importing ${files[0].name}` });
  try {
    const { assets, errors } = await importFiles(files, owner, (a) => {
      useEditor.getState().upsertAsset(a);
    });
    errors.forEach((e) => toast(e, 'error', 6000));
    const st = useEditor.getState();
    if (!st.project) return assets;
    st.addToBin(assets);
    const wasEmpty = st.project.timeline.clips.length === 0;
    if (opts.at !== undefined) seek(opts.at);
    let firstStart: number | null = null;
    if (mode !== 'bin') {
      // Visuals first (each lands after the previous one), then audio under the start of them.
      const visuals = mode === 'audio' ? [] : assets.filter((a) => a.kind !== 'audio');
      const sounds = assets.filter((a) => a.kind === 'audio');
      for (const a of visuals) {
        const id = useEditor.getState().addMedia(a, mode === 'overlay' ? 'overlay' : 'main');
        const c = useEditor.getState().project!.timeline.clips.find((x) => x.id === id);
        if (c && firstStart === null) firstStart = c.start;
        // Advance the playhead so the next clip lands after this one.
        if (c && mode !== 'overlay') seek(clipEnd(c));
      }
      if (sounds.length && firstStart !== null) seek(firstStart);
      for (const a of sounds) {
        const id = useEditor.getState().addMedia(a, 'main');
        const c = useEditor.getState().project!.timeline.clips.find((x) => x.id === id);
        if (c && firstStart === null) firstStart = c.start;
      }
      if (assets.length === 1) {
        const id = useEditor.getState().project!.timeline.clips.at(-1)?.id;
        if (id) useEditor.getState().select(id);
      }
    }
    if (opts.adaptFormat && wasEmpty) {
      const first = assets.find((a) => a.kind !== 'audio' && a.width && a.height);
      if (first) {
        const f = formatFor(first);
        useEditor.getState().updateSettings({ width: f.w, height: f.h });
      }
    }
    if (firstStart !== null) seek(firstStart);
    return assets;
  } finally {
    useImporting.setState({ count: 0, label: '' });
  }
}
