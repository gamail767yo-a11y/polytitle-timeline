import { SUPPORTED_LOCALES } from './types.js';
import { frameFor } from './timing.js';
import type { AnimationSpec, Locale, Scene, SegmentMode, Track } from './types.js';

export const LIMITS = { tracks: 8, textUnits: 320, graphemes: 80, durationMs: 20_000, fps: 60 } as const;
const locales = new Set<Locale>(SUPPORTED_LOCALES);
const modes = new Set<SegmentMode>(['word', 'grapheme', 'group']);
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export class SceneError extends Error {}

function object(value: unknown, required: string[], allowed = required): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SceneError('Expected a scene object.');
  const record = value as Record<string, unknown>;
  if (!required.every((key) => Object.hasOwn(record,key)) || Object.keys(record).some((key) => !allowed.includes(key))) {
    throw new SceneError('Unknown or missing scene fields.');
  }
  return record;
}

function whole(value: unknown, lower: number, upper: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < lower || value > upper) {
    throw new SceneError(label + ' is outside the supported range.');
  }
  return value === 0 ? 0 : value;
}

function animated(value: unknown, duration: number): AnimationSpec {
  const raw = object(value, ['start_ms', 'end_ms', 'stagger_ms', 'offset_px']);
  const start_ms = whole(raw.start_ms, 0, duration - 1, 'Start time');
  return { start_ms, end_ms: whole(raw.end_ms, start_ms + 1, duration, 'End time'),
    stagger_ms: whole(raw.stagger_ms, 0, duration, 'Stagger'), offset_px: whole(raw.offset_px, 0, 80, 'Offset') };
}

function parseTrack(value: unknown, duration: number): Track {
  const keys = ['id', 'text', 'locale', 'direction', 'mode', 'animation'];
  const raw = object(value, keys, [...keys, 'group_breaks']);
  if (typeof raw.id !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(raw.id)) throw new SceneError('Invalid track id.');
  const text = raw.text;
  if (typeof text !== 'string' || text.length > LIMITS.textUnits || !/\S/u.test(text)
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]|\p{Surrogate}/u.test(text)) {
    throw new SceneError('Text is empty, too large, or contains unsupported characters.');
  }
  if (Array.from(segmenter.segment(text)).length > LIMITS.graphemes) throw new SceneError('Text exceeds the grapheme limit.');
  const locale = raw.locale as Locale;
  if (!locales.has(locale)) throw new SceneError('Unsupported locale.');
  if (raw.direction !== 'ltr' && raw.direction !== 'rtl') throw new SceneError('Unsupported text direction.');
  const mode = raw.mode as SegmentMode;
  if (!modes.has(mode)) throw new SceneError('Unsupported segmentation mode.');
  const track: Track = { id: raw.id, text, locale, direction: raw.direction, mode, animation: animated(raw.animation,duration) };
  if (Object.hasOwn(raw,'group_breaks')) {
    const breaks = raw.group_breaks;
    if (mode !== 'group' || !Array.isArray(breaks) || breaks.length > LIMITS.graphemes - 1) throw new SceneError('Invalid manual cuts.');
    const boundaries = new Set(Array.from(segmenter.segment(text)).map(({index}) => index).slice(1));
    let previous = 0;
    track.group_breaks = breaks.map((value) => {
      if (typeof value !== 'number' || !boundaries.has(value) || value <= previous) throw new SceneError('Manual cuts must be ordered grapheme boundaries.');
      previous = value;
      return value;
    });
  }
  try { frameFor(track, 0); }
  catch { throw new SceneError('The track has invalid segmentation or insufficient time for its stagger.'); }
  return track;
}

/** Copy only supported normalized primitives; do not normalize user-written Unicode. */
export function parseScene(value: unknown): Scene {
  const raw = object(value, ['schema_version', 'duration_ms', 'fps', 'tracks']);
  if (raw.schema_version !== 1) throw new SceneError('Unsupported scene schema.');
  const duration_ms = whole(raw.duration_ms, 1, LIMITS.durationMs, 'Duration');
  const fps = whole(raw.fps, 1, LIMITS.fps, 'FPS');
  if (!Array.isArray(raw.tracks) || raw.tracks.length < 1 || raw.tracks.length > LIMITS.tracks) {
    throw new SceneError('Expected one to eight tracks.');
  }
  const tracks = Array.from(raw.tracks, (item, index) => {
    try {
      return parseTrack(item,duration_ms);
    } catch (error) {
      if (error instanceof SceneError) throw new SceneError('Track ' + (index+1) + ': ' + error.message);
      throw error;
    }
  });
  const knownIds = new Set<string>();
  for (const [index, track] of tracks.entries()) {
    if (knownIds.has(track.id)) throw new SceneError('Track ' + (index+1) + ': Duplicate track ids.');
    knownIds.add(track.id);
  }
  return { schema_version: 1, duration_ms, fps, tracks };
}

/** UI import accepts either source scene or its declared reusable timeline wrapper. */
export function parseEditorFile(value: unknown): Scene {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const raw = value as Record<string, unknown>;
    if (raw.format === 'typemotion-lab.timeline' && raw.schema_version === 1 && Object.hasOwn(raw,'scene')) {
      return parseScene(raw.scene);
    }
  }
  return parseScene(value);
}
