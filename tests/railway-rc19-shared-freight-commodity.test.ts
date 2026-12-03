import {describe,expect,it} from 'vitest';
import {findDemandBucket,findDemandTrip} from '../src/rail/economy/demand';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {prepareSharedPrivateFreightLoads,PRIVATE_FREIGHT_LOAD_REVISION,PRIVATE_SHARED_FREIGHT_LOAD_REVISION,PRIVATE_FREIGHT_COHORT_REVISION} from '../src/rail/guest/private-freight-load-policy';

const dedicated='ngp-sbc-freight--rc-fl-02',mixed='ngp-sbc--rc-du-01',bucketId='od-f-ngp-sbc';
const departments=[
 {id:'ngp-sbc-freight',origin:'s-ngp',destination:'s-sbc'},
 {id:'dhn-tata-coal',origin:'s-dhn',destination:'s-tata'},
];
const base={companyName:'RC19 shared industrial OD',difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',seed:10,
 freightCohortRevision:PRIVATE_FREIGHT_COHORT_REVISION} as const;

describe('RC19 shared industrial OD commodity',()=>{
 it('maps by directed OD without replacing unrelated parcels or trusting duplicate/conflicting authorities',async()=>{
  const bind=await prepareSharedPrivateFreightLoads(departments);
  const bindReverse=await prepareSharedPrivateFreightLoads([...departments].reverse());
  const mixedLoad=bind('rc-du-01','ngp-sbc',false,'s-ngp','s-sbc');
  expect(mixedLoad).toMatchObject({commodityId:'container-load',bulkDensityGPerM3:550_000,usableVolumeL:550_000});
  expect(bindReverse('rc-du-01','ngp-sbc',false,'s-ngp','s-sbc')).toEqual(mixedLoad);
  expect(bind('rc-du-01','sbc-ngp',false,'s-sbc','s-ngp')).toMatchObject({commodityId:'express-parcels',bulkDensityGPerM3:320_000});
  expect(()=>bind('rc-fl-01','ngp-sbc-freight',true,'s-sbc','s-ngp')).toThrow('does not match trusted directed OD');
  await expect(prepareSharedPrivateFreightLoads([departments[0],departments[0]])).rejects.toThrow('Duplicate industrial corridor');
  await expect(prepareSharedPrivateFreightLoads([departments[0],{...departments[0],id:departments[1].id}]))
   .rejects.toThrow('Conflicting industrial commodity authorities');
 });
 it('keeps bulk-v1 save configuration distinct, and opens the new version with the same assets and cash',async()=>{
  const [v1,v2]=await Promise.all([
   createIndianPlayableScenario({...base,economyStart:'starter-v2',freightLoadRevision:PRIVATE_FREIGHT_LOAD_REVISION}),
   createIndianPlayableScenario({...base,economyStart:'starter-v2',freightLoadRevision:PRIVATE_SHARED_FREIGHT_LOAD_REVISION}),
  ]);
  try{
   const policy=(s:typeof v1,id:string)=>s.runtime.workerRecipe.config.templates.find(t=>t.id===id)!;
   expect(policy(v1,mixed).freightLoad?.commodityId).toBe('express-parcels');
   const d=policy(v2,dedicated),m=policy(v2,mixed);
   expect(d.freightLoad?.commodityId).toBe('container-load');
   expect(m.freightLoad?.commodityId).toBe(d.freightLoad?.commodityId);
   expect(m.claims.find(c=>c.pricing.kind==='freight')?.bucketId).toBe(bucketId);
   expect(d.claims.find(c=>c.pricing.kind==='freight')?.bucketId).toBe(bucketId);
   const old=await v1.runtime.initialize(0,10,v1.opening),a=await v2.runtime.initialize(0,10,v2.opening);
   expect(v2.opening).toEqual(v1.opening);
   expect((await a.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   expect((await a.inspectManagement()).rows.map(t=>t.trainId)).toEqual(['trn-01']);
   expect((await v1.runtime.open(JSON.parse(JSON.stringify(old.snapshot())))).snapshot().checksum).toBe(old.snapshot().checksum);
   await expect(v2.runtime.open(JSON.parse(JSON.stringify(old.snapshot())))).rejects.toThrow();
  }finally{v1.session.close();v2.session.close();}
 },15_000);

 it('books and delivers common stock across mixed and dedicated private dispatches',async()=>{
  const sc=await createIndianPlayableScenario({...base,freightLoadRevision:PRIVATE_SHARED_FREIGHT_LOAD_REVISION});
  try{
   const a=await sc.runtime.initialize(0,10,sc.opening);
   const sum=()=>a.snapshot().checksum;
   const trains=[
    {id:'dedicated-train',model:'rc-fl-02',yard:'yard-csmt-main',inbound:'csmt-ngp-freight--rc-fl-02',outbound:dedicated},
    {id:'mixed-train',model:'rc-du-01',yard:'yard-sbc-main',inbound:'sbc-ngp--rc-du-01',outbound:mixed},
   ];
   const revision=async()=>(await a.inspectManagement()).licensedRoutes!.revision;
   for(const t of trains)await a.finance({commandId:'buy-'+t.id,action:{type:'buy-train',trainId:t.id,modelId:t.model,yardId:t.yard}},sum());
   const register=async(t:typeof trains[number],templateId:string,label:string)=>{
    const registration=await a.licensedRoute({eventId:'create-'+label,type:'create',name:label,color:'#123456',templateId,
     expectedRouteRevision:await revision()},sum());
    const route=registration.result.registry.routes.find(r=>r.settings.name===label)!;
    const {routeId,version:routeVersion}=route;
    await a.licensedRoute({eventId:'assign-'+label,type:'assign',routeId,routeVersion,
     trainId:t.id,expectedRouteRevision:registration.result.routeRevision},sum());
    const row=(await a.inspectManagement()).rows.find(r=>r.trainId===t.id)!;
    if(row.yardId)await a.fleetCommand({commandId:'unpark-'+label,action:'unpark',trainId:t.id,yardId:null},sum());
    return {label,trainId:t.id,routeId,routeVersion,templateId};
   };
   const book=async(t:Awaited<ReturnType<typeof register>>)=>{
    const {label,trainId,templateId}=t;
    const q=await a.quoteTrip({quoteId:'quote-'+label,trainId,templateId},sum());
    const d=await a.dispatch({commandId:'depart-'+label,quoteId:q.quote.quote.id},sum());
    const arrival=(await a.inspectManagement()).rows.find(x=>x.trainId===trainId)?.trip!.expectedArrivalSimS;
    return {...t,tripId:d.receipt.tripId,arrival:arrival!};
   };
   const finish=async(t:Awaited<ReturnType<typeof book>>,unassign=true)=>{
    if(a.snapshot().simTimeS<t.arrival)await a.advance(t.arrival,500,sum());
    await a.settle({commandId:'settle-'+t.label,tripId:t.tripId},sum());
    if(unassign)await a.licensedRoute({eventId:'unassign-'+t.label,type:'unassign',routeId:t.routeId,routeVersion:t.routeVersion,
     expectedRouteRevision:await revision(),trainId:t.trainId},sum());
   };
   for(const t of trains)await finish(await book(await register(t,t.inbound,'Inbound-'+t.id)));
   const pureSetup=await register(trains[0],trains[0].outbound,'Outbound-dedicated');
   const mixSetup=await register(trains[1],trains[1].outbound,'Outbound-mixed');
   const pure=await book(pureSetup);
   await a.advance(a.snapshot().simTimeS,500,sum());
   const multi=await book(mixSetup);
   const bookRows=[pure,multi].map(t=>findDemandTrip(a.snapshot().state.demand,t.tripId)!);
   expect(bookRows.map(b=>b.cargoCapacityKg)).toEqual([1_430_000,302_500]);
   const cargo=bookRows.map(b=>b.claims.find(c=>c.bucketId===bucketId)!.allocated);
   expect(cargo.every(q=>q>0)).toBe(true);
   const booked=findDemandBucket(a.snapshot().state.demand,bucketId)!.bucket;
   expect(booked.reserved).toBe(cargo[0]+cargo[1]);
   expect(booked.available+booked.reserved).toBe(booked.total);
   for(const t of [pure,multi].sort((x,y)=>x.arrival-y.arrival))await finish(t,false);
   const settled=findDemandBucket(a.snapshot().state.demand,bucketId)!.bucket;
   expect(settled).toMatchObject({reserved:0,served:booked.reserved,available:booked.available});
   for(const [i,t] of [pure,multi].entries()){
    const ledger=a.snapshot().state.revenue.records.find(x=>x.terms.tripId===t.tripId)!;
    expect(ledger.closed?.evidence.cargo[0].deliveredKg).toBe(cargo[i]);
    expect(BigInt(ledger.closed?.totals.cargoGrossMinor??'0')).toBeGreaterThan(0n);
   }
   const q=await sc.runtime.open(JSON.parse(JSON.stringify(a.snapshot())));
   expect(q.snapshot().checksum).toBe(a.snapshot().checksum);
  }finally{sc.session.close();}
 },20_000);
});
