import {describe, expect, it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {privateRuntimePolicyV1} from '../src/rail/guest/private-runtime-policy';
import {anchorClock, observeClock} from '../src/rail/offline';
import {runCatchupBatch} from '../src/rail/offline/batch';
import {PRIVATE_TRACTION_REVISION} from '../src/rail/guest/private-traction-policy';

const wallTickMs=5_000, seed=20261130;
const productionEasy=privateRuntimePolicyV1('easy').offlinePolicy;
const productionRealism=privateRuntimePolicyV1('realism').offlinePolicy;
const rates=[productionEasy.simSecondsPerWallSecond,productionRealism.simSecondsPerWallSecond,120] as const;
const journeys=['s-csmt','s-hwh','s-ndls'] as const;

/** The 5 s timestamp cadence is simulated, not elapsed test/phone time. Hold
 * route, locomotive, game difficulty, controller seeds and policy caps fixed:
 * only wall-to-simulation compression changes. Use the same authority that
 * catchup workers use for progression and settlement (no animation). */
describe('RC-12 deterministic compression benchmark for fixed provisional V6 journeys',()=>{
 it.each([
   {difficulty:'easy',starterModelId:'rc-dp-01',calibrated:false},
   {difficulty:'easy',starterModelId:'rc-dp-01',calibrated:true},
   {difficulty:'realism',starterModelId:'rc-ep-01',calibrated:true},
 ] as const)('benchmarks $difficulty $starterModelId (calibrated: $calibrated) without changing settlement',async({difficulty,starterModelId,calibrated})=>{
  expect(rates).toEqual([300,180,120]); // 120 is an experimental test-only comparison.
  const measurements:{hub:string;template:string;distanceM:number;simS:number;rate:number;firstSettledWallMs:number;roundingLagMs:number}[]=[];
  for(const hub of journeys){
   const sc=await createIndianPlayableScenario({companyName:'RC12 Clock Benchmark',seed,baseStationId:hub,starterModelId,difficulty,economyStart:'starter-v2',...(calibrated?{tractionRevision:PRIVATE_TRACTION_REVISION}:{})});
   try{
    const initial=await sc.runtime.initialize(0,seed,sc.opening),templateId=sc.starterTemplateId;
    const template=(await initial.inspectManagement()).templates.find(t=>t.id===templateId)!;
    expect(template).toBeDefined();
    const quote=await initial.quoteTrip({quoteId:'rc12-fixed-quote',templateId,trainId:sc.starterTrainId},initial.snapshot().checksum);
    const departure=await initial.dispatch({commandId:'rc12-fixed-departure',quoteId:quote.quote.quote.id},initial.snapshot().checksum);
    const tripId=departure.receipt.tripId;
    const baseline=await sc.runtime.open(departure.snapshot);
    await baseline.advance(template.durationS,500,baseline.snapshot().checksum);
    expect(baseline.arrivedTripIds()).toEqual([tripId]);
    const independentlySettled=await baseline.settle({commandId:'rc12-exact-sim-settlement',tripId},baseline.snapshot().checksum);
    const expectedArrival=independentlySettled.receipt.arrivalSimS!;
    const expectedPosting=(await baseline.inspectManagement()).trips[0].postings;
    expect(expectedArrival).toBe(template.durationS);
    for(const rate of rates){
     let authority=await sc.runtime.open(departure.snapshot);
     const p={...privateRuntimePolicyV1(difficulty).offlinePolicy,simSecondsPerWallSecond:rate};
     const sample=(elapsedMs:number)=>({wallMs:elapsedMs,monotonicMs:elapsedMs,sessionId:'compression-benchmark'});
     let clock=anchorClock(p,sample(0),authority.snapshot().simTimeS),observedArrivalMs=0;
     const expectedTick=Math.ceil(expectedArrival*1000/(rate*wallTickMs))*wallTickMs;
     for(let t=wallTickMs;t<=expectedTick+wallTickMs;t+=wallTickMs){
      clock=observeClock(clock,sample(t),authority.snapshot().simTimeS).clock;
      const batch=await runCatchupBatch(authority,clock,p);
      expect(batch.complete).toBe(true);
      if(batch.settled.length){
       expect(batch.settled).toEqual([tripId]);
       expect(observedArrivalMs).toBe(0);
       observedArrivalMs=t;
       // Reopen and validate the same domain snapshot prior to the next wake.
       authority=await sc.runtime.open(authority.snapshot());
      }
     }
     const saved=(await authority.inspectManagement()).trips;
     expect(saved).toHaveLength(1);
     expect(saved[0].closure).toMatchObject({arrivalSimS:expectedArrival,atSimS:expectedArrival,distanceM:template.route.distanceM,outcome:'settled'});
     expect(saved[0].postings).toEqual(expectedPosting);
     expect(clock.creditedWallMs).toBe(expectedTick+wallTickMs);
     expect(clock.discardedWallMs).toBe(0);
     expect(observedArrivalMs).toBe(expectedTick);
     measurements.push({hub,template:templateId,distanceM:template.route.distanceM,simS:expectedArrival,rate,
      firstSettledWallMs:observedArrivalMs,roundingLagMs:Number((observedArrivalMs-expectedArrival*1000/rate).toFixed(3))});
    }
   }finally{sc.session.close();}
  }
  expect(measurements).toHaveLength(9);
  console.table(measurements);
 },30_000);
});
