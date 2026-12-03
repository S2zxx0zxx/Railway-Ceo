import {integer,kilograms} from '../../domain/units';
import {distinct,id,list,object,refine,version1} from '../../domain/validation';

const positive=(v:unknown,p?:string)=>integer(v,p,1);
const group=object({wagonModelId:id,count:(v,p)=>integer(v,p,1,128),tareKg:positive,vehiclePayloadKg:positive,
 usableVolumePerWagonL:positive,axlesPerWagon:(v,p)=>integer(v,p,2,12)});
export const wagonPolicy=refine(object({schemaVersion:version1,axleLimitKg:positive,consistTareKg:positive,groups:distinct(list(group,1,16),x=>x.wagonModelId)}),p=>
 p.groups.reduce((t,x)=>t+BigInt(x.tareKg)*BigInt(x.count),0n)<BigInt(p.consistTareKg),
 'wagon tare exceeds the declared consist tare');
const low=(...xs:bigint[])=>xs.reduce((a,b)=>a<b?a:b);
const ceiling=(a:bigint,b:bigint)=>(a+b-1n)/b;

/** Balanced integer loading within each game wagon. Axle loads round *up*,
 * mass/volume capacity down. Tare, legal cap and cargo never offset one another.
 * Whole-route homogeneous commodity density is the explicit current scope. */
export function planWagonLoad(input:unknown,densityGPerM3:unknown,bookedKg?:unknown){
 const p=wagonPolicy(input),density=BigInt(positive(densityGPerM3));
 const rows=p.groups.map(g=>{
  const axles=BigInt(g.axlesPerWagon),tare=BigInt(g.tareKg),limit=BigInt(p.axleLimitKg);
  if(ceiling(tare,axles)>limit)throw RangeError('empty wagon exceeds calibrated axle limit');
  const capacity=low(BigInt(g.vehiclePayloadKg),limit*axles-tare,
   BigInt(g.usableVolumePerWagonL)*density/1_000_000n);
  return {g,capacity,total:capacity*BigInt(g.count)};
 });
 const capacity=rows.reduce((n,r)=>n+r.total,0n);
 let remaining=bookedKg===undefined?0n:BigInt(kilograms(bookedKg));
 if(remaining>capacity)throw RangeError('booked freight exceeds wagon volume or axle limits');
 const projected=rows.map(({g,capacity:each,total})=>{
  const kg=low(remaining,total);remaining-=kg;
  const maxWagonPayload=low(kg,each);
  return {wagonModelId:g.wagonModelId,wagons:g.count,bookedKg:kilograms(Number(kg)),
   maxLoadedAxleKg:kilograms(Number(ceiling(BigInt(g.tareKg)+maxWagonPayload,BigInt(g.axlesPerWagon))))};
 });
 return {capacityKg:kilograms(Number(capacity)),groups:projected};
}
