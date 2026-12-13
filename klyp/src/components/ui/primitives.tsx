import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'light';

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; icon?: LucideIcon }>(
  function Button({ variant = 'secondary', size = 'md', icon: Icon, className, children, ...rest }, ref) {
    return (
      <button
        ref={ref}
        {...rest}
        className={cx(
          'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-medium transition-[background,color,opacity] duration-150 disabled:pointer-events-none disabled:opacity-40',
          size === 'sm' ? 'h-8 rounded-md px-3 text-xs' : 'h-10 rounded-lg px-4 text-sm',
          variant === 'primary' && 'bg-volt text-white hover:bg-[#9a7fff] active:bg-volt-deep',
          variant === 'secondary' && 'bg-ink-750 text-fg hover:bg-ink-700 active:bg-ink-600',
          variant === 'ghost' && 'text-fg-muted hover:bg-ink-800 hover:text-fg active:bg-ink-750',
          variant === 'danger' && 'bg-danger/15 text-danger hover:bg-danger/25',
          variant === 'light' && 'bg-fg text-ink-950 hover:bg-white active:bg-[#dcdce0]',
          className,
        )}
      >
        {Icon && <Icon size={size === 'sm' ? 15 : 17} strokeWidth={1.9} />}
        {children}
      </button>
    );
  },
);

export function IconButton({
  icon: Icon,
  label,
  active,
  size = 40,
  iconSize = 20,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; active?: boolean; size?: number; iconSize?: number }) {
  return (
    <button
      aria-label={label}
      title={label}
      {...rest}
      style={{ width: size, height: size }}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-lg transition-colors duration-150 disabled:pointer-events-none disabled:opacity-30',
        active ? 'bg-volt-soft text-volt-ink' : 'text-fg hover:bg-ink-800 active:bg-ink-750',
        className,
      )}
    >
      <Icon size={iconSize} strokeWidth={1.8} />
    </button>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: { value: T; label: ReactNode; disabled?: boolean }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cx('flex rounded-lg bg-ink-850 p-0.5', className)} role="radiogroup">
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cx(
            'h-8 flex-1 rounded-md px-2 text-xs font-medium transition-colors duration-150 disabled:opacity-30',
            o.value === value ? 'bg-ink-700 text-fg shadow-[0_1px_0_rgba(255,255,255,.04)_inset]' : 'text-fg-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx('relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200', checked ? 'bg-volt' : 'bg-ink-600')}
    >
      <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ease-out', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  );
}

export function Label({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <span className="text-2xs font-semibold uppercase tracking-[0.08em] text-fg-faint">{children}</span>
      {right}
    </div>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="animate-spin" aria-hidden>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({ size = 20 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 select-none" aria-label="KLYP">
      <svg width={size} height={size} viewBox="140 128 264 256" aria-hidden>
        <rect x="140" y="128" width="58" height="256" rx="6" fill="#F3F3F5" />
        <path d="M232 250 L338 128 H404 L290 256 Z" fill="#F3F3F5" />
        <path d="M262 290 L300 248 L404 384 H338 Z" fill="#8A6BFF" />
      </svg>
      <span style={{ fontSize: size * 0.82, letterSpacing: '0.22em' }} className="font-bold leading-none text-fg">
        KLYP
      </span>
    </span>
  );
}

export const SWATCHES = ['#FFFFFF', '#000000', '#FFE14D', '#FF9F43', '#FF5A5F', '#FF6FB5', '#B9A8FF', '#8A6BFF', '#4D8DFF', '#3DD6F5', '#5CCFAE', '#7BD88F', '#9A9AA6', '#2A2A31'];

export function ColorRow({ value, onChange, allowNone }: { value: string; onChange: (v: string) => void; allowNone?: boolean }) {
  return (
    <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 py-1">
      {allowNone && (
        <button
          aria-label="No colour"
          onClick={() => onChange('')}
          className={cx('relative h-8 w-8 shrink-0 rounded-full border border-ink-600', !value && 'ring-2 ring-volt ring-offset-2 ring-offset-ink-900')}
        >
          <span className="absolute left-1/2 top-1/2 h-px w-6 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-danger" />
        </button>
      )}
      <label className="relative h-8 w-8 shrink-0 cursor-pointer overflow-hidden rounded-full border border-ink-600" style={{ background: 'conic-gradient(red,yellow,lime,cyan,blue,magenta,red)' }} title="Custom colour">
        <input type="color" value={value || '#ffffff'} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 opacity-0" aria-label="Custom colour" />
      </label>
      {SWATCHES.map((c) => (
        <button
          key={c}
          aria-label={c}
          onClick={() => onChange(c)}
          className={cx('h-8 w-8 shrink-0 rounded-full border border-white/10', value.toUpperCase() === c && 'ring-2 ring-volt ring-offset-2 ring-offset-ink-900')}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}
