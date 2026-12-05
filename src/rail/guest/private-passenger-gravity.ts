import {INDIAN_CORRIDOR_STATIONS} from './private-indian-network';
import type {PrivateRuntimeDifficulty} from './private-runtime-policy';

export const PRIVATE_PASSENGER_DEMAND_REVISION='passenger-gravity-v1' as const;
export const PRIVATE_PASSENGER_PERIOD_S=7*86400;
const metros=new Set(['s-pune','s-ngp','s-pnbe','s-lko','s-cnb','s-bpl','s-tata']);
const hubs=new Map(INDIAN_CORRIDOR_STATIONS.map(s=>[s.id,s]));
const marketWeight=(s:NonNullable<ReturnType<typeof hubs.get>>)=>s.hub?1000:metros.has(s.id)?800:500;
const rad=Math.PI/180;
/** Fictional catchment indices, not station populations or ridership.
 * W_o*W_d is the directional market's symmetric baseline (inventory remains
 * directional). (200 km + d)^-2 provides distance friction without singularity.
 * Round crow-flight distance once, to whole km, to keep the rest integer. */
export function privateWeeklyPassengerDemand(origin:string,destination:string,difficulty:PrivateRuntimeDifficulty,additional?:ReadonlyMap<string,readonly [number,number]>){
 const resolve=(id:string)=>{const row=hubs.get(id);if(row)return {...row,weight:marketWeight(row)};const coordinates=additional?.get(id);return coordinates?{id,coordinates,weight:250}:undefined;};
 const a=resolve(origin),b=resolve(destination);
 if(!a||!b||a.id===b.id||!['easy','realism'].includes(difficulty))throw RangeError('Invalid private passenger demand endpoints or difficulty');
 const [lonA,latA]=a.coordinates,[lonB,latB]=b.coordinates;
 const h=Math.sin((latB-latA)*rad/2)**2+Math.cos(latA*rad)*Math.cos(latB*rad)*Math.sin((lonB-lonA)*rad/2)**2;
 const d=BigInt(Math.round(2*6371*Math.asin(Math.sqrt(Math.min(1,h)))));
 const easy=difficulty==='easy',anchor=easy?14000n:8400n;
 const scaled=anchor*BigInt(a.weight*b.weight)*400n**2n/(800000n*(200n+d)**2n);
 const lower=easy?1500n:1000n,upper=easy?35000n:21000n;
 return Number(scaled<lower?lower:scaled>upper?upper:scaled);
}
