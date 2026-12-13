import type {
  ColorAdjust,
  ChromaKey,
  Clip,
  EffectType,
  Project,
  TextAnim,
  TextStyle,
  Track,
  TrackKind,
  Transform,
  TransitionType,
} from '../types/project';
import { uid } from '../lib/util';

// ───────────────────────────── Defaults ─────────────────────────────

export const DEFAULT_TRANSFORM: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

export const DEFAULT_COLOR: ColorAdjust = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  vignette: 0,
  grain: 0,
  sharpen: 0,
};

export const DEFAULT_CHROMA: ChromaKey = { enabled: false, color: '#00ff00', similarity: 0.32, smoothness: 0.1, spill: 0.5 };

export const DEFAULT_TEXT: TextStyle = {
  content: 'Your text',
  font: 'Inter',
  weight: 700,
  italic: false,
  size: 0.075,
  color: '#FFFFFF',
  align: 'center',
  letterSpacing: 0,
  lineHeight: 1.15,
  strokeColor: '#000000',
  strokeWidth: 0,
  shadow: 0.35,
  background: '',
  backgroundOpacity: 0.7,
  uppercase: false,
  animIn: 'fade',
  animOut: 'fade',
  animDuration: 0.35,
};

export const IMAGE_DEFAULT_DURATION = 4;
export const TEXT_DEFAULT_DURATION = 3;

export function makeTrack(kind: TrackKind, name?: string): Track {
  return {
    id: uid('t'),
    kind,
    name: name ?? (kind === 'video' ? 'Video' : kind === 'audio' ? 'Audio' : 'Text'),
    muted: false,
    hidden: false,
    locked: false,
  };
}

export function makeClip(partial: Partial<Clip> & Pick<Clip, 'trackId' | 'kind' | 'start' | 'duration'>): Clip {
  return {
    id: uid('c'),
    name: partial.kind,
    in: 0,
    speed: 1,
    transform: { ...DEFAULT_TRANSFORM },
    keyframes: {},
    color: { ...DEFAULT_COLOR },
    filter: { id: 'none', intensity: 1 },
    effects: [],
    chroma: { ...DEFAULT_CHROMA },
    fadeIn: 0,
    fadeOut: 0,
    volume: 1,
    audioFadeIn: 0,
    audioFadeOut: 0,
    muted: false,
    ...partial,
  };
}

export function makeProject(ownerId: string, name: string, width: number, height: number, fps = 30): Project {
  const main = makeTrack('video', 'Main');
  const now = Date.now();
  return {
    id: uid('p'),
    ownerId,
    name,
    createdAt: now,
    updatedAt: now,
    settings: { width, height, fps, background: '#000000', backgroundMode: 'color' },
    timeline: { tracks: [main], clips: [] },
    duration: 0,
  };
}

// ───────────────────────────── Canvas formats ─────────────────────────────

export const FORMATS = [
  { id: '16:9', label: 'Landscape', hint: 'YouTube, TV', w: 1920, h: 1080 },
  { id: '9:16', label: 'Portrait', hint: 'Reels, TikTok, Shorts', w: 1080, h: 1920 },
  { id: '1:1', label: 'Square', hint: 'Feed posts', w: 1080, h: 1080 },
  { id: '4:5', label: 'Vertical', hint: 'Instagram feed', w: 1080, h: 1350 },
  { id: '21:9', label: 'Cinema', hint: 'Widescreen', w: 2560, h: 1080 },
] as const;

// ───────────────────────────── Filters ─────────────────────────────

/** 3x4 colour matrix rows (r,g,b,offset) plus extra adjustments. */
export interface FilterPreset {
  id: string;
  name: string;
  mat?: number[];
  adjust?: Partial<ColorAdjust> & { lift?: number };
  swatch: string;
}

const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const LUMA = [0.2126, 0.7152, 0.0722, 0, 0.2126, 0.7152, 0.0722, 0, 0.2126, 0.7152, 0.0722, 0];

export const FILTERS: FilterPreset[] = [
  { id: 'none', name: 'Original', swatch: 'linear-gradient(135deg,#55555f,#2a2a31)' },
  { id: 'punch', name: 'Punch', adjust: { saturation: 0.35, contrast: 0.18 }, swatch: 'linear-gradient(135deg,#ff6b4a,#2a7fff)' },
  { id: 'ember', name: 'Ember', adjust: { temperature: 0.4, saturation: 0.08, highlights: -0.1 }, swatch: 'linear-gradient(135deg,#ffb067,#7a3a1a)' },
  { id: 'frost', name: 'Frost', adjust: { temperature: -0.4, tint: -0.05, brightness: 0.03 }, swatch: 'linear-gradient(135deg,#9fd4ff,#24425e)' },
  {
    id: 'teal',
    name: 'Teal & Amber',
    mat: [1.12, -0.06, -0.06, 0.01, -0.02, 1.02, 0.0, 0, -0.04, 0.12, 0.92, 0.03],
    adjust: { saturation: 0.12, contrast: 0.12 },
    swatch: 'linear-gradient(135deg,#ffa94d,#127a7a)',
  },
  { id: 'cine', name: 'Cine', mat: [1.05, -0.03, -0.02, 0, -0.02, 1.0, 0.02, 0, -0.03, 0.05, 1.02, 0.02], adjust: { contrast: 0.2, saturation: -0.12, vignette: 0.3, lift: 0.03 }, swatch: 'linear-gradient(135deg,#6b7f8f,#1b1f24)' },
  { id: 'matte', name: 'Matte', adjust: { contrast: -0.18, saturation: -0.15, lift: 0.09 }, swatch: 'linear-gradient(135deg,#c7c1b6,#5b5752)' },
  { id: 'haze', name: 'Haze', adjust: { brightness: 0.06, contrast: -0.22, lift: 0.12, saturation: -0.05, temperature: 0.08 }, swatch: 'linear-gradient(135deg,#f3dcd0,#9a8a9e)' },
  { id: 'mono', name: 'Mono', mat: LUMA, adjust: { contrast: 0.1 }, swatch: 'linear-gradient(135deg,#e8e8e8,#3a3a3a)' },
  { id: 'noir', name: 'Noir', mat: LUMA, adjust: { contrast: 0.42, vignette: 0.35, brightness: -0.04 }, swatch: 'linear-gradient(135deg,#bdbdbd,#060606)' },
  {
    id: 'sepia',
    name: 'Sepia',
    mat: [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0],
    swatch: 'linear-gradient(135deg,#d9b98a,#5a4027)',
  },
  {
    id: 'vintage',
    name: 'Vintage',
    mat: [0.9, 0.1, 0.05, 0.03, 0.05, 0.85, 0.05, 0.02, 0.05, 0.1, 0.7, 0.04],
    adjust: { contrast: -0.08, vignette: 0.35, grain: 0.25, lift: 0.06 },
    swatch: 'linear-gradient(135deg,#d8c28d,#6a5a3a)',
  },
  { id: 'velvet', name: 'Velvet', adjust: { tint: 0.22, temperature: -0.08, saturation: 0.1, contrast: 0.08 }, swatch: 'linear-gradient(135deg,#c79bff,#3b1f5e)' },
  { id: 'chrome', name: 'Chrome', mat: [1.1, 0.0, -0.1, 0, -0.05, 1.05, 0.0, 0, -0.1, 0.0, 1.1, 0], adjust: { contrast: 0.25, saturation: -0.25 }, swatch: 'linear-gradient(135deg,#d6e1e8,#33404a)' },
];

export const filterById = (id: string) => FILTERS.find((f) => f.id === id) ?? FILTERS[0];
export const IDENTITY_MAT = ID;

// ───────────────────────────── Effects ─────────────────────────────

export const EFFECTS: { type: EffectType; name: string; amount: number; desc: string }[] = [
  { type: 'blur', name: 'Blur', amount: 0.4, desc: 'Gaussian soften' },
  { type: 'zoomIn', name: 'Slow Zoom In', amount: 0.5, desc: 'Ken Burns push-in' },
  { type: 'zoomOut', name: 'Slow Zoom Out', amount: 0.5, desc: 'Ken Burns pull-out' },
  { type: 'pulse', name: 'Pulse', amount: 0.5, desc: 'Rhythmic scale beat' },
  { type: 'shake', name: 'Shake', amount: 0.4, desc: 'Handheld camera shake' },
  { type: 'rgbSplit', name: 'RGB Split', amount: 0.4, desc: 'Chromatic aberration' },
  { type: 'glitch', name: 'Glitch', amount: 0.5, desc: 'Digital slice tearing' },
  { type: 'flash', name: 'Flash', amount: 0.5, desc: 'Strobe white flashes' },
  { type: 'mirror', name: 'Mirror', amount: 1, desc: 'Horizontal symmetry' },
  { type: 'pixelate', name: 'Pixelate', amount: 0.4, desc: 'Mosaic blocks' },
];

// ───────────────────────────── Transitions ─────────────────────────────

export const TRANSITIONS: { type: TransitionType; name: string }[] = [
  { type: 'crossfade', name: 'Dissolve' },
  { type: 'dipBlack', name: 'Dip to Black' },
  { type: 'dipWhite', name: 'Dip to White' },
  { type: 'slideLeft', name: 'Push Left' },
  { type: 'slideRight', name: 'Push Right' },
  { type: 'slideUp', name: 'Push Up' },
  { type: 'wipeLeft', name: 'Wipe Left' },
  { type: 'wipeRight', name: 'Wipe Right' },
  { type: 'zoom', name: 'Zoom Through' },
  { type: 'blur', name: 'Blur Dissolve' },
];

// ───────────────────────────── Text ─────────────────────────────

export const FONTS: { family: string; weights: number[]; category: string }[] = [
  { family: 'Inter', weights: [400, 600, 700, 800], category: 'Sans' },
  { family: 'Montserrat', weights: [400, 700, 900], category: 'Sans' },
  { family: 'Poppins', weights: [400, 600, 800], category: 'Sans' },
  { family: 'Space Grotesk', weights: [400, 700], category: 'Sans' },
  { family: 'Archivo Black', weights: [400], category: 'Display' },
  { family: 'Anton', weights: [400], category: 'Display' },
  { family: 'Bebas Neue', weights: [400], category: 'Display' },
  { family: 'Oswald', weights: [400, 700], category: 'Display' },
  { family: 'Playfair Display', weights: [400, 700, 900], category: 'Serif' },
  { family: 'DM Serif Display', weights: [400], category: 'Serif' },
  { family: 'Lora', weights: [400, 700], category: 'Serif' },
  { family: 'Caveat', weights: [400, 700], category: 'Hand' },
  { family: 'Permanent Marker', weights: [400], category: 'Hand' },
  { family: 'Pacifico', weights: [400], category: 'Hand' },
  { family: 'JetBrains Mono', weights: [400, 700], category: 'Mono' },
];

export const TEXT_ANIMS: { id: TextAnim; name: string }[] = [
  { id: 'none', name: 'None' },
  { id: 'fade', name: 'Fade' },
  { id: 'slideUp', name: 'Rise' },
  { id: 'slideDown', name: 'Drop' },
  { id: 'pop', name: 'Pop' },
  { id: 'zoom', name: 'Zoom' },
  { id: 'typewriter', name: 'Typewriter' },
  { id: 'blur', name: 'Focus' },
  { id: 'wipe', name: 'Wipe' },
];

export const TEXT_PRESETS: { id: string; name: string; style: Partial<TextStyle> }[] = [
  { id: 'clean', name: 'Clean', style: { font: 'Inter', weight: 700, color: '#FFFFFF', shadow: 0.35 } },
  { id: 'headline', name: 'Headline', style: { font: 'Anton', weight: 400, uppercase: true, size: 0.11, shadow: 0.5, letterSpacing: 0.01 } },
  { id: 'subtitle', name: 'Subtitle', style: { font: 'Inter', weight: 600, size: 0.048, background: '#000000', backgroundOpacity: 0.62, shadow: 0 } },
  { id: 'outline', name: 'Outline', style: { font: 'Archivo Black', weight: 400, color: '#FFFFFF', strokeColor: '#000000', strokeWidth: 0.12, shadow: 0, uppercase: true } },
  { id: 'pop', name: 'Pop', style: { font: 'Bebas Neue', weight: 400, size: 0.12, color: '#FFE14D', strokeColor: '#111111', strokeWidth: 0.08, animIn: 'pop' } },
  { id: 'volt', name: 'Volt', style: { font: 'Space Grotesk', weight: 700, color: '#FFFFFF', background: '#8A6BFF', backgroundOpacity: 1, shadow: 0, size: 0.06 } },
  { id: 'serif', name: 'Editorial', style: { font: 'Playfair Display', weight: 700, italic: true, size: 0.085, shadow: 0.25 } },
  { id: 'marker', name: 'Marker', style: { font: 'Permanent Marker', weight: 400, size: 0.08, color: '#FFFFFF', shadow: 0.4 } },
  { id: 'hand', name: 'Script', style: { font: 'Pacifico', weight: 400, size: 0.08, color: '#FFFFFF', shadow: 0.35 } },
  { id: 'lower', name: 'Lower Third', style: { font: 'Montserrat', weight: 700, size: 0.045, align: 'left', background: '#111114', backgroundOpacity: 0.85, shadow: 0, animIn: 'wipe', animOut: 'fade' } },
  { id: 'mono', name: 'Terminal', style: { font: 'JetBrains Mono', weight: 700, size: 0.05, color: '#B9FFB0', animIn: 'typewriter', shadow: 0.2 } },
  { id: 'cinema', name: 'Cinema', style: { font: 'Oswald', weight: 400, size: 0.05, uppercase: true, letterSpacing: 0.35, shadow: 0.2 } },
];

export const CAPTION_STYLE: Partial<TextStyle> = {
  font: 'Inter',
  weight: 700,
  size: 0.05,
  color: '#FFFFFF',
  strokeColor: '#000000',
  strokeWidth: 0.1,
  shadow: 0.3,
  animIn: 'none',
  animOut: 'none',
  caption: true,
};

export const SPEED_PRESETS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
