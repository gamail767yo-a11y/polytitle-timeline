import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import { rebaseManualCuts } from '../src/group-edits.js';
import { exportTimeline,sampleCompositionFrame,sampleSceneFrame } from '../src/export.js';
import { parseScene } from '../src/scene.js';

const scene=parseScene(JSON.parse(await readFile(new URL('../../examples/polylight.json',import.meta.url),'utf8')));
const jp='静かな光が夜を描く';
const cuts=[3,5,7];

test('same text keeps every existing authored boundary without sharing the array',()=>{
 const next=rebaseManualCuts(jp,jp,cuts);
 assert.deepEqual(next,{breaks:[3,5,7],kept:3,dropped:0});
 assert.notEqual(next.breaks,cuts);
});
test('adding punctuation after a Japanese line retains all interior groups',()=>{
 assert.deepEqual(rebaseManualCuts(jp,jp+'。',cuts),{breaks:[3,5,7],kept:3,dropped:0});
});
test('inserting multi-code-unit emoji before a line correctly shifts UTF-16 offsets',()=>{
 assert.deepEqual(rebaseManualCuts(jp,'👩🏽‍💻'+jp,cuts),{breaks:[10,12,14],kept:3,dropped:0});
});
test('edited boundary is discarded while unrelated cuts remain',()=>{
 assert.deepEqual(rebaseManualCuts(jp,'静かな星が夜を描く',cuts),{breaks:[5,7],kept:2,dropped:1});
});
test('removing a tail does not leave a cut pointing to the outer end',()=>{
 assert.deepEqual(rebaseManualCuts(jp,'静かな光が夜を',cuts),{breaks:[3,5],kept:2,dropped:1});
});
test('repeating identical graphemes makes position ambiguous; uncertain cuts are not guessed',()=>{
 assert.deepEqual(rebaseManualCuts('ああああ','あああああ',[1,2,3]),{breaks:[],kept:0,dropped:3});
});
test('only anchors outside an ambiguous repeated middle survive',()=>{
 assert.deepEqual(rebaseManualCuts('XYあああYZ','XYああああYZ',[1,3,4,6]),{breaks:[1,7],kept:2,dropped:2});
});
test('editing a combining sequence cannot migrate a cut into the changed cluster',()=>{
 assert.deepEqual(rebaseManualCuts('é ABC','è ABC',[2,4]),{breaks:[4],kept:1,dropped:1});
});
test('invalid old cuts are rejected: interior surrogate, repeats or boundaries',()=>{
 for(const list of [[1],[2,2],[0],[11]]) assert.throws(()=>rebaseManualCuts('🚀AB','🚀ABC',list),/Existing cuts/);
});
test('complete replacement does not fabricate grouping',()=>{
 assert.deepEqual(rebaseManualCuts(jp,'午前の灯',cuts),{breaks:[],kept:0,dropped:3});
});
test('Arab mixed-direction export retains logical units and exactly one safe render unit',()=>{
 const ar=exportTimeline(scene).tracks[3],text=scene.tracks[3].text;
 assert.equal(ar.display_policy,'native-run');
 assert.ok(ar.segments.length>1);
 assert.deepEqual(ar.render_units,[{text,start:0,end:text.length,animate:true}]);
});
test('ordinary Japanese render units preserve manual segments and all characters',()=>{
 const ja=exportTimeline(scene).tracks[2];
 assert.equal(ja.display_policy,'segmented');
 assert.deepEqual(ja.render_units,ja.segments);
 assert.deepEqual(ja.render_units.map(s=>s.text),['静かな','光が','夜を','描く']);
});
test('same frame sampler keeps Arabic run together with proper whole-line progress',()=>{
 const earlier=sampleSceneFrame(scene,0).tracks[3];
 const final=sampleSceneFrame(scene,scene.duration_ms).tracks[3];
 assert.equal(earlier.render_units[0].opacity,0);
 assert.equal(earlier.render_units[0].translate_y_px,28);
 assert.equal(final.render_units[0].opacity,1);
 assert.equal(final.render_units[0].translate_y_px,0);
 assert.equal(final.render_units[0].text,scene.tracks[3].text);
});
test('a reusable composition-frame handoff has one render unit and all original metadata',()=>{
 const state=sampleCompositionFrame(scene,29).tracks[3];
 assert.equal(state.render_units.length,1);
 assert.equal(state.render_units[0].opacity,state.opacity[0]);
 assert.equal(state.render_units[0].text,state.segments.map(p=>p.text).join(''));
});

