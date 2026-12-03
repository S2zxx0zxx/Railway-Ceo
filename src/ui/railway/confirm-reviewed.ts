import type {createRailwayStore} from '../../rail/persistence';

type Store=ReturnType<typeof createRailwayStore>;
export type SavedCursor={revision:number;tag:string};
export type ClockReview=(from:SavedCursor,to:SavedCursor)=>boolean;
export type RunSerialized=<T>(work:()=>Promise<T>)=>Promise<T>;

/** A preview is not a pause and does not authorize changed economics. Recheck
 * against the current authenticated cursor after a clock commit. Cross-host
 * changes still fail CAS; an ambiguous outcome is never retried as a new ID. */
export async function confirmReviewed<T>(
 store:Pick<Store,'reconcileRequest'|'checkManagement'|'execute'>,
 command:unknown,
 reviewed:{cursor:SavedCursor;result:T},
 current:SavedCursor,
 same:(before:T,after:T)=>boolean=(before,after)=>JSON.stringify(before)===JSON.stringify(after),
 localClock?:ClockReview,
){
 const prior=await store.reconcileRequest(command);
 if(prior)return {kind:'committed' as const,receipt:prior};
 if(current.tag!==reviewed.cursor.tag||current.revision!==reviewed.cursor.revision){
  if(!localClock?.(reviewed.cursor,current))throw Error('R39: STALE_DURABLE_REVISION');
  const checked=await store.checkManagement(command,current);
  if(!checked.ok)throw Error(checked.reason);
  const next={cursor:current,result:checked.result as T};
  if(!same(reviewed.result,next.result))return {kind:'review' as const,...next};
 }
 return {kind:'committed' as const,receipt:await store.execute(command,current)};
}
