// Source-checkout example: after npm run build, pass a local timeline export and an integer frame.
import { readFile } from 'node:fs/promises';
import { TIMELINE_FORMAT, sampleCompositionFrame } from '../../dist/src/export.js';
import { parseScene } from '../../dist/src/scene.js';

const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
try {
  const [path, index, ...extra] = process.argv.slice(2);
  if (!path || !/^(0|[1-9][0-9]*)$/.test(index ?? '') || extra.length)
    throw new Error('Usage: node examples/handoff/render-frame.mjs TIMELINE.json FRAME');
  const input = JSON.parse(await readFile(path, 'utf8'));
  if (input?.format !== TIMELINE_FORMAT || input.schema_version !== 1)
    throw new Error('Expected an exported Polytitle timeline (not the source scene).');
  const scene = parseScene(input.scene);
  const sample = sampleCompositionFrame(scene, Number(index));
  const rows = sample.tracks.map((row, i) => {
    const {id, locale, direction} = scene.tracks[i];
    // render_units already contains one whole unit for native-run.
    // Never wrap logical segments (individual Arabic letters/words) separately.
    const spans = row.render_units.map(unit =>
      '<span style="opacity:' + unit.opacity + ';transform:translateY(' + unit.translate_y_px +
        'px)">' + escapeText(unit.text) + '</span>').join('');
    return '<p id="' + id + '" lang="' + locale + '" dir="' + direction +
      '" data-policy="' + row.display_policy + '">' + spans + '</p>';
  });
  process.stdout.write('<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'">' +
    '<title>Polytitle · Frame ' + index + '</title><style>body{margin:3rem auto;max-width:42rem;padding:1rem;' +
    'font:2rem/1.6 system-ui}p{white-space:pre-wrap}p>span{display:inline-block}</style><main>' +
    rows.join('\n') + '</main></html>\n');
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
