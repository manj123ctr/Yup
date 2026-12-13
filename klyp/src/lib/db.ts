// Tiny promise wrapper over IndexedDB. Projects, media metadata, media blobs
// and custom fonts live here, scoped by the signed-in user's id.
import type { MediaAsset, Project, ProjectSummary } from '../types/project';

const DB_NAME = 'klyp';
const VERSION = 1;
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' }).createIndex('ownerId', 'ownerId');
      if (!db.objectStoreNames.contains('summaries')) db.createObjectStore('summaries', { keyPath: 'id' }).createIndex('ownerId', 'ownerId');
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' }).createIndex('ownerId', 'ownerId');
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      if (!db.objectStoreNames.contains('fonts')) db.createObjectStore('fonts', { keyPath: 'family' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name: string, mode: IDBTransactionMode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

function txDone(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });
}

export function summarize(p: Project): ProjectSummary {
  return {
    id: p.id,
    ownerId: p.ownerId,
    name: p.name,
    updatedAt: p.updatedAt,
    createdAt: p.createdAt,
    thumbnail: p.thumbnail,
    duration: p.duration,
    width: p.settings.width,
    height: p.settings.height,
    clipCount: p.timeline.clips.length,
  };
}

export const db = {
  async listProjects(ownerId: string): Promise<ProjectSummary[]> {
    const s = await store('summaries');
    const all = (await wrap(s.index('ownerId').getAll(ownerId))) as ProjectSummary[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async getProject(id: string): Promise<Project | undefined> {
    return wrap((await store('projects')).get(id)) as Promise<Project | undefined>;
  },
  async saveProject(p: Project): Promise<void> {
    const d = await open();
    const tx = d.transaction(['projects', 'summaries'], 'readwrite');
    tx.objectStore('projects').put(p);
    tx.objectStore('summaries').put(summarize(p));
    await txDone(tx);
  },
  async deleteProject(id: string): Promise<void> {
    const d = await open();
    const tx = d.transaction(['projects', 'summaries'], 'readwrite');
    tx.objectStore('projects').delete(id);
    tx.objectStore('summaries').delete(id);
    await txDone(tx);
  },

  async listAssets(ownerId: string): Promise<MediaAsset[]> {
    const s = await store('assets');
    const all = (await wrap(s.index('ownerId').getAll(ownerId))) as MediaAsset[];
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async getAssets(ids: string[]): Promise<MediaAsset[]> {
    const s = await store('assets');
    const out = await Promise.all(ids.map((id) => wrap(s.get(id)) as Promise<MediaAsset | undefined>));
    return out.filter(Boolean) as MediaAsset[];
  },
  async putAsset(a: MediaAsset, blob?: Blob): Promise<void> {
    const d = await open();
    const tx = d.transaction(['assets', 'blobs'], 'readwrite');
    tx.objectStore('assets').put(a);
    if (blob) tx.objectStore('blobs').put(blob, a.id);
    await txDone(tx);
  },
  async getBlob(id: string): Promise<Blob | undefined> {
    return wrap((await store('blobs')).get(id)) as Promise<Blob | undefined>;
  },
  async deleteAsset(id: string): Promise<void> {
    const d = await open();
    const tx = d.transaction(['assets', 'blobs'], 'readwrite');
    tx.objectStore('assets').delete(id);
    tx.objectStore('blobs').delete(id);
    await txDone(tx);
  },

  async listFonts(): Promise<{ family: string; data: ArrayBuffer }[]> {
    return wrap((await store('fonts')).getAll()) as Promise<{ family: string; data: ArrayBuffer }[]>;
  },
  async putFont(family: string, data: ArrayBuffer) {
    await wrap((await store('fonts', 'readwrite')).put({ family, data }));
  },

  async estimate() {
    try {
      return await navigator.storage?.estimate?.();
    } catch {
      return undefined;
    }
  },
  async requestPersistence() {
    try {
      if (navigator.storage?.persisted && !(await navigator.storage.persisted())) await navigator.storage.persist?.();
    } catch {
      /* not critical */
    }
  },
};
