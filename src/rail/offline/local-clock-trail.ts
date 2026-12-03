type Cursor={revision:number;tag:string};
const same=(a:Cursor,b:Cursor)=>a.revision===b.revision&&a.tag===b.tag;

/** In-memory evidence of this host's own contiguous clock-only *commands*.
 * Financial events within a catch-up can still change terms, so callers must
 * also rerun the exact preview. A tab restart, gap, uncertain commit or an
 * external writer cannot produce a chain through this record. */
export function createLocalClockTrail(){
 const previous=new Map<string,Cursor>();
 const id=(c:Cursor)=>c.revision+':'+c.tag;
 function record(before:Cursor,after:Cursor){
  if(after.revision!==before.revision+1)return;
  previous.set(id(after),{revision:before.revision,tag:before.tag});
  if(previous.size>128)previous.delete(previous.keys().next().value!);
 }
 function covers(from:Cursor,to:Cursor){
  for(let at=to;at.revision>from.revision;){
   const prior=previous.get(id(at));
   if(!prior)return false;
   at=prior;
   if(same(at,from))return true;
  }
  return same(from,to);
 }
 return {record,covers};
}
