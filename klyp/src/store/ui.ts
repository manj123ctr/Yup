import { create } from 'zustand';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'success';
}

type Route = { name: 'home' } | { name: 'editor'; projectId: string };

interface UIState {
  route: Route;
  toasts: Toast[];
  go(r: Route, replace?: boolean): void;
  toast(text: string, kind?: Toast['kind'], ms?: number): void;
  dismiss(id: number): void;
}

let n = 0;
export const useUI = create<UIState>((set, get) => ({
  route: { name: 'home' },
  toasts: [],
  go(r, replace = false) {
    const url = r.name === 'editor' ? `#/edit/${r.projectId}` : '#/';
    if (replace) history.replaceState(r, '', url);
    else history.pushState(r, '', url);
    set({ route: r });
  },
  toast(text, kind = 'info', ms = 3200) {
    const id = ++n;
    set({ toasts: [...get().toasts.slice(-2), { id, text, kind }] });
    setTimeout(() => get().dismiss(id), ms);
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));

export function routeFromHash(): Route {
  const m = location.hash.match(/^#\/edit\/([\w-]+)/);
  return m ? { name: 'editor', projectId: m[1] } : { name: 'home' };
}

export const toast = (text: string, kind?: Toast['kind'], ms?: number) => useUI.getState().toast(text, kind, ms);
