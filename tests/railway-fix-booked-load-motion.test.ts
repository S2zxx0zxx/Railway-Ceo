import {describe,it,expect} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {findDemandTrip} from '../src/rail/economy/demand';
import {findEnergyReservation} from '../src/rail/economy/energy';
import {findRevenueRecord} from '../src/rail/economy/revenue';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION} from '../src/rail/guest/private-fare-policy';
import {PRIVATE_TRACTION_REVISION} from '../src/rail/guest/private-traction-policy';
import {RailGraph} from '../src/rail/graph';
import {RollingStockCatalog} from '../src/rail/catalog';
import {prepareMovement} from '../src/rail/movement';

const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const seed=20261203;
const settings={...NEW_PRIVATE_COMPANY_POLICY,
 companyName:'Loaded motion regression',difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',seed} as const;

describe('private booked load at the movement and energy boundary',()=>{
 it('locks paid allocation kg, derived timings, occupancy, energy and settlement under recovery',async()=>{
  const sc=await createIndianPlayableScenario(settings);
  try{
   const {runtime,opening,starterTemplateId:templateId,starterTrainId:trainId}=sc;
   const w=runtime.workerRecipe,graph=new RailGraph(w.graph),catalog=await RollingStockCatalog.prepare(w.catalog,w.reviewedEvidence);
   const m=w.movement,physical=await prepareMovement(graph,catalog,m.infrastructure,m.plans,m.roster,m.limits);
   const nominal=physical.plans.find(x=>x.id===w.config.templates.find(y=>y.id===templateId)?.movementPlanId)!;
   expect(nominal.payloadCapacityKg).toBeGreaterThan(0);
   const empty=physical.payloadPlan(nominal.id,0),full=physical.payloadPlan(nominal.id,nominal.payloadCapacityKg!);
   expect(empty.payloadMassKg).toBe(0);
   expect(full.payloadMassKg).toBe(nominal.payloadCapacityKg);
   expect(full.phases).toEqual(nominal.phases);
   expect(empty.phases).not.toEqual(full.phases);
   expect(physical.preciseWheelWork(empty.id)).not.toEqual(physical.preciseWheelWork(full.id));
   expect(()=>physical.payloadPlan(nominal.id,nominal.payloadCapacityKg!+1)).toThrow();
   let a=await runtime.initialize(0,seed,opening);
   const terms={quoteId:'loaded-motion-quote',templateId,trainId};
   const preview=await a.previewDispatchReservation(terms,a.snapshot().checksum);
   expect(preview.available).toBe(true);
   const quote=await a.quoteTrip(terms,a.snapshot().checksum);
   const d=await a.dispatch({commandId:'loaded-motion-departure',quoteId:terms.quoteId},a.snapshot().checksum);
   const booked=findDemandTrip(a.snapshot().state.demand,d.receipt.tripId)!;
   const kg=85*booked.claims.reduce((n,c)=>n+c.allocated,0);
   expect(kg).toBeGreaterThan(0);
   expect(d.receipt.payloadKg).toBe(kg);
   const chosen=physical.payloadPlan(nominal.id,kg);
   expect(a.snapshot().state.movement.trips[0].planId).toBe(chosen.id);
   expect(findRevenueRecord(a.snapshot().state.revenue,d.receipt.tripId)?.terms.promisedDurationS).toBe(chosen.durationS);
   expect(findEnergyReservation(a.snapshot().state.energy,d.receipt.tripId)?.allocations.reduce((acc,row)=>acc+BigInt(row.quantity),0n))
    .toBe(quote.quote.quote.energy.reduce((acc,row)=>acc+BigInt(row.quantity),0n));
   expect((await a.inspectManagement()).rows.find(x=>x.trainId===trainId)?.trip?.expectedArrivalSimS).toBe(chosen.durationS);
   const live=a.snapshot();a=await runtime.open(clone(live));expect(a.snapshot()).toEqual(live);
   await a.advance(chosen.durationS,500,a.snapshot().checksum);
   expect(a.arrivedTripIds()).toEqual([d.receipt.tripId]);
   const result=await a.settle({commandId:'loaded-motion-close',tripId:d.receipt.tripId},a.snapshot().checksum);
   expect(result.receipt.arrivalSimS).toBe(chosen.durationS);
   expect(findEnergyReservation(a.snapshot().state.energy,d.receipt.tripId)?.closed?.outcome).toBe('consumed');
   const closed=a.snapshot();expect((await runtime.open(clone(closed))).snapshot()).toEqual(closed);
  }finally{sc.session.close();}
 },30000);
 it('does not silently enable new physics on the exact prior traction recipe',async()=>{
  const legacy=await createIndianPlayableScenario({...settings,companyName:'Active campaign verification',
   difficulty:'realism',baseStationId:'s-ndls',starterModelId:'rc-ep-01',tractionRevision:PRIVATE_TRACTION_REVISION,playableNetworkRevision:undefined,
   farePolicyRevision:PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION,segmentPayloadRevision:undefined,mixedFreightRevision:undefined,commercialReservationRevision:undefined,feederRevision:undefined,wagonLoadingRevision:undefined,supplierImportRevision:undefined,industryRevision:undefined,fairTimetableRevision:undefined});
  try{
   // Independently captured by RC39 before the loaded movement changes.
   expect(legacy.runtime.configurationSha256).toBe('2c0e9e86253161695672d18ccd7680dbfc6040ed4c3bff2693e95657d15cee2d');
   const a=await legacy.runtime.initialize(0,seed,legacy.opening);
   expect(legacy.runtime.workerRecipe.movement.plans.every(p=>!Object.hasOwn(p.dynamics,'payloadCapacityKg'))).toBe(true);
   const q=await a.quoteTrip({quoteId:'legacy-load',templateId:legacy.starterTemplateId,trainId:legacy.starterTrainId},a.snapshot().checksum);
   const d=await a.dispatch({commandId:'legacy-departure',quoteId:q.quote.quote.id},a.snapshot().checksum);
   expect(Object.hasOwn(d.receipt,'payloadKg')).toBe(false);
   expect(a.snapshot().state.movement.trips.every(t=>!t.planId.includes(':load-'))).toBe(true);
   expect((await legacy.runtime.open(clone(a.snapshot()))).snapshot()).toEqual(a.snapshot());
  }finally{legacy.session.close();}
 },30000);
});
