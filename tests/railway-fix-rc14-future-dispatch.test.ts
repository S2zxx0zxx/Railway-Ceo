import {describe,it,expect} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {findEnergyReservation} from '../src/rail/economy/energy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

const options={...NEW_PRIVATE_COMPANY_POLICY,difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',companyName:'Private commercial timetable',seed:20261203} as const;
const clone=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
describe('atomic future commercial dispatch',()=>{
 it('locks every scarce resource, releases safely on cancellation, and moves only at the locked second',async()=>{
  const sc=await createIndianPlayableScenario(options);
  try{
   const runtime=sc.runtime;
   const s=await runtime.initialize(0,options.seed,sc.opening);
   let a=s;
   const checksum=()=>a.snapshot().checksum;
   const trainId=sc.starterTrainId,templateId=sc.starterTemplateId;
   const departure=500;
   const req={quoteId:'future-slot',trainId,templateId,plannedDepartureSimS:departure};
   const before=a.snapshot(),beforeFinance=await a.inspectFinance();
   const preview=await a.previewDispatchReservation(req,checksum());
   expect(preview.available).toBe(true);
   await expect(a.quoteTrip({...req,quoteId:'far-slot',plannedDepartureSimS:3601},checksum())).rejects.toThrow('reservation horizon');
   const quote=await a.quoteTrip(req,checksum());
   expect(quote.quote.plannedDepartureSimS).toBe(departure);
   expect(a.snapshot()).toEqual(before);
   a=await runtime.openPersisted(clone(before),clone(a.persistedQuotes()));
   expect(a.issuedQuotes()).toEqual([quote]);
   await expect(a.quoteTrip({...req,plannedDepartureSimS:departure+1},checksum())).rejects.toThrow('quote ID conflict');
   const d=await a.dispatch({commandId:'reserve-future',quoteId:req.quoteId},checksum());
   expect(d.receipt.atSimS).toBe(0);
   expect(a.snapshot().state.movement.trips[0]).toMatchObject({departureSimS:departure,phaseIndex:-1});
   expect(a.snapshot().pendingEvents.some(e=>e.kind==='movement.phase'&&e.simTimeS===departure)).toBe(true);
   expect((await a.inspectFinance()).accounting.liquidityView.reservedCashMinor).toBe(quote.quote.quote.reserveMinor);
   expect(BigInt((await a.inspectFinance()).accounting.liquidityView.availableCashMinor)).toBeLessThan(BigInt(beforeFinance.accounting.liquidityView.availableCashMinor));
   expect(findEnergyReservation(a.snapshot().state.energy,d.receipt.tripId)?.closed).toBeNull();
   await expect(a.quoteTrip({...req,quoteId:'future-duplicate'},checksum())).rejects.toThrow();
   const held=a.snapshot();a=await runtime.open(clone(held));expect(a.snapshot()).toEqual(held);
   await a.advance(departure-1,50,checksum());expect(a.snapshot().state.movement.trips[0].phaseIndex).toBe(-1);
   const cancelled=await a.cancel({commandId:'release-future',tripId:d.receipt.tripId},checksum());
   expect(cancelled.receipt.distanceM).toBe(0);
   expect((await a.inspectFinance()).accounting.liquidityView.reservedCashMinor).toBe('0');
   expect(findEnergyReservation(a.snapshot().state.energy,d.receipt.tripId)?.closed?.outcome).toBe('released');
   expect(a.snapshot().pendingEvents.some(e=>e.kind==='movement.phase')).toBe(false);
   const second={...req,quoteId:'reuse-capacity',plannedDepartureSimS:550};
   const q2=await a.quoteTrip(second,checksum());
   const rebook=await a.dispatch({commandId:'reserve-after-release',quoteId:q2.quote.quote.id},checksum());
   await a.advance(550,50,checksum());
   expect(a.snapshot().state.movement.trips[0].phaseIndex).toBeGreaterThanOrEqual(0);
   const eta=(await a.inspectManagement()).rows.find(x=>x.trainId===trainId)?.trip?.expectedArrivalSimS;
   expect(eta).toBeGreaterThan(550);
   await a.advance(eta,500,checksum());
   const close=await a.settle({commandId:'future-actual-close',tripId:rebook.receipt.tripId},checksum());
   expect(close.receipt.arrivalSimS).toBe(eta);
   expect(findEnergyReservation(a.snapshot().state.energy,rebook.receipt.tripId)?.closed?.outcome).toBe('consumed');
   const settled=a.snapshot();expect((await runtime.open(clone(settled))).snapshot()).toEqual(settled);
  }finally{sc.session.close();}
 },30000);
});
