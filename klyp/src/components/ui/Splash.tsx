import { Spinner, Wordmark } from './primitives';

export function Splash({ label }: { label?: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 bg-ink-950">
      <Wordmark size={26} />
      <div className="flex items-center gap-2 text-xs text-fg-faint">
        <Spinner size={14} />
        {label ?? 'Loading'}
      </div>
    </div>
  );
}
