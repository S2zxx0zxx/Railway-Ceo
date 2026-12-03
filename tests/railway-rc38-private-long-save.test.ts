import {it,expect} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {rebuildRailwayRuntime} from '../src/rail/offline/runtime';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
it('version-locks private lifetime and worker bounds without rewriting an existing recipe',async()=>{
 const choice={...NEW_PRIVATE_COMPANY_POLICY,companyName:'Long lived rail',baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed:9} as const;
 const s=await createIndianPlayableScenario(choice),old=await createIndianPlayableScenario({...choice,longSaveRevision:undefined});
 try{
  expect(s.runtime.workerRecipe.config.maxReceipts).toBe(8192);
  expect(s.runtime.workerRecipe.fleet?.maxHistory).toBe(50000);
  expect(old.runtime.workerRecipe.config.maxReceipts).toBe(5000);
  expect(old.runtime.workerRecipe.fleet?.maxHistory).toBe(20000);
  expect(old.runtime.configurationSha256).not.toBe(s.runtime.configurationSha256);
  const controller=await s.runtime.initialize(0,9,s.opening);
  const r=await rebuildRailwayRuntime(s.runtime.workerRecipe,s.runtime.configurationSha256);
  expect((await r.open(JSON.parse(JSON.stringify(controller.snapshot())))).snapshot()).toEqual(controller.snapshot());
 }finally{s.session.close();old.session.close();}
},30000);
