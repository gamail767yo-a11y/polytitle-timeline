import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { segmentTrack } from '../src/segment.js';
import { frameFor } from '../src/timing.js';
import type { Scene, Segment, Track } from '../src/types.js';

// Hand-specified Unicode examples. Do not compute the expected result with Intl.Segmenter.
const graphemeCases = [
  ['two noncanonically ordered Latin marks remain byte-faithful', 'a\u0315\u0300!', ['a\u0315\u0300', '!']],
  ['Cyrillic breve remains attached to its original base letter', 'И\u0306од', ['И\u0306', 'о', 'д']],
  ['Japanese spacing-independent kana plus combining dakuten stays one unit', 'は\u3099な', ['は\u3099', 'な']],
  ['an Arabic base with two marks groups without moving either mark', 'لَّوْن', ['لَّ', 'وْ', 'ن']],
  ['Hangul leading/medial/trailing jamo form a single cluster', '각나', ['각', '나']],
  ['family emoji keeps multiple ZWJ links in one UTF-16 span', '👩‍👩‍👧‍👦✨', ['👩‍👩‍👧‍👦', '✨']],
  ['regional indicators pair left to right and retain an unpaired indicator', '🇯🇵🇨🇦🇦', ['🇯🇵', '🇨🇦', '🇦']],
  ['emoji tag sequence keeps all six invisible tags in the flag unit',
    '🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}!',
    ['🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}', '!']],
  ['keycap keeps the digit, variation selector and enclosing mark', '7️⃣x', ['7️⃣', 'x']],
  ['ideographic variation selector stays with the preceding character', '葛\u{E0100}光', ['葛\u{E0100}', '光']],
  ['CRLF forms one non-moving cluster, not two timed cues', 'a\r\nb', ['a', '\r\n', 'b']],
  ['supplementary musical symbol uses both surrogate code units', 'A𝄞B', ['A', '𝄞', 'B']],
  ['legacy ligature code point is not expanded or normalized', 'ﬁlm', ['ﬁ', 'l', 'm']],
] as const;

function track(options: Partial<Track>): Track {
  return {
    id: 'fixture', text: 'a', locale: 'en', direction: 'ltr', mode: 'grapheme',
    animation: { start_ms: 100, end_ms: 900, stagger_ms: 60, offset_px: 24 },
    ...options,
  };
}

function assertExactPartition(source: string, segments: Segment[], expected: readonly string[]) {
  assert.deepEqual(segments.map((part) => part.text), expected);
  assert.equal(segments.map((part) => part.text).join(''), source);
  let offset = 0;
  for (const [index, expectedText] of expected.entries()) {
    const segment = segments[index];
    assert.equal(segment.start, offset);
    offset += expectedText.length;
    assert.equal(segment.end, offset);
    assert.equal(source.slice(segment.start, segment.end), segment.text);
  }
  assert.equal(offset, source.length);
}

for (const [label, text, expected] of graphemeCases) {
  test(`fixture grapheme: ${label}`, () => {
    const result = segmentTrack(track({ text }));
    assertExactPartition(text, result, expected);
    assert.deepEqual(result.filter((part) => !part.animate).map((part) => part.text), text.includes('\r\n') ? ['\r\n'] : []);
  });
}

test('English word track treats a curly apostrophe inside a word differently from dash punctuation', () => {
  const text = 'Don’t rush—look.';
  const segments = segmentTrack(track({ text, mode: 'word' }));
  assertExactPartition(text, segments, ['Don’t', ' ', 'rush', '—', 'look', '.']);
  assert.deepEqual(segments.filter((part) => part.animate).map((part) => part.text), ['Don’t', 'rush', 'look']);
});

test('Russian word track preserves punctuation and original no-break space', () => {
  const text = 'Свет,\u00A0ритм!';
  const segments = segmentTrack(track({ text, locale: 'ru', mode: 'word' }));
  assertExactPartition(text, segments, ['Свет', ',', '\u00A0', 'ритм', '!']);
  assert.deepEqual(segments.filter((part) => part.animate).map((part) => part.text), ['Свет', 'ритм']);
});

test('Japanese word mode detects multiple wordlike units despite a line with no spaces', () => {
  const text = '猫が鳴く';
  const segments = segmentTrack(track({ text, locale: 'ja', mode: 'word' }));
  assert.equal(segments.map((part) => part.text).join(''), text);
  assert(segments.filter((part) => part.animate).length > 1);
  assert(segments.every((part) => !/\s/u.test(part.text)));
});

test('manual Japanese phrases partition at authored offsets without adding spaces', () => {
  const text = '静かな光が夜を描く';
  const segments = segmentTrack(track({ text, locale: 'ja', mode: 'group', group_breaks: [3, 5, 7] }));
  assertExactPartition(text, segments, ['静かな', '光が', '夜を', '描く']);
  assert(segments.every((part) => part.animate));
});

test('manual clusters preserve narrow no-break space but give it no animation cue', () => {
  const text = 'A\u202fB';
  const segments = segmentTrack(track({ text, mode: 'group', group_breaks: [1, 2] }));
  assertExactPartition(text, segments, ['A', '\u202f', 'B']);
  assert.deepEqual(segments.map((part) => part.animate), [true, false, true]);
});

test('Arabic export logic preserves mixed source reading order and combines shaping for every word', () => {
  const text = 'ضَوْءٌ يَعْبُرُ اللَّيْلَ · 24';
  const state = frameFor(track({ text, locale: 'ar', direction: 'rtl', mode: 'word' }), 422);
  assertExactPartition(text, state.segments, ['ضَوْءٌ', ' ', 'يَعْبُرُ', ' ', 'اللَّيْلَ', ' ', '·', ' ', '24']);
  assert(state.shaped_as_unit);
  assert.deepEqual(state.segments.filter((part) => part.animate).map((part) => part.text), ['ضَوْءٌ', 'يَعْبُرُ', 'اللَّيْلَ', '24']);
});

test('Arabic inside a nominally LTR English track still requests a single browser shaping run', () => {
  const text = 'A / نور 24';
  const state = frameFor(track({ text, mode: 'grapheme' }), 540);
  assertExactPartition(text, state.segments, ['A', ' ', '/', ' ', 'ن', 'و', 'ر', ' ', '2', '4']);
  assert(state.shaped_as_unit);
});

const repo = fileURLToPath(new URL('../../', import.meta.url));
const publicCli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const bundled = join(repo, 'examples', 'polylight.json');
const run = (...args: string[]) => spawnSync(process.execPath, [publicCli, ...args], { cwd: repo, encoding: 'utf8', timeout: 8_000 });

test('public validate accepts the bundled original multilingual timeline', () => {
  const child = run('validate', bundled);
  assert.equal(child.status, 0, child.stderr || child.stdout);
});

test('public export preserves four source strings, explicit Japanese groups and Arabic run type', (context) => {
  const temp = mkdtempSync(join(tmpdir(), 'typemotion-multilingual-'));
  context.after(() => rmSync(temp, { recursive: true, force: true }));
  const destination = join(temp, 'timeline.json');
  const child = run('export', bundled, '--out', destination);
  assert.equal(child.status, 0, child.stderr || child.stdout);
  const result = JSON.parse(readFileSync(destination, 'utf8')) as {
    format: string; scene: Scene; tracks: { id: string; segments: Segment[]; shaped_as_unit: boolean }[];
  };
  assert.equal(result.format, 'typemotion-lab.timeline');
  assert.deepEqual(result.scene.tracks.map(({ text }) => text), [
    'Draw, then glow. ✨', 'Свет меняет ритм.', '静かな光が夜を描く', 'ضَوْءٌ يَعْبُرُ اللَّيْلَ · 24',
  ]);
  assert.deepEqual(result.scene.tracks.map(({ direction }) => direction), ['ltr', 'ltr', 'ltr', 'rtl']);
  assert.deepEqual(result.tracks.map(({ id }) => id), ['en-title', 'ru-title', 'ja-title', 'ar-title']);
  assert.deepEqual(result.tracks.map(({ shaped_as_unit }) => shaped_as_unit), [false, false, false, true]);
  assertExactPartition(result.scene.tracks[2].text, result.tracks[2].segments, ['静かな', '光が', '夜を', '描く']);
});

test('public validate rejects a group cut between complete code points inside a skin-tone ZWJ sequence', (context) => {
  const temp = mkdtempSync(join(tmpdir(), 'typemotion-multilingual-'));
  context.after(() => rmSync(temp, { recursive: true, force: true }));
  const input = join(temp, 'split-emoji.json');
  writeFileSync(input, JSON.stringify({ schema_version: 1, duration_ms: 1200, fps: 24,
    tracks: [track({ text: '👩🏽‍💻!', mode: 'group', group_breaks: [4] })] } satisfies Scene));
  const child = run('validate', input);
  assert.equal(child.status, 2, child.stderr || child.stdout);
});

test('public export keeps Arabic author grouping separately from whole-run visual shaping', (context) => {
  const temp = mkdtempSync(join(tmpdir(), 'typemotion-multilingual-'));
  context.after(() => rmSync(temp, { recursive: true, force: true }));
  const input = join(temp, 'arabic-cuts.json');
  const destination = join(temp, 'timeline.json');
  const text = 'في ضَوْء';
  writeFileSync(input, JSON.stringify({ schema_version: 1, duration_ms: 1200, fps: 24,
    tracks: [track({ text, locale: 'ar', direction: 'rtl', mode: 'group', group_breaks: [2, 3] })] } satisfies Scene));
  const child = run('export', input, '--out', destination);
  assert.equal(child.status, 0, child.stderr || child.stdout);
  const result = JSON.parse(readFileSync(destination, 'utf8')) as { scene: Scene; tracks: { segments: Segment[]; shaped_as_unit: boolean }[] };
  assert.equal(result.scene.tracks[0].text, text);
  assert.deepEqual(result.scene.tracks[0].group_breaks, [2, 3]);
  assert.equal(result.tracks[0].shaped_as_unit, true);
  assertExactPartition(text, result.tracks[0].segments, ['في', ' ', 'ضَوْء']);
});
