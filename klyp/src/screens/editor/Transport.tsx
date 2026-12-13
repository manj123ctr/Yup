import { ChevronFirst, ChevronLast, Diamond, Maximize2, Pause, Play, Redo2, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { selectedClip, useEditor } from '../../store/editor';
import { clipEnd, keyframeAt } from '../../engine/scene';
import { formatTime } from '../../lib/util';
import { IconButton, cx } from '../../components/ui/primitives';
import { stepFrame, togglePlay, usePanel } from './runtime';

export function Transport({ wide }: { wide: boolean }) {
  const playing = useEditor((s) => s.playing);
  const time = useEditor((s) => s.time);
  const dur = useEditor((s) => s.project?.duration ?? 0);
  const fps = useEditor((s) => s.project?.settings.fps ?? 30);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const sel = useEditor(selectedClip);
  const { undo, redo, toggleKeyframe, setZoom } = useEditor.getState();
  const inClip = !!sel && time >= sel.start && time <= clipEnd(sel);
  const local = sel ? Math.min(Math.max(0, time - sel.start), sel.duration) : 0;
  const onKey = !!sel && (['x', 'y', 'scale', 'rotation', 'opacity', 'volume'] as const).some((p) => keyframeAt(sel, p, local));

  return (
    <div className="flex h-11 shrink-0 items-center gap-0.5 border-t border-ink-850 px-2">
      <div className="tnum w-[104px] shrink-0 pl-1 text-[11.5px] leading-tight">
        <span className="text-fg">{formatTime(time, true, fps)}</span>
        <span className="text-fg-faint"> / {formatTime(dur)}</span>
      </div>
      <div className="flex flex-1 items-center justify-center gap-0.5">
        <IconButton icon={ChevronFirst} label="Previous frame (←)" size={34} iconSize={19} onClick={() => stepFrame(-1)} />
        <button
          onClick={togglePlay}
          aria-label={playing ? 'Pause (Space)' : 'Play (Space)'}
          title={playing ? 'Pause (Space)' : 'Play (Space)'}
          className="flex h-9 w-9 items-center justify-center rounded-full text-fg transition-colors hover:bg-ink-800"
        >
          {playing ? <Pause size={21} fill="currentColor" strokeWidth={0} /> : <Play size={21} fill="currentColor" strokeWidth={0} className="translate-x-[1px]" />}
        </button>
        <IconButton icon={ChevronLast} label="Next frame (→)" size={34} iconSize={19} onClick={() => stepFrame(1)} />
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {wide && (
          <>
            <IconButton icon={ZoomOut} label="Zoom out timeline" size={34} iconSize={17} onClick={() => setZoom(useEditor.getState().pxPerSec / 1.4)} />
            <IconButton icon={ZoomIn} label="Zoom in timeline" size={34} iconSize={17} onClick={() => setZoom(useEditor.getState().pxPerSec * 1.4)} />
          </>
        )}
        <button
          aria-label={onKey ? 'Remove keyframe' : 'Add keyframe'}
          title={onKey ? 'Remove keyframe' : 'Add keyframe at playhead'}
          disabled={!sel || !inClip}
          onClick={() => sel && toggleKeyframe(sel.id)}
          className={cx('flex h-[34px] w-[34px] items-center justify-center rounded-lg transition-colors disabled:opacity-25', onKey ? 'text-volt-ink' : 'text-fg hover:bg-ink-800')}
        >
          <Diamond size={17} strokeWidth={1.9} fill={onKey ? 'currentColor' : 'none'} />
        </button>
        <IconButton icon={Undo2} label="Undo" size={34} iconSize={18} disabled={!canUndo} onClick={undo} />
        <IconButton icon={Redo2} label="Redo" size={34} iconSize={18} disabled={!canRedo} onClick={redo} />
        <IconButton icon={Maximize2} label="Full screen preview" size={34} iconSize={17} onClick={() => usePanel.getState().setFullscreen(true)} />
      </div>
    </div>
  );
}
