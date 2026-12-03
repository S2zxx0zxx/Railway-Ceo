import {integer,checkedAdd} from '../../domain/units';
import {distinct,enumeration,id,list,nullable,object,record,text} from '../../domain/validation';

const bound=(v:unknown,p?:string)=>integer(v,p,1,120);
const requestFields={seriesId:id,trainId:id,outboundTemplateId:id,inboundTemplateId:id,
 firstDepartureSimS:integer,intervalS:integer,count:bound};
export const seriesRequest=object(requestFields);
export const seriesTick=object({seriesId:id,index:integer});
const attemptFields={departureSimS:integer,tripId:nullable(id),reason:nullable(text(240))};
const exactAttempt=object(attemptFields),rescheduledAttempt=object({...attemptFields,rescheduledDepartureSimS:integer});
const attempt=(v:unknown,p='series attempt'):ReturnType<typeof exactAttempt>&{rescheduledDepartureSimS?:number}=>
 Object.hasOwn(record(v,p),'rescheduledDepartureSimS')?rescheduledAttempt(v,p):exactAttempt(v,p);
export const seriesBook=distinct(list(object({...requestFields,leadS:integer,registeredAtSimS:integer,
 status:enumeration(['running','completed','cancelled']),attempts:list(attempt,0,120)}),0,64),x=>x.seriesId);
export type CommercialSeries=ReturnType<typeof seriesBook>[number];
export function seriesDeparture(s:Pick<CommercialSeries,'firstDepartureSimS'|'intervalS'>,index:number){
 return checkedAdd(s.firstDepartureSimS,integer(s.intervalS*index,'repeat offset seconds'));
}

export function orderSeriesContenders(rows:readonly CommercialSeries[],at:number){
 const ordered=[...rows].sort((a,b)=>a.seriesId<b.seriesId?-1:a.seriesId>b.seriesId?1:0);
 if(ordered.length<2)return ordered;
 // Rotate equal waiting-credit contenders on the same canonical clock;
 // consecutive missed occurrences always outrank an equal-slot winner.
 const offset=Math.floor(at/60)%ordered.length;
 const turn=[...ordered.slice(offset),...ordered.slice(0,offset)];
 const missed=(row:CommercialSeries)=>{
  let score=0;for(let i=row.attempts.length-1;i>=0&&!row.attempts[i].tripId;i--)score++;
  return score;
 };
 return turn.map((row,i)=>({row,i,waiting:missed(row)})).sort((a,b)=>b.waiting-a.waiting||a.i-b.i).map(x=>x.row);
}
