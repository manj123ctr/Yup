import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { usePanel } from './runtime';
import { cx } from '../../components/ui/primitives';

export function Panel({ title, children, actions, tabs, padded = true }: { title: string; children: ReactNode; actions?: ReactNode; tabs?: ReactNode; padded?: boolean }) {
  const close = usePanel((s) => s.close);
  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-900">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-ink-800 pl-4 pr-1.5">
        <h3 className="flex-1 truncate text-sm font-semibold">{title}</h3>
        {actions}
        <button onClick={close} aria-label="Done" className="flex h-9 w-9 items-center justify-center rounded-lg text-volt-ink hover:bg-ink-800">
          <Check size={20} strokeWidth={2.2} />
        </button>
      </div>
      {tabs && <div className="shrink-0 border-b border-ink-800 px-2">{tabs}</div>}
      <div className={cx('thin-scroll min-h-0 flex-1 overflow-y-auto', padded && 'px-4 py-3')}>{children}</div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div className="no-scrollbar flex gap-1 overflow-x-auto" role="tablist">
      {items.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx('relative h-10 shrink-0 px-3 text-xs font-medium transition-colors', value === t.id ? 'text-fg' : 'text-fg-faint hover:text-fg-muted')}
        >
          {t.label}
          {value === t.id && <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-fg" />}
        </button>
      ))}
    </div>
  );
}

export function EmptyHint({ children }: { children: ReactNode }) {
  return <div className="flex h-full min-h-[120px] items-center justify-center px-6 text-center text-xs text-fg-faint">{children}</div>;
}
