import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const path=(filename)=>fileURLToPath(new URL(filename,import.meta.url));
const data=JSON.parse(await readFile(path('../examples/polylight.json'),'utf8'));
const handoff=JSON.parse(await readFile(path('../examples/handoff/scene.json'),'utf8'));
const notices=(await Promise.all(['react','react-dom'].map(async (pkg)=>pkg+'\n'+await readFile(path('../node_modules/'+pkg+'/LICENSE'),'utf8')))).join('\n');
const css=await readFile(path('../src/editor.css'),'utf8');
const bundled=await build({
  entryPoints:[path('../src/app.tsx')], bundle:true, minify:true, platform:'browser',
  target:['chrome120','safari17'], format:'iife', write:false,
  define:{__DEFAULT_SCENE__:JSON.stringify(data),__HANDOFF_SCENE__:JSON.stringify(handoff),'process.env.NODE_ENV':'"production"'},
});
const javascript=bundled.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const template='<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width, initial-scale=1">'
  + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'; connect-src \'none\'">'
  + '<title>Polytitle Timeline | Polylight study</title><style>'+css+'</style></head><body>'
  + '<div id="app"></div><script>'+javascript+'</script></body></html>\n';
await writeFile(path('../dist/index.html'),template+'\n<!-- Bundled third-party notices\n'+notices.replace(/--/g,'- -')+'\n-->\n');
console.log('Offline editor: dist/index.html');

