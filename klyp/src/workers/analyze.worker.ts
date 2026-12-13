/// <reference lib="webworker" />
// Background media analysis: filmstrip thumbnails + audio waveform peaks.
// Runs off the main thread so importing large files never freezes the UI.
import { Input, ALL_FORMATS, BlobSource, CanvasSink, AudioSampleSink } from 'mediabunny';

export interface AnalyzeRequest {
  id: string;
  blob: Blob;
  kind: 'video' | 'audio';
  duration: number;
}
export interface AnalyzeResult {
  id: string;
  poster?: string;
  filmstrip?: string[];
  peaks?: number[];
  peaksPerSecond?: number;
  error?: string;
}

async function canvasToDataURL(c: OffscreenCanvas | HTMLCanvasElement, q = 0.62): Promise<string> {
  const blob = await (c as OffscreenCanvas).convertToBlob({ type: 'image/jpeg', quality: q });
  return await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

async function analyze(req: AnalyzeRequest): Promise<AnalyzeResult> {
  const out: AnalyzeResult = { id: req.id };
  const input = new Input({ source: new BlobSource(req.blob), formats: ALL_FORMATS });
  const errors: string[] = [];
  try {
    const duration = req.duration || (await input.computeDuration());
    if (req.kind === 'video') {
      try {
        const vt = await input.getPrimaryVideoTrack();
        if (vt && (await vt.canDecode())) {
          const first = await vt.getFirstTimestamp();
          const posterSink = new CanvasSink(vt, { height: 270, fit: 'contain' });
          const p = await posterSink.getCanvas(first + Math.min(0.4, duration / 3));
          if (p) out.poster = await canvasToDataURL(p.canvas, 0.72);
          const n = Math.max(2, Math.min(40, Math.ceil(duration / 1.5)));
          const times = Array.from({ length: n }, (_, i) => first + ((i + 0.5) * duration) / n);
          const sink = new CanvasSink(vt, { height: 80, poolSize: 2 });
          const strip: string[] = [];
          for await (const c of sink.canvasesAtTimestamps(times)) {
            strip.push(c ? await canvasToDataURL(c.canvas, 0.55) : strip[strip.length - 1] ?? '');
          }
          out.filmstrip = strip;
        } else errors.push('video codec not decodable for thumbnails');
      } catch (e) {
        errors.push('thumbnails: ' + (e as Error).message);
      }
    }
    try {
      const at = await input.getPrimaryAudioTrack();
      if (at && (await at.canDecode())) {
        const pps = duration > 1200 ? 5 : duration > 300 ? 10 : 25;
        const peaks = new Float32Array(Math.ceil(duration * pps) + 1);
        const sink = new AudioSampleSink(at);
        let buf = new Float32Array(0);
        for await (const s of sink.samples()) {
          const frames = s.numberOfFrames;
          if (buf.length < frames) buf = new Float32Array(frames);
          const chans = Math.min(2, s.numberOfChannels);
          for (let ch = 0; ch < chans; ch++) {
            s.copyTo(buf, { planeIndex: ch, format: 'f32-planar' });
            const t0 = s.timestamp;
            for (let i = 0; i < frames; i += 4) {
              const idx = Math.floor((t0 + i / s.sampleRate) * pps);
              if (idx < 0 || idx >= peaks.length) continue;
              const v = Math.abs(buf[i]);
              if (v > peaks[idx]) peaks[idx] = v;
            }
          }
          s.close();
        }
        out.peaks = Array.from(peaks, (v) => Math.round(Math.min(1, v) * 1000) / 1000);
        out.peaksPerSecond = pps;
      }
    } catch (e) {
      errors.push('waveform: ' + (e as Error).message);
    }
  } finally {
    input.dispose();
  }
  if (errors.length) out.error = errors.join('; ');
  return out;
}

// Process one job at a time to bound memory on phones.
let chain = Promise.resolve();
self.onmessage = (e: MessageEvent<AnalyzeRequest>) => {
  chain = chain.then(async () => {
    try {
      (self as unknown as Worker).postMessage(await analyze(e.data));
    } catch (err) {
      (self as unknown as Worker).postMessage({ id: e.data.id, error: (err as Error).message } satisfies AnalyzeResult);
    }
  });
};
