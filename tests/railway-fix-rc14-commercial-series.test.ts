import {describe,it,expect} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

const options={...NEW_PRIVATE_COMPANY_POLICY,difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',companyName:'Private recurring commercial',seed:20261203} as const;
const clone=<T>(x:T):T=>JSON.parse(JSON.stringify(x));

describe('recurring reciprocal licensed departures',()=>{
 it('pins exact simulation seconds, holds before departure, and reopens scheduled runs',async()=>{
  const sc=await createIndianPlayableScenario(options);
  try{
   let a=await sc.runtime.initialize(0,options.seed,sc.opening);
   const checksum=()=>a.snapshot().checksum,trainId=sc.starterTrainId;
   const m=await a.inspectManagement(),out=m.templates.find(t=>t.id===sc.starterTemplateId)!;
   const back=m.templates.find(t=>t.origin===out.destination&&t.destination===out.origin&&t.modelId===out.modelId&&t.claims.some(c=>c.pricing.kind==='passenger'));
   if(!back)throw Error('missing reciprocal starter service');
   const firstDepartureSimS=700,intervalS=Math.max(out.durationS,back.durationS)+7200;
   const program={type:'register',seriesId:'paid-return',trainId,outboundTemplateId:out.id,inboundTemplateId:back.id,firstDepartureSimS,intervalS,count:2};
   await a.commercialSeries(program,checksum());
   const onDisk=a.snapshot();expect(onDisk.pendingEvents.some(e=>e.kind==='series.tick')).toBe(true);
   a=await sc.runtime.open(clone(onDisk));
   for(let i=0;i<2;i++){
    const departedAt=firstDepartureSimS+i*intervalS;
    await a.advance(departedAt-60,100,checksum());
    const receipt=a.snapshot().state.receipts.find(t=>t.quote.plannedDepartureSimS===departedAt);
    expect(receipt?.templateId).toBe(i===0?out.id:back.id);
    expect(a.snapshot().state.movement.trips[0].phaseIndex).toBe(-1);
    expect(a.snapshot().state.commercialSeries?.[0].attempts[i].tripId).toBe(receipt?.tripId);
    const eta=(await a.inspectManagement()).rows.find(x=>x.trainId===trainId)?.trip?.expectedArrivalSimS;
    if(eta===undefined||!receipt)throw Error('missing reserved movement');
    await a.advance(eta,500,checksum());await a.settle({commandId:'settle-recurring-'+i,tripId:receipt.tripId},checksum());
    const checkpoint=a.snapshot();a=await sc.runtime.open(clone(checkpoint));expect(a.snapshot()).toEqual(checkpoint);
   }
   expect(a.snapshot().state.commercialSeries?.[0].status).toBe('completed');
   expect(a.snapshot().state.closures.filter(c=>c.outcome==='settled')).toHaveLength(2);
  }finally{sc.session.close();}
 },30000);
 it('keeps a missed train truthful, resumes from the real station, then removes the next event when stopped',async()=>{
  const sc=await createIndianPlayableScenario(options);
  try{
   let a=await sc.runtime.initialize(0,options.seed,sc.opening);
   const checksum=()=>a.snapshot().checksum,trainId=sc.starterTrainId,m=await a.inspectManagement();
   const out=m.templates.find(t=>t.id===sc.starterTemplateId)!;
   const back=m.templates.find(t=>t.origin===out.destination&&t.destination===out.origin&&t.modelId===out.modelId&&t.claims.some(c=>c.pricing.kind==='passenger'))!;
   const yard=m.yards.find(y=>y.owned&&y.nodeId===out.origin&&y.capacity>y.occupied)!;
   await a.fleetCommand({commandId:'park-for-miss',action:'park',trainId,yardId:yard.id},checksum());
   const first=700,intervalS=Math.max(out.durationS,back.durationS)+7200;
   await a.commercialSeries({type:'register',seriesId:'resume-after-miss',trainId,outboundTemplateId:out.id,inboundTemplateId:back.id,firstDepartureSimS:first,intervalS,count:3},checksum());
   await a.advance(first,100,checksum());
   expect(a.snapshot().state.commercialSeries?.[0].attempts[0]).toMatchObject({tripId:null,reason:expect.any(String)});
   expect(a.snapshot().state.receipts).toHaveLength(0);
   expect((await a.inspectFinance()).accounting.liquidityView.reservedCashMinor).toBe('0');
   await a.fleetCommand({commandId:'unpark-after-miss',action:'unpark',trainId,yardId:null},checksum());
   await a.advance(first+intervalS-60,500,checksum());
   expect(a.snapshot().state.receipts[0].templateId).toBe(out.id);
   await a.commercialSeries({type:'cancel',seriesId:'resume-after-miss'},checksum());
   const onDisk=a.snapshot();
   expect(onDisk.state.commercialSeries?.[0].status).toBe('cancelled');
   expect(onDisk.pendingEvents.some(e=>e.kind==='series.tick')).toBe(false);
   expect(onDisk.state.receipts).toHaveLength(1);
   a=await sc.runtime.open(clone(onDisk));expect(a.snapshot()).toEqual(onDisk);
  }finally{sc.session.close();}
 },30000);

});
