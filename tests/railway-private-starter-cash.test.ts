import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario,INDIAN_HUB_CHOICES,INDIAN_STARTER_CHOICES,PRIVATE_STARTER_CASH_MINOR} from '../src/rail/guest/private-indian-scenarios';
const matrix=INDIAN_HUB_CHOICES.flatMap(hub=>INDIAN_STARTER_CHOICES.flatMap(starter=>
  (['easy','realism'] as const).map(difficulty=>[hub.id,starter.modelId,difficulty] as const)));
describe('starter-v2 economy',()=>{
 it.each(matrix)('opens with 10 lakh and funds a supported first dispatch at %s with %s on %s',async(baseStationId,starterModelId,difficulty)=>{
  const seed=606;
  const sc=await createIndianPlayableScenario({companyName:'Starter Cash Test',seed,baseStationId,starterModelId,difficulty,economyStart:'starter-v2'});
  const auth=await sc.runtime.initialize(0,seed,sc.opening);
  const f=await auth.inspectFinance();
  expect(f.accounting.liquidityView.availableCashMinor).toBe(PRIVATE_STARTER_CASH_MINOR);
  expect(f.accounting.liquidityView.cashMinor).toBe('100000000');
  const initial=await auth.inspectManagement();
  expect(initial.rows).toHaveLength(1);
  if(baseStationId==='s-sbc'&&starterModelId==='rc-dp-01'){
    // Bangalore diesel is not selectable in the private onboarding map: the
    // historical flagship does not have a validated route for this train.
    expect(initial.templates.some(t=>t.id===sc.starterTemplateId)).toBe(false);
    return;
  }
  const quote=await auth.quoteTrip({quoteId:'new-start-budget-check',trainId:sc.starterTrainId,templateId:sc.starterTemplateId},auth.snapshot().checksum);
  expect(BigInt(quote.quote.quote.reserveMinor)).toBeLessThan(BigInt(PRIVATE_STARTER_CASH_MINOR));
  const depart=await auth.dispatch({commandId:'new-start-depart',quoteId:quote.quote.quote.id},auth.snapshot().checksum);
  expect(depart.receipt.tripId).toBeTruthy();
 },45000);
 it('preserves legacy opening rules and configuration identity for existing saves',async()=>{
  const seed=606,choice={companyName:'Legacy Cash Test',seed,baseStationId:'s-ndls',starterModelId:'rc-dp-01',difficulty:'easy'} as const;
  const old=await createIndianPlayableScenario(choice);
  const fresh=await createIndianPlayableScenario({...choice,economyStart:'starter-v2'});
  const legacyAgain=await createIndianPlayableScenario(choice);
  expect(old.runtime.configurationSha256).toBe(legacyAgain.runtime.configurationSha256);
  expect(old.runtime.configurationSha256).not.toBe(fresh.runtime.configurationSha256);
  const checkedFresh=await fresh.runtime.initialize(0,seed,fresh.opening);
  const checkedLegacy=await legacyAgain.runtime.initialize(0,seed,legacyAgain.opening);
  expect((await checkedFresh.inspectFinance()).governancePolicy.milestones).toHaveLength(13);
  expect((await checkedLegacy.inspectFinance()).governancePolicy.milestones).toHaveLength(5);
  const auth=await old.runtime.initialize(0,seed,old.opening);
  expect(BigInt((await auth.inspectFinance()).accounting.liquidityView.cashMinor)).toBeGreaterThan(4000000000n);
 },30000);
});
