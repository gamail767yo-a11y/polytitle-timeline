import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { durationInFrames, encodeTimeline, frameAtTime, sampleCompositionFrame, sampleSceneFrame } from './export.js';
import { LIMITS, parseEditorFile, parseScene, SceneError } from './scene.js';
import { segmentTrack } from './segment.js';
import { shapeAsUnit } from './timing.js';
import { rebaseManualCuts } from './group-edits.js';
import type { AnimationSpec, Scene, SegmentMode, Track } from './types.js';

declare const __DEFAULT_SCENE__: unknown;
declare const __HANDOFF_SCENE__: unknown;
const defaultScene = parseScene(__DEFAULT_SCENE__);
const handoffScene = parseScene(__HANDOFF_SCENE__);
const labels = { en: 'English', ru: 'Russian', ja: 'Japanese', ar: 'Arabic', 'zh-Hant': 'Traditional Chinese' } as const;
const modeLabels = { word: 'Word', grapheme: 'Grapheme', group: 'Manual group' } as const;
const shapeFont = { en: 'letter', ru: 'phrase', ja: 'scene', ar: 'script', 'zh-Hant': 'scene' } as const;
const toSeconds = (ms: number) => (ms / 1000).toFixed(2) + ' s';
const activeStart = (scene: Scene) => Math.min(scene.duration_ms, Math.max(...scene.tracks.map((t) => t.animation.end_ms)));
const cutSegmenter = new Intl.Segmenter(undefined, {granularity:'grapheme'});

// Identify the actual adjacent cluster, including otherwise silent whitespace.
function boundaryGraphemeLabel(grapheme:string):string {
  if(grapheme===' ') return 'space';
  if(grapheme==='\t') return 'tab';
  if(grapheme==='\n'||grapheme==='\r'||grapheme==='\r\n') return 'line break';
  if(grapheme==='\u00a0') return 'non-breaking space';
  if(/^\s+$/u.test(grapheme)) return 'whitespace '+Array.from(grapheme,ch=>'U+'+ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4,'0')).join(' ');
  return '“'+grapheme+'”';
}

function icon(play: boolean) {
  return play
    ? <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><path d="M6 4l10 6-10 6z"/></svg>
    : <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><path d="M5 4h4v12H5zm6 0h4v12h-4z"/></svg>;
}

function Arrow() {
  return <svg className="arrow" aria-hidden="true" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 14l8-8M7 6h7v7"/></svg>;
}

function App() {
  const [scene, setScene] = useState(defaultScene);
  const [active, setActive] = useState(defaultScene.tracks[0].id);
  const [draftText, setDraftText] = useState(defaultScene.tracks[0].text);
  const [ms, setMs] = useState(activeStart(defaultScene));
  const [playing, setPlaying] = useState(false);
  const [notice, setNotice] = useState('');
  const [compositionDraft, setCompositionDraft] = useState({fps:String(defaultScene.fps),duration:String(defaultScene.duration_ms)});
  const [compositionNotice, setCompositionNotice] = useState('');
  const track = scene.tracks.find((t) => t.id === active) ?? scene.tracks[0];
  const sampled = sampleSceneFrame(scene,ms);
  const current = sampled.tracks.find((t) => t.id === track.id)!;
  // File reads are asynchronous: guard the committed workspace at completion,
  // not the possibly stale render that started the read.
  const workspace = useRef({scene,track,draftText,compositionDraft});
  const importGeneration = useRef(0);
  useLayoutEffect(()=>{workspace.current={scene,track,draftText,compositionDraft};},[scene,track,draftText,compositionDraft]);
  const draftWarning='The current text draft is not applied and is not included in exported JSON. Cancel to fix or copy it first.';

  const compositionWarning='The unapplied composition settings are not included in exported JSON. Cancel to apply or copy them first.';
  const compositionPending = (value:Scene,draft:{fps:string,duration:string}) =>
    draft.fps!==String(value.fps)||draft.duration!==String(value.duration_ms);

  function confirmReplacement(action:string,next:Scene) {
    const snapshot=workspace.current;
    const currentKey=JSON.stringify(snapshot.scene);
    const unappliedDraft=snapshot.draftText!==snapshot.track.text;
    const pristineSample=[defaultScene,handoffScene].some(sample=>JSON.stringify(sample)===currentKey);
    const unappliedComposition=compositionPending(snapshot.scene,snapshot.compositionDraft);
    if (!unappliedDraft && !unappliedComposition && (pristineSample || currentKey===JSON.stringify(next))) return true;
    const warnings=[unappliedDraft?draftWarning:'',unappliedComposition?compositionWarning:''].filter(Boolean);
    return window.confirm(action+' '+(warnings.length?warnings.join(' '):'Export your timeline first to keep edits.'));
  }

  function replaceScene(next:Scene,note:string) {
    importGeneration.current++;
    setScene(next);setActive(next.tracks[0].id);setDraftText(next.tracks[0].text);
    setCompositionDraft({fps:String(next.fps),duration:String(next.duration_ms)});setCompositionNotice('');
    stopAt(activeStart(next));setNotice(note);
  }

  function applyCompositionTiming() {
    const fps=Number(compositionDraft.fps),duration_ms=Number(compositionDraft.duration);
    if(!Number.isInteger(fps)||fps<1||fps>LIMITS.fps||!Number.isInteger(duration_ms)||duration_ms<1||duration_ms>LIMITS.durationMs) {
      setCompositionNotice('Enter whole-number FPS (1–60) and duration (1–20000 ms). Nothing applied.');
      return;
    }
    const latestFinish=Math.max(...scene.tracks.map(row=>row.animation.end_ms));
    if(duration_ms<latestFinish) {
      setCompositionNotice('Duration must be at least '+latestFinish+' ms to retain every track finish. Nothing applied.');
      return;
    }
    try {
      const next=parseScene({...scene,fps,duration_ms});
      if(next.fps!==scene.fps||next.duration_ms!==scene.duration_ms) {
        setScene(next);
        stopAt(Math.min(ms,next.duration_ms));
      }
      setCompositionDraft({fps:String(next.fps),duration:String(next.duration_ms)});
      setCompositionNotice('Composition timing applied. Track timing and text unchanged.');
    } catch(error) {
      setCompositionNotice((error instanceof SceneError?error.message:'Invalid composition settings.')+' Nothing applied.');
    }
  }

  function selectTrack(row:Track) {
    if(row.id===track.id) return;
    if(draftText!==track.text && !window.confirm('Switch tracks? '+draftWarning)) return;
    setActive(row.id);setDraftText(row.text);setNotice('');
  }

  function duplicateTrack() {
    if(scene.tracks.length>=LIMITS.tracks) return;
    if(draftText!==track.text) {
      setNotice('Fix or copy the unapplied text draft before duplicating this track.');
      return;
    }
    const ids=new Set(scene.tracks.map(row=>row.id));
    let id:string,n=1;
    do {
      const suffix=n===1?'-copy':'-copy-'+n;
      id=track.id.slice(0,32-suffix.length)+suffix;
      n++;
    } while(ids.has(id));
    const index=scene.tracks.findIndex(row=>row.id===track.id);
    // parseScene copies normalized data, including nested animation and cut arrays.
    const next=parseScene({...scene,tracks:[...scene.tracks.slice(0,index+1),{...track,id},...scene.tracks.slice(index+1)]});
    setScene(next);setActive(id);setDraftText(track.text);
    setNotice('Track duplicated. The original is unchanged.');
  }

  function removeTrack() {
    if(scene.tracks.length<=1) return;
    const warning='Remove the selected track, including its text and timing? Export your timeline first to keep a copy.';
    if(!window.confirm(warning+(draftText!==track.text?' '+draftWarning:''))) return;
    const index=scene.tracks.findIndex(row=>row.id===track.id);
    const next=parseScene({...scene,tracks:scene.tracks.filter(row=>row.id!==track.id)});
    const selected=next.tracks[Math.min(index,next.tracks.length-1)];
    setScene(next);setActive(selected.id);setDraftText(selected.text);
    setNotice('Track removed. The other tracks are unchanged.');
  }

  useEffect(() => {
    if (!playing) return;
    let raf = 0, started: number | null = null;
    const startingAt = ms >= scene.duration_ms ? 0 : ms;
    const frame = (stamp: number) => {
      started ??= stamp;
      const next = startingAt + stamp - started;
      if (next >= scene.duration_ms) { setMs(scene.duration_ms); setPlaying(false); return; }
      setMs(next);
      raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
    // Starting time is sampled on Play, not reset on each animation frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[playing,scene.duration_ms]);

  const stopAt = (time: number) => { setPlaying(false); setMs(time); };
  const commit = (next: Track, adaptSplit = false, note = '') => {
    try {
      let fitted = next;
      if (adaptSplit && !shapeAsUnit(next)) {
        const count = segmentTrack(next).filter((piece)=>piece.animate).length;
        if (count > 1) {
          const span = next.animation.end_ms-next.animation.start_ms;
          const ceiling = Math.floor((span-Math.min(span,200))/(count-1));
          if (next.animation.stagger_ms>ceiling) {
            fitted = {...next,animation:{...next.animation,stagger_ms:ceiling}};
          }
        }
      }
      setScene(parseScene({...scene,tracks:scene.tracks.map((t)=>t.id===next.id?fitted:t)}));
      setNotice([note,fitted===next?'':'Stagger shortened to fit the new units.'].filter(Boolean).join(' '));
    } catch (e) { setNotice(e instanceof SceneError ? e.message : 'Invalid track edit.'); }
  };
  const setMode = (mode: SegmentMode) => {
    const { group_breaks: _unused, ...rest } = track;
    commit(mode === 'group' ? { ...rest, mode, group_breaks: track.group_breaks ?? [] } : { ...rest, mode },true);
  };
  const setText = (text: string) => {
    setDraftText(text);
    if (track.mode !== 'group') {commit({...track,text},true);return;}
    const carried=rebaseManualCuts(track.text,text,track.group_breaks??[]);
    const note=carried.dropped ? 'Removed '+carried.dropped+' cut(s) next to changed or ambiguous text.' : '';
    commit({...track,text,group_breaks:carried.breaks},true,note);
  };
  const editTiming = (field: keyof AnimationSpec, value: number) => {
    commit({...track,animation:{...track.animation,[field]:value}});
  };
  const cut = (at: number) => {
    const previous = track.group_breaks ?? [];
    const group_breaks = previous.includes(at) ? previous.filter((b)=>b!==at)
      : [...previous,at].sort((a,b)=>a-b);
    commit({...track,group_breaks},true);
  };

  function download() {
    const blob = new Blob([encodeTimeline(scene)], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'polytitle-timeline.json';
    anchor.click();
    window.setTimeout(()=>URL.revokeObjectURL(url), 1_000);
    const pendingText=draftText!==track.text;
    const pendingComposition=compositionPending(scene,compositionDraft);
    const pending=[pendingText?'The current text draft is not included.':'',pendingComposition?'Unapplied composition settings are not included.':''].filter(Boolean);
    setNotice(pending.length?'Timeline JSON exported from the last valid scene. '+pending.join(' '):'Timeline JSON exported.');
  }
  async function load(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.item(0);
    input.value = '';
    if (!file) return;
    const generation=++importGeneration.current;
    try {
      if (file.size > 128 * 1024) throw new SceneError('Choose a JSON file under 128 KiB.');
      const next = parseEditorFile(JSON.parse(await file.text()));
      if (generation!==importGeneration.current) return;
      if (!confirmReplacement('Import this JSON and replace the current scene?',next)) return;
      replaceScene(next,'Local scene loaded.');
    } catch (e) {
      if (generation===importGeneration.current) setNotice(e instanceof SceneError ? e.message : 'Could not read this scene JSON.');
    }
  }
  function reset() {
    if (!confirmReplacement('Reset to PolyLight and replace the current scene?',defaultScene)) return;
    replaceScene(defaultScene,'Demo restored.');
  }
  function loadCjkSample() {
    if (!confirmReplacement('Load the CJK sample and replace the current scene?',handoffScene)) return;
    replaceScene(handoffScene,'CJK sample loaded. Reset demo returns to PolyLight.');
  }
  const letters = Array.from(cutSegmenter.segment(track.text));
  const frameCount = durationInFrames(scene);
  const activeFrame = frameAtTime(scene,ms);
  const stepFrame = (delta: -1 | 1) => {
    const next = Math.max(0,Math.min(frameCount-1,activeFrame+delta));
    stopAt(sampleCompositionFrame(scene,next).time_ms);
  };
  const activeTiming: Array<[keyof AnimationSpec,string,number,number]> = [
    ['start_ms','Start',0,track.animation.end_ms-1],
    ['end_ms','Finish',track.animation.start_ms+1,scene.duration_ms],
    ['stagger_ms','Unit stagger',0,Math.min(scene.duration_ms,500)],
    ['offset_px','Rise distance',0,80],
  ];
  return (
    <main className="app">
      <nav className="nav" aria-label="Project">
        <div className="wordmark"><span className="mark" aria-hidden="true">✳</span><span>Polytitle <strong>Timeline</strong></span></div>
        <span className="meta">OFFLINE TYPE STUDY <span> / </span> 01</span>
      </nav>

      <header className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span className="signal"></span> KINETIC TYPE / MULTISCRIPT</p>
          <h1>Letters<br/>in <em>motion.</em></h1>
          <p>One clock, multiple writing systems. Tune the rhythm without tearing the letters apart.</p>
        </div>
        <div className="hero-side" aria-hidden="true">
          <div className="orbit"><span>あ</span><span>Ж</span><span>ع</span><span>A</span><i></i></div>
          <div className="hero-index">01 ── POLYLIGHT / TYPE SYSTEM</div>
        </div>
      </header>

      <div className="workspace">
        <section className="board panel" aria-labelledby="board">
          <div className="section-heading"><div><p className="eyebrow">01 / PREVIEW</p><h2 id="board">The stage</h2></div><span className="badge">{scene.tracks.length} tracks · {scene.fps} fps</span></div>
          <div className="tracks" data-testid="stage">
            {scene.tracks.map((row,i) => {
              const state = sampled.tracks[i];
              const whole = state.display_policy==='native-run';
              const number=String(i+1).padStart(2,'0');
              const repeatedLocale=scene.tracks.filter(candidate=>candidate.locale===row.locale).length>1;
              return (
                <article className={'track ' + shapeFont[row.locale] + (active === row.id ? ' selected':'')}
                  key={row.id} data-track={row.id}>
                  <button className="select-track" type="button" aria-pressed={active===row.id}
                    aria-label={'Select ' + labels[row.locale] + ' track'+(repeatedLocale?' '+number:'')} onClick={()=>selectTrack(row)}>
                    <span>{number}</span>{labels[row.locale]}<Arrow/>
                  </button>
                  <div className="motion-title" lang={row.locale} dir={row.direction} aria-label={row.text} role="img" data-testid="track-title">
                    {state.render_units.map((piece) => (
                      <span className={whole?'native-run':piece.animate?'animated-unit':'static-unit'} key={piece.start}
                        {...(whole?{'data-native-run':''}:{'data-unit':piece.animate?'animated':'static'})}
                        style={piece.animate?{opacity:piece.opacity,transform:'translateY('+piece.translate_y_px+'px)'}:undefined}>
                        {piece.text}
                      </span>
                    ))}
                  </div>
                  <div className="track-note">{whole ? 'Native RTL run' : modeLabels[row.mode]}</div>
                </article>
              );
            })}
          </div>
          <div className="player">
            <div className="player-row">
              <button type="button" className="round" aria-label={playing?'Pause':'Play'} onClick={()=>setPlaying(!playing)}>{icon(!playing)}</button>
              <div className="readout"><strong><output data-testid="time" htmlFor="timeline">{toSeconds(ms)}</output></strong><span> / {toSeconds(scene.duration_ms)}</span></div>
              <button className="plain" type="button" onClick={()=>stopAt(0)}>Start</button>
              <button className="plain" type="button" disabled={activeFrame===0} onClick={()=>stepFrame(-1)}>Previous frame</button>
              <button className="plain" type="button" disabled={activeFrame===frameCount-1} onClick={()=>stepFrame(1)}>Next frame</button>
              <button className="plain" type="button" onClick={()=>stopAt(scene.duration_ms)}>End</button>
            </div>
            <label className="sr-only" htmlFor="timeline">Shared time</label>
            <input id="timeline" data-testid="timeline" className="scrubber" type="range" min={0} max={scene.duration_ms} step={1}
              value={Math.round(ms)} onChange={(event)=>stopAt(Number(event.currentTarget.value))}/>
            <div className="timeline-ends"><span>00:00</span><span data-testid="frame-number">FRAME {activeFrame+1}</span><span>{toSeconds(scene.duration_ms)}</span></div>
          </div>
          <form className="timing" aria-labelledby="composition-timing" noValidate onSubmit={(event)=>{event.preventDefault();applyCompositionTiming();}}>
            <h3 className="field-label" id="composition-timing">Composition timing</h3>
            <p id="composition-help" className="unit-detail">FPS changes frame sampling, not elapsed track timing. Apply both settings together; shortening cannot cut off a track.</p>
            <label className="timing-row"><span>Frame rate</span><span className="timing-value"><input aria-label="Composition frame rate" aria-describedby="composition-help" type="number" min={1} max={LIMITS.fps} step={1} value={compositionDraft.fps}
              onChange={(event)=>{setCompositionDraft({...compositionDraft,fps:event.currentTarget.value});setCompositionNotice('');}}/>fps</span></label>
            <label className="timing-row"><span>Duration</span><span className="timing-value"><input aria-label="Composition duration" aria-describedby="composition-help" type="number" min={1} max={LIMITS.durationMs} step={1} value={compositionDraft.duration}
              onChange={(event)=>{setCompositionDraft({...compositionDraft,duration:event.currentTarget.value});setCompositionNotice('');}}/>ms</span></label>
            <button type="submit" className="secondary">Apply composition timing</button>
            <output className="unit-detail" aria-live="polite">{compositionNotice}</output>
          </form>
        </section>

        <aside className="control panel" aria-labelledby="controls">
          <div className="section-heading"><div><p className="eyebrow">02 / INSPECTOR</p><h2 id="controls">{labels[track.locale]}</h2></div><span className="badge">{track.direction.toUpperCase()}</span></div>
          <label className="field-label" htmlFor="caption">Title text</label>
          <textarea id="caption" dir={track.direction} lang={track.locale} maxLength={LIMITS.textUnits} rows={2}
            value={draftText} onChange={(event)=>setText(event.currentTarget.value)}/>
          <div className="field-label" id="mode">Segmentation</div>
          <div className="modes" role="group" aria-labelledby="mode">
            {(Object.keys(modeLabels) as SegmentMode[]).map((mode)=>(
              <button type="button" key={mode} aria-pressed={track.mode===mode} onClick={()=>setMode(mode)}>{modeLabels[mode]}</button>
            ))}
          </div>
          {track.mode==='group'&&<div className="groups" role="group" aria-label="Manual grapheme boundaries">
            {letters.map((letter,i)=>(
              <span className="cut-item" key={letter.index}>
                <span aria-hidden="true">{letter.segment}</span>
                {i+1<letters.length&&<button type="button" className="cut" aria-label={'Cut after grapheme '+(i+1)+': '+boundaryGraphemeLabel(letter.segment)+'; before grapheme '+(i+2)+': '+boundaryGraphemeLabel(letters[i+1].segment)}
                  aria-pressed={track.group_breaks?.includes(letters[i+1].index)??false}
                  onClick={()=>cut(letters[i+1].index)}>│</button>}
              </span>
            ))}
          </div>}
          <p className="unit-detail" data-testid="unit-count">
            {current.segments.filter((piece)=>piece.animate).length} planned units
            {current.shaped_as_unit ? ' · 1 visible run to preserve native shaping; export keeps logical units as metadata' : ' · exact text retained'}
          </p>
          <div className="timing">
          {activeTiming.map(([key,label,min,max])=>(
            <label className="timing-row" key={key}><span>{label}</span>
              <span className="timing-value"><input aria-label={label} type="number" min={min} max={max} step={1}
                disabled={key==='stagger_ms'&&current.shaped_as_unit} value={track.animation[key]}
                onChange={(event)=>{if(event.currentTarget.value!=='')editTiming(key,Number(event.currentTarget.value));}}/>
              {key==='offset_px'?'px':'ms'}</span>
            </label>
          ))}
          </div>
          <div className="actions" role="group" aria-label="Track variants" aria-describedby="variant-help">
            <button type="button" className="secondary" disabled={scene.tracks.length>=LIMITS.tracks} onClick={duplicateTrack}>Duplicate selected track</button>
            <button type="button" className="secondary" disabled={scene.tracks.length<=1} onClick={removeTrack}>Remove selected track</button>
          </div>
          <p id="variant-help" className="unit-detail">Compare variants on one clock. Keep 1–8 tracks.</p>
          <div className="actions">
            <button type="button" className="primary" onClick={download}>Export timeline JSON <Arrow/></button>
            <label className="secondary import">Import JSON<input type="file" aria-label="Import JSON" accept=".json,application/json" onChange={(event)=>{void load(event);}}/></label>
            <button type="button" className="secondary" onClick={loadCjkSample}>Load CJK sample</button>
            <button type="button" className="secondary" onClick={reset}>Reset demo</button>
          </div>
          <output className="notice" aria-live="polite">{notice}</output>
        </aside>
      </div>
      <footer><span><b>Polytitle Timeline</b> · The browser shapes visible RTL text. Font availability may vary.</span><span>LOCAL / NO UPLOADS</span></footer>
    </main>
  );
}

createRoot(document.getElementById('app')!).render(<StrictMode><App/></StrictMode>);

