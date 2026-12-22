/**********************************************************************
 * Keep only manual cuts whose two neighboring graphemes map consistently.
 * This is not a language model, a word-boundary predictor, or a full diff.
 **********************************************************************/
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});

export type RemappedCuts = { breaks:number[]; kept:number; dropped:number };

export function rebaseManualCuts(before:string, after:string, breaks:readonly number[]):RemappedCuts {
  const old=Array.from(graphemes.segment(before));
  const next=Array.from(graphemes.segment(after));
  const valid=new Map(old.slice(1).map((piece,index)=>[piece.index,index+1]));
  let previous=0;
  for (const position of breaks) {
    if (!valid.has(position) || position<=previous) throw new RangeError('Existing cuts must be increasing interior grapheme boundaries.');
    previous=position;
  }
  if (before===after) return {breaks:[...breaks],kept:breaks.length,dropped:0};
  const common=Math.min(old.length,next.length);
  let prefix=0,suffix=0;
  while(prefix<common && old[prefix].segment===next[prefix].segment) prefix++;
  while(suffix<common && old[old.length-1-suffix].segment===next[next.length-1-suffix].segment) suffix++;
  // If repeated graphemes let prefix/suffix overlap, the edit can be aligned at
  // several positions. Keep only mandatory anchors outside that uncertainty.
  const stablePrefix=prefix+suffix<=common?prefix:common-suffix;
  const stableSuffix=prefix+suffix<=common?suffix:common-prefix;
  const remapped:number[]=[];
  for (const cut of breaks) {
    const index=valid.get(cut)!;
    if (index<stablePrefix) remapped.push(next[index].index);
    else if(index>old.length-stableSuffix) remapped.push(next[next.length-(old.length-index)].index);
  }
  return {breaks:remapped,kept:remapped.length,dropped:breaks.length-remapped.length};
}

