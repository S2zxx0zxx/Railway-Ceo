import {describe,expect,it} from 'vitest';
import {createDemandBook,findDemandBucket,findDemandTrip,materializeDemandCohorts,recurringFreightCohort} from '../src/rail/economy/demand';
import {PRIVATE_FREIGHT_COHORT_REVISION,PRIVATE_FREIGHT_LOAD_REVISION} from '../src/rail/guest/private-freight-load-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

const origin='s-csmt',destination='s-ngp',anchorId='od-f-csmt-ngp',nextId='freight-cohort:od-f-csmt-ngp:1';
const templateId='csmt-ngp-freight--rc-fl-01';
const period=120*86_400;
const choice={companyName:'RC-19 industrial window',seed:10,difficulty:'easy',baseStationId:origin,starterModelId:'rc-dp-01',
 freightLoadRevision:PRIVATE_FREIGHT_LOAD_REVISION,freightCohortRevision:PRIVATE_FREIGHT_COHORT_REVISION} as const;
const clone=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
const anchorInput={kind:'freight',bucket:{id:anchorId,origin,destination,
 intervalStartS:0,intervalEndS:period,total:100,available:100,reserved:0,served:0}};
describe('RC19 private recurring industrial cohorts',()=>{
 it('derives only the requested cohort and refuses conflicting existing balances or candidates',()=>{
  const base=createDemandBook([anchorInput]),anchor=base.buckets[0];
  expect(recurringFreightCohort(base,anchor,period-1)).toEqual({row:anchor,existing:true});
  const a=recurringFreightCohort(base,anchor,period);
  expect(a).toEqual({existing:false,row:{...anchorInput,bucket:{...anchorInput.bucket,id:nextId,intervalStartS:period,intervalEndS:period*2}}});
  const later=recurringFreightCohort(base,anchor,period*4+22);
  expect(later.row.bucket.id).toBe('freight-cohort:od-f-csmt-ngp:4');
  const next=materializeDemandCohorts(base,[a.row,a.row]);
  expect(next.revision).toBe(1);
  expect(next.buckets).toHaveLength(2);
  expect(recurringFreightCohort(next,anchor,period)).toEqual({row:a.row,existing:true});
  const wrong={...a.row,bucket:{...a.row.bucket,total:50,available:50}};
  expect(()=>materializeDemandCohorts(base,[a.row,wrong])).toThrow('conflicting demand cohort');
  expect(()=>recurringFreightCohort(createDemandBook([anchorInput,wrong]),anchor,period)).toThrow('conflicts with anchor');
 });

 it('locks old/new cohorts at day 120, settles kilograms independently and restores identical receipts',async()=>{
  // The original funded QA setup lets the test purchase two locomotives;
  // private starter-v2 opening policy remains separately verified below.
  const sc=await createIndianPlayableScenario(choice);
  try{
   const a=await sc.runtime.initialize(0,10,sc.opening);
   const checksum=()=>a.snapshot().checksum;
   const reach=async(target:number)=>{
    for(let i=0;a.snapshot().simTimeS<target&&i<120;i++)await a.advance(target,500,checksum());
    expect(a.snapshot().simTimeS).toBe(target);
   };
   await reach(period-800);
   for(const id of ['old-freight','new-freight']){
    await a.finance({commandId:'buy-'+id,action:{type:'buy-train',trainId:id,modelId:'rc-fl-01',yardId:'yard-csmt-main'}},checksum());
   }
   const registry=(await a.inspectManagement()).licensedRoutes!;
   const r=await a.licensedRoute({eventId:'license-cargo',type:'create',templateId,expectedRouteRevision:registry.revision,
    name:'Industrial era hauling',color:'#123456'},checksum());
   const route=r.result.registry.routes.find(x=>x.settings.name==='Industrial era hauling')!;
   let revision=r.result.routeRevision;
   for(const id of ['old-freight','new-freight']){
    const assigned=await a.licensedRoute({eventId:'assign-'+id,type:'assign',routeId:route.routeId,routeVersion:route.version,
      expectedRouteRevision:revision,trainId:id},checksum());
    revision=assigned.result.routeRevision;
    await a.fleetCommand({commandId:'unpark-'+id,action:'unpark',trainId:id,yardId:null},checksum());
   }
   const dispatch=async(id:string)=>{
    const quote=await a.quoteTrip({quoteId:'quote-'+id,trainId:id,templateId},checksum());
    const d=await a.dispatch({commandId:'dispatch-'+id,quoteId:quote.quote.quote.id},checksum());
    return d.receipt.tripId;
   };

   const openingDemand=findDemandBucket(a.snapshot().state.demand,anchorId)!.bucket.total;
   await reach(period-601);
   const oldTripId=await dispatch('old-freight');
   const old=findDemandTrip(a.snapshot().state.demand,oldTripId)!;
   expect(old.claims[0].bucketId).toBe(anchorId);
   expect(old.claims[0].allocated).toBeGreaterThan(0);
   await reach(period-300);
   const wrongWindow=await a.quoteTrip({quoteId:'old-window-quote',trainId:'new-freight',templateId},checksum());
   expect(wrongWindow.quote.quote.demandBucketIds).toEqual([anchorId]);
   await reach(period);
   const staleGuard=checksum();
   await expect(a.dispatch({commandId:'stale-window-dispatch',quoteId:wrongWindow.quote.quote.id},staleGuard)).rejects.toThrow();
   expect(checksum()).toBe(staleGuard);
   expect(findDemandBucket(a.snapshot().state.demand,nextId)).toBeUndefined();
   const before=checksum();
   const q=await a.quoteTrip({quoteId:'quote-new-freight',trainId:'new-freight',templateId},checksum());
   expect(q.quote.quote.demandBucketIds).toEqual([nextId]);
   expect(checksum()).toBe(before);
   const d=await a.dispatch({commandId:'dispatch-new-freight',quoteId:q.quote.quote.id},checksum());
   const newTripId=d.receipt.tripId;
   const newer=findDemandTrip(a.snapshot().state.demand,newTripId)!;
   expect(newer.claims[0].bucketId).toBe(nextId);
   const bucket=(id:string)=>findDemandBucket(a.snapshot().state.demand,id)?.bucket;
   expect(bucket(anchorId)).toMatchObject({total:openingDemand,reserved:old.claims[0].allocated,served:0});
   expect(bucket(nextId)).toMatchObject({total:openingDemand,reserved:newer.claims[0].allocated,served:0});
   const bestArrival=(await a.inspectManagement()).rows.filter(x=>['old-freight','new-freight'].includes(x.trainId)).map(x=>x.trip!.expectedArrivalSimS);
   await reach(Math.max(...bestArrival));
   for(const [id,command] of [[oldTripId,'old-close'],[newTripId,'new-close']])await a.settle({commandId:command,tripId:id},checksum());
   const after=a.snapshot();
   expect(bucket(anchorId)).toMatchObject({available:openingDemand-old.claims[0].allocated,reserved:0,served:old.claims[0].allocated});
   expect(bucket(nextId)).toMatchObject({available:openingDemand-newer.claims[0].allocated,reserved:0,served:newer.claims[0].allocated});
   const replay=await sc.runtime.open(clone(after));
   expect(replay.snapshot().checksum).toBe(after.checksum);
   expect((await replay.settle({commandId:'new-close',tripId:newTripId},after.checksum)).replayed).toBe(true);
   expect(replay.snapshot().checksum).toBe(after.checksum);
  }finally{sc.session.close();}
 },30_000);

 it('selects only configured industrial OD pairs and preserves legacy/default startup identities',async()=>{
  const legacy=await createIndianPlayableScenario({...choice,freightCohortRevision:undefined,economyStart:'starter-v2'});
  const enabled=await createIndianPlayableScenario({...choice,economyStart:'starter-v2'});
  try {
   expect(legacy.runtime.workerRecipe.config).not.toHaveProperty('recurringFreight');
   expect(enabled.runtime.workerRecipe.config.recurringFreight?.anchorBucketIds)
    .toEqual(['od-f-csmt-ngp','od-f-dhn-tata','od-f-ngp-sbc','od-f-tata-bsp']);
   expect(enabled.opening).toEqual(legacy.opening);
   expect(enabled.runtime.configurationSha256).not.toBe(legacy.runtime.configurationSha256);
   const a=await enabled.runtime.initialize(0,10,enabled.opening);
   expect((await a.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   expect((await a.inspectManagement()).rows.map(x=>x.trainId)).toEqual(['trn-01']);
  }finally{legacy.session.close();enabled.session.close();}
 },15_000);
});
