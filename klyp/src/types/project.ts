// KLYP project data model. Everything in here is plain JSON so it can be
// autosaved to IndexedDB, cloned for undo/redo and diffed cheaply.

export type MediaKind = 'video' | 'image' | 'audio';

export interface MediaAsset {
  id: string;
  ownerId: string;
  name: string;
  kind: MediaKind;
  mime: string;
  size: number;
  /** Seconds. Images get a nominal duration of 0. */
  duration: number;
  /** Display size in pixels (rotation already applied). */
  width: number;
  height: number;
  hasAudio: boolean;
  createdAt: number;
  /** Small poster thumbnail (data URL). */
  poster?: string;
  /** Filmstrip frames (data URLs) sampled evenly across the duration. */
  filmstrip?: string[];
  /** Normalised audio peaks (0..1), `peaksPerSecond` values per second. */
  peaks?: number[];
  peaksPerSecond?: number;
  /** Set when background analysis failed — the asset is still usable. */
  analysisError?: string;
}

export type TrackKind = 'video' | 'audio' | 'text';

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
}

export interface Transform {
  /** Offset from canvas centre as a fraction of canvas width / height. */
  x: number;
  y: number;
  /** 1 = media fitted inside the canvas. */
  scale: number;
  /** Degrees, clockwise. */
  rotation: number;
  /** 0..1 */
  opacity: number;
}

export type KeyframeProp = keyof Transform | 'volume';
export type Easing = 'linear' | 'easeInOut' | 'easeIn' | 'easeOut' | 'hold';

export interface Keyframe {
  /** Seconds relative to the clip's timeline start. */
  t: number;
  v: number;
  ease: Easing;
}

export interface ColorAdjust {
  brightness: number; // -1..1
  contrast: number; // -1..1
  saturation: number; // -1..1
  exposure: number; // -2..2 stops
  temperature: number; // -1..1
  tint: number; // -1..1
  highlights: number; // -1..1
  shadows: number; // -1..1
  vignette: number; // 0..1
  grain: number; // 0..1
  sharpen: number; // 0..1
}

export interface ChromaKey {
  enabled: boolean;
  color: string; // hex
  similarity: number; // 0..1
  smoothness: number; // 0..1
  spill: number; // 0..1
}

export type EffectType =
  | 'blur'
  | 'zoomIn'
  | 'zoomOut'
  | 'pulse'
  | 'shake'
  | 'rgbSplit'
  | 'glitch'
  | 'flash'
  | 'mirror'
  | 'pixelate';

export interface Effect {
  id: string;
  type: EffectType;
  /** 0..1 */
  amount: number;
}

export type TransitionType =
  | 'crossfade'
  | 'dipBlack'
  | 'dipWhite'
  | 'slideLeft'
  | 'slideRight'
  | 'slideUp'
  | 'wipeLeft'
  | 'wipeRight'
  | 'zoom'
  | 'blur';

export interface Transition {
  type: TransitionType;
  duration: number;
}

export type TextAnim =
  | 'none'
  | 'fade'
  | 'slideUp'
  | 'slideDown'
  | 'pop'
  | 'zoom'
  | 'typewriter'
  | 'blur'
  | 'wipe';

export interface TextStyle {
  content: string;
  font: string;
  weight: number;
  italic: boolean;
  /** Font size as a fraction of the canvas' short side. */
  size: number;
  color: string;
  align: 'left' | 'center' | 'right';
  letterSpacing: number; // em
  lineHeight: number;
  strokeColor: string;
  strokeWidth: number; // fraction of font size
  shadow: number; // 0..1
  background: string; // hex or '' for none
  backgroundOpacity: number;
  uppercase: boolean;
  animIn: TextAnim;
  animOut: TextAnim;
  animDuration: number; // seconds
  /** Caption clips are produced by the caption tool / subtitle import. */
  caption?: boolean;
}

export interface Clip {
  id: string;
  trackId: string;
  kind: 'video' | 'image' | 'audio' | 'text';
  assetId?: string;
  name: string;
  /** Timeline position, seconds. */
  start: number;
  /** Timeline length, seconds. */
  duration: number;
  /** Source in-point, seconds (ignored for images / text). */
  in: number;
  speed: number;
  transform: Transform;
  keyframes: Partial<Record<KeyframeProp, Keyframe[]>>;
  color: ColorAdjust;
  filter: { id: string; intensity: number };
  effects: Effect[];
  chroma: ChromaKey;
  /** Visual fade (seconds). */
  fadeIn: number;
  fadeOut: number;
  /** Transition from the previous clip on the same track into this one. */
  transitionIn?: Transition;
  // Audio
  volume: number; // 0..2
  audioFadeIn: number;
  audioFadeOut: number;
  muted: boolean;
  // Text
  text?: TextStyle;
}

export type BackgroundMode = 'color' | 'blur';

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  background: string;
  backgroundMode: BackgroundMode;
}

export interface Timeline {
  tracks: Track[];
  clips: Clip[];
}

export interface Project {
  id: string;
  ownerId: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  settings: ProjectSettings;
  timeline: Timeline;
  /** Asset ids imported into this project's media bin. */
  media?: string[];
  /** Small JPEG data URL of the first frame, for the project grid. */
  thumbnail?: string;
  /** Cached total duration for the dashboard. */
  duration: number;
}

export interface ProjectSummary {
  id: string;
  ownerId: string;
  name: string;
  updatedAt: number;
  createdAt: number;
  thumbnail?: string;
  duration: number;
  width: number;
  height: number;
  clipCount: number;
}
