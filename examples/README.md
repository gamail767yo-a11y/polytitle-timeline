# PolyLight scene

[`polylight.json`](polylight.json) is an original four-track, 4.2-second scene. The character-by-character edge cases in `tests/fixture-corpus.test.ts` are also synthetic. No recordings, user text, or private fonts were used.

| Track | What it demonstrates |
| --- | --- |
| English | Comma, period, whitespace, and a standalone emoji preserve the original source text. |
| Russian | Word grouping works without changing Cyrillic spelling or punctuation. |
| Japanese | `静かな光が夜を描く` is divided at UTF-16 offsets 3, 5, and 7: `静かな` / `光が` / `夜を` / `描く`. No artificial spaces are added. |
| Arabic | Mixed right-to-left text, combining marks, neutral punctuation, and the left-to-right number `24` stay in logical source order. The preview animates the text as a single shaping run; logical word segmentation isn't a promise of glyph-by-glyph Arabic animation. |

The Cinetic [word-grouping report from December 18, 2026](https://github.com/Leonxlnx/cinetic/issues/25) is a motivation for explicit unspaced groups, not a claim that this scene reproduces or patches that software. See [Unicode Text Segmentation (UAX #29)](https://www.unicode.org/reports/tr29/) for extended grapheme boundaries and [Unicode Bidirectional Algorithm (UAX #9)](https://www.unicode.org/reports/tr9/) for logical and display order. The scene does not require a downloaded font; exact glyph metrics and emoji style can vary across installed fonts and browsers.

```sh
node dist/src/cli.js validate examples/polylight.json
node dist/src/cli.js export examples/polylight.json --out /tmp/polylight-timing.json
```
