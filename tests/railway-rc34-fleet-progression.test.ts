import {expect,it} from 'vitest';
import {fleetProgress} from '../src/rail/progression/fleet-progress';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
it('uses difficulty and actually earned points, and never produces negative free capacity',()=>{
 const z={id:'zonal-express-charter',eligible:true,fleetLimit:12,missing:[]};
 const n={id:'national-corridor-licence',eligible:true,fleetLimit:40,missing:[]};
 expect(fleetProgress('easy',1,0,[n,z])).toMatchObject({limit:3,availableSlots:2});
 expect(fleetProgress('realism',1,0,[n,z])).toMatchObject({limit:2,availableSlots:1});
 expect(fleetProgress('realism',2,10,[n,z])).toMatchObject({limit:12,availableSlots:10});
 expect(fleetProgress('realism',41,75,[n,z])).toMatchObject({limit:40,availableSlots:0});
 expect(fleetProgress('realism',1,100,[{...z,eligible:false,missing:['EQUITY']}]).limit).toBe(2);
});
it('enforces the group fleet limit on actual financed purchases and persists across reopen',async()=>{
 const seed=82,s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Fleet progression',
   baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'realism',seed});
 try{
  const a=await s.runtime.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum;
  expect((await a.inspectManagement()).fleetProgress).toMatchObject({availableSlots:1,activeFleet:1,limit:2});
  await a.finance({commandId:'rc34-funds',action:{type:'borrow-offer',offerId:'deccan-infra-bond',principalMinor:'2500000000'}},sum());
  const extra=await a.finance({commandId:'rc34-buy',action:{type:'buy-train',modelId:'rc-dp-01',trainId:'fleet-extra',yardId:'yard-csmt-main'}},sum());
  const reopened=await s.runtime.open(JSON.parse(JSON.stringify(extra.snapshot)));
  expect((await reopened.inspectManagement()).fleetProgress).toMatchObject({availableSlots:0,activeFleet:2,limit:2});
  const before=reopened.snapshot().checksum;
  await expect(reopened.finance({commandId:'rc34-buy-locked',action:{type:'buy-train',modelId:'rc-dp-01',trainId:'fleet-extra-2',yardId:'yard-ndls-main'}},before)).rejects.toThrow('fleet progression limit');
  expect(reopened.snapshot().checksum).toBe(before);
 }finally{s.session.close();}
},30000);
