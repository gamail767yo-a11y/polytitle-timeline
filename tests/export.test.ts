import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_SCENE_BYTES, parseCliArgs } from '../src/cli.js';
import {
  durationInFrames, encodeTimeline, exportTimeline, frameAtTime, sampleCompositionFrame, sampleSceneFrame,
  type Timeline,
} from '../src/export.js';
import type { Scene, Track } from '../src/types.js';

function track(overrides: Partial<Track> = {}): Track {
  return {
    id: 'hero',
    text: 'A👩🏽‍💻B',
    locale: 'en',
    direction: 'ltr',
    mode: 'grapheme',
    animation: { start_ms: 120, end_ms: 1100, stagger_ms: 40, offset_px: 24 },
    ...overrides,
  };
}

function scene(tracks = [track()]): Scene {
  return { schema_version: 1, duration_ms: 1600, fps: 24, tracks };
}

describe('portable timeline adapter', () => {
  test('carries an explicit data format identifier and a version without claiming a renderer', () => {
    const timeline = exportTimeline(scene());
    assert.equal(timeline.format, 'typemotion-lab.timeline');
    assert.equal(timeline.schema_version, 1);
    assert.ok(!('renderer' in timeline));
    assert.ok(!('video' in timeline));
    assert.equal(timeline.duration_in_frames, 39);
  });

  test('detaches the published scene from the caller’s mutable track and cue values', () => {
    const src = scene();
    const dto = exportTimeline(src);
    src.tracks[0]!.text = 'Changed';
    src.tracks[0]!.animation.start_ms = 0;
    assert.equal(dto.scene.tracks[0]!.text, 'A👩🏽‍💻B');
    assert.equal(dto.scene.tracks[0]!.animation.start_ms, 120);
  });

  test('keeps user track ordering and id alignment instead of sorting by id', () => {
    const visible = ['lower', 'upper', 'middle'].map((id) => track({ id }));
    const dto = exportTimeline(scene(visible));
    assert.deepEqual(dto.scene.tracks.map((v) => v.id), ['lower', 'upper', 'middle']);
    assert.deepEqual(dto.tracks.map((v) => v.id), ['lower', 'upper', 'middle']);
  });

  test('emoji ZWJ and skin-tone modifiers are retained in one UTF-16 segment', () => {
    const dto = exportTimeline(scene());
    const [a, emoji, b] = dto.tracks[0]!.segments;
    assert.deepEqual([a!.text, emoji!.text, b!.text], ['A', '👩🏽‍💻', 'B']);
    assert.deepEqual([emoji!.start, emoji!.end], [1, 8]);
  });

  test('decomposed accents are not normalized, split at the mark, or replaced', () => {
    const text = 'e\u0301x';
    const dto = exportTimeline(scene([track({ text })]));
    assert.equal(dto.scene.tracks[0]!.text, text);
    assert.deepEqual(dto.tracks[0]!.segments.map(({ text, start, end }) => [text, start, end]),
      [['e\u0301', 0, 2], ['x', 2, 3]]);
  });

  test('Japanese source and exported units join losslessly in the original order', () => {
    const text = '静かな光が夜を描く';
    const dto = exportTimeline(scene([track({ text, locale: 'ja', mode: 'word' })]));
    const units = dto.tracks[0]!.segments;
    assert.equal(units.map((u) => u.text).join(''), text);
    for (const u of units) assert.equal(text.slice(u.start, u.end), u.text);
  });

  test('Arabic keeps ordered metadata but flags consumers to render one intact shaping run', () => {
    const text = 'ضَوْءٌ · 24';
    const input = scene([track({ text, locale: 'ar', direction: 'rtl', mode: 'word' })]);
    const dto = exportTimeline(input);
    const units = dto.tracks[0]!.segments;
    assert.ok(units.length > 1);
    assert.equal(units.map((unit) => unit.text).join(''), text);
    for (const unit of units) assert.equal(text.slice(unit.start, unit.end), unit.text);
    assert.equal(dto.tracks[0]!.shaped_as_unit, true);
    const frame = sampleSceneFrame(input, 450).tracks[0]!;
    assert.equal(new Set(frame.progress).size, 1);
    assert.equal(new Set(frame.translate_y_px).size, 1);
  });

  test('space does not become a timed animation by being serialized', () => {
    const dto = exportTimeline(scene([track({ text: 'a  b', mode: 'word' })]));
    const spaces = dto.tracks[0]!.segments.filter((u) => /^\s+$/u.test(u.text));
    assert.equal(spaces.map((u) => u.text).join(''), '  ');
    assert.ok(spaces.every((u) => !u.animate));
  });

  test('JSON serialization is stable across builds of the same normalized scene', () => {
    const source = scene();
    assert.equal(encodeTimeline(source), encodeTimeline(JSON.parse(JSON.stringify(source))));
    assert.ok(encodeTimeline(source).endsWith('\n'));
  });

  test('angle brackets remain data when exported, not evaluated code', () => {
    const text = '<script>note & title</script>';
    const payload = encodeTimeline(scene([track({ text, mode: 'word' })]));
    assert.equal((JSON.parse(payload) as Timeline).scene.tracks[0]!.text, text);
    assert.ok(payload.trimStart().startsWith('{'));
  });

  test('export rejects a future source schema rather than assuming compatibility', () => {
    assert.throws(() => exportTimeline({ ...scene(), schema_version: 2 } as unknown as Scene));
  });

  test('compact export stores timeline units once, not one array per frame', () => {
    assert.deepEqual(Object.keys(exportTimeline(scene()).tracks[0]!).sort(), ['display_policy', 'id', 'render_units', 'segments', 'shaped_as_unit']);
    assert.ok(encodeTimeline(scene()).length < 4096);
  });

  test('whole-frame count rounds up for a duration not exactly divisible by frame time', () => {
    assert.equal(durationInFrames({ duration_ms: 1001, fps: 30 }), 31);
    assert.equal(durationInFrames({ duration_ms: 1000, fps: 30 }), 30);
  });

  test('zero-indexed frame time is deterministic and tied to fps, not elapsed clock', () => {
    const input = scene();
    assert.deepEqual(sampleCompositionFrame(input, 12), sampleSceneFrame(input, 500));
    assert.equal(sampleCompositionFrame(input, 0).time_ms, 0);
  });

  test('sampled frame times map back to the same index at every supported fps', () => {
    for (let fps=1;fps<=60;fps++) {
      const input={...scene(),duration_ms:19999,fps};
      for(let i=0;i<durationInFrames(input);i++) {
        assert.equal(frameAtTime(input,i*1000/fps),i);
        if(i) assert.equal(frameAtTime(input,i*1000/fps-0.001),i-1);
      }
      assert.equal(frameAtTime(input,-1),0);
      assert.equal(frameAtTime(input,input.duration_ms),durationInFrames(input)-1);
    }
    assert.throws(()=>frameAtTime(scene(),NaN),RangeError);
  });

  test('last composition sample lies within a non-frame-aligned scene duration', () => {
    const input = { ...scene(), duration_ms: 1620 };
    const last = sampleCompositionFrame(input, durationInFrames(input) - 1);
    assert.ok(last.time_ms < input.duration_ms);
    assert.ok(last.time_ms >= input.duration_ms - 1000 / input.fps);
  });

  test('negative finite time previews the first frame', () => {
    const input = scene();
    assert.deepEqual(sampleSceneFrame(input, -17), sampleSceneFrame(input, 0));
  });

  test('post-duration finite time previews the final state', () => {
    const input = scene();
    assert.deepEqual(sampleSceneFrame(input, 3000), sampleSceneFrame(input, input.duration_ms));
    assert.ok(sampleSceneFrame(input, 3000).tracks[0]!.progress.every((v) => v === 1));
  });

  test('invalid clock values are rejected before any timing math', () => {
    for (const invalid of [Infinity, -Infinity, NaN]) {
      assert.throws(() => sampleSceneFrame(scene(), invalid), RangeError);
    }
  });

  test('invalid composition frame indices never coerce to an existing frame', () => {
    for (const invalid of [-1, 0.4, NaN, Infinity, durationInFrames(scene())]) {
      assert.throws(() => sampleCompositionFrame(scene(), invalid), RangeError);
    }
  });
});

describe('public CLI contract', () => {
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  let dir: string;
  let counter = 0;
  before(() => { dir = mkdtempSync(join(tmpdir(), 'typemotion-cli-test-')); });
  after(() => { if (dir) rmSync(dir, { force: true, recursive: true }); });
  function path(name = 'scene.json'): string { return join(dir, (counter++) + '-' + name); }
  function localFile(contents: string | Uint8Array, name?: string): string {
    const file = path(name);
    writeFileSync(file, contents);
    return file;
  }
  function run(...args: string[]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024 });
    if (result.error) throw result.error;
    return result;
  }

  test('validate returns a compact status with no source text or path in stdout', () => {
    const input = localFile(JSON.stringify(scene()), 'with spaces.json');
    const result = run('validate', input);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      status: 'valid', schema_version: 1, track_count: 1, duration_in_frames: 39,
    });
    assert.ok(!result.stdout.includes(input));
  });

  test('export produces the same bytes as the browser-shared adapter', () => {
    const input = scene();
    const out = path('timeline.json');
    const result = run('export', localFile(JSON.stringify(input)), '--out', out);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).status, 'exported');
    assert.equal(readFileSync(out, 'utf8'), encodeTimeline(input));
  });

  test('syntax errors do not quote the malformed project text', () => {
    const input = localFile('{ INTERNAL-DRAFT-DATA');
    const result = run('validate', input);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /valid UTF-8 JSON/u);
    assert.ok(!result.stderr.includes('INTERNAL-DRAFT-DATA'));
    assert.ok(!result.stderr.includes(input));
  });

  test('ill-formed UTF-8 is not silently replaced by another character', () => {
    const bad = Buffer.concat([Buffer.from('{"tag":"'), Buffer.from([0x80]), Buffer.from('"}')]);
    const result = run('validate', localFile(bad));
    assert.equal(result.status, 2);
    assert.match(result.stderr, /valid UTF-8 JSON/u);
  });

  test('structurally wrong JSON is rejected before creating an export', () => {
    const out = path();
    const input = localFile(JSON.stringify({ ...scene(), tracks: [] }));
    const result = run('export', input, '--out', out);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /scene schema/u);
    assert.ok(!existsSync(out));
  });

  test('bad second track retains safe cause in both validate and export diagnostics', () => {
    const invalid = {...scene(), tracks: [
      track({id:'first'}), {...track({id:'second', text:'PRIVATE_TITLE_CANARY'}), locale:'zz'}
    ]};
    const input = localFile(JSON.stringify(invalid), 'private-file-name.json');
    const out = path('bad-export.json');
    for (const args of [['validate',input], ['export',input,'--out',out]]) {
      const result = run(...args);
      assert.equal(result.status,2);
      assert.equal(result.stdout,'');
      assert.match(result.stderr,/Track 2: Unsupported locale\./);
      assert.ok(!result.stderr.includes('PRIVATE_TITLE_CANARY'));
      assert.ok(!result.stderr.includes(input));
    }
    assert.ok(!existsSync(out));
  });

  test('an existing export path is never truncated or overwritten', () => {
    const existing = localFile('Keep this version', 'existing.json');
    const result = run('export', localFile(JSON.stringify(scene())), '--out', existing);
    assert.equal(result.status, 2);
    assert.ok(!result.stderr.includes(existing));
    assert.equal(readFileSync(existing, 'utf8'), 'Keep this version');
  });

  test('same input and output path leaves the author’s source untouched', () => {
    const original = JSON.stringify(scene());
    const input = localFile(original);
    const result = run('export', input, '--out', input);
    assert.equal(result.status, 2);
    assert.equal(readFileSync(input, 'utf8'), original);
  });

  test('over-limit payloads are rejected without attempting to parse or export', () => {
    const input = localFile(Buffer.alloc(MAX_SCENE_BYTES + 1, 32));
    const out = path();
    const result = run('export', input, '--out', out);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /128 KiB/u);
    assert.ok(!existsSync(out));
  });

  test('missing input emits no private candidate path or fake success', () => {
    const missing = path('private-name.json');
    const result = run('validate', missing);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.ok(!result.stderr.includes(missing));
  });

  test('help is usable without a project and states that export is not rendered video', () => {
    const result = run('--help');
    assert.equal(result.status, 0);
    assert.match(result.stdout, /not rendered video/u);
  });

  test('ambiguous extra export arguments are not reinterpreted as output destinations', () => {
    assert.equal(parseCliArgs(['export', 'src.json', '--out', 'a.json', '--out', 'b.json']), null);
    assert.equal(parseCliArgs(['validate', '--out']), null);
  });
});
