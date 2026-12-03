import {integer,kilograms,seconds} from '../../domain/units';
import {booleanValue,id,list,object,enumeration,record,refine,version1} from '../../domain/validation';
import {isTrustedFrozen,trustAndFreeze} from '../authenticated-state';
const positive=(v:unknown,p?:string)=>integer(v,p,1);
const material=enumeration(['mineral','steel']);
export const industryPolicy=refine(object({schemaVersion:version1,periodS:positive,mineWarehouseKg:positive,mineOpeningKg:kilograms,
 mineKgPerPeriod:positive,plantInputCapKg:positive,plantOutputCapKg:positive,batchesPerPeriod:positive,
 mineralPerBatchKg:positive,steelPerBatchKg:positive}),p=>p.mineOpeningKg<=p.mineWarehouseKg&&
 p.steelPerBatchKg<=p.mineralPerBatchKg&&p.mineralPerBatchKg<=p.plantInputCapKg&&p.steelPerBatchKg<=p.plantOutputCapKg,
 'industrial inputs, outputs or warehouse capacity inconsistent');
const open=object({kind:enumeration(['reserve']),tripId:id,atSimS:seconds,material,kg:positive});
const close=object({kind:enumeration(['settle']),tripId:id,atSimS:seconds,deliveredKg:kilograms,returnUndelivered:booleanValue});
const entry=(v:unknown,p='industry event')=>record(v,p).kind==='reserve'?open(v,p):close(v,p);
const shape=object({schemaVersion:version1,entries:list(entry,0,16384)});
export type IndustryPolicy=ReturnType<typeof industryPolicy>;
export type IndustryBook=ReturnType<typeof shape>;
type Holding={material:ReturnType<typeof material>;kg:bigint;at:number;settled?:{at:number;deliveredKg:bigint;returnUndelivered:boolean}};
type State={at:number;period:number;mine:bigint;input:bigint;output:bigint;heldMineral:bigint;heldSteel:bigint;deliveredSteel:bigint;
 mined:bigint;produced:bigint;processed:bigint;loss:bigint;plantWaste:bigint;stock:Map<string,Holding>};
const initial=(p:IndustryPolicy):State=>({at:0,period:0,mine:BigInt(p.mineOpeningKg),input:0n,output:0n,heldMineral:0n,heldSteel:0n,
 deliveredSteel:0n,mined:0n,produced:0n,processed:0n,loss:0n,plantWaste:0n,stock:new Map()});
const min=(...rows:bigint[])=>rows.reduce((a,b)=>a<b?a:b);
const fail=(s:string):never=>{throw Error('Industry chain: '+s);};
const cache=new WeakMap<object,{policy:IndustryPolicy;state:State}>();
function evolve(p:IndustryPolicy,state:State,at:number):State{
 if(at<state.at)fail('clock reversed');
 const period=Math.floor(at/p.periodS),elapsed=BigInt(period-state.period);
 const mine=min(BigInt(p.mineWarehouseKg)-state.mine-state.heldMineral,elapsed*BigInt(p.mineKgPerPeriod));
 const input=BigInt(p.mineralPerBatchKg),output=BigInt(p.steelPerBatchKg);
 const batches=min(elapsed*BigInt(p.batchesPerPeriod),state.input/input,(BigInt(p.plantOutputCapKg)-state.output-state.heldSteel)/output);
 return {...state,at,period,mine:state.mine+mine,input:state.input-batches*input,output:state.output+batches*output,
  mined:state.mined+mine,produced:state.produced+batches*output,processed:state.processed+batches*input,plantWaste:state.plantWaste+batches*(input-output)};
}
function space(p:IndustryPolicy,s:State,material:'mineral'|'steel'){
 return material==='mineral'?min(s.mine,BigInt(p.plantInputCapKg)-s.input-s.heldMineral):s.output;
}
function apply(p:IndustryPolicy,state:State,e:ReturnType<typeof entry>,mutable:boolean){
 const s=evolve(p,state,e.atSimS),existing=s.stock.get(e.tripId);
 const stock=mutable?s.stock:new Map(s.stock);
 if(e.kind==='reserve'){
  if(existing)fail('duplicate industry shipment');
  const kg=BigInt(e.kg);
  if(kg>space(p,s,e.material))fail('industry cargo stock or receiver space insufficient');
  stock.set(e.tripId,{material:e.material,kg,at:e.atSimS});
  if(e.material==='mineral')return {...s,stock,mine:s.mine-kg,heldMineral:s.heldMineral+kg};
  return {...s,stock,output:s.output-kg,heldSteel:s.heldSteel+kg};
 }
 if(!existing||existing.settled)return fail('missing or already reconciled shipment');
 const deliveredKg=BigInt(e.deliveredKg);
 if(deliveredKg>existing.kg||e.returnUndelivered&&deliveredKg!==0n)fail('invalid settled industry tonnage');
 const missing=existing.kg-deliveredKg,returned=e.returnUndelivered?missing:0n;
 stock.set(e.tripId,{...existing,settled:{at:e.atSimS,deliveredKg,returnUndelivered:e.returnUndelivered}});
 if(existing.material==='mineral')return {...s,stock,mine:s.mine+returned,input:s.input+deliveredKg,heldMineral:s.heldMineral-existing.kg,loss:s.loss+missing-returned};
 return {...s,stock,output:s.output+returned,deliveredSteel:s.deliveredSteel+deliveredKg,heldSteel:s.heldSteel-existing.kg,loss:s.loss+missing-returned};
}
export function decodeIndustryBook(value:unknown,p:IndustryPolicy):IndustryBook{
 if(isTrustedFrozen(value)&&cache.get(value)?.policy===p)return value as IndustryBook;
 const b=shape(value);let s=initial(p);
 for(const e of b.entries)s=apply(p,s,e,true);
 trustAndFreeze(b);cache.set(b,{policy:p,state:s});return b;
}
export function applyIndustryEvent(b:IndustryBook,p:IndustryPolicy,v:unknown){
 const book=decodeIndustryBook(b,p),e=entry(v);
 if(book.entries.length>=16384)fail('industry journal limit');
 const s=apply(p,cache.get(book)!.state,e,false),next={schemaVersion:1 as const,entries:[...book.entries,e]};
 trustAndFreeze(next);cache.set(next,{policy:p,state:s});return next;
}
export function industryAvailable(b:IndustryBook,p:IndustryPolicy,at:number,m:'mineral'|'steel'){
 return kilograms(Number(space(p,evolve(p,cache.get(decodeIndustryBook(b,p))!.state,at),m)));
}
export function findIndustryShipment(b:IndustryBook,p:IndustryPolicy,tripId:string){
 return cache.get(decodeIndustryBook(b,p))!.state.stock.get(tripId);
}
export function inspectIndustry(b:IndustryBook,p:IndustryPolicy,at:number){
 const s=evolve(p,cache.get(decodeIndustryBook(b,p))!.state,at);
 return {period:s.period,mineAvailableKg:s.mine.toString(),plantInputKg:s.input.toString(),steelAvailableKg:s.output.toString(),
 mineralReservedKg:s.heldMineral.toString(),steelReservedKg:s.heldSteel.toString(),steelDeliveredKg:s.deliveredSteel.toString(),
 minedKg:s.mined.toString(),processedMineralKg:s.processed.toString(),producedSteelKg:s.produced.toString(),plantWasteKg:s.plantWaste.toString(),inTransitLossKg:s.loss.toString()};
}
