import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario,PRIVATE_REGIONAL_MARKET_REVISION} from '../src/rail/guest/private-indian-scenarios';
import {PRIVATE_FREIGHT_LOAD_REVISION} from '../src/rail/guest/private-freight-load-policy';
import {findRevenueRecord} from '../src/rail/economy/revenue';

const day=86_400,seed=20261203;
const copy=<T>(state:T):T=>JSON.parse(JSON.stringify(state)) as T;

describe('RC11–20 new-company production configuration and historical invariants',()=>{
 it.each([
  {difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',unit:'mL'},
  {difficulty:'realism',baseStationId:'s-ndls',starterModelId:'rc-ep-01',unit:'Wh'},
 ] as const)('checks $difficulty $unit starter journey and 365-day audit',async({unit,...choice})=>{
  const sc=await createIndianPlayableScenario({...choice,companyName:'Integrated private gameplay gate',seed,economyStart:'starter-v2',
    marketPolicy:PRIVATE_REGIONAL_MARKET_REVISION,freightLoadRevision:PRIVATE_FREIGHT_LOAD_REVISION});
  try {
   let a=await sc.runtime.initialize(0,seed,sc.opening);
   const checksum=()=>a.snapshot().checksum;
   const advance=async (target:number)=>{
    for(let attempt=0;attempt<40&&(a.snapshot().simTimeS<target||a.snapshot().pendingEvents.some(e=>e.simTimeS<=target));attempt++)
      await a.advance(target,250,checksum());
    expect(a.snapshot().simTimeS).toBe(target);
    expect(a.snapshot().pendingEvents.every(e=>e.simTimeS>target)).toBe(true);
   };
   const opening=await a.inspectFinance();
   expect(opening.accounting.liquidityView.availableCashMinor).toBe('100000000');
   expect(opening.marketPolicy?.regionalDynamics?.classification).toBe('CALIBRATED_GAME');
   expect((await a.inspectManagement()).rows.map(r=>r.trainId)).toEqual([sc.starterTrainId]);
   expect(sc.runtime.workerRecipe.config.templates.some(t=>t.freightLoad?.evidence.classification==='CALIBRATED_GAME')).toBe(true);
   const offer=await a.quoteTrip({quoteId:'one',trainId:sc.starterTrainId,templateId:sc.starterTemplateId},checksum());
   const trip=(await a.dispatch({commandId:'depart-once',quoteId:'one'},checksum())).receipt.tripId;
   const template=(await a.inspectManagement()).templates.find(t=>t.id===sc.starterTemplateId)!;
   const eta=template.durationS;
   await advance(Math.floor(eta/2));
   const midway=await a.inspectJourney(trip);
   expect(midway.distanceM).toBeGreaterThan(0);
   expect(midway.distanceM).toBeLessThan(template.route.distanceM);
   const halfway=a.snapshot();
   a=await sc.runtime.open(copy(halfway));
   expect(await a.inspectJourney(trip)).toEqual(midway);
   await advance(eta);
   const closed=await a.settle({commandId:'arrive-once',tripId:trip},checksum());
   const income=findRevenueRecord(closed.snapshot.state.revenue,trip)?.closed?.totals.passengerGrossMinor;
   expect(income).toBe(offer.quote.quote.expectedRevenueMinor);
   expect(BigInt(income!)).toBeGreaterThan(0n);
   const post=a.snapshot();
   expect((await a.settle({commandId:'arrive-once',tripId:trip},checksum())).replayed).toBe(true);
   expect(a.snapshot()).toEqual(post);
   const fuel=post.state.energy.events.find(e=>e.type==='close'&&e.reservationId===trip);
   expect(fuel).toMatchObject({outcome:'consumed',actual:[{unit,quantity:expect.stringMatching(/^[1-9][0-9]*$/)}]});
   for(const d of [1,7,30,90,365]){
    await advance(d*day);
    const f=await a.inspectFinance(),acc=f.accounting;
    expect(f.market?.tick).toBe(d);
    const booked=(accountId:string)=>-(BigInt(acc.balances.find(x=>x.accountId===accountId)?.debitBalanceMinor??'0'));
    expect(booked('passenger-revenue')).toBe(BigInt(income!));
    expect(BigInt(acc.revenueMinor)).toBe(['passenger-revenue','cargo-revenue','subsidy-revenue','fine-revenue'].reduce((n,k)=>n+booked(k),0n));
    expect(acc.balanceSheet.totalLiabilitiesAndEquityMinor).toBe(acc.balanceSheet.totalAssetsMinor);
    expect(acc.liquidityView.reservedCashMinor).toBe('0');
    expect(BigInt(acc.liquidityView.cashMinor)).toBeGreaterThanOrEqual(0n);
    expect(acc.journal.every(e=>e.postings.reduce((n,p)=>n+BigInt(p.debitMinor)-BigInt(p.creditMinor),0n)===0n)).toBe(true);
    const saved=a.snapshot();
    a=await sc.runtime.open(copy(saved));
    expect(a.snapshot()).toEqual(saved);
    expect((await a.inspectFinance()).market).toEqual(f.market);
   }
  } finally {sc.session.close();}
 },90_000);
});
