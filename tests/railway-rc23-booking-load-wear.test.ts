import {describe,expect,it} from 'vitest';
import {bookingLoadWearBps} from '../src/rail/economy/booking-load-wear';
import {findDemandTrip} from '../src/rail/economy/demand';
import {findOperatingTripEvent,findOperatingTripReceipt,estimateTrainWear} from '../src/rail/economy/operations';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
const seed=20261203;

describe('RC23 travel-integrated booked load and maintenance',()=>{
 it('weights partial trips by actual traveled segment length and never counts future boardings',()=>{
   const plan={segmentsM:[1000,3000],designKg:1000n,maxLoadBps:12000,
    claims:[{boardIndex:0,alightIndex:1,kg:250n},{boardIndex:1,alightIndex:2,kg:1000n}]};
   expect(bookingLoadWearBps({...plan,traversedM:750})).toBe(10500);
   expect(bookingLoadWearBps({...plan,traversedM:2000})).toBe(11250);
   expect(bookingLoadWearBps({...plan,traversedM:4000})).toBe(11625);
   expect(bookingLoadWearBps({...plan,traversedM:4000,claims:[]})).toBe(10000);
   expect(()=>bookingLoadWearBps({...plan,traversedM:4001})).toThrow('beyond');
   expect(()=>bookingLoadWearBps({...plan,traversedM:4000,designKg:1n})).toThrow('exceeds');
 });
 it('uses actual booked occupancy for wear, condition, maintenance eligibility and replay',async()=>{
   const sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'RC23 wear acceptance',
      baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
   try{
    const a=await sc.runtime.initialize(0,seed,sc.opening),sum=()=>a.snapshot().checksum,trainId=sc.starterTrainId,templateId=sc.starterTemplateId;
    await a.quoteTrip({quoteId:'wear-quote',trainId,templateId},sum());
    const d=await a.dispatch({commandId:'wear-start',quoteId:'wear-quote'},sum()),tripId=d.receipt.tripId;
    const m=await a.inspectManagement(),train=m.rows.find(x=>x.trainId===trainId)!,duration=m.templates.find(x=>x.id===templateId)!.durationS;
    const booking=findDemandTrip(d.snapshot.state.demand,tripId)!;
    const seats=booking.claims.reduce((sum,x)=>sum+x.allocated,0);
    const expectedFactor=10000+Math.floor(2000*seats/train.model.model.capacitySeats);
    await a.advance(duration,500,sum());
    const done=await a.settle({commandId:'wear-terminal',tripId},sum());
    const ops=done.snapshot.state.operations,record=findOperatingTripEvent(sc.catalog,ops,tripId);
    expect(record?.type).toBe('trip');
    const rule=ops.policy.wearRules.find(x=>x.modelId==='rc-dp-01')!;
    const expected=estimateTrainWear({rule,distanceM:192000,ageS:0,loadFactorBps:expectedFactor,conditionBps:train.condition.conditionBps});
    expect(findOperatingTripReceipt(sc.catalog,ops,tripId)?.wear).toEqual(expected);
    expect((await a.inspectManagement()).rows.find(x=>x.trainId===trainId)?.condition.conditionBps).toBe(expected.afterConditionBps);
    const again=await sc.runtime.open(JSON.parse(JSON.stringify(done.snapshot)));
    expect((await again.settle({commandId:'wear-terminal',tripId},again.snapshot().checksum)).replayed).toBe(true);
    expect(again.snapshot()).toEqual(done.snapshot);
   }finally{sc.session.close();}
 },30000);
});
