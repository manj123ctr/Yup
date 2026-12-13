import { useEditor, selectedClip } from '../../../store/editor';
import type { Clip } from '../../../types/project';

/** Live-edit helpers for sliders: checkpoint on start, mutate without history, settle on end. */
export function useClipEdit(id: string | null | undefined) {
  const st = useEditor.getState();
  return {
    start: () => st.checkpoint(),
    end: () => st.settle(),
    live: (fn: (c: Clip) => void) => id && st.updateClip(id, fn, false),
    commit: (fn: (c: Clip) => void) => id && st.updateClip(id, fn, true),
  };
}

export const useSelected = () => useEditor(selectedClip);
export const pct = (v: number) => `${Math.round(v * 100)}`;
export const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
export const secs = (v: number) => `${v.toFixed(1)}s`;
