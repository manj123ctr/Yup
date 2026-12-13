// Export engine: renders every frame of the timeline through the same scene
// evaluator + WebGL compositor used for preview, decodes source video
// frame-accurately with WebCodecs (Mediabunny), mixes audio offline, and
// muxes H.264/AAC (with fallbacks) into an MP4.

import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  canEncodeAudio,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  type InputAudioTrack,
  type InputVideoTrack,
  type StreamTargetChunk,
  type VideoCodec,
  type WrappedCanvas,
} from 'mediabunny';
import type { Clip, MediaAsset, Project } from '../types/project';
import { Compositor, type LayerSource } from './compositor';
import { audibleClips, audioGainAt, clipEnd, evaluateLayers, projectDuration, type Layer } from './scene';
import { ensureFont } from '../lib/fonts';
import { getBlob, loadImage } from '../lib/media';

export type ExportResolution = 720 | 1080 | 1440 | 2160;
export type ExportQuality = 'standard' | 'high' | 'max';

export interface ExportOptions {
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  /** Stream straight to a file picked by the user (desktop Chrome) instead of memory. */
  writable?: FileSystemWritableFileStream;
}

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'finalizing';
  progress: number;
  frame: number;
  totalFrames: number;
  elapsed: number;
  eta: number | null;
}

export interface ExportResult {
  blob?: Blob;
  size: number;
  width: number;
  height: number;
  duration: number;
  videoCodec: string;
  audioCodec: string | null;
  seconds: number;
}

export function outputSize(project: Project, res: ExportResolution) {
  const { width, height } = project.settings;
  const short = Math.min(width, height);
  const k = res / short;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(width * k), height: even(height * k) };
}

export function estimateBitrate(w: number, h: number, fps: number, q: ExportQuality) {
  const bpp = q === 'max' ? 0.16 : q === 'high' ? 0.1 : 0.065;
  return Math.max(1_000_000, Math.round(w * h * Math.min(fps, 60) * bpp * (fps > 30 ? 0.75 : 1)));
}

export async function videoCodecFor(w: number, h: number): Promise<VideoCodec | null> {
  return getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: w, height: h });
}

export class ExportCancelled extends Error {
  constructor() {
    super('Export cancelled');
  }
}

const SAMPLE_RATE = 48000;
const AUDIO_CHUNK = 8; // seconds per offline mix pass

interface VideoFeed {
  clip: Clip;
  times: number[];
  lastFrame: number;
  iter?: AsyncIterator<WrappedCanvas | null>;
  current: WrappedCanvas | null;
}

interface AssetHandle {
  input: Input;
  video?: InputVideoTrack | null;
  audio?: InputAudioTrack | null;
  firstVideoTs: number;
  decodedAudio?: AudioBuffer | null; // fallback full decode
}

export async function exportProject(
  project: Project,
  assets: Record<string, MediaAsset>,
  opts: ExportOptions,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
): Promise<ExportResult> {
  const began = performance.now();
  const check = () => {
    if (signal.aborted) throw new ExportCancelled();
  };
  const report = (p: Omit<ExportProgress, 'elapsed' | 'eta'>) => {
    const elapsed = (performance.now() - began) / 1000;
    const eta = p.phase === 'rendering' && p.progress > 0.02 ? (elapsed / p.progress) * (1 - p.progress) : null;
    onProgress({ ...p, elapsed, eta });
  };

  const duration = projectDuration(project);
  if (duration <= 0) throw new Error('The timeline is empty.');
  const { width, height } = outputSize(project, opts.resolution);
  const fps = opts.fps;
  const totalFrames = Math.max(1, Math.round(duration * fps));
  report({ phase: 'preparing', progress: 0, frame: 0, totalFrames });

  // ── Codecs ──
  const vcodec = await videoCodecFor(width, height);
  if (!vcodec) throw new Error(`This device can't encode video at ${width}×${height}. Try a lower resolution.`);
  const hasAudio = (id: string) => !!assets[id]?.hasAudio;
  const audible = audibleClips(project, hasAudio);
  let acodec: 'aac' | 'opus' | null = null;
  if (audible.length) {
    if (!(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SAMPLE_RATE }))) {
      try {
        const { registerAacEncoder } = await import('@mediabunny/aac-encoder');
        registerAacEncoder();
      } catch {
        /* fall through to opus */
      }
    }
    acodec = (await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: SAMPLE_RATE })) as 'aac' | 'opus' | null;
  }
  check();

  // ── Resources: fonts, images, inputs ──
  await Promise.all(
    project.timeline.clips.filter((c) => c.kind === 'text' && c.text).map((c) => ensureFont(c.text!.font, c.text!.weight, c.text!.italic)),
  );
  const images = new Map<string, ImageBitmap>();
  for (const c of project.timeline.clips) {
    if (c.kind === 'image' && c.assetId && !images.has(c.assetId)) images.set(c.assetId, await loadImage(c.assetId));
  }
  const handles = new Map<string, AssetHandle>();
  const handle = async (assetId: string): Promise<AssetHandle> => {
    let h = handles.get(assetId);
    if (h) return h;
    const blob = await getBlob(assetId);
    if (!blob) throw new Error(`Media for “${assets[assetId]?.name ?? assetId}” is missing on this device.`);
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    h = { input, firstVideoTs: 0 };
    handles.set(assetId, h);
    return h;
  };

  // ── Plan: which source timestamps each video clip needs, frame by frame ──
  const feeds = new Map<string, VideoFeed>();
  for (let i = 0; i < totalFrames; i++) {
    const t = i / fps;
    const seen = new Set<string>();
    for (const l of evaluateLayers(project, t)) {
      if (l.clip.kind !== 'video' || seen.has(l.clip.id)) continue;
      seen.add(l.clip.id);
      let f = feeds.get(l.clip.id);
      if (!f) {
        f = { clip: l.clip, times: [], lastFrame: i, current: null };
        feeds.set(l.clip.id, f);
      }
      f.times.push(l.sourceTime);
      f.lastFrame = i;
    }
    if (i % 500 === 0) {
      check();
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  for (const f of feeds.values()) {
    const a = assets[f.clip.assetId!];
    const h = await handle(f.clip.assetId!);
    if (h.video === undefined) {
      h.video = await h.input.getPrimaryVideoTrack();
      if (h.video && !(await h.video.canDecode())) throw new Error(`This device can't decode “${a?.name}” for export (codec ${h.video.codec ?? 'unknown'}).`);
      h.firstVideoTs = h.video ? Math.max(0, await h.video.getFirstTimestamp()) : 0;
    }
    const max = Math.max(0, (a?.duration ?? Infinity) - 1 / 120);
    let prev = -Infinity;
    // clamp + keep monotonic for the optimised decode path
    f.times = f.times.map((s) => {
      const v = Math.max(prev, Math.min(Math.max(0, s), max)) + h.firstVideoTs;
      prev = v - h.firstVideoTs;
      return v;
    });
  }
  check();

  // ── Output ──
  const canvas: HTMLCanvasElement | OffscreenCanvas =
    typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
  const compositor = new Compositor(canvas);
  compositor.resize(width, height);

  const memory = !opts.writable;
  const target = memory
    ? new BufferTarget()
    : new StreamTarget(
        new WritableStream<StreamTargetChunk>({
          write: async (chunk) => {
            await opts.writable!.write({ type: 'write', position: chunk.position, data: chunk.data });
          },
        }),
        { chunked: true },
      );
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: memory ? 'in-memory' : false }), target });
  const bitrate = estimateBitrate(width, height, fps, opts.quality);
  const videoSource = new CanvasSource(canvas, { codec: vcodec, bitrate, keyFrameInterval: 2, latencyMode: 'quality', bitrateMode: 'variable' });
  output.addVideoTrack(videoSource, { frameRate: fps });
  let audioSource: AudioBufferSource | null = null;
  if (acodec) {
    audioSource = new AudioBufferSource({ codec: acodec, bitrate: 192_000 });
    output.addAudioTrack(audioSource);
  }

  const cleanup = async () => {
    for (const f of feeds.values()) await f.iter?.return?.(undefined).catch(() => {});
    for (const h of handles.values()) h.input.dispose();
    compositor.destroy();
  };

  try {
    await output.start();

    // ── Audio mixing (chunked offline render, interleaved with video) ──
    let audioDone = 0;
    const mixUntil = async (tEnd: number) => {
      if (!audioSource) return;
      while (audioDone < Math.min(tEnd, duration) - 1e-6) {
        const t0 = audioDone;
        const t1 = Math.min(duration, t0 + AUDIO_CHUNK);
        const buf = await renderAudioChunk(audible, assets, handle, t0, t1);
        await audioSource.add(buf);
        audioDone = t1;
        check();
      }
    };

    const frameCanvases = new Map<string, WrappedCanvas | null>();
    const resolve = (layer: Layer): LayerSource | null => {
      const c = layer.clip;
      if (c.kind === 'image') {
        const img = images.get(c.assetId!);
        return img ? { image: img, width: img.width, height: img.height, key: 'img:' + c.assetId, dynamic: false } : null;
      }
      if (c.kind === 'video') {
        const w = frameCanvases.get(c.id);
        if (!w) return null;
        return { image: w.canvas as TexImageSource, width: w.canvas.width, height: w.canvas.height, key: 'vid:' + c.id, dynamic: true };
      }
      return null;
    };

    for (let i = 0; i < totalFrames; i++) {
      check();
      const t = i / fps;
      await mixUntil(t + AUDIO_CHUNK);
      const layers = evaluateLayers(project, t);
      frameCanvases.clear();
      const pulled = new Set<string>();
      for (const l of layers) {
        if (l.clip.kind !== 'video' || pulled.has(l.clip.id)) continue;
        pulled.add(l.clip.id);
        const f = feeds.get(l.clip.id)!;
        if (!f.iter) {
          const h = await handle(l.clip.assetId!);
          if (!h.video) continue;
          const maxSide = Math.max(width, height) * 1.25;
          const dw = h.video.displayWidth;
          const dh = h.video.displayHeight;
          const rot = h.video.rotation % 180 !== 0;
          const longSide = Math.max(dw, dh);
          const sinkOpts = longSide > maxSide ? (rot ? (dh >= dw ? { width: Math.round(maxSide) } : { height: Math.round(maxSide) }) : dw >= dh ? { width: Math.round(maxSide) } : { height: Math.round(maxSide) }) : {};
          const sink = new CanvasSink(h.video, { ...sinkOpts, poolSize: 2 });
          f.iter = sink.canvasesAtTimestamps(f.times)[Symbol.asyncIterator]();
        }
        const r = await f.iter.next();
        if (!r.done && r.value) f.current = r.value;
        frameCanvases.set(f.clip.id, f.current);
        if (i >= f.lastFrame) {
          // free the decoder as soon as the clip is finished
          const it = f.iter;
          f.iter = undefined;
          f.times = [];
          void it.return?.(undefined);
        }
      }
      compositor.render(layers, resolve, project.settings.background, t);
      await videoSource.add(t, 1 / fps);
      if (i % 3 === 0 || i === totalFrames - 1) report({ phase: 'rendering', progress: (i + 1) / totalFrames, frame: i + 1, totalFrames });
      if (i % 8 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    await mixUntil(duration);
    report({ phase: 'finalizing', progress: 1, frame: totalFrames, totalFrames });
    videoSource.close();
    audioSource?.close();
    await output.finalize();
    if (opts.writable) await opts.writable.close();
  } catch (e) {
    await output.cancel().catch(() => {});
    if (opts.writable) await opts.writable.abort().catch(() => {});
    await cleanup();
    throw e;
  }
  await cleanup();

  const buffer = memory ? (target as BufferTarget).buffer : null;
  const blob = buffer ? new Blob([buffer], { type: 'video/mp4' }) : undefined;
  return {
    blob,
    size: blob?.size ?? 0,
    width,
    height,
    duration,
    videoCodec: vcodec,
    audioCodec: acodec,
    seconds: (performance.now() - began) / 1000,
  };
}

// ───────────────────────────── Audio ─────────────────────────────

async function decodeWhole(blob: Blob): Promise<AudioBuffer | null> {
  if (blob.size > 250 * 1024 * 1024) return null;
  try {
    const ctx = new OfflineAudioContext(2, 1, SAMPLE_RATE);
    return await ctx.decodeAudioData(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

async function renderAudioChunk(
  clips: Clip[],
  assets: Record<string, MediaAsset>,
  handle: (id: string) => Promise<AssetHandle>,
  t0: number,
  t1: number,
): Promise<AudioBuffer> {
  const frames = Math.round(t1 * SAMPLE_RATE) - Math.round(t0 * SAMPLE_RATE);
  const ctx = new OfflineAudioContext(2, Math.max(1, frames), SAMPLE_RATE);
  for (const c of clips) {
    const cs = c.start;
    const ce = clipEnd(c);
    if (ce <= t0 || cs >= t1) continue;
    const l0 = Math.max(0, t0 - cs);
    const l1 = Math.min(c.duration, t1 - cs);
    const src0 = c.in + l0 * c.speed;
    const src1 = c.in + l1 * c.speed;
    const gain = ctx.createGain();
    // gain envelope sampled at 200 Hz across this chunk's slice of the clip
    const winStart = cs + l0 - t0;
    const winDur = l1 - l0;
    const n = Math.max(2, Math.ceil(winDur * 200));
    const curve = new Float32Array(n);
    for (let k = 0; k < n; k++) curve[k] = audioGainAt(c, l0 + (k / (n - 1)) * winDur);
    gain.gain.setValueAtTime(curve[0], 0);
    if (winDur > 0.01) gain.gain.setValueCurveAtTime(curve, Math.max(0, winStart), winDur);
    gain.connect(ctx.destination);
    const stopAt = ce - t0;

    const h = await handle(c.assetId!);
    if (h.audio === undefined) {
      h.audio = await h.input.getPrimaryAudioTrack();
      if (h.audio && !(await h.audio.canDecode())) h.audio = null;
      if (!h.audio) h.decodedAudio = await decodeWhole((await getBlob(c.assetId!))!);
    }
    const schedule = (buffer: AudioBuffer, bufTs: number, offsetLimit?: number) => {
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.playbackRate.value = c.speed;
      const when = cs + (bufTs - c.in) / c.speed - t0;
      let offset = 0;
      let at = when;
      if (at < winStart) {
        offset = (winStart - at) * c.speed;
        at = winStart;
      }
      if (offset >= buffer.duration) return;
      node.connect(gain);
      node.start(Math.max(0, at), offset, offsetLimit);
      node.stop(Math.max(at, stopAt));
    };
    if (h.audio) {
      const sink = new AudioBufferSink(h.audio);
      for await (const w of sink.buffers(Math.max(0, src0 - 0.05), src1 + 0.05)) schedule(w.buffer, w.timestamp);
    } else if (h.decodedAudio) {
      schedule(h.decodedAudio, 0);
    } else {
      console.warn('No decodable audio for', assets[c.assetId!]?.name);
    }
  }
  return await ctx.startRendering();
}
