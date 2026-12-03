import {describe,it,expect} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {orderSeriesContenders,type CommercialSeries} from '../src/rail/dispatch/commercial-series';

const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const seed=20261203;
describe('deterministic same-second commercial fairness',()=>{
 it('prioritizes missed slots, otherwise rotates ties on the saved clock',()=>{
  const base:Omit<CommercialSeries,'seriesId'>={trainId:'t',outboundTemplateId:'route-1',inboundTemplateId:'route-2',firstDepartureSimS:700,intervalS:9000,count:2,
    leadS:60,registeredAtSimS:0,status:'running',attempts:[]};
  const a={...base,seriesId:'a'},z={...base,seriesId:'z'};
  expect(orderSeriesContenders([z,a],60).map(r=>r.seriesId)).toEqual(['z','a']);
  expect(orderSeriesContenders([z,a],120).map(r=>r.seriesId)).toEqual(['a','z']);
  expect(orderSeriesContenders([a,{...z,attempts:[{departureSimS:700,tripId:null,reason:'conflict'}]}],120)[0].seriesId).toBe('z');
 });
 it('rebooks a real competing departure at a legal gap and restores intermediate due tokens',async()=>{
  const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Fair Mumbai commercial',difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',economyStart:undefined,seed});
  try{
   let a=await s.runtime.initialize(0,seed,s.opening);
   const sum=()=>a.snapshot().checksum, firstTrain=s.starterTrainId,secondTrain='timetable-peer';
   await a.finance({commandId:'buy-peer',action:{type:'buy-train',trainId:secondTrain,modelId:'rc-dp-01',yardId:'yard-csmt-main'}},sum());
   await a.fleetCommand({commandId:'peer-unpark',action:'unpark',trainId:secondTrain,yardId:null},sum());
   const t=(await a.inspectManagement()).templates;
   const out=t.find(x=>x.id===s.starterTemplateId)!;
   const back=t.find(x=>x.modelId===out.modelId&&x.origin===out.destination&&x.destination===out.origin&&!x.relocationYardId)!;
   const program={type:'register',outboundTemplateId:out.id,inboundTemplateId:back.id,firstDepartureSimS:700,intervalS:out.durationS+7200,count:2};
   await a.commercialSeries({...program,seriesId:'z',trainId:firstTrain},sum());
   await a.commercialSeries({...program,seriesId:'a',trainId:secondTrain},sum());
   const prior=a.snapshot();
   await a.advance(640,1,sum());
   const intermediate=a.snapshot();a=await s.runtime.open(clone(intermediate));expect(a.snapshot()).toEqual(intermediate);
   await a.advance(640,20,sum());
   const after=a.snapshot(),rows=after.state.commercialSeries!;
   expect(rows[0].seriesId).toBe('a');
   expect(rows.every(r=>r.attempts[0].tripId)).toBe(true);
   expect(rows[0].attempts[0].rescheduledDepartureSimS).toBeUndefined();
   expect(rows[1].attempts[0].rescheduledDepartureSimS).toBe(1000);
   expect(after.state.movement.trips.map(t=>t.departureSimS).sort((a,b)=>a-b)).toEqual([700,1000]);
   const b=await s.runtime.open(clone(prior));
   await b.advance(640,20,b.snapshot().checksum);
   expect(b.snapshot()).toEqual(after);
   const etas=(await a.inspectManagement()).rows.filter(r=>r.trip).map(r=>r.trip!.expectedArrivalSimS);
   await a.advance(Math.max(...etas),500,sum());
   for(const [i,r] of after.state.receipts.entries())await a.settle({commandId:'settle-fair-'+i,tripId:r.tripId},sum());
   expect(a.snapshot().state.closures).toHaveLength(2);
   expect((await a.inspectFinance()).accounting.liquidityView.reservedCashMinor).toBe('0');
   expect((await s.runtime.open(clone(a.snapshot()))).snapshot()).toEqual(a.snapshot());
  }finally{s.session.close();}
 },30000);
});
