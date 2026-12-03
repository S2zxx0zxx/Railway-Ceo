import {describe,it,expect} from 'vitest';
import {planWagonLoad} from '../src/rail/economy/freight-wagon-loading';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {freightPayloadLimitKg} from '../src/rail/economy/freight-payload';
const p={schemaVersion:1,axleLimitKg:21000,consistTareKg:166000,groups:[
 {wagonModelId:'summit',count:2,tareKg:24000,vehiclePayloadKg:64000,usableVolumePerWagonL:100_000,axlesPerWagon:4},
 {wagonModelId:'hopper',count:1,tareKg:26500,vehiclePayloadKg:70000,usableVolumePerWagonL:120_000,axlesPerWagon:4},
]};
describe('wagon-local freight limits',()=>{
 it('uses the minimum axle, volume and rated load instead of a pooled weight average',()=>{
  const dense=planWagonLoad(p,2_100_000,177500);
  expect(dense.capacityKg).toBe(177500);
  expect(dense.groups.map(x=>[x.bookedKg,x.maxLoadedAxleKg])).toEqual([[120000,21000],[57500,21000]]);
  expect(planWagonLoad(p,550_000).capacityKg).toBe(167500);
  expect(()=>planWagonLoad(p,2_100_000,177501)).toThrow('exceeds');
 });
 it('enforces the versioned mixed consist on actual private freight templates',async()=>{
  const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Wagon template bounds',difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',seed:20261203});
  try{
   const t=s.runtime.workerRecipe.config.templates.find(x=>x.id==='csmt-ngp-freight--rc-fl-02')!;
   const w=t.freightLoad?.wagons;
   expect(w?.groups.map(g=>g.wagonModelId)).toEqual(['rc-fw-01','rc-fw-02']);
   expect(w?.consistTareKg).toBe(740000);
   const limit=freightPayloadLimitKg(3200000,t.freightLoad);
   expect(limit).toBe(1275000);
  }finally{s.session.close();}
 },30000);
});
