import { beforeEach, describe, expect, it } from 'vitest';
import { useEditor } from '../store/editor';
import { makeProject } from '../engine/catalog';
import { clipEnd, evaluateLayers, interpolate, sourceTimeAt } from '../engine/scene';
import { parseSubtitles, toSrt } from '../engine/subtitles';
import type { MediaAsset } from '../types/project';

const video = (id: string, duration: number): MediaAsset => ({
  id, ownerId: 'guest', name: id, kind: 'video', mime: 'video/mp4', size: 1, duration, width: 1920, height: 1080, hasAudio: true, createdAt: 0,
});

const main = () => {
  const s = useEditor.getState();
  const id = s.project!.timeline.tracks[0].id;
  return s.project!.timeline.clips.filter((c) => c.trackId === id).sort((a, b) => a.start - b.start);
};

describe('timeline editing', () => {
  beforeEach(() => {
    const a = video('a', 6);
    const b = video('b', 4);
    useEditor.getState().open(makeProject('guest', 'Test', 1920, 1080), [a, b]);
    useEditor.getState().addMedia(a);
    useEditor.getState().setTime(6);
    useEditor.getState().addMedia(b);
  });

  it('places clips back to back on the main track', () => {
    const [a, b] = main();
    expect(a.start).toBe(0);
    expect(b.start).toBeCloseTo(6);
    expect(useEditor.getState().project!.duration).toBeCloseTo(10);
  });

  it('splits at the playhead and keeps source timing', () => {
    useEditor.getState().setTime(2);
    expect(useEditor.getState().splitAt(main()[0].id)).toBe(true);
    const [l, r, b] = main();
    expect(l.duration).toBeCloseTo(2);
    expect(r.start).toBeCloseTo(2);
    expect(r.in).toBeCloseTo(2);
    expect(clipEnd(r)).toBeCloseTo(b.start);
  });

  it('undoes and redoes', () => {
    useEditor.getState().setTime(2);
    useEditor.getState().splitAt(main()[0].id);
    expect(main()).toHaveLength(3);
    useEditor.getState().undo();
    expect(main()).toHaveLength(2);
    useEditor.getState().redo();
    expect(main()).toHaveLength(3);
  });

  it('closes the gap when a main clip is deleted', () => {
    useEditor.getState().deleteClip(main()[0].id);
    const [b] = main();
    expect(b.start).toBe(0);
    expect(useEditor.getState().project!.duration).toBeCloseTo(4);
  });

  it('maps timeline time to source time with speed', () => {
    const c = main()[1];
    useEditor.getState().updateClip(c.id, (x) => void (x.speed = 2));
    const sped = main()[1];
    expect(sourceTimeAt(sped, sped.start + 1)).toBeCloseTo(sped.in + 2);
  });

  it('shows the selected text without its fade-in while paused', () => {
    const id = useEditor.getState().addText({ content: 'Hi' }, { start: 1 });
    const p = useEditor.getState().project!;
    expect(evaluateLayers(p, 1).some((l) => l.clip.id === id)).toBe(false); // faded in from 0
    expect(evaluateLayers(p, 1, id).find((l) => l.clip.id === id)?.opacity).toBe(1);
  });
});

describe('keyframes', () => {
  it('interpolates with easing', () => {
    const kfs = [
      { t: 0, v: 0, ease: 'linear' as const },
      { t: 1, v: 10, ease: 'linear' as const },
    ];
    expect(interpolate(kfs, 0.5)).toBeCloseTo(5);
    expect(interpolate(kfs, 2)).toBe(10);
    expect(interpolate([{ ...kfs[0], ease: 'hold' }, kfs[1]], 0.9)).toBe(0);
  });
});

describe('subtitles', () => {
  it('parses SRT and writes it back', () => {
    const src = '1\n00:00:01,000 --> 00:00:02,500\nHello <i>there</i>\n\n2\n00:00:03,000 --> 00:00:04,000\nSecond line\n';
    const cues = parseSubtitles(src);
    expect(cues).toEqual([
      { start: 1, end: 2.5, text: 'Hello there' },
      { start: 3, end: 4, text: 'Second line' },
    ]);
    expect(parseSubtitles(toSrt(cues))).toEqual(cues);
  });
});
