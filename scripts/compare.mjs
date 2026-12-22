#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = 'examples/polylight.json';
const cli = 'dist/src/cli.js';
const temporary = mkdtempSync(join(tmpdir(), 'typemotion-comparison-'));
const output = join(temporary, 'timeline.json');

function run(...args) {
  const child = spawnSync(process.execPath, [cli, ...args], {
    cwd: root, timeout: 20_000, encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.error?.message ?? child.stderr);
  return child.stdout;
}

const samples = [
  { id: 'en-title', locale: 'en', input: 'Draw, then glow. ✨' },
  { id: 'ru-title', locale: 'ru', input: 'Свет меняет ритм.' },
  { id: 'ja-title', locale: 'ja', input: '静かな光が夜を描く',
    custom: ['静かな', '光が', '夜を', '描く'] },
  { id: 'ar-title', locale: 'ar', input: 'ضَوْءٌ يَعْبُرُ اللَّيْلَ · 24', whole: true },
];

function interiorBoundaries(parts) {
  let offset = 0;
  return parts.slice(0, -1).map(part => offset += part.length);
}

function verifyTracks(report) {
  assert.equal(report.schema_version, 1);
  assert.equal(report.format, 'typemotion-lab.timeline');
  assert.equal(report.duration_in_frames, 101); // 4.2 s at 24 fps, rounded up
  assert.equal(report.tracks.length, samples.length);
  const trackMap = new Map(report.tracks.map(track => [track.id, track]));
  return samples.map(({ id, locale, input, whole, custom }) => {
    const item = trackMap.get(id);
    assert(item, id);
    assert.equal(item.segments.map(part => part.text).join(''), input, id);
    let previousEnd = 0;
    for (const part of item.segments) {
      assert.equal(part.start, previousEnd, id);
      assert(part.end > part.start, id);
      assert.equal(input.slice(part.start, part.end), part.text, id);
      previousEnd = part.end;
    }
    assert.equal(previousEnd, input.length, id);
    // Independent runtime call protects code-unit offset boundaries; this does
    // not pretend that comparing Intl.Segmenter to itself certifies Unicode.
    const legal = new Set([input.length,
      ...Array.from(new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(input),
        item => item.index)]);
    assert(item.segments.every(part => legal.has(part.start) && legal.has(part.end)), id);

    // Deliberately simple whitespace control: it tests whether the chosen
    // boundaries are expressible, not whether a package corrupts source text.
    const whitespace = input.trim().split(/\s+/u);
    if (custom) {
      assert.equal(whitespace.length, 1, id);
      assert.deepEqual(item.segments.map(part => part.text), custom, id);
      assert.deepEqual(item.segments.slice(0, -1).map(part => part.end),
        interiorBoundaries(custom), id);
      assert.equal(item.shaped_as_unit, false, id);
    }
    if (whole) {
      assert(whitespace.length > 1, id);
      assert(item.segments.length > 1, 'Logical word metadata must not be flattened');
      assert.equal(item.shaped_as_unit, true, id);
    }

    const words = Array.from(new Intl.Segmenter(locale, { granularity: 'word' }).segment(input));
    assert.equal(words.map(piece => piece.segment).join(''), input, id);
    return {
      id, whitespace_chunks: whitespace.length,
      segmenter_wordlike: words.filter(piece => piece.isWordLike).length,
      title_segments: item.segments.length,
      whole_shape_run: item.shaped_as_unit,
    };
  });
}

try {
  run('validate', fixture);
  run('export', fixture, '--out', output);
  const report = JSON.parse(readFileSync(output, 'utf8'));
  const rows = verifyTracks(report);
  const { sampleSceneFrame } = await import('../dist/src/export.js');
  const sample = sampleSceneFrame(report.scene, 1200);
  const arabic = sample.tracks.find(track => track.id === 'ar-title');
  assert(arabic, 'Arabic timed track');
  assert.equal(arabic.shaped_as_unit, true);
  for (const channel of ['progress', 'opacity', 'translate_y_px']) {
    const values = arabic[channel];
    assert.equal(values.length, arabic.segments.length);
    assert.equal(new Set(values).size, 1, 'Whole-run ' + channel);
  }
  assert(arabic.opacity[0] > 0 && arabic.opacity[0] < 1, 'Mid-animation sample');

  process.stdout.write(JSON.stringify({
    comparator_scope: 'Text partition and source preservation on one synthetic fixture only',
    node: process.versions.node, icu: process.versions.icu, unicode: process.versions.unicode,
    source: fixture, results: rows,
  }, null, 2) + '\n');
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
