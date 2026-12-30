import { parseScene } from './scene.js';
import { frameFor, playbackFrame } from './timing.js';
import { displayPlan,displayAt,type DisplayPolicy } from './display.js';
import type { Scene, Segment } from './types.js';

export const TIMELINE_FORMAT = 'typemotion-lab.timeline' as const;

export type Timeline = {
  schema_version: 1;
  format: typeof TIMELINE_FORMAT;
  scene: Scene;
  duration_in_frames: number;
  tracks: Array<{ id: string; segments: Segment[]; shaped_as_unit: boolean; display_policy:DisplayPolicy; render_units:Segment[] }>;
};

export function durationInFrames(scene: Pick<Scene, 'duration_ms' | 'fps'>): number {
  return Math.ceil(scene.duration_ms * scene.fps / 1000);
}

/** Map the shared preview clock to the displayed integer composition index.
 * Correct only floating-point noise at an exact sampled frame boundary.
 */
export function frameAtTime(scene: Pick<Scene, 'duration_ms' | 'fps'>, timeMs: number): number {
  if (!Number.isFinite(timeMs)) throw new RangeError('Expected finite time in milliseconds.');
  const scaled = Math.min(scene.duration_ms, Math.max(0,timeMs)) * scene.fps / 1000;
  return Math.min(durationInFrames(scene)-1,
    Math.floor(scaled + 2 * Number.EPSILON * Math.max(1,scaled)));
}

/** Compact data only, retaining the exact characters and UTF-16 unit offsets. */
export function exportTimeline(input: Scene): Timeline {
  const scene = parseScene(input);
  return {
    schema_version: 1,
    format: TIMELINE_FORMAT,
    scene,
    duration_in_frames: durationInFrames(scene),
    tracks: scene.tracks.map((track) => {
      const frame = frameFor(track,0);
      return {id:track.id,segments:frame.segments,shaped_as_unit:frame.shaped_as_unit,...displayPlan(track,frame)};
    }),
  };
}

export function sampleSceneFrame(scene: Scene, timeMs: number) {
  if (!Number.isFinite(timeMs)) throw new RangeError('Expected finite time in milliseconds.');
  const time_ms = Math.min(scene.duration_ms, Math.max(0, timeMs));
  return {
    time_ms,
    tracks: scene.tracks.map((track) => {
      const frame=playbackFrame(track,time_ms);
      return {id:track.id,...frame,...displayAt(track,frame)};
    }),
  };
}

/** Candidate timeline integration: uses integer frame indices, not wall-clock time. */
export function sampleCompositionFrame(scene: Scene, frame: number) {
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= durationInFrames(scene)) {
    throw new RangeError('Frame index is outside the composition frame range.');
  }
  return sampleSceneFrame(scene, frame * 1000 / scene.fps);
}

export function encodeTimeline(scene: Scene): string {
  return JSON.stringify(exportTimeline(scene), null, 2) + '\n';
}
