import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { durationInFrames, sampleCompositionFrame } from '../src/export.js';

const pageURL = new URL('../index.html',import.meta.url).href;
const sceneURL = new URL('../../examples/polylight.json',import.meta.url);
const demo = JSON.parse(await readFile(sceneURL,'utf8'));
let browser:Browser;

test.before(async()=>{
  browser=await chromium.launch({headless:true,executablePath:process.env.POLYTITLE_CHROMIUM});
});
test.after(async()=>{ await browser?.close(); });
async function onPage(fn:(page:Page)=>Promise<void>, width=1280) {
  const ctx=await browser.newContext({viewport:{width,height:940},offline:true,acceptDownloads:true});
  try {
    const page=await ctx.newPage();
    await page.goto(pageURL);
    await page.getByRole('heading',{name:'The stage'}).waitFor();
    await fn(page);
  } finally { await ctx.close(); }
}
const titles=(page:Page)=>page.getByTestId('track-title');

test('standalone file loads all four tracks with each authored title retained exactly',()=>onPage(async(page)=>{
  assert.equal(await page.title(),'Polytitle Timeline | Polylight study');
  assert.equal(await titles(page).count(),4);
  for(let i=0;i<4;i++) {
    assert.equal(await titles(page).nth(i).textContent(),demo.tracks[i].text);
    assert.equal(await titles(page).nth(i).getAttribute('lang'),demo.tracks[i].locale);
  }
}));
test('Arabic mixed-direction text is a single visible text node under native RTL direction',()=>onPage(async(page)=>{
  const whole=page.locator('[data-track="ar-title"] [data-native-run]');
  const rtl=await whole.evaluate((span)=>({
    nodes:[...span.childNodes].map(n=> n.nodeType), dir:getComputedStyle(span).direction,
    text:span.textContent, spans:span.children.length,
  }));
  assert.deepEqual(rtl,{nodes:[3],dir:'rtl',text:demo.tracks[3].text,spans:0});
}));
test('all tracks use the same time and Start/End update animation and readout',()=>onPage(async(page)=>{
  await page.getByRole('button',{name:'Start',exact:true}).click();
  assert.equal(await page.getByTestId('time').textContent(),'0.00 s');
  const animated=page.locator('[data-unit="animated"],[data-native-run]');
  assert.ok((await animated.evaluateAll((parts)=>parts.map((part)=>getComputedStyle(part).opacity))).every((v)=>v==='0'));
  await page.getByRole('button',{name:'End',exact:true}).click();
  assert.equal(await page.getByTestId('time').textContent(),'4.20 s');
  assert.ok((await animated.evaluateAll((parts)=>parts.map((part)=>getComputedStyle(part).opacity))).every((v)=>v==='1'));
}));
test('frame controls use one exact composition clock, keyboard, bounds and pause on mobile',()=>onPage(async(page)=>{
  const start=page.getByRole('button',{name:'Start',exact:true});
  const end=page.getByRole('button',{name:'End',exact:true});
  const prev=page.getByRole('button',{name:'Previous frame',exact:true});
  const next=page.getByRole('button',{name:'Next frame',exact:true});
  const label=page.getByTestId('frame-number');
  await start.click();
  assert.equal(await label.textContent(),'FRAME 1');
  assert.ok(await prev.isDisabled());
  await start.focus();
  await page.keyboard.press('Tab');
  assert.equal(await next.evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Enter');
  assert.equal(await label.textContent(),'FRAME 2');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await prev.evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Space');
  assert.equal(await label.textContent(),'FRAME 1');
  for(let index=1;index<=12;index++) {
    await next.click();
    assert.equal(await label.textContent(),'FRAME '+(index+1));
  }
  const expected=sampleCompositionFrame(demo,12);
  for(const track of expected.tracks) {
    const actual=await page.locator('[data-track="'+track.id+'"] [data-unit="animated"], [data-track="'+track.id+'"] [data-native-run]').evaluateAll(parts=>parts.map(part=>{
      const style=getComputedStyle(part);
      return [Number(style.opacity), new DOMMatrix(style.transform).m42];
    }));
    const wanted=track.render_units.filter(unit=>unit.animate).map(unit=>[unit.opacity,unit.translate_y_px]);
    assert.equal(actual.length,wanted.length);
    actual.forEach((row,i)=>row.forEach((v,j)=>assert.ok(Math.abs(v-wanted[i][j])<0.001)));
  }
  await page.getByRole('button',{name:'Play',exact:true}).click();
  await next.click();
  assert.ok(await page.getByRole('button',{name:'Play',exact:true}).isVisible());
  const paused=await label.textContent();
  await page.waitForTimeout(120);
  assert.equal(await label.textContent(),paused);
  await end.click();
  assert.equal(await label.textContent(),'FRAME '+durationInFrames(demo));
  assert.ok(await next.isDisabled());
  await prev.click();
  assert.equal(await label.textContent(),'FRAME '+(durationInFrames(demo)-1));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
},390));

test('word-to-grapheme mode changes animated units without changing any text',()=>onPage(async(page)=>{
  const en=page.locator('[data-track="en-title"]');
  const previous=await en.locator('[data-unit="animated"]').count();
  await page.getByRole('button',{name:'Grapheme',exact:true}).click();
  await page.getByText('Stagger shortened to fit the new units.').waitFor();
  assert.ok(await en.locator('[data-unit="animated"]').count()>previous);
  assert.ok(Number(await page.getByRole('spinbutton',{name:'Unit stagger'}).inputValue()) < demo.tracks[0].animation.stagger_ms);
  assert.equal(await titles(page).first().textContent(),demo.tracks[0].text);
}));
test('Japanese boundary UI toggles only one valid interior cut',()=>onPage(async(page)=>{
  await page.getByRole('button',{name:'Select Japanese track'}).click();
  const before=page.locator('[data-track="ja-title"] [data-unit="animated"]');
  assert.equal(await before.count(),4);
  const cut=page.getByRole('button',{name:'Cut after grapheme 1: “静”; before grapheme 2: “か”',exact:true});
  assert.equal(await cut.getAttribute('aria-pressed'),'false');
  await cut.click();
  assert.equal(await cut.getAttribute('aria-pressed'),'true');
  assert.equal(await before.count(),5);
  assert.equal(await titles(page).nth(2).textContent(),demo.tracks[2].text);
}));
test('Arabic segmentation remains metadata while whole-run stagger stays disabled',()=>onPage(async(page)=>{
  await page.getByRole('button',{name:'Select Arabic track'}).click();
  await page.getByRole('button',{name:'Grapheme',exact:true}).click();
  assert.ok(await page.getByRole('spinbutton',{name:'Unit stagger'}).isDisabled());
  assert.equal(await page.locator('[data-track="ar-title"] [data-native-run]').count(),1);
  assert.equal(await page.locator('[data-track="ar-title"] [data-unit]').count(),0);
  assert.match(await page.getByTestId('unit-count').textContent()??'',/1 visible run/);
}));
test('an empty draft may be edited but replaces an actual title only after valid text',()=>onPage(async(page)=>{
  const box=page.getByRole('textbox',{name:'Title text'});
  await box.fill('');
  assert.equal(await box.inputValue(),'');
  assert.equal(await titles(page).first().textContent(),demo.tracks[0].text);
  await box.fill('   Á and 👩🏽‍💻');
  assert.equal(await box.inputValue(),'   Á and 👩🏽‍💻');
  assert.equal(await titles(page).first().textContent(),'   Á and 👩🏽‍💻');
}));
test('all edit and playback state can be reset to the packaged original',()=>onPage(async(page)=>{
  await page.getByRole('button',{name:'Select Japanese track'}).click();
  await page.getByRole('textbox',{name:'Title text'}).fill('月と星');
  assert.equal(await titles(page).nth(2).textContent(),'月と星');
  await page.getByRole('button',{name:'Start',exact:true}).click();
  const reset=page.getByRole('button',{name:'Reset demo',exact:true});
  page.once('dialog',async dialog=>{assert.match(dialog.message(),/Export your timeline first/);await dialog.dismiss();});
  await reset.click();
  assert.equal(await titles(page).nth(2).textContent(),'月と星');
  assert.equal(await page.getByRole('textbox',{name:'Title text'}).inputValue(),'月と星');
  assert.equal(await page.getByTestId('time').textContent(),'0.00 s');
  page.once('dialog',async dialog=>{assert.match(dialog.message(),/Reset to PolyLight/);await dialog.accept();});
  await reset.click();
  assert.equal(await titles(page).nth(2).textContent(),demo.tracks[2].text);
  assert.equal(await page.getByTestId('time').textContent(),'1.88 s');
  assert.equal(await page.getByRole('textbox',{name:'Title text'}).inputValue(),demo.tracks[0].text);
}));
test('file import and JSON download are local and round-trip an edit',()=>onPage(async(page)=>{
  const newScene=structuredClone(demo); newScene.tracks[0].text='Literal <b>stays text</b>';
  const input=page.getByLabel('Import JSON',{exact:true});
  await input.setInputFiles({name:'sanitized.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(newScene))});
  await page.getByText('Local scene loaded.').waitFor();
  assert.equal(await titles(page).first().textContent(),newScene.tracks[0].text);
  assert.equal(await titles(page).first().locator('b').count(),0);
  const [download]=await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button',{name:/export timeline json/i}).click(),
  ]);
  const path=await download.path();
  assert.equal(download.suggestedFilename(),'polytitle-timeline.json');
  const encoded=JSON.parse(await readFile(path,'utf8'));
  assert.equal(encoded.format,'typemotion-lab.timeline');
  assert.deepEqual(encoded.scene,newScene);
  assert.deepEqual(encoded.tracks.find((track:{id:string})=>track.id==='ar-title').shaped_as_unit,true);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Reset demo',exact:true}).click();
  await input.setInputFiles(path);
  await page.getByText('Local scene loaded.').waitFor();
  assert.equal(await titles(page).first().textContent(),newScene.tracks[0].text);
}));
test('discarded invalid input does not blank the synchronized workspace',()=>onPage(async(page)=>{
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles({
    name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"schema_version":4}'),
  });
  await page.getByText('Unknown or missing scene fields.').waitFor();
  assert.equal(await titles(page).count(),4);
}));
test('local standalone document fits a phone-width viewport',()=>onPage(async(page)=>{
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.equal(await titles(page).count(),4);
  assert.equal(new URL(page.url()).protocol,'file:');
},390));
test('editor requests no remote files, scripts, or font URLs',async()=>{
  const context=await browser.newContext({offline:true});
  try {
    const page=await context.newPage();
    const external:string[]=[]; const errors:string[]=[];
    page.on('request',(req)=>{if(/^https?:/u.test(req.url()))external.push(req.url());});
    page.on('pageerror',(error)=>errors.push(error.message));
    await page.goto(pageURL);
    await page.getByRole('heading',{name:'The stage'}).waitFor();
    assert.deepEqual(external,[]);
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
});


test('Japanese authored cuts survive prepend editing and survive exported round-trip',()=>onPage(async(page)=>{
  await page.getByRole('button',{name:'Select Japanese track'}).click();
  const textbox=page.getByRole('textbox',{name:'Title text'});
  await textbox.fill('🚀'+demo.tracks[2].text);
  const parts=page.locator('[data-track="ja-title"] [data-unit="animated"]');
  assert.deepEqual(await parts.allTextContents(),['🚀静かな','光が','夜を','描く']);
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/export timeline json/i}).click()]);
  const encoded=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.deepEqual(encoded.scene.tracks[2].group_breaks,[5,7,9]);
  assert.deepEqual(encoded.tracks[2].render_units.map((unit:{text:string})=>unit.text),['🚀静かな','光が','夜を','描く']);
}));
test('editing near a cut explains the one dropped while unaffected groups remain',()=>onPage(async(page)=>{
 await page.getByRole('button',{name:'Select Japanese track'}).click();
 await page.getByRole('textbox',{name:'Title text'}).fill('静かな星が夜を描く');
 await page.getByText('Removed 1 cut(s) next to changed or ambiguous text.').waitFor();
 assert.deepEqual(await page.locator('[data-track="ja-title"] [data-unit="animated"]').allTextContents(),['静かな星が','夜を','描く']);
}));
test('consumer-ready Arabic export and browser preview use the same intact display run',()=>onPage(async(page)=>{
 await page.getByRole('button',{name:'Select Arabic track'}).click();
 await page.getByRole('button',{name:'Grapheme',exact:true}).click();
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/export timeline json/i}).click()]);
 const encoded=JSON.parse(await readFile(await download.path(),'utf8'));
 const track=encoded.tracks[3];
 assert.equal(track.display_policy,'native-run');
 assert.ok(track.segments.length>1);
 assert.equal(track.render_units.length,1);
 assert.equal(track.render_units[0].text,await page.locator('[data-track="ar-title"] [data-native-run]').textContent());
}));


test('exported timeline drives a standalone browser frame without breaking CJK groups or Arabic joining',()=>onPage(async page=>{
  const fixture = new URL('../../examples/handoff/scene.json',import.meta.url);
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles(fileURLToPath(fixture));
  await page.getByRole('button',{name:'Select Traditional Chinese track'}).waitFor();
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/export timeline json/i}).click()]);
  const file=await download.path();
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles(file);
  assert.equal(await page.locator('[data-track="harbour-zh"] [data-testid="track-title"]').textContent(),'夜色退去港口甦醒');
  const consumer=fileURLToPath(new URL('../../examples/handoff/render-frame.mjs',import.meta.url));
  for (const frame of [0,12,23]) {
    const html=await promisify(execFile)(process.execPath,[consumer,file,String(frame)]);
    await page.setContent(html.stdout);
    const groups=(id:string)=>page.locator('#'+id+' > span').allTextContents();
    assert.deepEqual(await groups('harbour-zh'),['夜色退去','港口甦醒']);
    assert.deepEqual(await groups('harbour-ja'),['夜の','港に','光が戻る']);
    const ar=page.locator('#harbour-ar');
    assert.equal(await ar.getAttribute('dir'),'rtl');
    assert.equal(await ar.getAttribute('lang'),'ar');
    assert.deepEqual(await ar.evaluate(el=>[el.children.length,el.firstElementChild?.childNodes.length,
      el.firstElementChild?.firstChild?.nodeType,el.textContent]),[1,1,3,'يَعودُ النُّورُ إلى الميناء']);
    const opacity=Number(await ar.locator('span').evaluate(el=>getComputedStyle(el).opacity));
    assert.ok(frame===0 ? opacity===0 : frame===23 ? opacity===1 : opacity>0 && opacity<1);
  }
}));


test('invalid second-track import reports its index and preserves edited workspace and selection',()=>onPage(async page=>{
  await page.getByRole('button',{name:'Select Japanese track'}).click();
  const box=page.getByRole('textbox',{name:'Title text'});
  await box.fill('月と星');
  await page.getByRole('button',{name:'End',exact:true}).click();
  const before=await titles(page).allTextContents();
  const time=await page.getByTestId('time').textContent();
  const input=page.getByLabel('Import JSON',{exact:true});
  for (const [track,expected] of [
    [{...demo.tracks[1],text:'PRIVATE_TITLE_CANARY',locale:'zz'}, 'Track 2: Unsupported locale.'],
    [{...demo.tracks[1],text:'a\u0301b',mode:'group',group_breaks:[1]}, 'Track 2: Manual cuts must be ordered grapheme boundaries.'],
  ] as const) {
    await input.setInputFiles({name:'invalid-track.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({...demo,tracks:[demo.tracks[0],track]}))});
    await page.getByText(expected,{exact:true}).waitFor();
    assert.deepEqual(await titles(page).allTextContents(),before);
    assert.equal(await box.inputValue(),'月と星');
    assert.equal(await page.getByTestId('time').textContent(),time);
    assert.ok(!(await page.locator('.notice').textContent())?.includes('PRIVATE_TITLE_CANARY'));
  }
}));

test('offline CJK sample is immediately available, exact, and round-trips without remote fetch',()=>onPage(async page=>{
  const expected=JSON.parse(await readFile(new URL('../../examples/handoff/scene.json',import.meta.url),'utf8'));
  const remote:string[]=[];
  page.on('request',req=>{if(/^https?:/u.test(req.url()))remote.push(req.url());});
  await page.getByRole('button',{name:'Load CJK sample',exact:true}).click();
  await page.getByText('CJK sample loaded. Reset demo returns to PolyLight.',{exact:true}).waitFor();
  assert.equal(await titles(page).count(),3);
  assert.deepEqual(await page.locator('[data-track="harbour-ja"] [data-unit="animated"]').allTextContents(),['夜の','港に','光が戻る']);
  assert.deepEqual(await page.locator('[data-track="harbour-zh"] [data-unit="animated"]').allTextContents(),['夜色退去','港口甦醒']);
  const ar=page.locator('[data-track="harbour-ar"] [data-testid="track-title"]');
  assert.equal(await ar.getAttribute('dir'),'rtl');
  assert.equal(await ar.locator('[data-native-run]').count(),1);
  assert.equal(await ar.textContent(),expected.tracks[2].text);
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/export timeline json/i}).click()]);
  const path=await download.path();
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')).scene,expected);
  await page.getByRole('button',{name:'Reset demo',exact:true}).click();
  assert.equal(await titles(page).count(),4);
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles(path);
  await page.getByText('Local scene loaded.',{exact:true}).waitFor();
  assert.deepEqual(await titles(page).allTextContents(),expected.tracks.map((t:{text:string})=>t.text));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(remote,[]);
},390));

test('loading CJK sample asks before discarding valid edits or an invalid draft',()=>onPage(async page=>{
  const box=page.getByRole('textbox',{name:'Title text'});
  const sample=page.getByRole('button',{name:'Load CJK sample',exact:true});
  await box.fill('Keep this authored edit');
  page.once('dialog',async dialog=>{assert.match(dialog.message(),/Export your timeline first/);await dialog.dismiss();});
  await sample.click();
  assert.equal(await titles(page).first().textContent(),'Keep this authored edit');
  assert.equal(await box.inputValue(),'Keep this authored edit');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Reset demo',exact:true}).click();
  await box.fill('');
  page.once('dialog',async dialog=>{assert.match(dialog.message(),/not included in exported JSON/);await dialog.dismiss();});
  await sample.click();
  assert.equal(await box.inputValue(),'');
  assert.equal(await titles(page).count(),4);
  page.once('dialog',async dialog=>{assert.match(dialog.message(),/Cancel to fix or copy it first/);await dialog.accept();});
  await sample.click();
  assert.equal(await titles(page).count(),3);
  assert.equal(await box.inputValue(),'夜の港に光が戻る');
}));


test('reset and valid import protect validated work and unapplied drafts, invalid import does not prompt',{timeout:20_000},()=>onPage(async page=>{
  const box=page.getByRole('textbox',{name:'Title text'});
  const input=page.getByLabel('Import JSON',{exact:true});
  const next=structuredClone(demo);next.tracks[0].text='Imported title';
  const file={name:'replacement.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(next))};
  await box.fill('Keep validated title');
  const before=await titles(page).allTextContents();
  await page.getByRole('button',{name:'End',exact:true}).click();
  const time=await page.getByTestId('time').textContent();
  const handledValid=new Promise<void>(resolve=>page.once('dialog',async d=>{assert.match(d.message(),/Import this JSON.*Export your timeline first/);await d.dismiss();resolve();}));
  await input.setInputFiles(file);
  await handledValid;
  assert.deepEqual(await titles(page).allTextContents(),before);
  assert.equal(await page.getByTestId('time').textContent(),time);

  await box.fill('');
  const reset=page.getByRole('button',{name:'Reset demo',exact:true});
  page.once('dialog',async d=>{assert.match(d.message(),/not included in exported JSON/);await d.dismiss();});
  await reset.click();
  assert.equal(await box.inputValue(),'');
  assert.deepEqual(await titles(page).allTextContents(),before);
  let invalidDialogs=0;
  const invalid=async(d:import('playwright').Dialog)=>{invalidDialogs++;await d.dismiss();};
  page.on('dialog',invalid);
  await input.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await page.getByText('Unknown or missing scene fields.',{exact:true}).waitFor();
  page.off('dialog',invalid);
  assert.equal(invalidDialogs,0);
  assert.equal(await box.inputValue(),'');
  assert.deepEqual(await titles(page).allTextContents(),before);
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/export timeline json/i}).click()]);
  assert.equal(JSON.parse(await readFile(await download.path(),'utf8')).scene.tracks[0].text,'Keep validated title');
  await page.getByText('Timeline JSON exported from the last valid scene. The current text draft is not included.',{exact:true}).waitFor();
  const handledDraft=new Promise<void>(resolve=>page.once('dialog',async d=>{assert.match(d.message(),/not included in exported JSON/);await d.dismiss();resolve();}));
  await input.setInputFiles(file);
  await handledDraft;
  assert.equal(await box.inputValue(),'');
  assert.deepEqual(await titles(page).allTextContents(),before);
  page.once('dialog',async d=>{assert.match(d.message(),/Cancel to fix or copy it first/);await d.accept();});
  await input.setInputFiles(file);
  await page.getByText('Local scene loaded.',{exact:true}).waitFor();
  assert.equal(await box.inputValue(),'Imported title');
},390));

test('changing track never silently discards an unapplied draft, selecting the same track keeps it',{timeout:20_000},()=>onPage(async page=>{
  const box=page.getByRole('textbox',{name:'Title text'});
  const en=page.getByRole('button',{name:'Select English track'});
  const ja=page.getByRole('button',{name:'Select Japanese track'});
  await box.fill('Last valid title');
  await box.fill('');
  await en.click();
  assert.equal(await box.inputValue(),'');
  page.once('dialog',async d=>{assert.match(d.message(),/Switch tracks.*not included in exported JSON/);await d.dismiss();});
  await ja.click();
  assert.equal(await en.getAttribute('aria-pressed'),'true');
  assert.equal(await box.inputValue(),'');
  page.once('dialog',async d=>{assert.match(d.message(),/Cancel to fix or copy it first/);await d.accept();});
  await ja.click();
  assert.equal(await ja.getAttribute('aria-pressed'),'true');
  assert.equal(await titles(page).first().textContent(),'Last valid title');
  await en.click();
  assert.equal(await box.inputValue(),'Last valid title');
},390));

test('a slow local file read guards the latest edit, not the opening render',{timeout:20_000},()=>onPage(async page=>{
  await page.evaluate(()=>{
    const original=File.prototype.text;
    File.prototype.text=function(){return new Promise(resolve=>{
      (window as unknown as {finishRead:()=>void}).finishRead=()=>{void original.call(this).then(resolve);};
    });};
  });
  const next=structuredClone(demo);next.tracks[0].text='Imported after delay';
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles({name:'slow.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(next))});
  await page.waitForFunction(()=>typeof (window as unknown as {finishRead?:()=>void}).finishRead==='function');
  const box=page.getByRole('textbox',{name:'Title text'});
  await box.fill('Edit made while file reads');
  const dialogHandled=new Promise<void>(resolve=>page.once('dialog',async d=>{
    assert.match(d.message(),/Import this JSON.*Export your timeline first/);await d.dismiss();resolve();
  }));
  await page.evaluate(()=>{(window as unknown as {finishRead:()=>void}).finishRead();});
  await dialogHandled;
  assert.equal(await box.inputValue(),'Edit made while file reads');
  assert.equal(await titles(page).first().textContent(),'Edit made while file reads');
}));


test('an earlier pending import cannot replace a newly selected bundled sample',{timeout:20_000},()=>onPage(async page=>{
  await page.evaluate(()=>{
    const original=File.prototype.text;
    File.prototype.text=function(){return new Promise(resolve=>{
      const w=window as unknown as {finishRead:()=>void,readDone:boolean};
      w.readDone=false;
      w.finishRead=()=>{void original.call(this).then(text=>{resolve(text);setTimeout(()=>{w.readDone=true;},0);});};
    });};
  });
  const next=structuredClone(demo);next.tracks[0].text='Stale import';
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles({name:'slow.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(next))});
  await page.waitForFunction(()=>typeof (window as unknown as {finishRead?:()=>void}).finishRead==='function');
  let dialogs=0;
  page.on('dialog',async d=>{dialogs++;await d.dismiss();});
  await page.getByRole('button',{name:'Load CJK sample',exact:true}).click();
  await page.getByText('CJK sample loaded. Reset demo returns to PolyLight.',{exact:true}).waitFor();
  await page.evaluate(()=>{(window as unknown as {finishRead:()=>void}).finishRead();});
  await page.waitForFunction(()=>(window as unknown as {readDone:boolean}).readDone);
  assert.equal(dialogs,0);
  assert.equal(await titles(page).count(),3);
  assert.deepEqual(await page.locator('[data-track="harbour-zh"] [data-unit="animated"]').allTextContents(),['夜色退去','港口甦醒']);
}));


test('duplicate a Japanese variant on the shared clock without altering the original, round-trip exact tracks',{timeout:30_000},()=>onPage(async page=>{
  const before=await titles(page).allTextContents();
  await page.getByRole('button',{name:'Select Japanese track',exact:true}).click();
  const duplicate=page.getByRole('button',{name:'Duplicate selected track',exact:true});
  await page.getByRole('button',{name:'Start',exact:true}).click();
  await duplicate.focus();await page.keyboard.press('Enter');
  await page.getByText('Track duplicated. The original is unchanged.',{exact:true}).waitFor();
  assert.equal(await titles(page).count(),5);
  const stage=page.getByTestId('stage');
  const original=stage.locator('[data-track="ja-title"]');
  const copy=stage.locator('[data-track="ja-title-copy"]');
  assert.deepEqual(await original.locator('[data-unit="animated"]').allTextContents(),await copy.locator('[data-unit="animated"]').allTextContents());
  const first=page.getByRole('button',{name:'Select Japanese track 03',exact:true});
  const second=page.getByRole('button',{name:'Select Japanese track 04',exact:true});
  assert.equal(await first.count(),1);assert.equal(await second.count(),1);
  assert.equal(await second.getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByTestId('time').textContent(),'0.00 s');
  // Adjust one timing value and create a text variant without changing original.
  await page.getByRole('spinbutton',{name:'Rise distance'}).fill('27');
  await page.getByRole('textbox',{name:'Title text'}).fill('🚀'+demo.tracks[2].text);
  assert.equal(await original.getByTestId('track-title').textContent(),before[2]);
  assert.equal(await copy.getByTestId('track-title').textContent(),'🚀'+before[2]);
  await page.getByRole('button',{name:'Next frame',exact:true}).click();
  assert.equal(await page.getByTestId('frame-number').textContent(),'FRAME 2');
  const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/export timeline json/i}).click()]);
  const path=await d.path(),encoded=JSON.parse(await readFile(path,'utf8'));
  assert.deepEqual(encoded.scene.tracks[2],demo.tracks[2]);
  assert.equal(encoded.scene.tracks[3].id,'ja-title-copy');
  assert.equal(encoded.scene.tracks[3].locale,'ja');
  assert.equal(encoded.scene.tracks[3].direction,demo.tracks[2].direction);
  assert.equal(encoded.scene.tracks[3].animation.offset_px,27);
  assert.deepEqual(encoded.scene.tracks[3].group_breaks,[5,7,9]);
  assert.equal(new Set(encoded.scene.tracks.map((r:{id:string})=>r.id)).size,5);
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles(path);
  await page.getByText('Local scene loaded.',{exact:true}).waitFor();
  assert.equal(await copy.getByTestId('track-title').textContent(),'🚀'+before[2]);
  assert.equal(await original.getByTestId('track-title').textContent(),before[2]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
},390));

test('duplicate is bounded, unapplied drafts stay intact, remove confirms and keeps at least one',{timeout:30_000},()=>onPage(async page=>{
  const box=page.getByRole('textbox',{name:'Title text'});
  const duplicate=page.getByRole('button',{name:'Duplicate selected track',exact:true});
  const remove=page.getByRole('button',{name:'Remove selected track',exact:true});
  await box.fill('');
  await duplicate.click();
  await page.getByText('Fix or copy the unapplied text draft before duplicating this track.',{exact:true}).waitFor();
  assert.equal(await box.inputValue(),'');assert.equal(await titles(page).count(),4);
  await box.fill('Title to preserve');
  for(let i=0;i<4;i++) await duplicate.click();
  assert.equal(await titles(page).count(),8);assert.ok(await duplicate.isDisabled());
  const ids=await page.locator('[data-track]').evaluateAll(rows=>rows.map(row=>row.getAttribute('data-track')));
  assert.equal(new Set(ids).size,8);
  assert.ok(ids.every(id=>/^[a-z][a-z0-9_-]{0,31}$/.test(id??'')));
  await box.fill('');
  page.once('dialog',async d=>{assert.match(d.message(),/not included in exported JSON/);await d.dismiss();});
  await remove.click();
  assert.equal(await titles(page).count(),8);assert.equal(await box.inputValue(),'');
  page.once('dialog',async d=>{assert.match(d.message(),/Remove the selected track/);await d.accept();});
  await remove.click();
  assert.equal(await titles(page).count(),7);assert.ok(!(await duplicate.isDisabled()));
  assert.equal(await titles(page).first().textContent(),'Title to preserve');
  for(let n=7;n>1;n--){
    page.once('dialog',d=>d.accept());await remove.click();
    assert.equal(await titles(page).count(),n-1);
  }
  assert.ok(await remove.isDisabled());
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
},390));

test('same-language imported tracks have unique accessible choices and copy IDs avoid truncation collisions',{timeout:20_000},()=>onPage(async page=>{
  const same=structuredClone(demo),long='a'.repeat(32),collision=long.slice(0,27)+'-copy';
  same.tracks=[{...same.tracks[0],id:long},{...same.tracks[0],id:collision,text:'Another title'}];
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles({name:'same.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(same))});
  await page.getByText('Local scene loaded.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Select English track 01',exact:true}).count(),1);
  assert.equal(await page.getByRole('button',{name:'Select English track 02',exact:true}).count(),1);
  await page.getByRole('button',{name:'Duplicate selected track',exact:true}).click();
  const ids=await page.locator('[data-track]').evaluateAll(rows=>rows.map(row=>row.getAttribute('data-track')));
  assert.deepEqual(ids,[long,long.slice(0,25)+'-copy-2',collision]);
  assert.equal(new Set(ids).size,3);
}));

test('explicit composition timing preserves every track and unapplied title through exact frame and export round-trip',{timeout:30_000},()=>onPage(async page=>{
  const fps=page.getByRole('spinbutton',{name:'Composition frame rate',exact:true});
  const duration=page.getByRole('spinbutton',{name:'Composition duration',exact:true});
  const apply=page.getByRole('button',{name:'Apply composition timing',exact:true});
  const box=page.getByRole('textbox',{name:'Title text'});
  const time=page.getByTestId('time'),frame=page.getByTestId('frame-number');
  await page.getByRole('button',{name:'Select Japanese track',exact:true}).click();
  await box.fill('');
  await page.getByRole('button',{name:'End',exact:true}).click();
  await fps.fill('30');await duration.fill('6000');
  assert.equal(await page.getByTestId('timeline').getAttribute('max'),'4200');
  assert.equal(await time.textContent(),'4.20 s');
  await duration.focus();await page.keyboard.press('Enter');
  await page.getByText('Composition timing applied. Track timing and text unchanged.',{exact:true}).waitFor();
  assert.equal(await time.textContent(),'4.20 s');
  assert.equal(await frame.textContent(),'FRAME 127');
  assert.equal(await page.getByTestId('timeline').getAttribute('max'),'6000');
  assert.equal(await box.inputValue(),'');
  assert.equal(await page.getByRole('button',{name:'Select Japanese track',exact:true}).getAttribute('aria-pressed'),'true');
  const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/export timeline json/i}).click()]);
  const path=await d.path();const data=JSON.parse(await readFile(path,'utf8'));
  assert.deepEqual(data.scene,{...demo,fps:30,duration_ms:6000});
  assert.equal(data.duration_in_frames,180);
  await box.fill(demo.tracks[2].text);
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles(path);
  await page.getByText('Local scene loaded.',{exact:true}).waitFor();
  assert.equal(await fps.inputValue(),'30');assert.equal(await duration.inputValue(),'6000');
  await page.getByRole('button',{name:'End',exact:true}).click();
  await duration.fill('2000');await apply.click();
  assert.equal(await time.textContent(),'2.00 s');
  assert.equal(await frame.textContent(),'FRAME 60');
  await page.getByRole('button',{name:'Start',exact:true}).click();
  await page.getByRole('button',{name:'Next frame',exact:true}).click();
  assert.equal(await frame.textContent(),'FRAME 2');assert.equal(await time.textContent(),'0.03 s');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
},390));

test('invalid and unapplied composition inputs cannot trim tracks or silently replace validated settings',{timeout:30_000},()=>onPage(async page=>{
  const fps=page.getByRole('spinbutton',{name:'Composition frame rate',exact:true});
  const duration=page.getByRole('spinbutton',{name:'Composition duration',exact:true});
  const apply=page.getByRole('button',{name:'Apply composition timing',exact:true});
  const reset=page.getByRole('button',{name:'Reset demo',exact:true});
  const initial=await titles(page).allTextContents();
  await duration.fill('1879');await apply.click();
  await page.getByText(/Duration must be at least 1880 ms to retain every track finish/).waitFor();
  for(const value of ['','0','61','29.97']){
    await fps.fill(value);await duration.fill('6000');await apply.click();
    await page.getByText(/Enter whole-number FPS/).waitFor();
    assert.equal(await page.getByTestId('timeline').getAttribute('max'),'4200');
  }
  await fps.fill('60');await duration.fill('20001');await apply.click();
  await page.getByText(/Enter whole-number FPS/).waitFor();
  assert.equal(await page.getByTestId('timeline').getAttribute('max'),'4200');
  assert.deepEqual(await titles(page).allTextContents(),initial);
  const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/export timeline json/i}).click()]);
  const exportData=JSON.parse(await readFile(await d.path(),'utf8'));
  assert.deepEqual(exportData.scene,demo);
  await page.getByText(/Unapplied composition settings are not included/).waitFor();
  page.once('dialog',async dialog=>{assert.match(dialog.message(),/unapplied composition settings/);await dialog.dismiss();});
  await reset.click();assert.equal(await fps.inputValue(),'60');assert.equal(await duration.inputValue(),'20001');
  page.once('dialog',dialog=>dialog.accept());await reset.click();
  assert.equal(await fps.inputValue(),'24');assert.equal(await duration.inputValue(),'4200');
  await fps.fill('60');await duration.fill('20000');await apply.click();
  assert.equal(await page.getByTestId('timeline').getAttribute('max'),'20000');
  await page.getByRole('button',{name:'End',exact:true}).click();
  assert.equal(await page.getByTestId('frame-number').textContent(),'FRAME 1200');
  assert.deepEqual(await titles(page).allTextContents(),initial);
},390));

test('manual boundary accessible names identify complete neighboring graphemes and keyboard export exact cuts',{timeout:30_000},()=>onPage(async page=>{
  const text='静静e\u0301👩‍💻 \t漢\n字\u00a0\u2003終';
  const custom={...demo,tracks:demo.tracks.map((t:{id:string})=>t.id==='ja-title'?{...t,text,group_breaks:[],animation:{...demo.tracks[2].animation,stagger_ms:0}}:t)};
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles({name:'synthetic-boundaries.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(custom))});
  await page.getByText('Local scene loaded.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Select Japanese track',exact:true}).click();
  const group=page.getByRole('group',{name:'Manual grapheme boundaries',exact:true});
  const names=[
    'Cut after grapheme 1: “静”; before grapheme 2: “静”',
    'Cut after grapheme 2: “静”; before grapheme 3: “e\u0301”',
    'Cut after grapheme 3: “e\u0301”; before grapheme 4: “👩‍💻”',
    'Cut after grapheme 4: “👩‍💻”; before grapheme 5: space',
    'Cut after grapheme 5: space; before grapheme 6: tab',
    'Cut after grapheme 6: tab; before grapheme 7: “漢”',
    'Cut after grapheme 7: “漢”; before grapheme 8: line break',
    'Cut after grapheme 8: line break; before grapheme 9: “字”',
    'Cut after grapheme 9: “字”; before grapheme 10: non-breaking space',
    'Cut after grapheme 10: non-breaking space; before grapheme 11: whitespace U+2003',
    'Cut after grapheme 11: whitespace U+2003; before grapheme 12: “終”',
  ];
  assert.equal(await group.getByRole('button').count(),names.length);
  const session=await page.context().newCDPSession(page);
  const ax=await session.send('Accessibility.getFullAXTree');
  const observed=ax.nodes.filter(n=>n.role?.value==='button'&&String(n.name?.value).startsWith('Cut after grapheme')).map(n=>n.name?.value);
  assert.deepEqual(observed,names);await session.detach();
  for(const [index,key] of [[1,'Enter'],[2,'Space'],[4,'Enter'],[7,'Space'],[9,'Enter'],[10,'Space']] as const){
    const cut=group.getByRole('button',{name:names[index],exact:true});
    assert.equal(await cut.getAttribute('aria-pressed'),'false');
    await cut.focus();await page.keyboard.press(key);
    assert.equal(await cut.getAttribute('aria-pressed'),'true');
  }
  const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/export timeline json/i}).click()]);
  const path=await d.path();const exported=JSON.parse(await readFile(path,'utf8'));
  assert.equal(exported.scene.tracks[2].text,text);
  assert.deepEqual(exported.scene.tracks[2].group_breaks,[2,4,10,13,15,16]);
  await page.getByLabel('Import JSON',{exact:true}).setInputFiles(path);
  await page.getByText('Local scene loaded.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Select Japanese track',exact:true}).click();
  for(const i of [1,2,4,7,9,10]) assert.equal(await group.getByRole('button',{name:names[i],exact:true}).getAttribute('aria-pressed'),'true');
  const boxes=await group.getByRole('button').evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect();return [b.width,b.height]}));
  assert.ok(boxes.every(([w,h])=>w>=24&&h>=24));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
},320));
