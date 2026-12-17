import {renderToStaticMarkup} from 'react-dom/server';
import {beforeAll,expect,it} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {CreditRiskCard,lenderWindow,principalReviewReason,ShareActivity} from '../src/ui/railway/FinanceVisibility';

const seed=55;
let sc:Awaited<ReturnType<typeof createIndianPlayableScenario>>;
// Build the full network fixture separately. Keep the original time limit
// for the finance operations, ledger checks and save reopen below.
beforeAll(async()=>{
 sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Finance visibility',
   baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
},30_000);

it('projects exact lender and risk facts and reopens the authorized posted loan',async()=>{
 try{
  const a=await sc.runtime.initialize(0,seed,sc.opening);
  const baseline=await a.inspectFinance(),summary=renderToStaticMarkup(<CreditRiskCard risk={baseline.creditRisk}/>);
  expect(summary).toContain(baseline.creditRisk.grade);
  expect(summary).toContain('Not enough operating history for a score.');
  expect(summary).toContain('Cash coverage');
  const available=baseline.accounting.liquidityView.availableCashMinor,ceiling=baseline.accounting.liquidityView.remainingCreditMinor;
  const offer=baseline.policy.ordinary!.offers.find(o=>o.offerId==='bharat-rail-term-loan')!;
  expect(lenderWindow(offer,baseline.simTimeS)).toBe('Open');
  expect(lenderWindow(offer,offer.expiresAtSimS)).toBe('Expired');
  expect(principalReviewReason(offer,offer.minPrincipalMinor,baseline.simTimeS,available,ceiling)).toBe('');
  expect(principalReviewReason(offer,'1',baseline.simTimeS,available,ceiling)).toContain('range');
  expect(principalReviewReason(offer,offer.minPrincipalMinor,baseline.simTimeS,'0',ceiling)).toContain('below');
  expect(principalReviewReason(offer,offer.minPrincipalMinor,offer.expiresAtSimS,available,ceiling)).toContain('expired');
  const snapshot=a.snapshot();
  const result=await a.finance({commandId:'loan-visible-qa',action:{type:'borrow-offer',offerId:offer.offerId,principalMinor:offer.minPrincipalMinor}},snapshot.checksum);
  expect(BigInt(result.result.cashAfterMinor)-BigInt(result.result.cashBeforeMinor)).toBe(BigInt(offer.minPrincipalMinor));
  const restored=await sc.runtime.open(JSON.parse(JSON.stringify(result.snapshot)));
  expect((await restored.inspectFinance()).accounting.liquidityView.loans).toHaveLength(1);
  expect(renderToStaticMarkup(<ShareActivity equity={baseline.equity!}/>)).toContain('No share issues, transfers or distributions posted.');
 }finally{sc.session.close();}
});
