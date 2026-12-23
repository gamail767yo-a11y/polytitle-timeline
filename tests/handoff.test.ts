import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeTimeline, sampleCompositionFrame } from '../src/export.js';
import { parseEditorFile } from '../src/scene.js';

const local = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const source = local('../../examples/handoff/scene.json');
const consumer = local('../../examples/handoff/render-frame.mjs');
function run(file:string, ...args:string[]) {
  const result=spawnSync(process.execPath,[file,...args],{encoding:'utf8'});
  if(result.error) throw result.error;
  return result;
}

test('actual CLI export round-trips Chinese and Japanese manual cuts, Arabic native run, and frame handoff', async()=>{
  const dir = await mkdtemp(join(tmpdir(),'polytitle-handoff-'));
  try {
    const exportPath=join(dir,'timeline.json');
    const cli=run(local('../src/cli.js'),'export',source,'--out',exportPath);
    assert.equal(cli.status,0,cli.stderr);
    const encoded=await readFile(exportPath,'utf8');
    const scene=parseEditorFile(JSON.parse(encoded));
    assert.equal(encodeTimeline(scene),encoded);
    const rows=sampleCompositionFrame(scene,12).tracks;
    assert.deepEqual(rows[0].render_units.map(s=>s.text),['夜の','港に','光が戻る']);
    assert.deepEqual(rows[1].render_units.map(s=>s.text),['夜色退去','港口甦醒']);
    assert.equal(rows[2].display_policy,'native-run');
    assert.equal(rows[2].render_units.length,1);
    assert.ok(rows[2].segments.length>1);
    for (const n of [0,12,23]) {
      const result=run(consumer,exportPath,String(n));
      assert.equal(result.status,0,result.stderr);
      assert.match(result.stdout,/lang="zh-Hant" dir="ltr"/);
      assert.match(result.stdout,/lang="ar" dir="rtl" data-policy="native-run"/);
    }
    for (const [file,frame] of [[source,'0'],[exportPath,'24'],[exportPath,'1.5']]) {
      const rejected=run(consumer,file,frame);
      assert.equal(rejected.status,2);
      assert.equal(rejected.stdout,'');
    }
    // Literal authored text remains text even when the frame is serialized as HTML.
    const wrapper=JSON.parse(encoded);
    wrapper.scene.tracks[2].text='<b>ع</b> &';
    await writeFile(exportPath,JSON.stringify(wrapper));
    assert.match(run(consumer,exportPath,'12').stdout,/&lt;b&gt;ع&lt;\/b&gt; &amp;/);
  } finally {await rm(dir,{recursive:true,force:true});}
});
