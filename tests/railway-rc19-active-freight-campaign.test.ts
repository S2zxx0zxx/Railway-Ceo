import {findEnergyReservation} from '../src/rail/economy/energy';
import {describe,expect,it} from 'vitest';
import {PRIVATE_REGIONAL_DELIVERY_REVISION,createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {PRIVATE_FREIGHT_COHORT_REVISION,PRIVATE_FREIGHT_RETURN_REVISION,PRIVATE_SHARED_FREIGHT_LOAD_REVISION} from '../src/rail/guest/private-freight-load-policy';
import {PRIVATE_FARE_POLICY_REVISION} from '../src/rail/guest/private-fare-policy';
import {PRIVATE_TRACTION_REVISION} from '../src/rail/guest/private-traction-policy';

const seed=20261130, dayS=86400, trainId='campaign-freight-01';
const markers={marketPolicy:PRIVATE_REGIONAL_DELIVERY_REVISION,freightLoadRevision:PRIVATE_SHARED_FREIGHT_LOAD_REVISION,
 freightCohortRevision:PRIVATE_FREIGHT_COHORT_REVISION,freightReturnRevision:PRIVATE_FREIGHT_RETURN_REVISION,tractionRevision:PRIVATE_TRACTION_REVISION,farePolicyRevision:PRIVATE_FARE_POLICY_REVISION};
const legs=['csmt-ngp-freight--rc-fl-02','ngp-sbc-freight--rc-fl-02','sbc-ngp-freight--rc-fl-02','ngp-csmt-freight--rc-fl-02'];
const build=(funded:boolean)=>createIndianPlayableScenario({companyName:'Active freight campaign',seed,difficulty:'easy',
 baseStationId:'s-csmt',starterModelId:'rc-dp-01',...(funded?{}:{economyStart:'starter-v2'}),...markers});
const clone=<T>(input:T):T=>JSON.parse(JSON.stringify(input));

describe('RC19 production-recipe freight campaign',()=>{
 it('keeps default opening certified; runs the outbound and return commercial legs in an explicit funded fixture',async()=>{
  const production=await build(false), funded=await build(true);
  try {
   const beginner=await production.runtime.initialize(0,seed,production.opening);
   expect((await beginner.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   expect((await beginner.inspectManagement()).rows.map(row=>row.trainId)).toEqual([production.starterTrainId]);
   const begin=beginner.snapshot();
   const buy={type:'buy-train',trainId,modelId:'rc-fl-02',yardId:'yard-csmt-main'};
   await expect(beginner.finance({commandId:'starter-freight-purchase',action:buy},begin.checksum)).rejects.toThrow();
   expect(beginner.snapshot()).toEqual(begin);

   let a=await funded.runtime.initialize(0,seed,funded.opening);
   const check=()=>a.snapshot().checksum;
   const advanceTo=async (target:number)=>{
    for(let i=0;i<40;i++){
     const out=await a.advance(target,120,check());
     if(out.complete){expect(a.snapshot().simTimeS).toBe(target);return;}
    }
    throw new Error('Freight campaign clock failed to reach '+target);
   };
   await a.finance({commandId:'campaign-buy-freight',action:buy},check());
   await a.fleetCommand({commandId:'campaign-unpark',action:'unpark',trainId,yardId:null},check());
   const buyElectricity=async(commandId:string)=>{
    const r=await a.finance({commandId,action:{type:'prepay-electricity',quantity:'1000000',expiresAtSimS:a.snapshot().simTimeS+2*dayS}},check());
    expect(BigInt(r.result.cashAfterMinor)).toBeLessThan(BigInt(r.result.cashBeforeMinor));
    expect(r.result.action).toMatchObject({type:'prepay-electricity',quantity:'1000000'});
   };
   await buyElectricity('campaign-first-electricity');
   const totals:bigint[]=[];
   async function runLeg(i:number){
    const templateId=legs[i], state=(await a.inspectManagement()).licensedRoutes!;
    const licence=await a.licensedRoute({eventId:'campaign-licence-'+i,type:'create',templateId,expectedRouteRevision:state.revision,
     name:'Freight leg '+i,color:'#123456'},check());
    const route=licence.result.registry.routes.find(x=>x.settings.name==='Freight leg '+i)!;
    await a.licensedRoute({eventId:'campaign-assignment-'+i,type:'assign',trainId,routeId:route.routeId,routeVersion:route.version,
     expectedRouteRevision:licence.result.routeRevision},check());
    const quoteId='campaign-quote-'+i, q=await a.quoteTrip({quoteId,trainId,templateId},check());
    const d=await a.dispatch({commandId:'campaign-dispatch-'+i,quoteId},check());
    const tripId=d.receipt.tripId, departure=a.snapshot().simTimeS;
    const held=findEnergyReservation(a.snapshot().state.energy,tripId);
    expect(held?.allocations.some(x=>x.unit==='Wh'&&BigInt(x.quantity)>0n)).toBe(true);
    expect(held?.closed).toBeNull();
    const live=(await a.inspectManagement()).rows.find(row=>row.trainId===trainId)!.trip!;
    expect(live.expectedArrivalSimS).toBeGreaterThan(departure);
    expect(a.arrivedTripIds()).not.toContain(tripId);
    await advanceTo(Math.floor((departure+live.expectedArrivalSimS)/2));
    expect(a.arrivedTripIds()).not.toContain(tripId);
    a=await funded.runtime.open(clone(a.snapshot()));
    await advanceTo(live.expectedArrivalSimS);
    expect(a.arrivedTripIds()).toContain(tripId);
    const command={commandId:'campaign-settlement-'+i,tripId};
    await a.settle(command,check());
    const closed=a.snapshot().state.revenue.records.find(x=>x.terms.tripId===tripId)!.closed!;
    const consumed=findEnergyReservation(a.snapshot().state.energy,tripId)?.closed;
    expect(consumed?.outcome).toBe('consumed');
    expect(consumed?.consumed.some(x=>x.unit==='Wh'&&BigInt(x.quantity)>0n)).toBe(true);
    expect(BigInt(consumed!.totalCostMinor)).toBeGreaterThan(0n);
    const gross=BigInt(closed.totals.cargoGrossMinor);
    expect(gross).toBeGreaterThan(0n);
    expect(gross).toBe(BigInt(q.quote.quote.expectedRevenueMinor));
    totals.push(gross);
    const terminal=check();
    expect((await a.settle(command,check())).replayed).toBe(true);
    expect(check()).toBe(terminal);
    const registry=(await a.inspectManagement()).licensedRoutes!;
    await a.licensedRoute({eventId:'campaign-unassignment-'+i,type:'unassign',trainId,routeId:route.routeId,routeVersion:route.version,expectedRouteRevision:registry.revision},check());
   }
   await runLeg(0);
   for(const days of [1,7,30,90,365]){
    await advanceTo(days*dayS);
    if(days===7){
     for(let i=1;i<legs.length;i++){
      await buyElectricity('campaign-electricity-'+i);
      await runLeg(i);
     }
    }
    const saved=a.snapshot();
    a=await funded.runtime.open(clone(saved));
    expect(check()).toBe(saved.checksum);
    const accounting=(await a.inspectFinance()).accounting;
    expect(accounting.balanceSheet.totalAssetsMinor).toBe(accounting.balanceSheet.totalLiabilitiesAndEquityMinor);
    expect(saved.state.revenue.records.filter(x=>x.closed&&BigInt(x.closed.totals.cargoGrossMinor)>0n)).toHaveLength(days===1?1:legs.length);
   }
   // After the four-leg loop, the later checkpoints validate saved industrial
   // and market evolution, not year-long continuous train operation.
   expect(totals).toHaveLength(legs.length);
  } finally {production.session.close();funded.session.close();}
 },120_000);
});
