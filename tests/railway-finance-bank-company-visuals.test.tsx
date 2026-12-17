import {renderToStaticMarkup} from 'react-dom/server';
import {beforeAll,expect,it} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {FinanceBankVisual,FinanceCompanyVisual} from '../src/ui/railway/FinanceBankCompanyVisuals';
import {money} from '../src/ui/railway/FinanceStatements';

const seed=66;
let sc:Awaited<ReturnType<typeof createIndianPlayableScenario>>;
// Build the full network fixture separately. Keep the original time limit
// for the finance operations, ledger checks and save reopen below.
beforeAll(async()=>{
 sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Finance visual QA',
  baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
},30_000);

it('presents authentic book equity and changes debt coverage only after the loan post',async()=>{
 try{
  const runtime=await sc.runtime.initialize(0,seed,sc.opening);
  const before=await runtime.inspectFinance();
  const originalBank=renderToStaticMarkup(<FinanceBankVisual f={before}/>);
  expect(originalBank).toContain('No outstanding loan payoff');
  expect(originalBank).toContain('₹10,00,000.00');
  expect(originalBank).toContain('inline-size:0%');
  const offer=before.policy.ordinary!.offers.find(x=>x.offerId==='bharat-rail-term-loan')!;
  const borrowed=await runtime.finance({commandId:'test-bank-visual-borrow',action:{type:'borrow-offer',offerId:offer.offerId,principalMinor:offer.minPrincipalMinor}},runtime.snapshot().checksum);
  const reopened=await sc.runtime.open(JSON.parse(JSON.stringify(borrowed.snapshot)));
  const after=await reopened.inspectFinance();
  const bank=renderToStaticMarkup(<FinanceBankVisual f={after}/>);
  expect(bank).toContain(money(after.loanPayoff.totalPayoffMinor));
  expect(bank).toContain('Available cash covers the current payoff');
  expect(bank).not.toContain('No outstanding loan payoff');
  expect(bank).toContain('inline-size:100%');
  const company=renderToStaticMarkup(<FinanceCompanyVisual f={after}/>);
  expect(company).toContain(money(after.accounting.equityMinor));
  expect(company).toContain(money(after.accounting.balanceSheet.totalAssetsMinor));
  expect(company).toContain(money(after.accounting.balanceSheet.totalLiabilitiesMinor));
  expect(company).toContain(money(after.valuation!.payoffAdjustedEquityMinor));
  expect(company).toContain(money(after.accounting.balanceSheet.cashMinor));
 }finally{sc.session.close();}
},15_000);
