import {describe,expect,it} from 'vitest';
import {prepareDispatch} from '../src/rail/dispatch';
import {prepareMovement} from '../src/rail/movement';
import {rebuildRailwayRuntime} from '../src/rail/offline/runtime';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {appendFictionalEquityEvent,decodeFictionalEquityBook,evaluateIpoEligibility,inspectFictionalEquityBook,type IpoEligibilityFacts} from '../src/rail/economy/equity';

// Positive thresholds below are synthetic test data, never a product approval.
const approvedFixture={policyId:'fixture-only-approved-ipo',approval:'APPROVED',minCompanyAgeSimS:60,minCompletedTrips:1,maxUnpaidPayrollMinor:'0'} as const;
const validFacts:IpoEligibilityFacts={simTimeS:180,companyOpenedSimS:60,completedTrips:1,governanceStage:'HEALTHY',equityConfigured:true,stockConfigured:true,payoffEquityMinor:'100000',availableCashMinor:'90000',minPayoffEquityMinor:'100000',minAvailableCashMinor:'90000',maturedUnpaidLoans:0,overdueInstallments:0,unpaidPayrollMinor:'0'};
const seed=20261130;
const issue={type:'ipo-issue',buyerId:'npc-bharat-infra',shares:100} as const;

describe('P0 new fictional IPO authorization',()=>{
 it('requires explicit approved policy and positive real operation maturity',()=>{
  expect(evaluateIpoEligibility(undefined,validFacts)).toMatchObject({eligible:false,code:'IPO_POLICY_UNCONFIGURED'});
  for(const invalid of [{...approvedFixture,approval:'DRAFT'},{...approvedFixture,minCompanyAgeSimS:0},{...approvedFixture,minCompletedTrips:0},{...approvedFixture,unexpected:true}]){
   expect(evaluateIpoEligibility(invalid,validFacts)).toMatchObject({eligible:false,code:'IPO_POLICY_NOT_APPROVED'});
  }
  expect(evaluateIpoEligibility(approvedFixture,{...validFacts,simTimeS:60,completedTrips:0})).toMatchObject({eligible:false,code:'IPO_COMPANY_IMMATURE'});
  expect(evaluateIpoEligibility(approvedFixture,{...validFacts,simTimeS:120,completedTrips:0})).toMatchObject({eligible:false,code:'IPO_INSUFFICIENT_COMPLETED_TRIPS'});
  expect(evaluateIpoEligibility(approvedFixture,{...validFacts,simTimeS:120})).toEqual({eligible:true,code:'IPO_ELIGIBLE',reason:null});
 });
 it('separately blocks insolvency, matured debt, installment arrears, payroll and financial floors',()=>{
  for(const [patch,code] of [
   [{governanceStage:'DISTRESS'},'IPO_COMPANY_NOT_HEALTHY'],
   [{stockConfigured:false},'IPO_MARKET_UNAVAILABLE'],
   [{simTimeS:50},'IPO_FACTS_UNAVAILABLE'],
   [{unpaidPayrollMinor:null},'IPO_FACTS_UNAVAILABLE'],
   [{maturedUnpaidLoans:1},'IPO_MATURED_UNPAID_DEBT'],
   [{overdueInstallments:1},'IPO_OVERDUE_INSTALLMENTS'],
   [{unpaidPayrollMinor:'1'},'IPO_UNPAID_PAYROLL'],
   [{payoffEquityMinor:'99999'},'IPO_BELOW_EQUITY_FLOOR'],
   [{availableCashMinor:'89999'},'IPO_BELOW_CASH_FLOOR'],
  ] as const)expect(evaluateIpoEligibility(approvedFixture,{...validFacts,...patch})).toMatchObject({eligible:false,code});
 });
 it('rejects day-zero speculative issuance without mutating any of the 12 production-supported openings',async()=>{
  for(const baseStationId of ['s-ndls','s-hwh','s-csmt'] as const){
   for(const starterModelId of ['rc-dp-01','rc-ep-01'] as const){
    for(const difficulty of ['easy','realism'] as const){
     const s=await createIndianPlayableScenario({companyName:'P0 IPO legacy proof',baseStationId,starterModelId,difficulty,seed});
     if(baseStationId==='s-ndls'&&starterModelId==='rc-dp-01'&&difficulty==='easy'){
      // Captured from unmodified V6 main (7b67dd1), before enforcing the new command gate.
      expect(s.runtime.configurationSha256).toBe('bedaf1ed1a12cdc2e1d1dcfe6014ebf8ec3ece646cc1c95ce58a30d30ec7a186');
      expect(s.runtime.workerRecipe).not.toHaveProperty('ipoEligibilityPolicy');
     }
     const auth=await s.runtime.initialize(0,seed,s.opening), before=auth.snapshot().checksum;
     const f=await auth.inspectFinance();
     expect(f.governance.completedTrips).toBe(0);
     expect(f.ipoEligibility).toMatchObject({eligible:false,code:'IPO_POLICY_UNCONFIGURED'});
     await expect(auth.finance({commandId:'reject-new-ipo',action:issue},before)).rejects.toThrow('IPO_POLICY_UNCONFIGURED');
     expect(auth.snapshot().checksum).toBe(before);
     const after=await auth.inspectFinance();
     expect(after.accounting.liquidityView.cashMinor).toBe(f.accounting.liquidityView.cashMinor);
     expect(after.equity?.shares.issued).toBe(f.equity?.shares.issued);
     expect(after.equity?.receipts).toEqual([]);
    }
   }
  }
 },60000);
 it('passes the actual worker-round-tripped command on a test-only eligible, matured operating company',async()=>{
  const s=await createIndianPlayableScenario({companyName:'IPO isolated approval fixture',baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
  const recipe=s.runtime.workerRecipe;
  const m=recipe.movement,movement=await prepareMovement(s.graph,s.catalog,m.infrastructure,m.plans,m.roster,m.limits);
  const runtime=await prepareDispatch(s.graph,s.catalog,movement,recipe.config,recipe.lifecycle??undefined,recipe.fleet??undefined,approvedFixture);
  expect(runtime.configurationSha256).not.toBe(s.runtime.configurationSha256);
  const restoredRuntime=await rebuildRailwayRuntime(runtime.workerRecipe,runtime.configurationSha256);
  const auth=await restoredRuntime.initialize(0,seed,s.opening);
  expect((await auth.inspectFinance()).ipoEligibility).toMatchObject({eligible:false,code:'IPO_COMPANY_IMMATURE'});
  const q=await auth.quoteTrip({quoteId:'maturity-trip-quote',trainId:s.starterTrainId,templateId:s.starterTemplateId},auth.snapshot().checksum);
  const d=await auth.dispatch({commandId:'maturity-trip',quoteId:q.quote.quote.id},auth.snapshot().checksum);
  const m0=await auth.inspectManagement();
  const arrival=m0.rows.find(x=>x.tripId===d.receipt.tripId)!.trip!.expectedArrivalSimS;
  await auth.advance(arrival,500,auth.snapshot().checksum);
  await auth.settle({commandId:'settle-maturity-trip',tripId:d.receipt.tripId},auth.snapshot().checksum);
  const f0=await auth.inspectFinance();
  expect(f0.governance.completedTrips).toBe(1);
  expect(f0.ipoEligibility).toMatchObject({eligible:true,code:'IPO_ELIGIBLE'});
  const command=await auth.finance({commandId:'eligible-fictional-fixture',action:issue},auth.snapshot().checksum);
  expect(BigInt(command.result.cashAfterMinor)-BigInt(command.result.cashBeforeMinor)).toBe(15000000n);
  const f1=await auth.inspectFinance();
  expect(f1.equity?.shares.issued).toBe(10100);
  expect(f1.equity?.companyContributionsMinor).toBe('15000000');
  expect(f1.accounting.revenueMinor).toEqual(f0.accounting.revenueMinor);
  expect(f1.accounting.accountingProfitMinor).toEqual(f0.accounting.accountingProfitMinor);
 },30000);
 it('decodes the original event shape and restores historical day-zero ownership without a new policy',async()=>{
  const s=await createIndianPlayableScenario({companyName:'IPO archived ledger fixture',baseStationId:'s-ndls',starterModelId:'rc-dp-01',difficulty:'easy',seed});
  const base=s.opening.equity;
  const historical=appendFictionalEquityEvent(base,base.revision,{
   type:'issue',eventId:'archived-ipo',atSimS:0,buyerId:'npc-bharat-infra',shares:100,
   basis:{accountingRevision:6,accountingSha256:'2'.repeat(64),bookEquityMinor:'5000000000',payoffEquityMinor:'5000000000',availableCashMinor:'4000000000',overdueLoans:0,stockRevision:0,multiplierBps:10000},
  });
  const replayed=decodeFictionalEquityBook(JSON.parse(JSON.stringify(historical)));
  expect(replayed).toEqual(historical);
  expect(inspectFictionalEquityBook(replayed)).toMatchObject({shares:{issued:10100},companyContributionsMinor:'15000000'});
 });
});
