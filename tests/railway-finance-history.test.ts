import {beforeAll,expect,it} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {postedCashMovement} from '../src/ui/railway/FinanceScreen';

const seed=65;
let sc:Awaited<ReturnType<typeof createIndianPlayableScenario>>;
// Build the full network fixture separately. Keep the original time limit
// for the finance operations, ledger checks and save reopen below.
beforeAll(async()=>{
 sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Finance history QA',
  baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
},30_000);

it('derives signed history amounts from posted cash legs and preserves them on reopen',async()=>{
 try{
  const runtime=await sc.runtime.initialize(0,seed,sc.opening);
  const baseline=await runtime.inspectFinance();
  const opening=baseline.accounting.journal.find(row=>row.eventId==='r29-opening')!;
  expect(postedCashMovement(opening)).toBeGreaterThan(100000000n); // Starter assets are funded then journalled.
  expect(baseline.accounting.journal.reduce((total,row)=>total+postedCashMovement(row),0n)).toBe(100000000n);
  expect(baseline.accounting.liquidityView.availableCashMinor).toBe('100000000');
  const lender=baseline.policy.ordinary!.offers.find(o=>o.offerId==='bharat-rail-term-loan')!;
  const borrowed=await runtime.finance({commandId:'history-borrow',action:{type:'borrow-offer',offerId:lender.offerId,principalMinor:lender.minPrincipalMinor}},runtime.snapshot().checksum);
  const restored=await sc.runtime.open(JSON.parse(JSON.stringify(borrowed.snapshot)));
  const debt=await restored.inspectFinance();
  const loan=debt.accounting.liquidityView.loans[0].loan;
  const incoming=debt.accounting.journal.find(row=>row.commandId===borrowed.result.accountingCommandId)!;
  expect(postedCashMovement(incoming)).toBe(BigInt(lender.minPrincipalMinor));
  const repaid=await restored.finance({commandId:'history-repay',action:{type:'repay-full',loanId:loan.id}},restored.snapshot().checksum);
  const reopened=await sc.runtime.open(JSON.parse(JSON.stringify(repaid.snapshot)));
  const after=await reopened.inspectFinance();
  const outgoing=after.accounting.journal.find(row=>row.commandId===repaid.result.accountingCommandId)!;
  expect(postedCashMovement(outgoing)).toBeLessThan(0n);
  expect(postedCashMovement(outgoing)).toBe(BigInt(repaid.result.cashAfterMinor)-BigInt(repaid.result.cashBeforeMinor));
  expect(after.accounting.journal.reduce((total,row)=>total+postedCashMovement(row),0n)).toBe(BigInt(after.accounting.liquidityView.cashMinor));
 }finally{sc.session.close();}
});
