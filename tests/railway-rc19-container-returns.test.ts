import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {PRIVATE_FREIGHT_COHORT_REVISION,PRIVATE_FREIGHT_RETURN_REVISION,PRIVATE_SHARED_FREIGHT_LOAD_REVISION} from '../src/rail/guest/private-freight-load-policy';
import {PRIVATE_TRACTION_REVISION} from '../src/rail/guest/private-traction-policy';
import {PRIVATE_FARE_POLICY_REVISION} from '../src/rail/guest/private-fare-policy';

const opening={companyName:'Container return verification',difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',
  freightLoadRevision:PRIVATE_SHARED_FREIGHT_LOAD_REVISION,freightCohortRevision:PRIVATE_FREIGHT_COHORT_REVISION,
  tractionRevision:PRIVATE_TRACTION_REVISION,farePolicyRevision:PRIVATE_FARE_POLICY_REVISION,economyStart:'starter-v2',seed:36} as const;

describe('RC19 versioned return container flows',()=>{
 it('adds both directions without reinterpreting historical company recipes',async()=>{
  const [previous,next]=await Promise.all([
   createIndianPlayableScenario(opening),
   createIndianPlayableScenario({...opening,freightReturnRevision:PRIVATE_FREIGHT_RETURN_REVISION}),
  ]);
  try{
   const active=await next.runtime.initialize(0,opening.seed,next.opening);
   const old=await previous.runtime.initialize(0,opening.seed,previous.opening);
   const cfg=next.runtime.workerRecipe.config;
   const profiles=(await active.inspectManagement()).templates;
   for(const [route,origin,destination] of [['ngp-csmt','s-ngp','s-csmt'],['sbc-ngp','s-sbc','s-ngp']]){
    for(const model of route==='sbc-ngp'?['rc-fl-02']:['rc-fl-01','rc-fl-02']){
     const id=route+'-freight--'+model;
     const row=cfg.templates.find(t=>t.id===id);
     expect(row, id+": " + cfg.templates.filter(t=>/ngp-csmt|sbc-ngp/.test(t.id)).map(t=>t.id).join(", ")).toBeDefined();
     expect(row?.freightLoad?.commodityId).toBe('container-load');
     expect(row?.claims.find(c=>c.pricing.kind==='freight')?.bucketId).toBe('od-f-'+route);
     expect(profiles.find(t=>t.id===id)).toMatchObject({modelId:model});
     expect(profiles.find(t=>t.id===id)?.origin).toContain(origin.slice(2));
     if(destination)expect(profiles.find(t=>t.id===id)?.destination).toContain(destination.slice(2));
     expect(previous.runtime.workerRecipe.config.templates.some(t=>t.id===id)).toBe(false);
    }
   }
   const {demand:nextDemand,...nextFinance}=next.opening;
   const {demand:previousDemand,...previousFinance}=previous.opening;
   expect(nextFinance).toEqual(previousFinance);
   expect(nextDemand.buckets.filter(x=>x.bucket.id!=="od-f-ngp-csmt")).toEqual(previousDemand.buckets);
   expect((await active.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   expect((await active.inspectManagement()).rows.map(t=>t.trainId)).toEqual([next.starterTrainId]);
   const copy=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
   expect((await previous.runtime.open(copy(old.snapshot()))).snapshot()).toEqual(old.snapshot());
   expect((await next.runtime.open(copy(active.snapshot()))).snapshot()).toEqual(active.snapshot());
   await expect(next.runtime.open(copy(old.snapshot()))).rejects.toThrow();
  }finally{previous.session.close();next.session.close();}
 },30000);
});
