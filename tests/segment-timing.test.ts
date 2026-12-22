import assert from "node:assert/strict";
import test from "node:test";
import { segmentTrack } from "../src/segment.js";
import { frameFor, shapeAsUnit } from "../src/timing.js";
import type { Segment, Track } from "../src/types.js";

function track(text: string, changes: Partial<Track> = {}): Track {
  return {
    id: "sample", text, locale: "en", direction: "ltr", mode: "grapheme",
    animation: { start_ms: 0, end_ms: 100, stagger_ms: 0, offset_px: 20 },
    ...changes,
  };
}
function reconstructed(text: string, segments: Segment[]): string {
  let cursor = 0;
  for (const segment of segments) {
    assert.equal(segment.start, cursor);
    assert.equal(text.slice(segment.start, segment.end), segment.text);
    assert.ok(segment.end > segment.start);
    cursor = segment.end;
  }
  assert.equal(cursor, text.length);
  return segments.map(segment => segment.text).join("");
}
function approximate(actual: number[], expected: number[]): void {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]!) < 1e-12));
}
const textParts = (segments: Segment[]) => segments.map(segment => segment.text);

test("a family emoji is preserved as one grapheme with its true UTF-16 width", () => {
  const family = "👩‍👧‍👦";
  const parts = segmentTrack(track("A" + family + "B"));
  assert.deepEqual(textParts(parts), ["A", family, "B"]);
  assert.equal(parts[1]!.end - parts[1]!.start, family.length);
});

test("a decomposed accent is not dropped or normalized during segmentation", () => {
  const accent = "e\u0301";
  const value = ">" + accent + "<";
  const parts = segmentTrack(track(value));
  assert.deepEqual(textParts(parts), [">", accent, "<"]);
  assert.equal(reconstructed(value, parts), value);
  assert.notEqual(value, value.normalize("NFC"));
});

test("regional indicator pairs stay together as flag clusters", () => {
  assert.deepEqual(textParts(segmentTrack(track("🇯🇵🇬🇧"))), ["🇯🇵", "🇬🇧"]);
});

test("emoji skin tone and digit keycap are each one timing unit", () => {
  const value = "👍🏾1️⃣";
  assert.deepEqual(textParts(segmentTrack(track(value))), ["👍🏾", "1️⃣"]);
});

test("CRLF is preserved as one nonanimated Unicode grapheme", () => {
  const parts = segmentTrack(track("a\r\nb"));
  assert.deepEqual(textParts(parts), ["a", "\r\n", "b"]);
  assert.equal(parts[1]!.animate, false);
});

test("whitespace and standalone format-only segments do not consume animation time", () => {
  const parts = segmentTrack(track("a \t\u00a0\u200bb"));
  assert.deepEqual(parts.map(part => part.animate), [true, false, false, false, false, true]);
});

test("word mode preserves punctuation and gaps but only animates word-like segments", () => {
  const value = "  Hello, world! ✨";
  const parts = segmentTrack(track(value, { mode: "word" }));
  assert.equal(reconstructed(value, parts), value);
  assert.deepEqual(textParts(parts.filter(part => part.animate)), ["Hello", "world"]);
});

test("Japanese segmentation reconstructs the source without claiming a dictionary reading", () => {
  const value = "風を読む。 次へ";
  const parts = segmentTrack(track(value, { mode: "word", locale: "ja" }));
  assert.equal(reconstructed(value, parts), value);
  assert.ok(parts.some(piece => !piece.animate));
});

test("Arabic logical segment order does not change while parsing the source", () => {
  const value = "سَلَامٌ، ٢٤";
  const parts = segmentTrack(track(value, { mode: "word", locale: "ar", direction: "rtl" }));
  assert.equal(reconstructed(value, parts), value);
  assert.ok(parts.some(piece => piece.text === "٢٤"));
});

test("manual grouping without explicit breaks keeps the complete phrase", () => {
  const value = "  こんにちは 👋 ";
  const segments = segmentTrack(track(value, { mode: "group" }));
  assert.deepEqual(segments, [{ text: value, start: 0, end: value.length, animate: true }]);
});

test("manual groups preserve valid UTF-16 boundaries after emoji and combining marks", () => {
  const first = "🇯🇵e\u0301";
  const value = first + " " + "текст";
  const parts = segmentTrack(track(value, { mode: "group", group_breaks: [first.length, first.length + 1] }));
  assert.deepEqual(textParts(parts), [first, " ", "текст"]);
  assert.equal(reconstructed(value, parts), value);
  assert.deepEqual(parts.map(part => part.animate), [true, false, true]);
});

test("manual breaks cannot split a valid but multicode-unit surrogate pair", () => {
  assert.throws(() => segmentTrack(track("🙂B", { mode: "group", group_breaks: [1] })), /grapheme boundaries/u);
});

test("manual breaks cannot split a combining sequence after the base letter", () => {
  assert.throws(() => segmentTrack(track("e\u0301B", { mode: "group", group_breaks: [1] })), /grapheme boundaries/u);
});

test("manual breaks cannot split an emoji joined with ZWJ even at a surrogate boundary", () => {
  assert.throws(() => segmentTrack(track("👩‍👧X", { mode: "group", group_breaks: [2] })), /grapheme boundaries/u);
});

test("manual break order is validated rather than sorted or deduplicated", () => {
  for (const cuts of [[2, 1], [1, 1]]) {
    assert.throws(() => segmentTrack(track("abc", { mode: "group", group_breaks: cuts })), /increasing/u);
  }
});

test("manual breaks stay strictly interior and use integer units", () => {
  for (const cut of [0, 3, 1.25, -1, Number.NaN]) {
    assert.throws(() => segmentTrack(track("abc", { mode: "group", group_breaks: [cut] })), /interior/u);
  }
});

test("malformed UTF-16 input is rejected instead of replaced in the exported wording", () => {
  assert.throws(() => segmentTrack(track("Bad\uD800text")), /unpaired UTF-16/u);
  assert.throws(() => segmentTrack(track("\uDC00")), /unpaired UTF-16/u);
});

test("nonempty manual offsets cannot silently be ignored in another mode", () => {
  assert.throws(() => segmentTrack(track("ab", { mode: "grapheme", group_breaks: [1] })), /only be used/u);
});

test("an empty track has no phantom segment or frame values", () => {
  assert.deepEqual(segmentTrack(track("", { mode: "group" })), []);
  assert.deepEqual(frameFor(track(""), 0), {
    segments: [], progress: [], opacity: [], translate_y_px: [], shaped_as_unit: false,
  });
});

test("finite time before interval, exact start/end, and time after interval clamp", () => {
  const t = track("A", { animation: { start_ms: 10, end_ms: 20, stagger_ms: 0, offset_px: 10 } });
  assert.deepEqual([-5, 0, 10, 20, 1000].map(time => frameFor(t, time).progress[0]), [0, 0, 0, 1, 1]);
});

test("fractional-millisecond sampling is linear and does not quantize to integer ms", () => {
  const t = track("A", { animation: { start_ms: 10, end_ms: 14, stagger_ms: 0, offset_px: 8 } });
  const frame = frameFor(t, 10.5);
  assert.deepEqual(frame.progress, [0.125]);
  assert.deepEqual(frame.opacity, [0.125]);
  assert.deepEqual(frame.translate_y_px, [7]);
});

test("global end and equal segment ramp durations survive stagger", () => {
  const t = track("ABC", { animation: { start_ms: 0, end_ms: 100, stagger_ms: 20, offset_px: 0 } });
  approximate(frameFor(t, 50).progress, [5 / 6, 0.5, 1 / 6]);
  assert.deepEqual(frameFor(t, 100).progress, [1, 1, 1]);
});

test("word punctuation and whitespace are static and do not consume stagger ordinals", () => {
  const t = track("Go, now.", { mode: "word", animation: { start_ms: 0, end_ms: 100, stagger_ms: 20, offset_px: 20 } });
  const r = frameFor(t, 40);
  const animated = r.segments.map((s, i) => s.animate ? r.progress[i] : null).filter(value => value !== null);
  approximate(animated as number[], [0.5, 0.25]);
  r.segments.forEach((s, i) => { if (!s.animate) { assert.equal(r.opacity[i], 1); assert.equal(r.translate_y_px[i], 0); } });
});

test("nonanimated punctuation-only words never demand animation span", () => {
  const t = track("… !", { mode: "word", animation: { start_ms: 0, end_ms: 10, stagger_ms: 500, offset_px: 15 } });
  const r = frameFor(t, 0);
  assert.ok(r.segments.length > 0 && r.progress.every(p => p === 1));
});

test("negative vertical offsets keep their sign in motion, not negative zero at ending", () => {
  const t = track("A", { animation: { start_ms: 0, end_ms: 100, stagger_ms: 0, offset_px: -20 } });
  assert.deepEqual(frameFor(t, 25).translate_y_px, [-15]);
  assert.equal(Object.is(frameFor(t, 100).translate_y_px[0], -0), false);
});

test("RTL shaping is a whole display unit even while logical segments are retained", () => {
  const value = "خط A";
  const t = track(value, { direction: "rtl", locale: "ar", mode: "word",
    animation: { start_ms: 0, end_ms: 100, stagger_ms: 2000, offset_px: 20 } });
  const f = frameFor(t, 40);
  assert.ok(f.shaped_as_unit && f.segments.length > 1);
  assert.equal(reconstructed(value, f.segments), value);
  assert.ok(f.progress.every(p => p === 0.4));
  assert.ok(f.translate_y_px.every(x => x === 12));
});

test("mixed contextual script in an LTR locale still uses whole-run display", () => {
  assert.equal(shapeAsUnit(track("A سلام B")), true);
  assert.equal(shapeAsUnit(track("A שלום B")), true);
  assert.equal(shapeAsUnit(track("A B", { locale: "ru" })), false);
});

test("right-to-left direction alone chooses whole-run display for any script", () => {
  const result = frameFor(track("LTR letters", { direction: "rtl" }), 10);
  assert.equal(result.shaped_as_unit, true);
  assert.ok(result.progress.every(p => p === 0.1));
});

test("explicit bidi formatting in mixed text is preserved without per-unit splitting", () => {
  const value = "A\u2067B\u2069";
  const result = frameFor(track(value), 20);
  assert.equal(result.shaped_as_unit, true);
  assert.equal(reconstructed(value, result.segments), value);
});

test("whole-run whitespace remains static even before its animation envelope", () => {
  const r = frameFor(track(" \u00a0", { direction: "rtl" }), -1);
  assert.equal(r.shaped_as_unit, true);
  assert.ok(r.progress.every(p => p === 1));
});

test("stagger consuming the entire interval is rejected rather than dividing by zero", () => {
  const t = track("ABC", { animation: { start_ms: 0, end_ms: 100, stagger_ms: 50, offset_px: 0 } });
  assert.throws(() => frameFor(t, 0), /Stagger leaves no time/u);
});

test("an overflowed stagger product cannot round into an apparent timing envelope", () => {
  const t = track("ABCD", { animation: {
    start_ms: 0, end_ms: Number.MAX_SAFE_INTEGER,
    stagger_ms: Number.MAX_SAFE_INTEGER, offset_px: 20,
  } });
  assert.throws(() => frameFor(t, 12), /Stagger leaves no time/u);
});

test("safe high-origin timestamps preserve the exact difference within the envelope", () => {
  const high = Number.MAX_SAFE_INTEGER;
  const t = track("AB", { animation: { start_ms: high - 4, end_ms: high, stagger_ms: 1, offset_px: 0 } });
  approximate(frameFor(t, high - 2).progress, [2 / 3, 1 / 3]);
});

test("nonfinite frame times cannot leak NaN into the exported frame", () => {
  for (const time of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => frameFor(track("A"), time), /Frame time must be finite/u);
  }
});

test("invalid animation timing or vertical offsets fail before output", () => {
  const base = track("A");
  for (const changes of [{ start_ms: -1 }, { end_ms: 0 }, { stagger_ms: 1.5 }, { offset_px: Number.NaN }]) {
    assert.throws(() => frameFor({ ...base, animation: { ...base.animation, ...changes } }, 0), /Animation must have/u);
  }
});

test("frame sampling is deterministic and does not mutate input track or cuts", () => {
  const t = track("a b", { mode: "group", group_breaks: [1, 2] });
  Object.freeze(t.animation);
  Object.freeze(t.group_breaks);
  Object.freeze(t);
  assert.equal(JSON.stringify(frameFor(t, 17.125)), JSON.stringify(frameFor(t, 17.125)));
  assert.deepEqual(t.group_breaks, [1, 2]);
});

