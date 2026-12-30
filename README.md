# Polytitle Timeline

**[▶ Watch the short video walkthrough (MP4)](https://github.com/gamail767yo-a11y/polytitle-timeline/releases/download/v0.2.0/polytitle-timeline-studio.mp4)**

**Preview several versions of an animated title on one timeline.** A local React/TypeScript workbench for English, Russian, Japanese and Arabic motion typography: compare tracks on one clock, tune manual grouping and export timing JSON.

[**Try the live editor — no installation**](https://gamail767yo-a11y.github.io/polytitle-timeline/) · [Current offline editor HTML](https://raw.githubusercontent.com/gamail767yo-a11y/polytitle-timeline/gh-pages/index.html) · [Example timeline](proof/polylight-timeline.json) · [Verification](VERIFICATION.md) · [MIT License](LICENSE)

**[Download v0.3.0 (Node.js 22+)](https://github.com/gamail767yo-a11y/polytitle-timeline/releases/tag/v0.3.0)** · Prepacked CLI and source ZIP with SHA-256 checksums. Download the CLI archive and verify it against `SHA256SUMS` (which also lists the source ZIP). In an existing disposable npm project, run `npm install /path/to/polytitle-timeline-0.3.0.tgz`, then `npx --no-install polytitle-timeline --version`. This installs the published GitHub archive, not an npm registry release; npm may fetch dependencies.

![Polytitle Timeline's actual editor with four writing systems and edited Japanese text](proof/edited-japanese.png)

[Worked example: Four animation beats without inserting spaces](docs/field-note.md)

### Why it helps

| Problem in the bundled Japanese/Arabic example | Observed Polytitle result |
| --- | --- |
| Whitespace-only grouping has one Japanese token, without any artistic cut points. | Four explicit groups without adding spaces; unaffected cuts survive a supported edit. |
| Animating separately wrapped Arabic characters can interfere with joining. | One intact browser-shaped RTL run, with logical editing segments retained in the JSON. |

The observed editor is above; see the [mobile Arabic screenshot](proof/arabic-native-run.png), [edited output](proof/edited-japanese-timeline.json) and [independent comparison](docs/comparison.md). This comparison is a synthetic fixture, not a benchmark against another film editor.

**Try without installation:** save the [current standalone editor HTML](https://raw.githubusercontent.com/gamail767yo-a11y/polytitle-timeline/gh-pages/index.html) as `polytitle-editor.html` (right-click the link and choose **Save link as**, since GitHub serves the raw file as plain text), then open the downloaded HTML in a browser. It is the same build as the live editor and works offline after download; no Node, account, or API key needed. It includes **Load CJK sample** and the exact frame-step controls.

The [archived v0.2 proof editor](proof/editor.html) is retained unchanged with the original evidence. It predates those controls and the Traditional Chinese sample; the published v0.3.0 download above also predates these development features.

**Scope:** one short animated title, JSON timing export only (not MP4/GIF or a Remotion renderer). It uses local system fonts. Tested in a pinned Chromium browser; Safari and cross-browser font pixel parity are not verified.

## Install a locally packed CLI (Node.js 22+)

In the source checkout, run `npm ci`, then `npm pack`. This builds the CLI and writes `polytitle-timeline-0.3.0.tgz`. In a **different npm project**, run:

```sh
npm install /absolute/path/to/polytitle-timeline-0.3.0.tgz
npx --no-install polytitle-timeline --version
```

Try `npx --no-install polytitle-timeline validate node_modules/polytitle-timeline/examples/polylight.json`. The standalone offline editor is also included at `node_modules/polytitle-timeline/dist/index.html`; the live editor above needs no installation. These steps do not rely on a public npm release.

## Try it from source

Use [Node.js](https://nodejs.org/) 22 or later with npm:

From a new source checkout:

```sh
git clone https://github.com/gamail767yo-a11y/polytitle-timeline.git
cd polytitle-timeline
npm ci
npm run build
```

Open `dist/index.html` directly in a browser. The build produces a
self-contained local preview: no development server, sign-in or internet
connection is needed after setup. The install step needs the npm packages.

1. The [PolyLight scene](examples/README.md) opens with four title tracks. Select one in **The stage** to edit its text in the inspector.
2. Choose **Word**, **Grapheme**, or **Manual group**, then adjust start, finish, stagger and rise distance.
3. Press **Play** or drag the shared timeline to inspect all tracks at the same moment. The tracks are editable source text, not automatic translations.
4. **Export timeline JSON** downloads a file. **Import JSON** reopens either a scene or a Polytitle Timeline export locally; **Reset demo** restores PolyLight. In the current live/offline editor and development build, **Load CJK sample** opens the existing authored Japanese, Traditional Chinese and Arabic handoff scene directly, without a download or network request. If you have edited or imported a different scene, the editor asks before replacing it; export your validated timeline first to retain your work. An unapplied text draft is not part of that JSON, so cancel to fix or copy such a draft before switching samples. The development editor also confirms before Reset or a valid different JSON import replaces edited/custom scenes, or before switching away from an unapplied text draft. Cancel keeps the current work; invalid imports report the error without replacing anything. Pristine bundled samples and unchanged scene reimports do not need confirmation unless text is unapplied. Export still writes only the last valid scene, with an explicit notice if text has not been applied. The published v0.3.0 archive predates this sample action and the replacement safeguards.

In the development build, **Duplicate selected track** makes an adjacent, independent copy with the same validated text, language, direction, timing and manual cuts on the shared clock. Edit either variant without changing the other; repeated language choices are distinguished by the visible track number. **Remove selected track** asks first (including an unapplied-text warning if needed). The editor keeps at least one and at most eight tracks. Duplicate asks you to fix or copy an unapplied draft before switching to the new track. Export/import uses the existing scene format; the published v0.3.0 archive predates these controls.

In the current live/offline editor and development checkout, **Previous frame** and **Next frame** pause playback and sample the adjacent integer composition frame on all tracks. The stage numbers frames from 1; exported frame indexes start at 0. Buttons clamp at the first and last frames and work with Tab, Enter, or Space without global shortcuts in the title field. The Start/End controls still show the two elapsed-time endpoints; End can be later than the final sampled frame. The published v0.3.0 package predates these controls.

### Composition timing (development)

In the development editor, **Composition timing** sets the whole composition frame rate (integer 1–60 fps) and duration (integer 1–20,000 ms). Enter either value and choose **Apply composition timing** to validate both together. A frame rate change recalculates sampled frame indexes and the exported frame count, not the elapsed millisecond timing of any track. Changing duration never trims or retimes tracks: a duration shorter than any track finish is rejected. Applying valid changed settings pauses playback at the current elapsed time, clamped only if the new duration is shorter. All validated tracks and any unapplied title text draft stay intact. Unapplied composition inputs are not exported, and replacing the scene asks before discarding them. The published v0.3.0 archive predates these controls.

### Troubleshooting an invalid import

In the development checkout, an invalid track now reports its one-based position and the fixed validation cause. For example, if the second track in an otherwise valid scene contains `"locale": "zz"`, the editor and CLI report `Track 2: Unsupported locale.` The existing scene and selection stay intact in the editor. Correct that field before reimporting or rerunning `validate`. These diagnostics do not echo title text, filenames or arbitrary input values; the supported schema is unchanged. Published v0.3.0 predates these diagnostics.

### Manual grouping

When word boundaries are not the grouping you want, choose **Manual group**
and toggle the separators between displayed graphemes. In the development editor, each separator exposes both adjacent whole graphemes and their logical positions in its accessible name, with explicit labels for spaces, tabs and line breaks; its pressed state indicates an active cut. Native buttons work with Tab, Enter and Space. This does not change segmentation or the stored UTF-16 offsets. For example,
PolyLight's Japanese track has four hand-picked groups without inserted
spaces. Editing keeps manual cuts whose two neighboring graphemes align unambiguously across the change. Cuts touching replaced or ambiguous repeated text are removed and explained in the inspector. This is conservative, not automatic linguistic regrouping. A split is a boundary between complete graphemes,
not an instruction to insert a space into the title. In project data splits are expressed as
interior UTF-16 offsets; offsets inside a combined glyph or emoji sequence
are not legal. Word and grapheme boundaries use the browser's or Node's
`Intl.Segmenter`. For complex shaping such as Arabic, the preview keeps
the line intact and animates it as a unit instead of wrapping independently
animated spans around its letters. For handoff, use `render_units` and `display_policy` from the exported track or sampled frame. Keep `dir` and `lang` on the container. Logical `segments` remain editing metadata; never map them to separate visible spans when `display_policy` is `native-run`.

### Validate and export in a script

```sh
npm run demo   # validates the bundled PolyLight scene
node dist/src/cli.js validate examples/polylight.json
node dist/src/cli.js export examples/polylight.json --out ./polylight-timeline.json
```

Choose a new output filename. The result includes the validated scene,
frame count and per-track segments with their original UTF-16 ranges. Its
format tag is `typemotion-lab.timeline`, schema version 1. It is deterministic
for the same input and JavaScript runtime/segmentation data. It is not an MP4, GIF,
Remotion project, or the output of Remotion. The CLI exits **0** on success
and **2** on invalid input or output/setup errors. It accepts regular local
JSON inputs up to 128 KiB and never overwrites a timeline file.

To reuse the timing from your own integration, validate the input scene with
`parseScene` and sample an integer composition frame:

```js
import {readFile} from 'node:fs/promises';
import {parseScene} from './dist/src/scene.js';
import {sampleCompositionFrame} from './dist/src/export.js';

const timeline = JSON.parse(await readFile('./polylight-timeline.json', 'utf8'));
const scene = parseScene(timeline.scene);
const firstFrame = sampleCompositionFrame(scene, 0);
console.log(firstFrame.time_ms);
```

An existing [Remotion](https://www.remotion.dev/docs/use-current-frame)
project could supply its frame index to the pure sampler, but you still
need your own composition, drawing, fonts and video export. Polytitle Timeline
does not install or run Remotion.

The current source build supports English, Russian, Japanese, Traditional Chinese (`zh-Hant`) and Arabic tracks, up to eight tracks and a 20-second timeline. The preview uses local system fonts. Font fallback, text metrics, line breaks
and shaping can vary across machines and browsers. The tool does not bundle
fonts or promise that separate renderers produce pixel-identical frames. It
does not upload your text, generate assets or run a remote model.


### Open an exported frame in your browser

The [worked handoff](examples/handoff/scene.json) has three authored tracks: Japanese and Traditional Chinese phrases without inserted spaces, and an Arabic line that must stay joined. From the source checkout **after building**, run:

```sh
node dist/src/cli.js export examples/handoff/scene.json --out harbour.timeline.json
node examples/handoff/render-frame.mjs harbour.timeline.json 12 > harbour-frame-12.html
```

Open `harbour-frame-12.html` locally. Frame 12 is half a second into this 24-fps example. Try frames 0 and 23 for the start and finish. Import the same JSON into the built editor to keep editing. The [consumer](examples/handoff/render-frame.mjs) validates the scene from the export, samples its timing, draws `render_units` rather than editing segments, and keeps each track's `lang` and `dir`. No external assets, new packages or browser script are required for the generated frame. It is a **still HTML frame**, not a video encoder, SRT converter or tested Remotion adapter. Use the current source build for this example; the archived v0.2.0 editor predates this locale. Traditional Chinese here uses the explicit `zh-Hant` locale; manual boundaries are the author's, not automatic translation.

## Development

```sh
npm test
npm run browser:install
npm run test:browser
```

For the separate offline WebKit mixed-script smoke check after building, run
`npx --no-install playwright install webkit` and `npm run test:webkit` (on
Linux use `--with-deps` when system libraries are missing). The test logs the
actual WebKit version, edits Japanese and Arabic titles, checks explicit cuts,
retains one native RTL text run, exports and reimports JSON, and checks a
390 px viewport without remote requests. The pinned Playwright WebKit runner
is not a test of desktop Safari, iOS or cross-engine pixel/font parity.

Unit tests run without a browser. [The comparison notes](docs/comparison.md) distinguish the tested whitespace baseline from dedicated animation libraries. The browser tests use the pinned Playwright
Chromium to check the actual built page; other browsers, operating systems
and font sets are not covered by that check.

## Why this exists

A [December 18 Cinetic report](https://github.com/Leonxlnx/cinetic/issues/25) described a grouping path that assumed whitespace-delimited words, making it difficult to animate chunks of a title without inserting separators. [A December 21 report](https://github.com/Leonxlnx/cinetic/issues/40) documented overlapping text after spaces with a particular font and outline-extraction path on macOS. These are reports about Cinetic, not issues that Polytitle Timeline fixes or claims to reproduce.

[Cinetic](https://github.com/Leonxlnx/cinetic) addresses a wider workflow, from writing and arranging motion to finishing a film. Polytitle Timeline is scoped to previewing and handing off one title. It is not a replacement for Cinetic or a production editor.

Contributions and small reproductions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). For release/source archive checks, see [docs/releasing.md](docs/releasing.md).

[MIT License](LICENSE).
