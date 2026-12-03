import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {PRIVATE_FARE_POLICY_REVISION} from '../src/rail/guest/private-fare-policy';
import {PRIVATE_TRACTION_REVISION} from '../src/rail/guest/private-traction-policy';
import {PRIVATE_PASSENGER_DEMAND_REVISION,PRIVATE_PASSENGER_PERIOD_S,privateWeeklyPassengerDemand} from '../src/rail/guest/private-passenger-gravity';
import {findDemandBucket,findDemandTrip} from '../src/rail/economy/demand';

const W=PRIVATE_PASSENGER_PERIOD_S, seed=20261203, base='od-p-csmt-pune';
const choice={companyName:'Weekly OD verification',difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',seed,economyStart:'starter-v2',
 tractionRevision:PRIVATE_TRACTION_REVISION,farePolicyRevision:PRIVATE_FARE_POLICY_REVISION} as const;
const clone=<T>(x:T):T=>JSON.parse(JSON.stringify(x));

describe('RC18 versioned gravity passenger stock',()=>{
 it('reduces OD stock with distance and difficulty, and rejects unknown endpoints',()=>{
  const near=privateWeeklyPassengerDemand('s-csmt','s-pune','easy');
  expect(near).toBeGreaterThan(privateWeeklyPassengerDemand('s-csmt','s-bsp','easy'));
  expect(near).toBeGreaterThan(privateWeeklyPassengerDemand('s-csmt','s-pune','realism'));
  expect(near).toBe(privateWeeklyPassengerDemand('s-pune','s-csmt','easy'));
  expect(()=>privateWeeklyPassengerDemand('s-csmt','unknown','easy')).toThrow();
 });
 it('consumes a current weekly cohort through quote, dispatch and settlement while legacy saves keep their original window',async()=>{
  const [v1,v2]=await Promise.all([
   createIndianPlayableScenario(choice),
   createIndianPlayableScenario({...choice,passengerDemandRevision:PRIVATE_PASSENGER_DEMAND_REVISION}),
  ]);
  try{
   const old=await v1.runtime.initialize(0,seed,v1.opening);
   const a=await v2.runtime.initialize(0,seed,v2.opening), sum=()=>a.snapshot().checksum;
   expect(findDemandBucket(old.snapshot().state.demand,base)?.bucket.intervalEndS).toBe(120*86400);
   const total=privateWeeklyPassengerDemand('s-csmt','s-pune','easy');
   expect(findDemandBucket(a.snapshot().state.demand,base)?.bucket).toMatchObject({total,intervalStartS:0,intervalEndS:W});
   expect((await a.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   await a.advance(W-1,200,sum());
   const q=(quoteId:string)=>a.quoteTrip({quoteId,templateId:v2.starterTemplateId,trainId:v2.starterTrainId},sum());
   expect((await q('before-renewal')).quote.quote.demandBucketIds).toEqual([base]);
   await a.advance(W,200,sum());
   const post='pax-cohort:'+base+':1';
   expect((await q('after-renewal')).quote.quote.demandBucketIds).toEqual([post]);
   expect(findDemandBucket(a.snapshot().state.demand,post)).toBeUndefined();
   const d=await a.dispatch({commandId:'weekly-departure',quoteId:'after-renewal'},sum());
   const trip=d.receipt.tripId, booked=findDemandTrip(a.snapshot().state.demand,trip);
   expect(booked?.claims[0].bucketId).toBe(post);
   expect(booked!.claims[0].allocated).toBeGreaterThan(0);
   expect(findDemandBucket(a.snapshot().state.demand,post)?.bucket).toMatchObject({intervalStartS:W,intervalEndS:2*W,total});
   const arrival=(await a.inspectManagement()).rows.find(t=>t.trainId===v2.starterTrainId)!.trip!.expectedArrivalSimS;
   await a.advance(arrival,200,sum());
   await a.settle({commandId:'weekly-close',tripId:trip},sum());
   expect(findDemandBucket(a.snapshot().state.demand,post)?.bucket).toMatchObject({served:booked!.claims[0].allocated,reserved:0});
   expect((await a.inspectManagement()).trips[0].revenue?.passengerGrossMinor).not.toBe('0');
   expect((await v2.runtime.open(clone(a.snapshot()))).snapshot()).toEqual(a.snapshot());
   expect((await v1.runtime.open(clone(old.snapshot()))).snapshot()).toEqual(old.snapshot());
   await expect(v2.runtime.open(clone(old.snapshot()))).rejects.toThrow();
  }finally{v1.session.close();v2.session.close();}
 },30000);
});
