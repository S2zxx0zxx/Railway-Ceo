import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {StarterSelectionScreen} from '../private-play/StarterSelectionScreen';
import {privateTractionRatings} from '../src/rail/guest/private-traction-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';

describe('starter card and simulation use the same traction limits',()=>{
 it.each([['rc-dp-01','diesel',2519050,255000],['rc-ep-01','electric',3600000,265000]] as const)(
  'binds %s ratings to actual calibrated physics',async(id,mode,power,effort)=>{
  const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Starter spec parity',
    seed:100,baseStationId:'s-hwh',difficulty:'easy',starterModelId:id});
  try{
   const solver=s.runtime.workerRecipe.movement.plans.find(p=>p.id==='plan-'+s.starterTemplateId)?.dynamics.physics;
   expect(privateTractionRatings(id,mode)).toEqual({wheelPowerW:power,maxTractiveEffortN:effort});
   expect(solver?.edges[0]).toMatchObject({mode,powerW:power,maximumTractiveEffortN:effort});
  }finally{s.session.close();}
 },60000);
 it('shows real diesel limits and no placeholder or copied construction data',()=>{
  const html=renderToStaticMarkup(createElement(StarterSelectionScreen,{busy:false,error:'',onBack(){},onSelect(){}}));
  expect(html).toContain('Wheel power limit');
  expect(html).toContain('2,519.05');
  expect(html).toContain('255');
  expect(html).toContain('Nominal use');
  expect(html).not.toMatch(/Not specified|Constructed|Pantograph/);
 });
});
