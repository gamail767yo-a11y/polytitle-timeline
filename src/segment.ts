import { SUPPORTED_LOCALES, type Segment, type Track } from "./types.js";

const VISIBLE = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u;
const supportedLocales = new Set<string>(SUPPORTED_LOCALES);
const cache = new Map<string, Intl.Segmenter>();

function segmenter(locale: Track["locale"], granularity: "word" | "grapheme"): Intl.Segmenter {
  const key = locale + ":" + granularity;
  let value = cache.get(key);
  if (!value) {
    value = new Intl.Segmenter(locale, { granularity });
    cache.set(key, value);
  }
  return value;
}

export function hasVisibleText(value: string): boolean {
  return VISIBLE.test(value);
}

function checkUnicode(text: string): void {
  // for...of yields well-formed surrogate pairs as one string of length 2.
  // A lone surrogate cannot be copied to a browser unchanged as valid Unicode.
  for (const scalar of text) {
    const unit = scalar.charCodeAt(0);
    if (scalar.length === 1 && unit >= 0xd800 && unit <= 0xdfff) {
      throw new RangeError("Track text contains an unpaired UTF-16 surrogate.");
    }
  }
}

function manualPartition(text: string, locale: Track["locale"], breaks: readonly number[]): Segment[] {
  if (breaks.length === 0) {
    return text.length === 0 ? [] : [{ text, start: 0, end: text.length, animate: hasVisibleText(text) }];
  }
  const graphemeStarts = new Set(
    Array.from(segmenter(locale, "grapheme").segment(text), value => value.index),
  );
  let start = 0;
  const segments: Segment[] = [];
  for (const boundary of breaks) {
    if (!Number.isSafeInteger(boundary) || boundary <= start || boundary >= text.length ||
        !graphemeStarts.has(boundary)) {
      throw new RangeError("Group breaks must be increasing interior UTF-16 offsets at grapheme boundaries.");
    }
    const chunk = text.slice(start, boundary);
    segments.push({ text: chunk, start, end: boundary, animate: hasVisibleText(chunk) });
    start = boundary;
  }
  const chunk = text.slice(start);
  if (chunk !== "") segments.push({ text: chunk, start, end: text.length, animate: hasVisibleText(chunk) });
  return segments;
}

/** Partition the original text without rewriting, normalizing, or reordering any code units. */
export function segmentTrack(track: Track): Segment[] {
  const { text, locale, mode, group_breaks } = track;
  if (!supportedLocales.has(locale)) throw new RangeError("Unsupported locale.");
  checkUnicode(text);

  if (mode === "group") return manualPartition(text, locale, group_breaks ?? []);
  if (mode !== "word" && mode !== "grapheme") {
    throw new RangeError("Unsupported segmentation mode.");
  }
  if (group_breaks && group_breaks.length > 0) {
    throw new RangeError("Manual group breaks may only be used with group segmentation.");
  }

  const segments = segmenter(locale, mode).segment(text);
  return Array.from(segments, item => ({
    text: item.segment,
    start: item.index,
    end: item.index + item.segment.length,
    animate: hasVisibleText(item.segment) && (mode !== "word" || item.isWordLike === true),
  }));
}

