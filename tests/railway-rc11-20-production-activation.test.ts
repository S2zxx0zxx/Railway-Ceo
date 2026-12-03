import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario,PRIVATE_REGIONAL_DELIVERY_REVISION} from '../src/rail/guest/private-indian-scenarios';
import {PRIVATE_TRACTION_REVISION} from '../src/rail/guest/private-traction-policy';
import {PRIVATE_FARE_POLICY_REVISION} from '../src/rail/guest/private-fare-policy';
import {PRIVATE_FREIGHT_COHORT_REVISION,PRIVATE_FREIGHT_LOAD_REVISION} from '../src/rail/guest/private-freight-load-policy';
import {findEnergyCloseEvent,findEnergyReserveEvent} from '../src/rail/economy/energy';

const profiles=[
 {difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',unit:'mL'},
 {difficulty:'realism',baseStationId:'s-ndls',starterModelId:'rc-ep-01',unit:'Wh'},
 {difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01',unit:'mL'},
 {difficulty:'realism',baseStationId:'s-sbc',starterModelId:'rc-ep-01',unit:'Wh'},
] as const;
const saved=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
describe('new private V6 production trajectory and scientific energy binding',()=>{
 it.each(profiles)('authenticates $starterModelId from $baseStationId through physical energy settlement',async({unit,...choice})=>{
  const seed=20261203,scenario=await createIndianPlayableScenario({...choice,companyName:'Physics acceptance',seed,economyStart:'starter-v2',
   marketPolicy:PRIVATE_REGIONAL_DELIVERY_REVISION,freightLoadRevision:PRIVATE_FREIGHT_LOAD_REVISION,freightCohortRevision:PRIVATE_FREIGHT_COHORT_REVISION,
   tractionRevision:PRIVATE_TRACTION_REVISION,farePolicyRevision:PRIVATE_FARE_POLICY_REVISION});
  try {
   const {runtime,opening,starterTrainId:trainId,starterTemplateId:templateId}=scenario;
   let a=await runtime.initialize(0,seed,opening);
   const checksum=()=>a.snapshot().checksum;
   expect((await a.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   expect((await a.inspectManagement()).rows.length).toBe(1);
   const template=runtime.workerRecipe.config.templates.find(t=>t.id===templateId)!;
   const motion=runtime.workerRecipe.movement.plans.find(t=>t.id===template.movementPlanId)!;
   expect(motion.dynamics.physics).toMatchObject({solver:'continuous-v2',classification:'CALIBRATED_GAME'});
   const quote=await a.quoteTrip({quoteId:'q',trainId,templateId},checksum());
   const trip=(await a.dispatch({commandId:'depart-once',quoteId:'q'},checksum())).receipt.tripId;
   const eta=(await a.inspectManagement()).templates.find(t=>t.id===templateId)!.durationS;
   const first=findEnergyReserveEvent(a.snapshot().state.energy,trip)!;
   expect(first.planSha256).toMatch(/^[0-9a-f]{64}$/);
   expect(first.requirements).toEqual(quote.quote.quote.energy);
   await a.advance(Math.floor(eta/2),500,checksum());
   expect((await a.inspectJourney(trip)).distanceM).toBeGreaterThan(0);
   a=await runtime.open(saved(a.snapshot()));
   await a.advance(eta,500,checksum());
   await a.settle({commandId:'arrival-once',tripId:trip},checksum());
   const settled=a.snapshot();
   const close=findEnergyCloseEvent(settled.state.energy,trip)!;
   expect(close.actual).toEqual([{unit,quantity:first.requirements[0].quantity}]);
   expect(close.planSha256).toBe(first.planSha256);
   expect(close.evidenceSha256).toMatch(/^[0-9a-f]{64}$/);
   a=await runtime.open(saved(settled));
   expect((await a.settle({commandId:'arrival-once',tripId:trip},checksum())).replayed).toBe(true);
   expect(a.snapshot()).toEqual(settled);
   if(process.env.RAILWAY_ACTIVATION_EVIDENCE==='1')console.log(JSON.stringify({choice,eta,requirements:first.requirements,close:close.actual}));
  } finally {scenario.session.close();}
 },25_000);
});
