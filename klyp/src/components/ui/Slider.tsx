import { useRef } from 'react';
import { cx } from './primitives';
import { clamp, haptic } from '../../lib/util';

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  format?: (v: number) => string;
  /** Fill from this value (e.g. 0 for bipolar adjustments). */
  origin?: number;
  /** Double-tap the label to reset to this value. */
  reset?: number;
  disabled?: boolean;
  accent?: boolean;
}

export function Slider({ label, value, min, max, step = 0.01, onChange, onStart, onEnd, format, origin, reset, disabled, accent }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const g = useRef<{ id: number; x: number; y: number; v: number; mode: 'pending' | 'drag' | 'none'; w: number; left: number } | null>(null);
  const span = max - min;
  const pct = (v: number) => ((clamp(v, min, max) - min) / span) * 100;
  const o = origin ?? min;
  const quant = (v: number) => {
    const q = Math.round((v - min) / step) * step + min;
    return clamp(Number(q.toFixed(4)), min, max);
  };
  const lastHaptic = useRef(0);
  const emit = (v: number) => {
    const q = quant(v);
    if (origin !== undefined && Math.abs(q - origin) < step / 2 && Math.abs(value - origin) >= step / 2) {
      const now = performance.now();
      if (now - lastHaptic.current > 150) haptic(6);
      lastHaptic.current = now;
    }
    if (q !== value) onChange(q);
  };

  const onDown = (e: React.PointerEvent) => {
    if (disabled || !track.current) return;
    const r = track.current.getBoundingClientRect();
    g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, v: value, mode: e.pointerType === 'mouse' ? 'drag' : 'pending', w: r.width, left: r.left };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onStart?.();
    if (e.pointerType === 'mouse') emit(min + ((e.clientX - r.left) / r.width) * span);
  };
  const onMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (s.mode === 'pending') {
      if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) s.mode = 'drag';
      else if (Math.abs(dy) > 8) s.mode = 'none';
      else return;
    }
    if (s.mode !== 'drag') return;
    if (e.pointerType === 'mouse') emit(min + ((e.clientX - s.left) / s.w) * span);
    else emit(s.v + (dx / s.w) * span);
  };
  const onUp = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    if (s.mode === 'pending') emit(min + ((e.clientX - s.left) / s.w) * span); // tap = jump
    g.current = null;
    onEnd?.();
  };

  const lo = Math.min(pct(o), pct(value));
  const hi = Math.max(pct(o), pct(value));
  const shown = format ? format(value) : value.toFixed(2);

  return (
    <div className={cx('select-none py-1.5', disabled && 'opacity-40')}>
      <div className="mb-1 flex items-center justify-between text-xs">
        <button
          type="button"
          className="text-fg-muted"
          onDoubleClick={() => reset !== undefined && (onStart?.(), onChange(reset), onEnd?.())}
          title={reset !== undefined ? 'Double-tap to reset' : undefined}
        >
          {label}
        </button>
        <span className={cx('tnum font-medium', accent || (origin !== undefined && Math.abs(value - origin) > 1e-6) ? 'text-fg' : 'text-fg-faint')}>{shown}</span>
      </div>
      <div
        ref={track}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') (onStart?.(), emit(value + step * (e.shiftKey ? 10 : 1)), onEnd?.());
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') (onStart?.(), emit(value - step * (e.shiftKey ? 10 : 1)), onEnd?.());
        }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          if (g.current) onEnd?.();
          g.current = null;
        }}
        className="relative h-7 cursor-pointer outline-none"
        style={{ touchAction: 'pan-y' }}
      >
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-ink-700" />
        {origin !== undefined && origin !== min && <div className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-ink-500" style={{ left: `${pct(o)}%` }} />}
        <div className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-volt" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
        <div
          className="absolute top-1/2 h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,.5)]"
          style={{ left: `${pct(value)}%` }}
        />
      </div>
    </div>
  );
}
