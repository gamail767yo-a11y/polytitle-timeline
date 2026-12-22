# Independent text-partition comparison

```sh
npm ci
npm run build
node scripts/compare.mjs
```

The script calls the supported `validate` and `export` commands on the original
multilingual Polylight example. It checks the four original source strings,
their contiguous UTF-16 ranges and grapheme-safe boundaries. For the Japanese
line it checks four explicit, hand-written groups; the same input has one
whitespace-delimited token, so that baseline has no interior boundary for any
of those groups. The whole-run Arabic case instead guards against wrapping the
line into separately animated pieces: export retains the logical segment
metadata but all pieces get one timing state at the sampled frame. A whitespace baseline can preserve text
when it retains separators; its limitation here is *where it can group*.

The count of word-like segments from built-in `Intl.Segmenter` is reported as a
separate reference, not as the correct artistic grouping. The exact dictionary
choices can vary with the runtime's locale data. Arabic uses one complete string
for browser shaping, not a new font engine, so this test does not certify
specific glyph layouts across fonts or platforms.

## Nearby tools and upstream reports

- [Cinetic Studio 3.0.0](https://github.com/Leonxlnx/cinetic/releases/tag/v3.0.0)
  is a broader film and motion-design toolkit. Its [whitespace grouping
  report](https://github.com/Leonxlnx/cinetic/issues/25) concerns its Python
  Phrase/alternates paths. The [pinned implementation](https://github.com/Leonxlnx/cinetic/blob/v3.0.0/skills/cinetic-studio/scripts/kinetic.py#L177-L183)
  confirms the whitespace-token equality check. Proposed upstream changes are
  [#26](https://github.com/Leonxlnx/cinetic/pull/26) and
  [#27](https://github.com/Leonxlnx/cinetic/pull/27). The separate
  [CFF font report](https://github.com/Leonxlnx/cinetic/issues/40) concerns
  Skia outline extraction on macOS; this browser test neither reproduces nor
  fixes it.
- [Motion splitText](https://motion.dev/docs/split-text) already supports
  `Intl.Segmenter` and makes joining-script decisions.
  [GSAP SplitText](https://gsap.com/docs/v3/Plugins/SplitText/) provides
  responsive line/word/character animation and careful emoji handling.
  Polytitle Timeline's focus is the end-user title preview, manual grouping,
  simultaneous track review and the portable timeline, not replacing these APIs.
- [AE Text Animator](https://github.com/YananLee/ae-text-animator) powers a related
  editor, TypeMotion.Art. [Premation](https://www.premation.com/features/text) is a broader
  tool with existing RTL and mixed-script features. Neither was benchmarked here.

The only executable baseline here is a small whitespace control and built-in
browser/Node behavior. We did not benchmark third-party libraries, video
renderers, glyph outline extraction, or speed.

## Observed proof

On Node 24.24.0 / ICU 78.3 the independent check passed all four fixture tracks.
The Japanese title had one whitespace token, seven Intl word-like pieces,
and four manually chosen title groups. These are different notions of a unit,
not three scores for the same task.

In the built offline editor on Chromium Headless Shell 161.0.8219.4, a separate
manual Playwright check found all four tracks. Japanese contained the four
expected spans. Arabic was one DOM text node with computed RTL direction;
DOM text ranges placed the left-to-right digits `2` then `4` to the left of the
first Arabic letter on the same line. The real Start/End controls changed its
opacity from 0 to 1, and the browser download retained the exact Arabic
source text and whole-run flag. The test observed no remote HTTP requests.
It does not establish behavior on other Chromium builds, Safari, or with
all installed fonts.
