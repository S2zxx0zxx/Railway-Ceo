import {describe,expect,it} from 'vitest';
import {findDemandTrip} from '../src/rail/economy/demand';
import {freightPayloadLimitKg} from '../src/rail/economy/freight-payload';
import {PRIVATE_FREIGHT_LOAD_REVISION,preparePrivateFreightLoads} from '../src/rail/guest/private-freight-load-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

const build = (versioned:boolean, richFixture=false) => createIndianPlayableScenario({
 companyName:'RC-19 India private play',seed:10,difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',
 ...(!richFixture?{economyStart:'starter-v2' as const}:{}),
 ...(versioned?{freightLoadRevision:PRIVATE_FREIGHT_LOAD_REVISION}:{}),
});
const templateId='csmt-ngp-freight--rc-fl-01';

describe('RC19 private freight volume policy activation',()=>{
 it('recognizes the calibrated commodity and model, never guesses missing dedicated freight data',async()=>{
  const loads=await preparePrivateFreightLoads();
  const load=loads('rc-fl-01','csmt-ngp-freight',true);
  expect(load).toMatchObject({schemaVersion:1,commodityId:'container-load',usableVolumeL:2_100_000,bulkDensityGPerM3:550_000,evidence:{classification:'CALIBRATED_GAME',sourceSha256:expect.stringMatching(/^[0-9a-f]{64}$/)}});
  expect(freightPayloadLimitKg(2_400_000,load)).toBe(1_155_000);
  expect(freightPayloadLimitKg(2_400_000,loads('rc-fl-01','dhn-tata-coal',true))).toBe(2_400_000);
  expect(()=>loads('unknown','csmt-ngp-freight',true)).toThrow('Missing trusted freight volume');
  expect(()=>loads('rc-fl-01','unknown',true)).toThrow('Missing trusted freight commodity');
 });

 it('keeps existing recipe and opening state while saving the new setup identity separately',async()=>{
  const [old,active,reconstructed]=await Promise.all([build(false),build(true),build(true)]);
  try{
   const loads=await preparePrivateFreightLoads();
   const freight=(s:typeof active)=>s.runtime.workerRecipe.config.templates.find(t=>t.id===templateId);
   expect(freight(old)).toBeDefined();
   expect(freight(old)).not.toHaveProperty('freightLoad');
   expect(freight(active)?.freightLoad).toEqual(loads('rc-fl-01','csmt-ngp-freight',true));
   expect(active.opening).toEqual(old.opening);
   expect(active.runtime.configurationSha256).not.toBe(old.runtime.configurationSha256);
   expect(active.runtime.configurationSha256).toBe(reconstructed.runtime.configurationSha256);
   const auth=await active.runtime.initialize(0,10,active.opening), initial=auth.snapshot();
   expect((await auth.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   expect((await auth.inspectManagement()).rows.map(x=>x.trainId)).toEqual(['trn-01']);
   expect((await reconstructed.runtime.open(initial)).snapshot()).toEqual(initial);
  }finally{old.session.close();active.session.close();reconstructed.session.close();}
 },15_000);

 it('locks the effective kg limit in the real private quote, booking, settlement and restart',async()=>{
  // Original funded setup is an explicit fixture: buying a freight train at day
  // zero is not permitted by the new-company opening cash.
  const sc=await build(true,true);
  try{
   const a=await sc.runtime.initialize(0,10,sc.opening);
   const checksum=()=>a.snapshot().checksum;
   const trainId='freight-1';
   await a.finance({commandId:'buy-freight',action:{type:'buy-train',trainId,modelId:'rc-fl-01',yardId:'yard-csmt-main'}},checksum());
   const registry=(await a.inspectManagement()).licensedRoutes!;
   const r=await a.licensedRoute({eventId:'license-cargo',type:'create',templateId,expectedRouteRevision:registry.revision,
    name:'Private cargo test',color:'#123456'},checksum());
   const route=r.result.registry.routes.find(x=>x.settings.name==='Private cargo test')!;
   await a.licensedRoute({eventId:'assign-cargo',type:'assign',routeId:route.routeId,routeVersion:route.version,
    expectedRouteRevision:r.result.routeRevision,trainId},checksum());
   await a.fleetCommand({commandId:'unpark-cargo',action:'unpark',trainId,yardId:null},checksum());
   const q=await a.quoteTrip({quoteId:'freight-quote',trainId,templateId},checksum());
   const d=await a.dispatch({commandId:'freight-dispatch',quoteId:q.quote.quote.id},checksum());
   const tripId=d.receipt.tripId,booking=findDemandTrip(a.snapshot().state.demand,tripId)!;
   expect(booking.cargoCapacityKg).toBe(1_155_000);
   expect(booking.claims[0].allocated).toBeGreaterThan(0);
   expect(booking.claims[0].allocated).toBeLessThanOrEqual(booking.cargoCapacityKg);
   const live=(await a.inspectManagement()).rows.find(x=>x.trainId===trainId)!.trip!;
   await a.advance(live.expectedArrivalSimS,500,checksum());
   await a.settle({commandId:'settle-cargo',tripId},checksum());
   const after=a.snapshot();
   const replay=await sc.runtime.open(JSON.parse(JSON.stringify(after)));
   const ledger=after.state.revenue.records.find(x=>x.terms.tripId===tripId)!;
   expect(ledger.closed?.evidence.cargo[0].deliveredKg).toBe(booking.claims[0].allocated);
   const locked=ledger.terms.cargo[0];
   const gross=BigInt(booking.claims[0].allocated)*BigInt(locked.paidDistanceM)*24_000n/1_000_000n;
   expect(gross).toBeGreaterThan(0n);
   expect(q.quote.quote.expectedRevenueMinor).toBe(String(gross));
   expect(ledger.closed?.totals.cargoGrossMinor).toBe(String(gross));
   expect(replay.snapshot().checksum).toBe(after.checksum);
  }finally{sc.session.close();}
 },15_000);
});
