import {appendFileSync} from 'node:fs';
import {findEnergyReservation} from '../src/rail/economy/energy';
import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';

const seed=20261130, dayS=86400, trainId='campaign-freight-01';
const legs=['csmt-ngp-freight--rc-fl-02','ngp-sbc-freight--rc-fl-02','sbc-ngp-freight--rc-fl-02','ngp-csmt-freight--rc-fl-02'];
const build=(funded:boolean)=>createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Active freight campaign',seed,difficulty:'easy',
 baseStationId:'s-csmt',starterModelId:'rc-dp-01',economyStart:funded?undefined:'starter-v2'});
const clone=<T>(input:T):T=>JSON.parse(JSON.stringify(input));

describe('RC19 production-recipe freight campaign',()=>{
 it('can acquire and dispatch a freight train using the normal starter ledger and licensed in-game credit',async()=>{
  const sc=await build(false);
  try{
   const a=await sc.runtime.initialize(0,seed,sc.opening),sum=()=>a.snapshot().checksum;
   expect((await a.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   await a.finance({commandId:'starter-term-finance',action:{type:'borrow-offer',offerId:'deccan-infra-bond',principalMinor:'2500000000'}},sum());
   await a.finance({commandId:'starter-working-capital',action:{type:'borrow-offer',offerId:'bharat-rail-term-loan',principalMinor:'250000000'}},sum());
   await a.finance({commandId:'starter-buy-freight',action:{type:'buy-train',trainId,modelId:'rc-fl-02',yardId:'yard-csmt-main'}},sum());
   await a.fleetCommand({commandId:'starter-freight-unpark',action:'unpark',trainId,yardId:null},sum());
   let m=await a.inspectManagement();
   const service=m.templates.find(t=>t.id===legs[0])!;
   const licence=await a.licensedRoute({eventId:'starter-freight-licence',type:'create',templateId:service.id,name:'Starter freight',color:'#123456',expectedRouteRevision:m.licensedRoutes!.revision},sum());
   const route=licence.result.registry.routes.find(x=>x.settings.name==='Starter freight')!;
   await a.licensedRoute({eventId:'starter-freight-assignment',type:'assign',routeId:route.routeId,routeVersion:route.version,trainId,expectedRouteRevision:licence.result.routeRevision},sum());
   const term=service.requirements.find(x=>x.unit==='Wh')!;
   const free=BigInt((await a.inspectFinance()).market!.inventory.inventory.find(x=>x.unit==='Wh')?.available??'0');
   if(BigInt(term.quantity)>free)await a.finance({commandId:'starter-freight-power',action:{type:'prepay-electricity',quantity:String(BigInt(term.quantity)-free),expiresAtSimS:2*dayS}},sum());
   const q=await a.quoteTrip({quoteId:'starter-freight-quote',trainId,templateId:service.id},sum());
   const d=await a.dispatch({commandId:'starter-freight-departure',quoteId:q.quote.quote.id},sum());
   m=await a.inspectManagement();
   const eta=m.rows.find(x=>x.trainId===trainId)!.trip!.expectedArrivalSimS;
   await a.advance(eta,500,sum());
   await a.settle({commandId:'starter-freight-settle',tripId:d.receipt.tripId},sum());
   const f=await a.inspectFinance(),ledger=f.accounting;
   expect(ledger.liquidityView.loans.filter(x=>x.status==='active')).toHaveLength(2);
   expect(ledger.balanceSheet.totalAssetsMinor).toBe(ledger.balanceSheet.totalLiabilitiesAndEquityMinor);
   expect(BigInt((await a.inspectManagement()).trips[0].revenue?.cargoGrossMinor??'0')).toBeGreaterThan(0n);
  }finally{sc.session.close();}
 },30000);
 it('keeps default opening certified; repeats the full freight circuit in an explicit funded fixture',async()=>{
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
   const openingCash=(await a.inspectFinance()).accounting.liquidityView.cashMinor;
   const advanceTo=async (target:number)=>{
    for(let i=0;i<40;i++){
     const out=await a.advance(target,120,check());
     if(out.complete){expect(a.snapshot().simTimeS).toBe(target);return;}
    }
    throw new Error('Freight campaign clock failed to reach '+target);
   };
   await a.finance({commandId:'campaign-buy-freight',action:buy},check());
   const postStartupCapexCash=(await a.inspectFinance()).accounting.liquidityView.cashMinor;
   expect(BigInt(postStartupCapexCash)).toBeLessThan(BigInt(openingCash));
   await a.fleetCommand({commandId:'campaign-unpark',action:'unpark',trainId,yardId:null},check());
   const buyElectricity=async(commandId:string,templateId:string)=>{
    const term=(await a.inspectManagement()).templates.find(t=>t.id===templateId)!.requirements.find(x=>x.unit==='Wh')!;
    const market=(await a.inspectFinance()).market!;
    const free=BigInt(market.inventory.inventory.find(x=>x.unit==='Wh')?.available??'0');
    const amount=BigInt(term.quantity)>free?BigInt(term.quantity)-free:1n;
    const quantity=String(amount);
    const r=await a.finance({commandId,action:{type:'prepay-electricity',quantity,expiresAtSimS:a.snapshot().simTimeS+2*dayS}},check());
    expect(BigInt(r.result.cashAfterMinor)).toBeLessThan(BigInt(r.result.cashBeforeMinor));
    expect(r.result.action).toMatchObject({type:'prepay-electricity',quantity});
   };
   await buyElectricity('campaign-first-electricity',legs[0]);
   const totals:bigint[]=[];
   async function runLeg(i:number){
    const leg=i%legs.length,templateId=legs[leg],name='Freight leg '+leg;
    let state=(await a.inspectManagement()).licensedRoutes!;
    if(!state.routes.some(x=>x.settings.name===name)){
     const licence=await a.licensedRoute({eventId:'campaign-licence-'+leg,type:'create',templateId,expectedRouteRevision:state.revision,
      name,color:'#123456'},check());
     state=licence.result.registry;
    }
    const route=state.routes.find(x=>x.settings.name===name)!;
    await a.licensedRoute({eventId:'campaign-assignment-'+i,type:'assign',trainId,routeId:route.routeId,routeVersion:route.version,
     expectedRouteRevision:state.revision},check());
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
    if(i<legs.length) a=await funded.runtime.open(clone(a.snapshot()));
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
    const variableCost=BigInt(q.quote.quote.expectedCostMinor);
    expect(variableCost).toBeGreaterThan(0n);
    expect(gross).toBeGreaterThan(variableCost);
    expect(gross).toBeLessThan(variableCost*4n);
    if(i<legs.length&&process.env.RAILWAY_CAMPAIGN_EVIDENCE)appendFileSync(process.env.RAILWAY_CAMPAIGN_EVIDENCE,JSON.stringify({leg:templateId,grossMinor:String(gross),costMinor:q.quote.quote.expectedCostMinor,deliveredKg:closed.evidence.cargo[0].deliveredKg})+'\n');
    totals.push(gross);
    const terminal=check();
    expect((await a.settle(command,check())).replayed).toBe(true);
    expect(check()).toBe(terminal);
    const registry=(await a.inspectManagement()).licensedRoutes!;
    await a.licensedRoute({eventId:'campaign-unassignment-'+i,type:'unassign',trainId,routeId:route.routeId,routeVersion:route.version,expectedRouteRevision:registry.revision},check());
   }
   await runLeg(0);
   let seq=1, nextCycle=27;
   const cycle=async()=>{
    const started=a.snapshot().simTimeS;
    await a.fleetCommand({commandId:'service-park-'+seq,action:'park',trainId,yardId:'yard-csmt-main'},check());
    await a.fleetCommand({commandId:'service-begin-'+seq,action:'service',trainId,yardId:null},check());
    const done=a.snapshot().pendingEvents.find(x=>x.kind==='fleet.complete')!;
    await advanceTo(done.simTimeS);
    await a.fleetCommand({commandId:'service-unpark-'+seq,action:'unpark',trainId,yardId:null},check());
    for(let i=0;i<legs.length;i++){
     await buyElectricity('campaign-electricity-'+seq,legs[seq%legs.length]);
     await runLeg(seq++);
    }
    expect(a.snapshot().simTimeS-started).toBeLessThan(3*dayS);
   };
   let prior=0;
   for(const days of [1,7,30,90,365]){
    if(days===7){
     await advanceTo(3*dayS);
     for(;seq<legs.length;seq++){
      await buyElectricity('campaign-electricity-'+seq,legs[seq%legs.length]);
      await runLeg(seq);
     }
    }
    while(nextCycle<=days-3){
     await advanceTo(nextCycle*dayS);
     await cycle();
     nextCycle+=28;
    }
    await advanceTo(days*dayS);
    const saved=a.snapshot();
    a=await funded.runtime.open(clone(saved));
    expect(check()).toBe(saved.checksum);
    const finance=await a.inspectFinance(),accounting=finance.accounting;
    expect(accounting.balanceSheet.totalAssetsMinor).toBe(accounting.balanceSheet.totalLiabilitiesAndEquityMinor);
    expect(accounting.liquidityView.reservedCashMinor).toBe('0');
    expect(saved.state.revenue.records.filter(x=>x.closed&&BigInt(x.closed.totals.cargoGrossMinor)>0n)).toHaveLength(seq);
    expect(seq).toBeGreaterThan(prior);prior=seq;
    if(process.env.RAILWAY_CAMPAIGN_EVIDENCE)appendFileSync(process.env.RAILWAY_CAMPAIGN_EVIDENCE,JSON.stringify({mode:'funded-electric-freight',days,trips:seq,cash:accounting.liquidityView.cashMinor,openingCash,postStartupCapexCash,cashChangeAfterStartupCapexMinor:String(BigInt(accounting.liquidityView.cashMinor)-BigInt(postStartupCapexCash)),accountingProfitMinor:accounting.accountingProfitMinor,operatingCostsMinor:accounting.operatingCostsMinor,revenueMinor:accounting.revenueMinor,debtMinor:finance.loanPayoff.totalPayoffMinor,checksum:saved.checksum,configurationSha256:funded.runtime.configurationSha256})+'\n');
    if(days===365){
     expect(BigInt(accounting.accountingProfitMinor)).toBeGreaterThan(0n);
     // Liquidity from operating a funded fixture is measured after the one
     // initial train acquisition, not before. Keep both balances in evidence.
     expect(BigInt(accounting.liquidityView.cashMinor)).toBeGreaterThan(BigInt(postStartupCapexCash));
    }
   }
   expect(totals).toHaveLength(52);
  } finally {production.session.close();funded.session.close();}
 },240_000);
});
