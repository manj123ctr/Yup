// File-type helpers kept apart from lib/media so the home screen can use them
// without pulling in the video engine.
import type { MediaKind } from '../types/project';

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|3gp|avi|ogv)$/i;
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba)$/i;
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|heic|heif|bmp|svg)$/i;

export const ACCEPT = 'video/*,audio/*,image/*,.mkv,.mov,.m4a,.flac,.opus';

export function kindOf(file: File): MediaKind | null {
  const t = file.type;
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  if (t.startsWith('image/')) return 'image';
  if (VIDEO_EXT.test(file.name)) return 'video';
  if (AUDIO_EXT.test(file.name)) return 'audio';
  if (IMAGE_EXT.test(file.name)) return 'image';
  return null;
}
