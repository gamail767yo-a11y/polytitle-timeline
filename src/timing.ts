import { hasVisibleText, segmentTrack } from "./segment.js";
import type { AnimationSpec, Segment, Track, TrackFrame } from "./types.js";

// Keep right-to-left and contextual scripts in one text node. This does not
// supply fonts, change translation, or assert what a shaping engine will render.
const CONTEXTUAL = /[\p{Script_Extensions=Arabic}\p{Script_Extensions=Hebrew}\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

export function shapeAsUnit(track: Track): boolean {
  return track.direction === "rtl" || track.locale === "ar" || CONTEXTUAL.test(track.text);
}

function validateAnimation(spec: AnimationSpec): void {
  const { start_ms, end_ms, stagger_ms, offset_px } = spec;
  if (!Number.isSafeInteger(start_ms) || start_ms < 0 ||
      !Number.isSafeInteger(end_ms) || end_ms <= start_ms ||
      !Number.isSafeInteger(stagger_ms) || stagger_ms < 0 || !Number.isFinite(offset_px)) {
    throw new RangeError("Animation must have a valid nonnegative millisecond interval, stagger, and finite offset.");
  }
}

function fraction(ms: number, start: number, end: number): number {
  if (ms <= start) return 0;
  if (ms >= end) return 1;
  return (ms - start) / (end - start);
}

// Hold only the last segmentation for each live playback track. Track objects and
// manual cuts are editable, and callers may mutate returned frame segments.
type Partition = Pick<Track, "text" | "locale" | "mode"> & { cuts?: number[]; parts: Segment[] };
const playback = new WeakMap<Track, Partition>();

function playbackSegments(track: Track): Segment[] {
  const {text, locale, mode, group_breaks: cuts} = track;
  const old = playback.get(track);
  if (old && old.text === text && old.locale === locale && old.mode === mode &&
      old.cuts?.length === cuts?.length && (!old.cuts || old.cuts.every((n,i) => n === cuts![i]))) {
    return old.parts.map(s => ({...s}));
  }
  const parts = segmentTrack(track);
  playback.set(track, {text, locale, mode, cuts: cuts?.slice(), parts: parts.map(s => ({...s}))});
  return parts;
}

// Only repeated frame sampling uses the cache. One-shot validation/export does not.
export function playbackFrame(track: Track, ms: number): TrackFrame {
  return frame(track, ms, playbackSegments);
}

/** Sample linear animation at a millisecond position. end_ms is the hard common
 * deadline; stagger shifts animated units while keeping their durations equal.
 * Non-animated units remain static. Shaped text deliberately ignores staggering.
 */
export function frameFor(track: Track, ms: number): TrackFrame {
  return frame(track, ms, segmentTrack);
}

function frame(track: Track, ms: number, partition: (track: Track) => Segment[]): TrackFrame {
  if (!Number.isFinite(ms)) throw new RangeError("Frame time must be finite.");
  const { animation } = track;
  validateAnimation(animation);
  const segments = partition(track);
  const shaped_as_unit = shapeAsUnit(track);
  const animatedCount = segments.reduce((count, segment) => count + Number(segment.animate), 0);
  const duration = animation.end_ms - animation.start_ms;
  const reserve = shaped_as_unit ? 0 : Math.max(0, animatedCount - 1) * animation.stagger_ms;
  if (!Number.isSafeInteger(reserve) || reserve >= duration) {
    throw new RangeError("Stagger leaves no time to animate before the track end.");
  }
  const unitDuration = duration - reserve;
  const whole = shaped_as_unit && hasVisibleText(track.text)
    ? fraction(ms, animation.start_ms, animation.end_ms)
    : 1;
  let ordinal = 0;
  const progress = segments.map(segment => {
    if (shaped_as_unit) return whole;
    if (!segment.animate) return 1;
    const start = animation.start_ms + ordinal++ * animation.stagger_ms;
    const end = start + unitDuration;
    return fraction(ms, start, end);
  });
  const translate_y_px = progress.map(value => {
    const offset = animation.offset_px * (1 - value);
    return offset === 0 ? 0 : offset;
  });
  return { segments, progress, opacity: [...progress], translate_y_px, shaped_as_unit };
}

