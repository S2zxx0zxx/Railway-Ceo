import {describe,expect,it} from 'vitest';
import {createPrivateFarePolicy,privateCampaignPassengerFare,privateCampaignFreightTariff,PRIVATE_FULL_COST_FARE_REVISION,PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION,PRIVATE_TARIFF_FARE_POLICY_REVISION,usesPrivateCalibratedTariff} from '../src/rail/guest/private-fare-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {prepareDispatch} from '../src/rail/dispatch';
import {prepareMovement} from '../src/rail/movement';
import {RailGraph} from '../src/rail/graph';
import {RollingStockCatalog} from '../src/rail/catalog';
import {calculateCargoRevenue,calculateFare,findRevenueRecord} from '../src/rail/economy/revenue';
import {pricingDemandFactors,selectDispatchPricing} from '../src/rail/economy/fare-candidates';

const seed=20261203;
async function runtime(sc:Awaited<ReturnType<typeof createIndianPlayableScenario>>,difficulty:'easy'|'realism'){
 const r=sc.runtime.workerRecipe;
 const graph=new RailGraph(r.graph),catalog=await RollingStockCatalog.prepare(r.catalog,r.reviewedEvidence);
 const m=r.movement, move=await prepareMovement(graph,catalog,m.infrastructure,m.plans,m.roster,m.limits);
 return prepareDispatch(graph,catalog,move,{...r.config,templates:r.config.templates.map(t=>{
  const mp=move.plans.find(p=>p.id===t.movementPlanId)!;
  const dynamicPricing=createPrivateFarePolicy({claims:t.claims,distanceM:mp.distanceM,referenceTimeS:mp.durationS,
   tripVariableCostMinor:t.expectedCostMinor,passengerRefundMinor:difficulty==='easy'?'2000':'4500',difficulty});
  return dynamicPricing?{...t,dynamicPricing}:t;
 })},r.lifecycle??undefined,r.fleet??undefined,r.ipoEligibilityPolicy);
}
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));

describe('RC20 private game fare calibration and authority',()=>{
 it('re-centers only the new Easy campaign fare, including the cap without changing old schedules or freight',()=>{
  const prior=Object.freeze({baseMinor:'2500',rateMinorPerKm:'130',discountBps:0,capMinor:'240000'});
  expect(privateCampaignPassengerFare(prior,'easy',undefined)).toBe(prior);
  expect(privateCampaignPassengerFare(prior,'easy',PRIVATE_TARIFF_FARE_POLICY_REVISION)).toBe(prior);
  expect(privateCampaignPassengerFare(prior,'realism',PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION)).toBe(prior);
  expect(privateCampaignPassengerFare(prior,'easy',PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION)).toEqual({baseMinor:'3250',rateMinorPerKm:'169',discountBps:0,capMinor:'312000'});
  expect(usesPrivateCalibratedTariff(PRIVATE_TARIFF_FARE_POLICY_REVISION)).toBe(true);
  expect(usesPrivateCalibratedTariff(PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION)).toBe(true);
  expect(privateCampaignPassengerFare(prior,'easy',PRIVATE_FULL_COST_FARE_REVISION)).toEqual(privateCampaignPassengerFare(prior,'easy',PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION));
  expect(privateCampaignFreightTariff('easy',PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION).rateMinorPerTonneKm).toBe('216');
  expect(privateCampaignFreightTariff('realism',PRIVATE_FULL_COST_FARE_REVISION).rateMinorPerTonneKm).toBe('173');
  expect(privateCampaignFreightTariff('easy',PRIVATE_FULL_COST_FARE_REVISION).rateMinorPerTonneKm).toBe('230');
 });
 it('locks constrained price windows, original route cost, units, and demand sensitivity',()=>{
  const claims=[
   {bucketId:'od-p-a-b',requested:1000,pricing:{kind:'passenger',classId:'std',policy:{baseMinor:'10000',rateMinorPerKm:'0',discountBps:0,capMinor:'10200'}}},
   {bucketId:'od-f-a-b',requested:10000,pricing:{kind:'freight',rateMinorPerTonneKm:'12000',serviceFactorBps:8000}},
  ];
  const p=createPrivateFarePolicy({claims,distanceM:10000,referenceTimeS:1000,
    tripVariableCostMinor:'20000',passengerRefundMinor:'9700',difficulty:'realism'})!;
  expect(p.provenance).toBe('CALIBRATED_GAME');
  expect(p.tripVariableCostMinor).toBe('20000');
  expect(p.responses.map(x=>[x.floorUnitPriceMinor,x.referenceUnitPriceMinor,x.ceilingUnitPriceMinor])).toEqual([
   ['9700','10000','10200'],['9216','9600','9984'],
  ]);
  expect(p.candidates).toHaveLength(9);
  const demand=claims.map(c=>({bucketId:c.bucketId,distanceM:10000,kind:c.pricing.kind as 'passenger'|'freight',requested:c.requested}));
  const peak=selectDispatchPricing(p,demand,1000,request=>({book:request,allocated:new Map([...request].map(([id,x])=>[id,Math.min(id.includes('-p-')?30:300,x)]))}),{simTimeS:0,conditionBps:10000});
  expect(peak.prices.get('od-p-a-b')).toMatchObject({policy:{baseMinor:'10200'}});
  expect(peak.prices.get('od-f-a-b')).toMatchObject({rateMinorPerTonneKm:'12480'});
  const free=selectDispatchPricing(p,demand,1000,request=>({book:request,allocated:request}),{simTimeS:0,conditionBps:10000});
  expect(free.prices.get('od-p-a-b')).toMatchObject({policy:{baseMinor:'10000'}});
  const slow=selectDispatchPricing(p,demand,1120,request=>({book:request,allocated:request}),{simTimeS:0,conditionBps:10000});
  expect(slow.book.get('od-p-a-b')).toBeLessThan(free.book.get('od-p-a-b')!);
  expect(slow.book.get('od-f-a-b')).toBeLessThan(free.book.get('od-f-a-b')!);
  const year=365*86400, month=7*year/12;
  expect(pricingDemandFactors(p,'passenger',{simTimeS:month-1,conditionBps:4000})).toEqual({seasonBps:9600,qualityBps:9100});
  expect(pricingDemandFactors(p,'passenger',{simTimeS:month,conditionBps:4000})).toEqual({seasonBps:9700,qualityBps:9100});
  expect(pricingDemandFactors(p,'freight',{simTimeS:year,conditionBps:4000})).toEqual({seasonBps:9700,qualityBps:9700});
  const diminished=selectDispatchPricing(p,demand,1000,request=>({book:request,allocated:request}),{simTimeS:month,conditionBps:4000});
  expect(diminished.book.get('od-p-a-b')).toBeLessThan(free.book.get('od-p-a-b')!);
  expect(()=>selectDispatchPricing(p,demand,1000,request=>({book:request,allocated:request}))).toThrow('requires authoritative simulation and train state');
 });
 it.each(['easy','realism'] as const)('locks actual %s startup passenger terms without rewriting legacy opening',async difficulty=>{
  const sc=await createIndianPlayableScenario({companyName:'RC20 policy',seed,difficulty,baseStationId:'s-csmt',starterModelId:'rc-dp-01',economyStart:'starter-v2'});
  try {
   const rt=await runtime(sc,difficulty), a=await rt.initialize(0,seed,sc.opening), before=a.snapshot();
   expect((await a.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   expect((await a.inspectManagement()).rows.map(r=>r.trainId)).toEqual([sc.starterTrainId]);
   expect(rt.configurationSha256).not.toBe(sc.runtime.configurationSha256);
   const configured=rt.workerRecipe.config.templates.filter(t=>t.dynamicPricing);
   expect(configured.length).toBeGreaterThan(20);
   expect(configured.some(t=>t.claims.some(c=>c.pricing.kind==='freight'))).toBe(true);
   expect(configured.every(t=>!t.serviceId.startsWith('r36:relocation:'))).toBe(true);
   const offer=await a.quoteTrip({quoteId:'first-priced',trainId:sc.starterTrainId,templateId:sc.starterTemplateId},before.checksum);
   expect(a.snapshot()).toEqual(before);
   const manual=await rt.open(clone(before)), licence=(await manual.inspectManagement()).licensedRoutes!;
   const assignment=licence.assignments.find(x=>x.trainId===sc.starterTrainId)!;
   const route=licence.routes.find(x=>x.routeId===assignment.routeId)!;
   expect(route.settings.fares).toHaveLength(1);
   const classId=route.settings.fares[0].classId, manualFare={baseMinor:'12345',rateMinorPerKm:'0',discountBps:0,capMinor:'12345'};
   const drop=await manual.licensedRoute({eventId:'manual-unassign',type:'unassign',routeId:route.routeId,routeVersion:route.version,
    expectedRouteRevision:licence.revision,trainId:sc.starterTrainId},manual.snapshot().checksum);
   const edited=await manual.licensedRoute({eventId:'manual-fare',type:'edit',templateId:sc.starterTemplateId,expectedRouteRevision:drop.result.routeRevision,
    name:route.settings.name,color:'#123456',fares:[{classId,policy:manualFare}]},manual.snapshot().checksum);
   const nextRoute=edited.result.registry.routes.find(x=>x.routeId===route.routeId)!;
   await manual.licensedRoute({eventId:'manual-assign',type:'assign',routeId:route.routeId,routeVersion:nextRoute.version,
    expectedRouteRevision:edited.result.routeRevision,trainId:sc.starterTrainId},manual.snapshot().checksum);
   await manual.quoteTrip({quoteId:'manual-priced',trainId:sc.starterTrainId,templateId:sc.starterTemplateId},manual.snapshot().checksum);
   const manualReceipt=await manual.dispatch({commandId:'manual-depart',quoteId:'manual-priced'},manual.snapshot().checksum);
   expect(findRevenueRecord(manual.snapshot().state.revenue,manualReceipt.receipt.tripId)?.terms.passengers[0].policy).toEqual(manualFare);
   const receipt=await a.dispatch({commandId:'priced-depart',quoteId:'first-priced'},before.checksum);
   const tripId=receipt.receipt.tripId, locked=findRevenueRecord(a.snapshot().state.revenue,tripId)!;
   const total=locked.terms.passengers.reduce((n,p)=>n+BigInt(p.quantity)*BigInt(calculateFare({distanceM:locked.terms.segmentDistancesM.reduce((sum,x)=>sum+x,0),policy:p.policy})),0n);
   expect(total.toString()).toBe(offer.quote.quote.expectedRevenueMinor);
   const restart=await rt.open(clone(a.snapshot()));
   await restart.advance(locked.terms.promisedDurationS,500,restart.snapshot().checksum);
   await restart.settle({commandId:'priced-arrival',tripId},restart.snapshot().checksum);
   const record=findRevenueRecord(restart.snapshot().state.revenue,tripId)!;
   expect(record.closed?.totals.passengerGrossMinor).toBe(total.toString());
   const fin=(await restart.inspectFinance()).accounting;
   expect(fin.balanceSheet.totalAssetsMinor).toBe(fin.balanceSheet.totalLiabilitiesAndEquityMinor);
   expect((await restart.settle({commandId:'priced-arrival',tripId},restart.snapshot().checksum)).replayed).toBe(true);
   expect(await sc.runtime.open(clone((await sc.runtime.initialize(0,seed,sc.opening)).snapshot()))).toBeDefined();
  } finally {sc.session.close();}
 },30000);
 it('prices actual freight contracts, preserves the locked rate after arrival and restart',async()=>{
  const sc=await createIndianPlayableScenario({companyName:'RC20 freight',seed,difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01'});
  try{
   const rt=await runtime(sc,'easy'),a=await rt.initialize(0,seed,sc.opening);
   const check=()=>a.snapshot().checksum, trainId='fare-freight', templateId='csmt-ngp-freight--rc-fl-01';
   await a.finance({commandId:'freight-owned',action:{type:'buy-train',trainId,modelId:'rc-fl-01',yardId:'yard-csmt-main'}},check());
   const current=(await a.inspectManagement()).licensedRoutes!;
   const r=await a.licensedRoute({eventId:'lic-freight',type:'create',templateId,expectedRouteRevision:current.revision,name:'RC20 Freight',color:'#123456'},check());
   const route=r.result.registry.routes.find(x=>x.settings.name==='RC20 Freight')!;
   await a.licensedRoute({eventId:'assign-freight',type:'assign',trainId,routeId:route.routeId,routeVersion:route.version,expectedRouteRevision:r.result.routeRevision},check());
   await a.fleetCommand({commandId:'unpark-freight',action:'unpark',trainId,yardId:null},check());
   const q=await a.quoteTrip({quoteId:'q-fare-freight',trainId,templateId},check());
   const d=await a.dispatch({commandId:'d-fare-freight',quoteId:'q-fare-freight'},check());
   const tripId=d.receipt.tripId, row=findRevenueRecord(a.snapshot().state.revenue,tripId)!;
   const c=row.terms.cargo[0];
   expect(BigInt(c.rateMinorPerTonneKm)).toBeGreaterThanOrEqual(23040n);
   expect(BigInt(c.rateMinorPerTonneKm)).toBeLessThanOrEqual(24960n);
   const expected=calculateCargoRevenue({deliveredKg:c.massKg,paidDistanceM:c.paidDistanceM,rateMinorPerTonneKm:c.rateMinorPerTonneKm,serviceFactorBps:c.serviceFactorBps});
   expect(expected).toBe(q.quote.quote.expectedRevenueMinor);
   const reopened=await rt.open(clone(a.snapshot()));
   await reopened.advance(row.terms.promisedDurationS,500,reopened.snapshot().checksum);
   await reopened.settle({commandId:'c-fare-freight',tripId},reopened.snapshot().checksum);
   expect(findRevenueRecord(reopened.snapshot().state.revenue,tripId)?.closed?.totals.cargoGrossMinor).toBe(expected);
  }finally{sc.session.close();}
 },30000);
});
