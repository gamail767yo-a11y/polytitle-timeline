import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseScene,parseEditorFile,SceneError,LIMITS } from '../src/scene.js';
import { exportTimeline } from '../src/export.js';
import type { Scene } from '../src/types.js';

const demo=JSON.parse(readFileSync(new URL('../../examples/polylight.json',import.meta.url),'utf8')) as Scene;
const fresh=()=>structuredClone(demo);

test('parseScene copies the normalized fixture without normalizing Unicode',()=>{
  const raw=fresh(); raw.tracks[0].text='  Á 👩🏽‍💻';
  const found=parseScene(raw);
  assert.equal(found.tracks[0].text,raw.tracks[0].text);
  assert.notEqual(found.tracks[0].text,raw.tracks[0].text.normalize('NFC'));
  assert.notEqual(raw.tracks,found.tracks);
  assert.notEqual(raw.tracks[0],found.tracks[0]);
});
test('root must be a plain field record rather than a list or null',()=>{
  for(const x of [null,[],44,'scene']) assert.throws(()=>parseScene(x),SceneError);
});
test('wrong scene schema does not pass silently',()=>{
  assert.throws(()=>parseScene({...fresh(),schema_version:2}),/schema/);
});
test('rejects unrecognized root and track fields',()=>{
  assert.throws(()=>parseScene({...fresh(),anything:true}),/fields/);
  const raw=fresh(); const altered={...raw.tracks[0],html:'literal'};
  assert.throws(()=>parseScene({...raw,tracks:[altered]}),/fields/);
});
test('zero duration and fractional duration are invalid',()=>{
  for(const m of [0,4.2,LIMITS.durationMs+1]) assert.throws(()=>parseScene({...fresh(),duration_ms:m}),/Duration/);
});
test('FPS must be a positive bounded integer',()=>{
  for(const fps of [0,LIMITS.fps+1,23.976]) assert.throws(()=>parseScene({...fresh(),fps}),/FPS/);
});
test('track count bound is enforced before inspecting tracks',()=>{
  assert.throws(()=>parseScene({...fresh(),tracks:[]}),/eight tracks/);
  assert.throws(()=>parseScene({...fresh(),tracks:Array(9).fill(fresh().tracks[0])}),/eight tracks/);
});
test('track ids are narrow and duplicate ids are rejected',()=>{
  const raw=fresh();
  raw.tracks[0].id='BAD id';
  assert.throws(()=>parseScene(raw),/track id/);
  raw.tracks[0].id=raw.tracks[1].id;
  assert.throws(()=>parseScene(raw),/Duplicate track ids/);
});
test('blank caption, invalid UTF-16 and disallowed controls are refused',()=>{
  for(const caption of [' \t ','\ud800','text \u0000']) {
    const raw=fresh(); raw.tracks[0].text=caption;
    assert.throws(()=>parseScene(raw),/unsupported characters/);
  }
});
test('grapheme cap stays distinct from the UTF-16 size cap',()=>{
  const t='a\u0301'.repeat(LIMITS.graphemes+1);
  assert.ok(t.length<LIMITS.textUnits);
  const raw=fresh(); raw.tracks[0].text=t;
  assert.throws(()=>parseScene(raw),/grapheme limit/);
});
test('unknown locale and direction are explicit failures',()=>{
  const raw=fresh();
  assert.throws(()=>parseScene({...raw,tracks:[{...raw.tracks[0],locale:'zz'}]}),/locale/);
  assert.throws(()=>parseScene({...raw,tracks:[{...raw.tracks[0],direction:'auto'}]}),/direction/);
});
test('unknown segmentation mode is never silently defaulted',()=>{
  const raw=fresh();
  assert.throws(()=>parseScene({...raw,tracks:[{...raw.tracks[0],mode:'native'}]}),/segmentation mode/);
});
test('manual cut interiors are rejected inside combining sequences and emoji',()=>{
  const raw=fresh();
  raw.tracks[0]={...raw.tracks[0],text:'a\u0301👩🏽‍💻界',mode:'group'};
  for(const cut of [1,3,4,6]) {
    raw.tracks[0].group_breaks=[cut];
    assert.throws(()=>parseScene(raw),/grapheme boundaries/);
  }
  raw.tracks[0].group_breaks=[2,9];
  assert.deepEqual(parseScene(raw).tracks[0].group_breaks,[2,9]);
});
test('manual cuts are only allowed for manual group mode',()=>{
  const raw=fresh();raw.tracks[0].group_breaks=[1];
  assert.throws(()=>parseScene(raw),/Invalid manual cuts/);
});
test('timing values require positive envelope and nonnegative bounded rise',()=>{
  const raw=fresh();
  raw.tracks[0].animation.end_ms=raw.tracks[0].animation.start_ms;
  assert.throws(()=>parseScene(raw),/End time/);
  raw.tracks[0].animation.end_ms=380;raw.tracks[0].animation.offset_px=81;
  assert.throws(()=>parseScene(raw),/Offset/);
});
test('used stagger cannot consume the whole duration of a word track',()=>{
  const raw=fresh();
  raw.tracks[0].animation={...raw.tracks[0].animation,end_ms:raw.tracks[0].animation.start_ms+20,stagger_ms:30};
  assert.throws(()=>parseScene(raw),/insufficient time/);
});
test('for one intact RTL run, logically long stagger does not consume its envelope',()=>{
  const raw=fresh();
  raw.tracks[3].animation.stagger_ms=raw.duration_ms;
  assert.equal(parseScene(raw).tracks[3].animation.stagger_ms,raw.duration_ms);
});
test('editor accepts saved JSON wrapper but reconstructs only from validated scene',()=>{
  const expected=fresh();
  const timeline=exportTimeline(expected);
  assert.deepEqual(parseEditorFile({...timeline,tracks:[]}),expected);
});
test('editor rejects a wrapper with a mismatched version',()=>{
  assert.throws(()=>parseEditorFile({...exportTimeline(fresh()),schema_version:2}),SceneError);
});


test('invalid track errors name one-based index and only fixed validation causes',()=>{
  const raw = fresh();
  const second = {...raw.tracks[1], text:'PRIVATE_TITLE_CANARY', locale:'zz'};
  assert.throws(()=>parseScene({...raw,tracks:[raw.tracks[0],second]}), error =>
    error instanceof SceneError && error.message === 'Track 2: Unsupported locale.');
  const cuts = {...second, locale:'ja', text:'a\u0301b', mode:'group', group_breaks:[1]};
  assert.throws(()=>parseScene({...raw,tracks:[raw.tracks[0],cuts]}), error =>
    error instanceof SceneError && error.message === 'Track 2: Manual cuts must be ordered grapheme boundaries.');
  assert.throws(()=>parseScene({...raw,tracks:[raw.tracks[0], {...raw.tracks[1], id:raw.tracks[0].id}]}),
    /Track 2: Duplicate track ids/);
  assert.throws(()=>parseScene({...raw,tracks:[raw.tracks[0], {...raw.tracks[1], title:'PRIVATE_TITLE_CANARY'}]}),
    error => error instanceof SceneError && error.message === 'Track 2: Unknown or missing scene fields.');
});
