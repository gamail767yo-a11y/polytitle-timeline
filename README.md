# Polytitle Timeline

**Preview several versions of an animated title on one timeline.**

Polytitle Timeline is a local TypeScript and React workbench for a single animated title. You can compare text tracks side by side at the same point in time, while deciding which parts move together. The bundled PolyLight scene has four original tracks: English, Russian, Japanese and Arabic. It is designed for title cards and short typographic beats, not for editing an entire film.

For a ready-to-open version in a release archive, open **proof/editor.html**. It works offline without installing Node.

## Try it from source

Use [Node.js](https://nodejs.org/) 22 or later with npm:

```sh
npm ci
npm run build
```

Open `dist/index.html` directly in a browser. The build produces a
self-contained local preview: no development server, sign-in or internet
connection is needed after setup. The install step needs the npm packages.

1. The [PolyLight scene](examples/README.md) opens with four title tracks. Select one in **The stage** to edit its text in the inspector.
2. Choose **Word**, **Grapheme**, or **Manual group**, then adjust start, finish, stagger and rise distance.
3. Press **Play** or drag the shared timeline to inspect all tracks at the same moment. The tracks are editable source text, not automatic translations.
4. **Export timeline JSON** downloads a file. **Import JSON** reopens either a scene or a Polytitle Timeline export locally; **Reset demo** restores PolyLight.

### Manual grouping

When word boundaries are not the grouping you want, choose **Manual group**
and toggle the separators between displayed graphemes. For example,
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

The current scene format supports English, Russian, Japanese and Arabic tracks, up to eight tracks and a 20-second timeline. The preview uses local system fonts. Font fallback, text metrics, line breaks
and shaping can vary across machines and browsers. The tool does not bundle
fonts or promise that separate renderers produce pixel-identical frames. It
does not upload your text, generate assets or run a remote model.

## Development

```sh
npm test
npm run browser:install
npm run test:browser
```

Unit tests run without a browser. [The comparison notes](docs/comparison.md) distinguish the tested whitespace baseline from dedicated animation libraries. The browser tests use the pinned Playwright
Chromium to check the actual built page; other browsers, operating systems
and font sets are not covered by that check.

## Why this exists

A [December 18 Cinetic report](https://github.com/Leonxlnx/cinetic/issues/25) described a grouping path that assumed whitespace-delimited words, making it difficult to animate chunks of a title without inserting separators. [A December 21 report](https://github.com/Leonxlnx/cinetic/issues/40) documented overlapping text after spaces with a particular font and outline-extraction path on macOS. These are reports about Cinetic, not issues that Polytitle Timeline fixes or claims to reproduce.

[Cinetic](https://github.com/Leonxlnx/cinetic) addresses a wider workflow, from writing and arranging motion to finishing a film. Polytitle Timeline is scoped to previewing and handing off one title. It is not a replacement for Cinetic or a production editor.

[MIT License](LICENSE).
