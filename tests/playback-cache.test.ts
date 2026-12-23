import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseScene } from '../src/scene.js';
import { sampleSceneFrame } from '../src/export.js';
import { frameFor } from '../src/timing.js';
import { displayAt } from '../src/display.js';
import type { Scene } from '../src/types.js';

function example() {
  return parseScene(JSON.parse(readFileSync(new URL('../../examples/polylight.json', import.meta.url), 'utf8')));
}
function reference(scene: Scene, time_ms: number) {
  return { time_ms, tracks: scene.tracks.map(track => {
    const frame = frameFor(track, time_ms);
    return { id: track.id, ...frame, ...displayAt(track, frame) };
  }) };
}
function compare(scene: Scene, t = 800) {
  assert.deepEqual(sampleSceneFrame(scene, t), reference(scene, t));
}

test('101 consecutive multilingual frames match uncached segmentation', () => {
  const scene = example();
  for (let n = 0; n < 101; n++) compare(scene, n * 1000 / scene.fps);
});

test('returned segments and display units never mutate the next or preceding frame', () => {
  const scene = example();
  const old = sampleSceneFrame(scene, 10);
  const next = sampleSceneFrame(scene, 900);
  old.tracks[0]!.segments[0]!.text = 'replaced';
  assert.notEqual(next.tracks[0]!.segments[0]!.text, 'replaced');
  old.tracks[0]!.segments.pop();
  next.tracks[2]!.render_units[0]!.opacity = 77;
  next.tracks[2]!.segments[0]!.text = 'also replaced';
  compare(scene, 10);
  compare(scene, 900);
});

test('in-place text, locale, mode, cuts, direction and animation edits are reflected', () => {
  const scene = example();
  const t = scene.tracks[0]!;
  compare(scene); t.text = '夜の港に月が昇る'; compare(scene);
  t.locale = 'ja'; compare(scene);
  t.mode = 'group'; compare(scene); t.group_breaks = [2,5]; compare(scene);
  t.group_breaks[0] = 3; compare(scene); t.group_breaks.pop(); compare(scene);
  t.group_breaks = []; compare(scene); delete t.group_breaks; compare(scene);
  t.mode = 'grapheme'; compare(scene);
  t.direction = 'rtl'; compare(scene);
  t.animation.offset_px = 2; t.animation.end_ms = 900; compare(scene);
  t.text = 'ضَوْء'; t.locale = 'ar'; compare(scene);
});

test('invalid manual-cut or Unicode mutations reject, and valid input recovers', () => {
  const scene = example(), t = scene.tracks[2]!;
  const cuts = t.group_breaks!;
  compare(scene);
  delete cuts[0];
  assert.throws(() => sampleSceneFrame(scene, 0), RangeError);
  cuts[0] = 3; compare(scene);
  cuts[0] = 0; assert.throws(() => sampleSceneFrame(scene, 0), RangeError);
  cuts[0] = 3; compare(scene);
  t.text = '\uD800'; assert.throws(() => sampleSceneFrame(scene, 0), RangeError);
});
