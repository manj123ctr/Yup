import { memo, useEffect, useRef } from 'react';
import { Gauge, Image as ImageIcon, Music2, Type, VolumeX } from 'lucide-react';
import type { Clip, MediaAsset } from '../../../types/project';
import { allKeyframeTimes } from '../../../engine/scene';
import { cx } from '../../../components/ui/primitives';

/** Waveform drawn onto a canvas for the clip's source range. */
function Waveform({ asset, clip, width, height, color }: { asset: MediaAsset; clip: Clip; width: number; height: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !asset.peaks || !asset.peaksPerSecond) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.min(8192, Math.round(width * dpr)));
    const h = Math.max(1, Math.round(height * dpr));
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color;
    const pps = asset.peaksPerSecond;
    const peaks = asset.peaks;
    const step = Math.max(1, Math.round(2 * dpr));
    const gain = Math.min(2, Math.max(clip.volume, 0.05));
    for (let x = 0; x < w; x += step) {
      const t0 = clip.in + (x / w) * clip.duration * clip.speed;
      const t1 = clip.in + ((x + step) / w) * clip.duration * clip.speed;
      let m = 0;
      for (let i = Math.floor(t0 * pps); i <= Math.floor(t1 * pps) && i < peaks.length; i++) m = Math.max(m, peaks[i] ?? 0);
      const v = Math.min(1, Math.sqrt(m) * gain);
      const bh = Math.max(1, v * h);
      ctx.fillRect(x, h - bh, Math.max(1, step - dpr * 0.6), bh);
    }
  }, [asset.peaks, asset.peaksPerSecond, clip.in, clip.duration, clip.speed, clip.volume, width, height, color]);
  if (!asset.peaks) return null;
  return <canvas ref={ref} className="pointer-events-none absolute bottom-0 left-0" style={{ width, height }} />;
}

function Filmstrip({ asset, clip, width, height }: { asset: MediaAsset; clip: Clip; width: number; height: number }) {
  const frames = asset.filmstrip;
  const aspect = asset.width && asset.height ? asset.width / asset.height : 16 / 9;
  let tileW = Math.max(24, height * Math.min(aspect, 1.78));
  if (width / tileW > 160) tileW = width / 160;
  const count = Math.max(1, Math.ceil(width / tileW));
  if (!frames?.length) {
    return asset.poster ? (
      <div className="absolute inset-0 opacity-90" style={{ backgroundImage: `url(${asset.poster})`, backgroundSize: `auto 100%`, backgroundRepeat: 'repeat-x' }} />
    ) : null;
  }
  const tiles = [];
  for (let i = 0; i < count; i++) {
    const tMid = clip.in + ((i + 0.5) * tileW / width) * clip.duration * clip.speed;
    const idx = Math.min(frames.length - 1, Math.max(0, Math.floor((tMid / Math.max(asset.duration, 0.001)) * frames.length)));
    tiles.push(<img key={i} src={frames[idx]} alt="" draggable={false} className="absolute top-0 h-full object-cover" style={{ left: i * tileW, width: tileW + 1 }} />);
  }
  return <div className="absolute inset-0 overflow-hidden">{tiles}</div>;
}

interface Props {
  clip: Clip;
  asset?: MediaAsset;
  left: number;
  width: number;
  height: number;
  selected: boolean;
  dim: boolean;
  isMain: boolean;
  pps: number;
  onPointerDown: (e: React.PointerEvent, clip: Clip) => void;
  onTrimDown: (e: React.PointerEvent, clip: Clip, edge: 'start' | 'end') => void;
}

export const ClipView = memo(function ClipView({ clip, asset, left, width, height, selected, dim, isMain, pps, onPointerDown, onTrimDown }: Props) {
  const kind = clip.kind;
  const bg = kind === 'audio' ? 'bg-clip-audio' : kind === 'text' ? 'bg-clip-text' : 'bg-clip-video';
  const showWave = asset?.hasAudio && (kind === 'audio' || (isMain && kind === 'video' && !clip.muted)) && asset.peaks;
  const waveH = kind === 'audio' ? height - 14 : 12;
  const kfTimes = selected ? allKeyframeTimes(clip) : [];
  const label = kind === 'text' ? clip.text?.content.split('\n')[0] || 'Text' : clip.name;

  return (
    <div
      data-clip={clip.id}
      className={cx('absolute top-0 select-none-all', dim && 'opacity-35')}
      style={{ left, width: Math.max(2, width), height }}
      onPointerDown={(e) => onPointerDown(e, clip)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className={cx('absolute inset-0 overflow-hidden rounded-[5px]', bg, selected ? 'ring-2 ring-inset ring-white' : 'ring-1 ring-inset ring-white/[0.06]')}>
        {(kind === 'video' || kind === 'image') && asset && (kind === 'video' ? <Filmstrip asset={asset} clip={clip} width={width} height={height} /> : <div className="absolute inset-0" style={{ backgroundImage: asset.poster ? `url(${asset.poster})` : undefined, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />)}
        {showWave && asset && (
          <>
            {kind === 'video' && <div className="absolute inset-x-0 bottom-0 bg-black/55" style={{ height: waveH }} />}
            <Waveform asset={asset} clip={clip} width={width} height={waveH} color={kind === 'audio' ? '#5CCFAE' : 'rgba(255,255,255,.55)'} />
          </>
        )}
        {kind === 'text' && <div className="absolute inset-y-0 left-0 w-[3px] bg-volt-ink/70" />}
        {/* label row */}
        {width > 34 && (
          <div className={cx('absolute left-1.5 right-1.5 flex items-center gap-1 text-2xs font-medium', kind === 'text' ? 'top-1/2 -translate-y-1/2 text-volt-ink' : 'top-1 text-white [text-shadow:0_1px_2px_rgba(0,0,0,.8)]')}>
            {kind === 'text' && <Type size={11} className="shrink-0" />}
            {kind === 'audio' && <Music2 size={11} className="shrink-0 text-clip-wave" />}
            {kind === 'image' && width > 60 && <ImageIcon size={11} className="shrink-0" />}
            {(kind === 'text' || kind === 'audio' || width > 90) && <span className="truncate">{label}</span>}
            {clip.speed !== 1 && width > 70 && (
              <span className="ml-auto flex shrink-0 items-center gap-0.5 rounded bg-black/60 px-1 text-[9px]">
                <Gauge size={9} />
                {clip.speed}x
              </span>
            )}
            {clip.muted && kind !== 'text' && <VolumeX size={11} className={cx('shrink-0', clip.speed === 1 && 'ml-auto')} />}
          </div>
        )}
        {(clip.fadeIn > 0 || clip.audioFadeIn > 0) && <div className="pointer-events-none absolute left-0 top-0 h-full bg-gradient-to-r from-black/60 to-transparent" style={{ width: Math.max(clip.fadeIn, clip.audioFadeIn) * pps }} />}
        {(clip.fadeOut > 0 || clip.audioFadeOut > 0) && <div className="pointer-events-none absolute right-0 top-0 h-full bg-gradient-to-l from-black/60 to-transparent" style={{ width: Math.max(clip.fadeOut, clip.audioFadeOut) * pps }} />}
      </div>
      {kfTimes.map((t) => (
        <span key={t} className="pointer-events-none absolute bottom-0.5 h-2 w-2 -translate-x-1/2 rotate-45 border border-ink-950 bg-white" style={{ left: t * pps }} />
      ))}
      {selected && (
        <>
          <div
            onPointerDown={(e) => onTrimDown(e, clip, 'start')}
            className="absolute -left-3.5 top-0 z-10 flex h-full w-5 cursor-ew-resize items-center justify-center rounded-l-[5px] bg-white"
            style={{ touchAction: 'none' }}
            aria-label="Trim start"
          >
            <span className="h-3.5 w-[2px] rounded-full bg-ink-950" />
          </div>
          <div
            onPointerDown={(e) => onTrimDown(e, clip, 'end')}
            className="absolute -right-3.5 top-0 z-10 flex h-full w-5 cursor-ew-resize items-center justify-center rounded-r-[5px] bg-white"
            style={{ touchAction: 'none' }}
            aria-label="Trim end"
          >
            <span className="h-3.5 w-[2px] rounded-full bg-ink-950" />
          </div>
        </>
      )}
    </div>
  );
});
