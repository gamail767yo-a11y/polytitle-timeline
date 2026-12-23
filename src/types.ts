export const SUPPORTED_LOCALES = ['ru', 'en', 'ja', 'ar', 'zh-Hant'] as const;
export type Locale = typeof SUPPORTED_LOCALES[number];
export type SegmentMode = 'word' | 'grapheme' | 'group';
export type Segment = { text: string; start: number; end: number; animate: boolean };
export type AnimationSpec = { start_ms: number; end_ms: number; stagger_ms: number; offset_px: number };
export type Track = {
  id: string;
  text: string;
  locale: Locale;
  direction: 'ltr' | 'rtl';
  mode: SegmentMode;
  group_breaks?: number[];
  animation: AnimationSpec;
};
export type Scene = { schema_version: 1; duration_ms: number; fps: number; tracks: Track[] };
export type TrackFrame = {
  segments: Segment[];
  progress: number[];
  opacity: number[];
  translate_y_px: number[];
  shaped_as_unit: boolean;
};

