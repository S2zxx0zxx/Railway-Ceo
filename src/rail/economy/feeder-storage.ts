import {energyQuantity,integer} from '../../domain/units';
import {distinct,id,list,object,sha256,version1} from '../../domain/validation';
import {isTrustedFrozen,trustAndFreeze} from '../authenticated-state';

const positive=(v:unknown,p?:string)=>integer(v,p,1);
export const feederPolicy=object({schemaVersion:version1,regionId:id,capacityWh:positive,chargeWhPerMinute:positive,
 exportWhPerMinute:positive,exportPaisePerKWh:positive,chargeEfficiencyBps:(v,p)=>integer(v,p,1,10000)});
const pulse=object({tripId:id,settledAtSimS:integer,energyEvidenceSha256:sha256,brakingInputWh:energyQuantity});
const meterRow=object({tripId:id,settledAtSimS:integer,energyEvidenceSha256:sha256,brakingInputWh:energyQuantity,
 chargedWh:energyQuantity,exportedWh:energyQuantity,storedWh:energyQuantity,unacceptedWh:energyQuantity,conversionLossWh:energyQuantity,exportCreditMinor:energyQuantity});
const decoder=object({schemaVersion:version1,history:distinct(list(meterRow,0,8192),x=>x.tripId)});
type Policy=ReturnType<typeof feederPolicy>; type Book=ReturnType<typeof decoder>; type Pulse=ReturnType<typeof pulse>;
const fail=(m:string):never=>{throw Error('Feeder storage: '+m);};
const min=(...values:bigint[])=>values.reduce((a,b)=>a<b?a:b);
const qty=(n:bigint)=>energyQuantity(n.toString());
type Cursor={at:number;minute:number;stored:bigint;charged:bigint;exported:bigint;seen:Set<string>};
const projections=new WeakMap<object,{policy:Policy;cursor:Cursor}>();
const opening=():Cursor=>({at:0,minute:-1,stored:0n,charged:0n,exported:0n,seen:new Set()});
function apply(p:Policy,c:Cursor,e:Pulse){
 if(e.settledAtSimS<c.at||c.seen.has(e.tripId))fail('duplicate trip or reversed clock');
 const minute=Math.floor(e.settledAtSimS/60),sameBucket=minute===c.minute;
 const charged=sameBucket?c.charged:0n,exported=sameBucket?c.exported:0n;
 // The meter models an explicit minute-level game allocation, not
 // simultaneous physical feeder waveforms or surveyed receptivity.
 const out=min(c.stored,BigInt(p.exportWhPerMinute)-exported);
 const available=c.stored-out,headroom=BigInt(p.capacityWh)-available;
 const input=BigInt(e.brakingInputWh),efficiency=BigInt(p.chargeEfficiencyBps);
 const maxUseful=min(headroom,BigInt(p.chargeWhPerMinute)-charged);
 const toStore=min(input*efficiency/10000n,maxUseful);
 const admitted=toStore===0n?0n:(toStore*10000n+efficiency-1n)/efficiency;
 const recorded={...e,chargedWh:qty(toStore),exportedWh:qty(out),storedWh:qty(available+toStore),
  unacceptedWh:qty(input-admitted),conversionLossWh:qty(admitted-toStore),exportCreditMinor:qty(out*BigInt(p.exportPaisePerKWh)/1000n)};
 return {recorded,at:e.settledAtSimS,minute,stored:available+toStore,charged:charged+toStore,exported:exported+out};
}
export function decodeFeederStorage(value:unknown,p:Policy){
 if(isTrustedFrozen(value)){const hit=projections.get(value);if(hit?.policy===p)return value as Book;}
 const book=decoder(value);let c=opening();
 for(const row of book.history){
  const next=apply(p,c,pulse({tripId:row.tripId,settledAtSimS:row.settledAtSimS,energyEvidenceSha256:row.energyEvidenceSha256,brakingInputWh:row.brakingInputWh}));
  if(JSON.stringify(next.recorded)!==JSON.stringify(row))fail('meter reconciliation differs from chronology');
  c.seen.add(row.tripId);c={...next,seen:c.seen};
 }
 trustAndFreeze(book);projections.set(book,{policy:p,cursor:c});return book;
}
export function recordFeederSettlement(value:unknown,p:Policy,payload:unknown){
 const prior=decodeFeederStorage(value,p),c=projections.get(prior)!.cursor;
 const next=apply(p,c,pulse(payload)),seen=new Set(c.seen);seen.add(next.recorded.tripId);
 const book={schemaVersion:1 as const,history:[...prior.history,next.recorded]};
 trustAndFreeze(book);projections.set(book,{policy:p,cursor:{...next,seen}});return book;
}
export type FeederStorage=Book;
const indexed=new WeakMap<object,Map<string,Book['history'][number]>>();
export function findFeederSettlement(book:FeederStorage,tripId:string){
 let rows=indexed.get(book);
 if(!rows){rows=new Map(book.history.map(r=>[r.tripId,r]));indexed.set(book,rows);}
 return rows.get(tripId);
}
