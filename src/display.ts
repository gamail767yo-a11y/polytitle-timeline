import {hasVisibleText} from './segment.js';
import type {Segment, Track, TrackFrame} from './types.js';

export type DisplayPolicy = 'native-run' | 'segmented';
export type DisplayUnit = Segment & {opacity:number; translate_y_px:number};

export function displayPlan(track:Track, frame:TrackFrame):{display_policy:DisplayPolicy; render_units:Segment[]} {
  if (!frame.shaped_as_unit) return {display_policy:'segmented',render_units:frame.segments.map((s)=>({...s}))};
  return {display_policy:'native-run',render_units:track.text.length===0?[]:[{
    text:track.text,start:0,end:track.text.length,animate:hasVisibleText(track.text),
  }]};
}

/** Display units, unlike logical segments, may be put directly into React text nodes. */
export function displayAt(track:Track,frame:TrackFrame):{display_policy:DisplayPolicy;render_units:DisplayUnit[]} {
  const plan=displayPlan(track,frame);
  return {display_policy:plan.display_policy,render_units:plan.render_units.map((unit,i)=>({
    ...unit, opacity:frame.opacity[i]??1, translate_y_px:frame.translate_y_px[i]??0,
  }))};
}

