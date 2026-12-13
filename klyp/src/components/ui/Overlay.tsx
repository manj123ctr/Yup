import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cx, IconButton } from './primitives';
import { useUI } from '../../store/ui';

/** Modal: bottom sheet on phones, centred dialog on larger screens. */
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={onClose} />
      <div
        className={cx(
          'relative flex max-h-[92dvh] w-full animate-sheet-in flex-col overflow-hidden rounded-t-2xl border-t border-ink-700 bg-ink-900 pb-safe sm:rounded-2xl sm:border',
          wide ? 'sm:max-w-xl' : 'sm:max-w-md',
        )}
      >
        <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-ink-600 sm:hidden" />
        {title && (
          <div className="flex items-center justify-between px-4 pb-1 pt-2 sm:pt-3">
            <h2 className="text-base font-semibold">{title}</h2>
            <IconButton icon={X} label="Close" onClick={onClose} size={36} iconSize={18} className="text-fg-muted" />
          </div>
        )}
        <div className="thin-scroll overflow-y-auto px-4 pb-4">{children}</div>
      </div>
    </div>
  );
}

export function ActionSheet({
  open,
  onClose,
  title,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  actions: { label: string; icon?: React.ComponentType<{ size?: number; strokeWidth?: number }>; danger?: boolean; onSelect: () => void }[];
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="-mx-2 flex flex-col">
        {actions.map((a) => (
          <button
            key={a.label}
            onClick={() => {
              onClose();
              a.onSelect();
            }}
            className={cx('flex h-12 items-center gap-3 rounded-lg px-3 text-left text-sm hover:bg-ink-800 active:bg-ink-750', a.danger ? 'text-danger' : 'text-fg')}
          >
            {a.icon && <a.icon size={18} strokeWidth={1.8} />}
            {a.label}
          </button>
        ))}
      </div>
    </Modal>
  );
}

export function Toaster() {
  const toasts = useUI((s) => s.toasts);
  const dismiss = useUI((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-4" style={{ bottom: 'calc(var(--sab) + 140px)' }} aria-live="polite">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={cx(
            'pointer-events-auto max-w-sm animate-sheet-in rounded-lg border px-3.5 py-2.5 text-left text-sm shadow-xl shadow-black/40 backdrop-blur',
            t.kind === 'error' ? 'border-danger/30 bg-[#2a1416]/95 text-[#ffd5d6]' : t.kind === 'success' ? 'border-volt/30 bg-ink-800/95 text-fg' : 'border-ink-700 bg-ink-800/95 text-fg',
          )}
        >
          {t.text}
        </button>
      ))}
    </div>
  );
}

/** Confirmation dialog. */
export function Confirm({ open, title, body, confirm, danger, onConfirm, onClose }: { open: boolean; title: string; body?: string; confirm: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {body && <p className="mb-4 text-sm text-fg-muted">{body}</p>}
      <div className="flex gap-2">
        <button onClick={onClose} className="h-10 flex-1 rounded-lg bg-ink-750 text-sm font-medium hover:bg-ink-700">
          Cancel
        </button>
        <button
          onClick={() => {
            onClose();
            onConfirm();
          }}
          className={cx('h-10 flex-1 rounded-lg text-sm font-medium', danger ? 'bg-danger text-white' : 'bg-volt text-white')}
        >
          {confirm}
        </button>
      </div>
    </Modal>
  );
}
