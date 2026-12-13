import { create } from 'zustand';
import type { Project, ProjectSummary } from '../types/project';
import { db } from '../lib/db';
import { makeProject } from '../engine/catalog';
import { deepClone, uid } from '../lib/util';

const SESSION_KEY = 'klyp.session';

interface LibraryState {
  ownerId: string | null;
  projects: ProjectSummary[];
  loading: boolean;
  load(ownerId: string): Promise<void>;
  create(name: string, w: number, h: number, fps?: number): Promise<Project>;
  remove(id: string): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  duplicate(id: string): Promise<void>;
}

export const useLibrary = create<LibraryState>((set, get) => ({
  ownerId: null,
  projects: [],
  loading: true,
  async load(ownerId) {
    set({ ownerId, loading: get().ownerId !== ownerId });
    const projects = await db.listProjects(ownerId);
    set({ projects, loading: false });
  },
  async create(name, w, h, fps = 30) {
    const owner = get().ownerId ?? 'guest';
    const p = makeProject(owner, name, w, h, fps);
    await db.saveProject(p);
    await get().load(owner);
    return p;
  },
  async remove(id) {
    await db.deleteProject(id);
    set({ projects: get().projects.filter((p) => p.id !== id) });
  },
  async rename(id, name) {
    const p = await db.getProject(id);
    if (!p) return;
    p.name = name.trim() || 'Untitled';
    p.updatedAt = Date.now();
    await db.saveProject(p);
    await get().load(p.ownerId);
  },
  async duplicate(id) {
    const p = await db.getProject(id);
    if (!p) return;
    const copy: Project = { ...deepClone(p), id: uid('p'), name: `${p.name} copy`, createdAt: Date.now(), updatedAt: Date.now() };
    await db.saveProject(copy);
    await get().load(p.ownerId);
  },
}));

/** Re-own every project and asset (guest → signed-in account). */
export async function migrateOwner(from: string, to: string) {
  const summaries = await db.listProjects(from);
  for (const s of summaries) {
    const p = await db.getProject(s.id);
    if (p) await db.saveProject({ ...p, ownerId: to });
  }
  for (const a of await db.listAssets(from)) await db.putAsset({ ...a, ownerId: to });
}

// ───────────── crash recovery: remember the project open in the editor ─────────────

export const session = {
  begin(projectId: string, name: string) {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ projectId, name, at: Date.now() }));
  },
  end() {
    localStorage.removeItem(SESSION_KEY);
  },
  /** A session left open means the app was killed / crashed while editing. */
  orphan(): { projectId: string; name: string; at: number } | null {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    } catch {
      return null;
    }
  },
};
