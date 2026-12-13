// SRT / WebVTT import and export for the caption tool.
export interface Cue {
  start: number;
  end: number;
  text: string;
}

function parseTs(s: string): number {
  const m = s.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/);
  if (!m) return NaN;
  const [, h, mi, se, ms] = m;
  return (Number(h ?? 0) * 3600 + Number(mi) * 60 + Number(se)) + Number(ms.padEnd(3, '0')) / 1000;
}

export function parseSubtitles(src: string): Cue[] {
  const text = src.replace(/\r/g, '').replace(/^﻿/, '');
  const blocks = text.split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l.trim() !== '');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i === -1) continue;
    const [a, z] = lines[i].split('-->');
    const start = parseTs(a);
    const end = parseTs(z.split(/\s+/).filter(Boolean)[0] ?? '');
    const body = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (!isNaN(start) && !isNaN(end) && end > start && body) cues.push({ start, end, text: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

const fmt = (t: number, sep: ',' | '.') => {
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n: number, l = 2) => String(n).padStart(l, '0');
  return `${p(h)}:${p(m)}:${p(s)}${sep}${p(r, 3)}`;
};

export function toSrt(cues: Cue[]): string {
  return cues.map((c, i) => `${i + 1}\n${fmt(c.start, ',')} --> ${fmt(c.end, ',')}\n${c.text}\n`).join('\n');
}

export function toVtt(cues: Cue[]): string {
  return 'WEBVTT\n\n' + cues.map((c) => `${fmt(c.start, '.')} --> ${fmt(c.end, '.')}\n${c.text}\n`).join('\n');
}
