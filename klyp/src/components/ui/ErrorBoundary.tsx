import { Component, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from './primitives';

/**
 * Last line of defence: if a screen throws while rendering, show a way out instead of a
 * blank page. Projects autosave continuously, so reloading loses at most the last edit.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('KLYP crashed:', error);
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full min-h-dvh flex-col items-center justify-center gap-5 bg-ink-950 px-8 text-center">
        <div>
          <p className="text-base font-semibold text-fg">Something went wrong</p>
          <p className="mt-1.5 max-w-xs text-sm text-fg-muted">KLYP hit an unexpected error. Your project was saved on this device — reloading will bring you back to it.</p>
          <p className="mt-3 max-w-xs truncate font-mono text-2xs text-fg-faint">{this.state.error.message}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => (location.hash = '', location.reload())}>
            Go to projects
          </Button>
          <Button variant="primary" icon={RotateCcw} onClick={() => location.reload()}>
            Reload
          </Button>
        </div>
      </div>
    );
  }
}
