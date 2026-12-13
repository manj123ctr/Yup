// Media import, probing and runtime caches (object URLs, decoded images).
import { Input, ALL_FORMATS, BlobSource } from 'mediabunny';
import type { MediaAsset } from '../types/project';
import { db } from './db';
import { uid } from './util';
import type { AnalyzeRequest, AnalyzeResult } from '../workers/analyze.worker';

export { ACCEPT, kindOf } from './formats';
import { kindOf } from './formats';

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
}

function elementProbe(url: string, kind: 'video' | 'audio') {
  return withTimeout(
    new Promise<{ duration: number; width: number; height: number }>((resolve, reject) => {
      const el = document.createElement(kind);
      el.preload = 'metadata';
      el.muted = true;
      (el as HTMLVideoElement).playsInline = true;
      el.onloadedmetadata = () => {
        const v = el as HTMLVideoElement;
        resolve({ duration: el.duration, width: v.videoWidth || 0, height: v.videoHeight || 0 });
        el.removeAttribute('src');
        el.load();
      };
      el.onerror = () => reject(new Error(kind === 'video' ? "This video format can't be played on this device." : "This audio format can't be played on this device."));
      el.src = url;
    }),
    15000,
    'Timed out reading the file.',
  );
}

async function imagePoster(bmp: ImageBitmap): Promise<string> {
  const h = 270;
  const w = Math.max(1, Math.round((bmp.width / bmp.height) * h));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.75);
}

async function probe(file: File, ownerId: string): Promise<MediaAsset> {
  const kind = kindOf(file);
  if (!kind) throw new Error(`${file.name}: unsupported file type.`);
  const base: MediaAsset = {
    id: uid('m'),
    ownerId,
    name: file.name,
    kind,
    mime: file.type,
    size: file.size,
    duration: 0,
    width: 0,
    height: 0,
    hasAudio: kind === 'audio',
    createdAt: Date.now(),
  };
  if (kind === 'image') {
    let bmp: ImageBitmap;
    try {
      bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      throw new Error(`${file.name}: this image format isn't supported on this device.`);
    }
    base.width = bmp.width;
    base.height = bmp.height;
    base.poster = await imagePoster(bmp);
    imageCache.set(base.id, bmp);
    return base;
  }

  // Container-level probe (fast; reads headers only).
  let mbDuration = 0;
  try {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      mbDuration = await input.computeDuration();
      const at = await input.getPrimaryAudioTrack();
      base.hasAudio = !!at;
      if (kind === 'video') {
        const vt = await input.getPrimaryVideoTrack();
        if (vt) {
          const rot = vt.rotation;
          base.width = rot % 180 === 0 ? vt.displayWidth : vt.displayHeight;
          base.height = rot % 180 === 0 ? vt.displayHeight : vt.displayWidth;
        }
      }
    } finally {
      input.dispose();
    }
  } catch {
    /* fall back to the media element below */
  }

  // Playback probe: confirms the device can actually play this file.
  const url = URL.createObjectURL(file);
  try {
    const m = await elementProbe(url, kind);
    base.duration = isFinite(m.duration) && m.duration > 0 ? m.duration : mbDuration;
    if (kind === 'video') {
      if (m.width && m.height) {
        base.width = m.width;
        base.height = m.height;
      }
      if (!base.width || !base.height) throw new Error(`${file.name}: could not read the video dimensions.`);
    }
  } catch (e) {
    URL.revokeObjectURL(url);
    throw new Error(`${file.name}: ${(e as Error).message}`);
  }
  urlCache.set(base.id, url);
  if (!base.duration) throw new Error(`${file.name}: could not read the duration.`);
  return base;
}

// ───────────────────────────── Background analysis ─────────────────────────────

let worker: Worker | null = null;
const pending = new Map<string, (r: AnalyzeResult) => void>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('../workers/analyze.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<AnalyzeResult>) => {
      pending.get(e.data.id)?.(e.data);
      pending.delete(e.data.id);
    };
  }
  return worker;
}

async function mainThreadPeaks(blob: Blob, duration: number): Promise<{ peaks: number[]; pps: number } | null> {
  if (blob.size > 150 * 1024 * 1024) return null;
  try {
    const Ctx = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    const ctx = new Ctx(1, 1, 44100);
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const pps = duration > 300 ? 10 : 25;
    const peaks = new Array(Math.ceil(buf.duration * pps) + 1).fill(0);
    for (let ch = 0; ch < Math.min(2, buf.numberOfChannels); ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i += 8) {
        const idx = Math.floor((i / buf.sampleRate) * pps);
        const v = Math.abs(d[i]);
        if (v > peaks[idx]) peaks[idx] = v;
      }
    }
    return { peaks: peaks.map((v) => Math.round(Math.min(1, v) * 1000) / 1000), pps };
  } catch {
    return null;
  }
}

export function analyzeInBackground(asset: MediaAsset, blob: Blob): Promise<MediaAsset> {
  if (asset.kind === 'image') return Promise.resolve(asset);
  return new Promise((resolve) => {
    pending.set(asset.id, async (r) => {
      const next: MediaAsset = { ...asset };
      if (r.poster) next.poster = r.poster;
      if (r.filmstrip?.length) next.filmstrip = r.filmstrip;
      if (r.peaks) {
        next.peaks = r.peaks;
        next.peaksPerSecond = r.peaksPerSecond;
      } else if (asset.hasAudio) {
        const m = await mainThreadPeaks(blob, asset.duration);
        if (m) {
          next.peaks = m.peaks;
          next.peaksPerSecond = m.pps;
        }
      }
      if (!next.poster && asset.kind === 'video') next.poster = await elementPoster(asset.id).catch(() => undefined);
      if (r.error && !next.filmstrip && asset.kind === 'video') next.analysisError = r.error;
      await db.putAsset(next);
      resolve(next);
    });
    try {
      getWorker().postMessage({ id: asset.id, blob, kind: asset.kind as 'video' | 'audio', duration: asset.duration } satisfies AnalyzeRequest);
    } catch (e) {
      pending.get(asset.id)?.({ id: asset.id, error: (e as Error).message });
    }
  });
}

/** Fallback poster from a <video> element (when WebCodecs can't decode the codec). */
async function elementPoster(assetId: string): Promise<string> {
  const url = await mediaUrl(assetId);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = url;
  await withTimeout(new Promise((r, j) => ((v.onloadeddata = r), (v.onerror = j))), 10000, 'poster timeout');
  v.currentTime = Math.min(0.4, v.duration / 3);
  await withTimeout(new Promise((r) => (v.onseeked = r)), 10000, 'poster timeout');
  const h = 270;
  const w = Math.round((v.videoWidth / v.videoHeight) * h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(v, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.72);
}

export interface ImportResult {
  assets: MediaAsset[];
  errors: string[];
}

/** Probe + persist files. Analysis continues in the background and reports via onAnalyzed. */
export async function importFiles(files: File[], ownerId: string, onAnalyzed: (a: MediaAsset) => void): Promise<ImportResult> {
  const assets: MediaAsset[] = [];
  const errors: string[] = [];
  await db.requestPersistence();
  for (const f of files) {
    try {
      const a = await probe(f, ownerId);
      await db.putAsset(a, f);
      assets.push(a);
      void analyzeInBackground(a, f).then(onAnalyzed);
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  return { assets, errors };
}

// ───────────────────────────── Runtime caches ─────────────────────────────

const urlCache = new Map<string, string>();
const imageCache = new Map<string, ImageBitmap>();
const blobCache = new Map<string, Promise<Blob | undefined>>();

export function getBlob(id: string) {
  let p = blobCache.get(id);
  if (!p) {
    p = db.getBlob(id);
    blobCache.set(id, p);
  }
  return p;
}

export async function mediaUrl(id: string): Promise<string> {
  const hit = urlCache.get(id);
  if (hit) return hit;
  const b = await getBlob(id);
  if (!b) throw new Error('Media file is missing from this device.');
  const u = URL.createObjectURL(b);
  urlCache.set(id, u);
  return u;
}

export function cachedImage(id: string) {
  return imageCache.get(id);
}

export async function loadImage(id: string): Promise<ImageBitmap> {
  const hit = imageCache.get(id);
  if (hit) return hit;
  const b = await getBlob(id);
  if (!b) throw new Error('Image is missing from this device.');
  const bmp = await createImageBitmap(b, { imageOrientation: 'from-image' });
  imageCache.set(id, bmp);
  return bmp;
}

export function releaseMedia(id: string) {
  const u = urlCache.get(id);
  if (u) URL.revokeObjectURL(u);
  urlCache.delete(id);
  imageCache.get(id)?.close();
  imageCache.delete(id);
  blobCache.delete(id);
}
