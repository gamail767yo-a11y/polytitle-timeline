import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webkit } from 'playwright';

const pageURL=new URL('../index.html',import.meta.url).href;
const demo=JSON.parse(await readFile(new URL('../../examples/polylight.json',import.meta.url),'utf8'));

test('offline WebKit mixed-script editing preserves authored cuts and native RTL through round-trip',
  {timeout:60_000},async t=>{
  const browser=await webkit.launch({headless:true});
  try {
    t.diagnostic('WebKit '+browser.version()+' (Playwright runner, not desktop Safari)');
    const context=await browser.newContext({viewport:{width:390,height:940},offline:true,acceptDownloads:true});
    try{
      const page=await context.newPage();
      const remote:string[]=[], errors:string[]=[];
      page.on('request',r=>{if(/^https?:/u.test(r.url()))remote.push(r.url());});
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(pageURL);
      await page.getByRole('heading',{name:'The stage'}).waitFor();
      const japanese='🚀'+demo.tracks[2].text;
      const parts=page.locator('[data-track="ja-title"] [data-unit="animated"]');
      const groups=['🚀','静かな','光が','夜を','描く'];
      await page.getByRole('button',{name:'Select Japanese track'}).click();
      await page.getByRole('textbox',{name:'Title text'}).fill(japanese);
      assert.deepEqual(await parts.allTextContents(),['🚀静かな','光が','夜を','描く']);
      const cut=page.getByRole('group',{name:'Manual grapheme boundaries',exact:true}).getByRole('button',{name:'Cut after grapheme 1: “🚀”; before grapheme 2: “静”',exact:true});
      await cut.focus();await page.keyboard.press('Space');
      assert.equal(await cut.getAttribute('aria-pressed'),'true');
      assert.ok((await cut.boundingBox())!.width>=24);
      assert.deepEqual(await parts.allTextContents(),groups);

      const arabic='ضَوْءٌ · 24';
      const title=page.locator('[data-track="ar-title"] [data-testid="track-title"]');
      const native=title.locator('[data-native-run]');
      async function checkArabic(){
        assert.equal(await title.getAttribute('lang'),'ar');
        assert.equal(await title.getAttribute('dir'),'rtl');
        assert.equal(await native.count(),1);
        assert.deepEqual(await native.evaluate(el=>[el.textContent,el.childNodes.length,el.firstChild?.nodeType,
          el.children.length,getComputedStyle(el).direction]),[arabic,1,3,0,'rtl']);
      }
      await page.getByRole('button',{name:'Select Arabic track'}).click();
      await page.getByRole('button',{name:'Grapheme',exact:true}).click();
      await page.getByRole('textbox',{name:'Title text'}).fill(arabic);
      await checkArabic();
      await page.getByRole('spinbutton',{name:'Composition frame rate',exact:true}).fill('30');
      await page.getByRole('spinbutton',{name:'Composition duration',exact:true}).fill('6000');
      await page.getByRole('button',{name:'Apply composition timing',exact:true}).click();
      assert.equal(await page.getByTestId('timeline').getAttribute('max'),'6000');
      await checkArabic();

      const [download]=await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button',{name:/export timeline json/i}).click(),
      ]);
      assert.equal(download.suggestedFilename(),'polytitle-timeline.json');
      const path=await download.path();
      const exported=JSON.parse(await readFile(path,'utf8'));
      assert.equal(exported.format,'typemotion-lab.timeline');
      assert.equal(exported.scene.fps,30);assert.equal(exported.scene.duration_ms,6000);
      assert.equal(exported.duration_in_frames,180);
      assert.equal(exported.scene.tracks[2].text,japanese);
      assert.deepEqual(exported.scene.tracks[2].group_breaks,[2,5,7,9]);
      assert.deepEqual(exported.tracks[2].render_units.map((u:{text:string})=>u.text),groups);
      assert.equal(exported.scene.tracks[3].text,arabic);
      assert.equal(exported.scene.tracks[3].direction,'rtl');
      const arabicData=exported.tracks[3];
      assert.equal(arabicData.display_policy,'native-run');
      assert.ok(arabicData.segments.length>1);
      assert.deepEqual(arabicData.render_units.map((u:{text:string})=>u.text),[arabic]);

      const reset=page.getByRole('button',{name:'Reset demo',exact:true});
      page.once('dialog',async dialog=>{assert.match(dialog.message(),/Export your timeline first/);await dialog.dismiss();});
      await reset.click();await checkArabic();
      page.once('dialog',dialog=>dialog.accept());
      await reset.click();
      await page.getByLabel('Import JSON',{exact:true}).setInputFiles(path);
      await page.getByText('Local scene loaded.',{exact:true}).waitFor();
      assert.equal(await page.getByRole('spinbutton',{name:'Composition frame rate',exact:true}).inputValue(),'30');
      assert.equal(await page.getByRole('spinbutton',{name:'Composition duration',exact:true}).inputValue(),'6000');
      assert.deepEqual(await parts.allTextContents(),groups);
      await checkArabic();
      // A round-tripped edited scene must confirm before a bundled sample replaces it.
      page.once('dialog',dialog=>dialog.dismiss());
      await page.getByRole('button',{name:'Load CJK sample',exact:true}).click();
      await checkArabic();
      page.once('dialog',dialog=>dialog.accept());
      await page.getByRole('button',{name:'Load CJK sample',exact:true}).click();
      assert.deepEqual(await page.locator('[data-track="harbour-zh"] [data-unit="animated"]').allTextContents(),
        ['夜色退去','港口甦醒']);
      assert.equal(await page.locator('[data-track="harbour-ar"] [data-native-run]').count(),1);
      await page.getByRole('button',{name:'Select Arabic track',exact:true}).click();
      await page.getByRole('button',{name:'Duplicate selected track',exact:true}).click();
      assert.equal(await page.getByRole('button',{name:'Select Arabic track 04',exact:true}).getAttribute('aria-pressed'),'true');
      const copied=page.locator('[data-track="harbour-ar-copy"]');
      assert.equal(await copied.locator('[data-native-run]').count(),1);
      assert.equal(await copied.getByTestId('track-title').getAttribute('dir'),'rtl');
      assert.equal(await copied.getByTestId('track-title').textContent(),await page.locator('[data-track="harbour-ar"] [data-testid="track-title"]').textContent());
      page.once('dialog',d=>d.accept());
      await page.getByRole('button',{name:'Remove selected track',exact:true}).click();
      assert.equal(await copied.count(),0);
      assert.equal(await page.locator('[data-track="harbour-ar"] [data-native-run]').count(),1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
      assert.deepEqual(remote,[]);
      assert.deepEqual(errors,[]);
    } finally{await context.close();}
  } finally{await browser.close();}
});
