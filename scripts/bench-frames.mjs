import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
// Usage: npm run build && node scripts/bench-frames.mjs /path/to/built-base/dist/src/export.js
if (process.argv.length !== 3) throw new Error('Supply a trusted, locally built baseline dist/src/export.js.');
const base = await import(pathToFileURL(resolve(process.argv[2])).href);
const fresh = await import('../dist/src/export.js');
const {parseScene}=await import('../dist/src/scene.js');
const source=JSON.parse(readFileSync(new URL('../examples/polylight.json',import.meta.url)));
const heavier={...source,duration_ms:10000,fps:30,tracks:Array.from({length:6},(_,i)=>{
 const t=source.tracks[i%4]; const dense=i===4?'grapheme':t.mode;
 return {...t,id:'track-'+i,mode:dense,text:((i===4?'Wrap, shift. ':t.text+' ')).repeat(i===2?4:2),
   animation:{start_ms:0,end_ms:9700,stagger_ms:20,offset_px:21}};})};
const dense={...source,duration_ms:20000,fps:60,tracks:Array.from({length:8},(_,i)=>({...source.tracks[i%4],id:'track-'+i,animation:{start_ms:0,end_ms:18000,stagger_ms:10,offset_px:20}}))};
const scenes=[source,heavier,dense].map(s=>parseScene(s));
function work(m,scene,mode) {
 if(mode==='single-json') return Array.from({length:50},()=>m.encodeTimeline(scene).length).reduce((a,b)=>a+b,0);
 let measure=0;
 for(let n=0;n<m.durationInFrames(scene);n++){
   let f=m.sampleCompositionFrame(scene,n);
   if(mode==='frames+JSON') measure+=JSON.stringify(f).length;
   else for(const t of f.tracks)measure+=t.render_units[0].opacity+t.translate_y_px[0];
 }
 return measure;
}
// Discard two warmups; alternate A/B order and report nine-run medians in ms.
const med=l=>l.sort((a,b)=>a-b)[Math.floor(l.length/2)];
for(let s=0;s<scenes.length;s++){
 let sc=scenes[s];
 for (const n of [0,1,Math.floor(base.durationInFrames(sc)/2),base.durationInFrames(sc)-1]) assert.deepEqual(base.sampleCompositionFrame(sc,n),fresh.sampleCompositionFrame(sc,n));
 for(const mode of ['frames','frames+JSON','single-json']){
  const a=[],b=[]; for(let i=0;i<11;i++){
   let seen=[]; for(const ix of i%2?[1,0]:[0,1]){const m=ix?fresh:base;const start=performance.now();seen.push(work(m,sc,mode));const dt=performance.now()-start;if(i>=2)(ix?b:a).push(dt);}
   assert.equal(seen[0],seen[1]);
  }
  const ma=med(a),mb=med(b); console.log(JSON.stringify({s,tracks:sc.tracks.length,frames:base.durationInFrames(sc),mode,before:+ma.toFixed(2),after:+mb.toFixed(2),ratio:+(ma/mb).toFixed(2)}));
 }
}
