import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight,
  AudioLines,
  Blend,
  Captions,
  ChevronLeft,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Diamond,
  Film,
  Gauge,
  Move,
  Music,
  Pencil,
  PictureInPicture2,
  Pipette,
  Proportions,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { selectedClip, useEditor } from '../../store/editor';
import { previousClipOnTrack } from '../../engine/scene';
import { usePanel, targetClipId, type PanelId } from './runtime';
import { toast } from '../../store/ui';
import { cx } from '../../components/ui/primitives';

interface Tool {
  id: string;
  label: string;
  icon: LucideIcon;
  run: () => void;
  disabled?: boolean;
  danger?: boolean;
  active?: boolean;
}

function ToolButton({ t }: { t: Tool }) {
  return (
    <button
      onClick={t.run}
      disabled={t.disabled}
      className={cx(
        'flex h-full w-[62px] shrink-0 flex-col items-center justify-center gap-1 rounded-lg transition-colors disabled:opacity-30',
        t.danger ? 'text-danger hover:bg-danger/10' : t.active ? 'text-volt-ink' : 'text-fg hover:bg-ink-850 active:bg-ink-800',
      )}
    >
      <t.icon size={21} strokeWidth={1.7} />
      <span className="text-[10.5px] font-medium leading-none">{t.label}</span>
    </button>
  );
}

export function Toolbar() {
  const sel = useEditor(selectedClip);
  const project = useEditor((s) => s.project)!;
  const assets = useEditor((s) => s.assets);
  const clipboard = useEditor((s) => s.clipboard);
  const open = usePanel((s) => s.open);
  const st = useEditor.getState();

  const withTarget = (panel: PanelId) => () => {
    const id = targetClipId();
    if (!id) return toast('Add a video or photo first', 'info');
    st.select(id);
    open(panel);
  };

  let tools: Tool[];
  if (!sel) {
    tools = [
      { id: 'media', label: 'Media', icon: Film, run: () => open('media') },
      { id: 'audio', label: 'Audio', icon: Music, run: () => open('audio') },
      { id: 'text', label: 'Text', icon: Type, run: () => open('textAdd') },
      { id: 'captions', label: 'Captions', icon: Captions, run: () => open('captions') },
      { id: 'effects', label: 'Effects', icon: Sparkles, run: withTarget('effects') },
      { id: 'filters', label: 'Filters', icon: Blend, run: withTarget('filters') },
      { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, run: withTarget('adjust') },
      { id: 'overlay', label: 'Overlay', icon: PictureInPicture2, run: () => open('overlay') },
      { id: 'format', label: 'Format', icon: Proportions, run: () => open('format') },
    ];
  } else {
    const asset = sel.assetId ? assets[sel.assetId] : undefined;
    const hasAudio = sel.kind === 'audio' || (sel.kind === 'video' && !!asset?.hasAudio);
    const hasPrev = !!previousClipOnTrack(project.timeline.clips, sel);
    const split: Tool = { id: 'split', label: 'Split', icon: Scissors, run: () => !st.splitAt(sel.id) && toast('Move the playhead inside the clip to split', 'info') };
    const common: Tool[] = [
      { id: 'dup', label: 'Duplicate', icon: CopyPlus, run: () => st.duplicateClip(sel.id) },
      { id: 'copy', label: 'Copy', icon: Copy, run: () => (st.copyClip(sel.id), toast('Clip copied')) },
      { id: 'paste', label: 'Paste', icon: ClipboardPaste, run: () => st.pasteClip(), disabled: !clipboard },
      { id: 'del', label: 'Delete', icon: Trash2, danger: true, run: () => st.deleteClip(sel.id) },
    ];
    if (sel.kind === 'text') {
      tools = [
        { id: 'edit', label: 'Edit', icon: Pencil, run: () => open('text') },
        split,
        { id: 'transform', label: 'Transform', icon: Move, run: () => open('transform') },
        { id: 'anim', label: 'Animate', icon: Diamond, run: () => open('text', 'animation') },
        ...common,
      ];
    } else if (sel.kind === 'audio') {
      tools = [
        split,
        { id: 'volume', label: 'Volume', icon: Volume2, run: () => open('volume') },
        { id: 'speed', label: 'Speed', icon: Gauge, run: () => open('speed') },
        ...common,
      ];
    } else {
      tools = [
        split,
        ...(sel.kind === 'video' ? [{ id: 'speed', label: 'Speed', icon: Gauge, run: () => open('speed') }] : []),
        ...(hasAudio ? [{ id: 'volume', label: 'Volume', icon: Volume2, run: () => open('volume') }] : []),
        { id: 'transform', label: 'Transform', icon: Move, run: () => open('transform') },
        { id: 'anim', label: 'Animate', icon: Diamond, run: () => open('animation') },
        { id: 'effects', label: 'Effects', icon: Sparkles, run: () => open('effects') },
        { id: 'filters', label: 'Filters', icon: Blend, run: () => open('filters'), active: sel.filter.id !== 'none' },
        { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, run: () => open('adjust') },
        { id: 'chroma', label: 'Green screen', icon: Pipette, run: () => open('chroma'), active: sel.chroma.enabled },
        ...(hasPrev ? [{ id: 'trans', label: 'Transition', icon: ArrowLeftRight, run: () => open('transition', sel.id), active: !!sel.transitionIn }] : []),
        ...(hasAudio && sel.kind === 'video'
          ? [
              { id: 'extract', label: 'Extract audio', icon: AudioLines, run: () => st.detachAudio(sel.id), disabled: sel.muted },
              { id: 'mute', label: sel.muted ? 'Unmute' : 'Mute', icon: sel.muted ? VolumeX : Volume2, run: () => st.updateClip(sel.id, (c) => void (c.muted = !c.muted)) },
            ]
          : []),
        ...common,
      ];
    }
  }

  return (
    <div className="flex h-[66px] shrink-0 items-stretch border-t border-ink-850 bg-ink-950 pb-0.5 pt-1">
      {sel && (
        <button onClick={() => st.select(null)} aria-label="Back" className="flex w-11 shrink-0 items-center justify-center border-r border-ink-850 text-fg-muted hover:text-fg">
          <ChevronLeft size={22} />
        </button>
      )}
      <div className="no-scrollbar flex flex-1 items-stretch gap-0.5 overflow-x-auto px-1.5">
        {tools.map((t) => (
          <ToolButton key={t.id} t={t} />
        ))}
      </div>
    </div>
  );
}
