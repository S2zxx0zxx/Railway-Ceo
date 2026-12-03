import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario,INDIAN_HUB_CHOICES,INDIAN_STARTER_CHOICES} from '../src/rail/guest/private-indian-scenarios';

const day=86400, seed=20261130;
const matrix=INDIAN_HUB_CHOICES.flatMap(hub=>INDIAN_STARTER_CHOICES.flatMap(starter=>
  (['easy','realism'] as const).map(difficulty=>[hub.id,starter.modelId,difficulty] as const)));
const expectBalanced=(entries:readonly {postings:readonly {debitMinor:string;creditMinor:string}[]}[])=>{
  for(const {postings} of entries) expect(postings.reduce((n,p)=>n+BigInt(p.debitMinor)-BigInt(p.creditMinor),0n)).toBe(0n);
};

describe('P0 recoverable payroll, actual private onboarding economy',()=>{
  it.each(matrix)('books arrears once and keeps advancing: %s, %s, %s',async(baseStationId,starterModelId,difficulty)=>{
    const sc=await createIndianPlayableScenario({companyName:'Payroll Matrix',seed,baseStationId,starterModelId,difficulty,economyStart:'starter-v2'});
    const auth=await sc.runtime.initialize(0,seed,sc.opening);
    const badDay=difficulty==='easy'?42:28, paidPeriods=badDay/7-1;
    await auth.advance(badDay*day-1,500,auth.snapshot().checksum);
    const before=await auth.inspectFinance();
    expect(auth.snapshot().simTimeS).toBe(badDay*day-1);
    expect(before.payroll).toHaveLength(paidPeriods);
    expect(before.governance.stage).toBe('HEALTHY');
    expect(before.accounting.balanceSheet.payrollPayableMinor).toBeUndefined();

    await auth.advance(badDay*day,500,auth.snapshot().checksum);
    const due=await auth.inspectFinance();
    expect(due.governance.stage).toBe('GRACE');
    expect(due.governance.currentReasons).toContain('PAYROLL_ARREARS');
    expect(due.payroll).toHaveLength(paidPeriods+1);
    const last=due.payroll.at(-1)!;
    expect(due.accounting.balanceSheet.payrollPayableMinor).toBe(last.totalCostMinor);
    expect(due.accounting.liquidityView.cashMinor).toBe(before.accounting.liquidityView.cashMinor);
    expect(BigInt(due.accounting.operatingCostsMinor)-BigInt(before.accounting.operatingCostsMinor)).toBe(BigInt(last.totalCostMinor));
    expectBalanced(due.accounting.journal.slice(before.accounting.journal.length));
    const snapshot=auth.snapshot(), reopened=await sc.runtime.open(JSON.parse(JSON.stringify(snapshot)));
    await reopened.advance(snapshot.simTimeS,500,reopened.snapshot().checksum);
    expect((await reopened.inspectFinance()).payroll).toEqual(due.payroll);
    await expect(reopened.finance({commandId:'too-much-pay',action:{type:'pay-payroll-arrears',amountMinor:last.totalCostMinor}},reopened.snapshot().checksum)).rejects.toThrow(/insufficient available cash/);
    expect((await reopened.inspectFinance()).accounting.journal).toEqual(due.accounting.journal);

    let steps=0;
    while(reopened.snapshot().simTimeS<90*day&&steps++<20){
      await reopened.advance(90*day,500,reopened.snapshot().checksum);
    }
    const later=await reopened.inspectFinance();
    expect(reopened.snapshot().simTimeS).toBe(90*day);
    expect(later.governance.stage).toBe('LIQUIDATION');
    expect(later.payroll).toHaveLength(12);
    expect(later.accounting.liquidityView.cashMinor).toBe(due.accounting.liquidityView.cashMinor);
    expectBalanced(later.accounting.journal.slice(due.accounting.journal.length));
  },60000);

  it('preserves cancellation idempotence and uses designated published rescue terms to pay payroll without double expense',async()=>{
    const sc=await createIndianPlayableScenario({companyName:'Recovery Verification',seed,baseStationId:'s-hwh',starterModelId:'rc-dp-01',difficulty:'easy',economyStart:'starter-v2'});
    const auth=await sc.runtime.initialize(0,seed,sc.opening);
    const q=await auth.quoteTrip({quoteId:'cancel-quote',trainId:sc.starterTrainId,templateId:sc.starterTemplateId},auth.snapshot().checksum);
    const trip=await auth.dispatch({commandId:'cancel-departure',quoteId:q.quote.quote.id},auth.snapshot().checksum);
    const cancellation={commandId:'cancel-once',tripId:trip.receipt.tripId};
    const beforeCancel=auth.snapshot().checksum;
    await auth.cancel(cancellation,beforeCancel);
    expect((await auth.cancel(cancellation,beforeCancel)).replayed).toBe(true);
    expect((await auth.inspectFinance()).accounting.liquidityView.reservedCashMinor).toBe('0');

    await auth.advance(42*day,500,auth.snapshot().checksum);
    const due=await auth.inspectFinance(), payable=due.accounting.balanceSheet.payrollPayableMinor!;
    expect(due.governance.stage).toBe('GRACE');
    const beforeInvalid=auth.snapshot().checksum;
    const bad={commandId:'invalid-rescue',action:{type:'rescue',offerId:'unknown-lender',principalMinor:'20000000'}};
    await expect(auth.finance(bad,beforeInvalid)).rejects.toThrow(/designated lender/);
    await expect(auth.finance({commandId:'disallowed-procurement',action:{type:'purchase',unit:'mL',quantity:'1000',contractId:null}},beforeInvalid)).rejects.toThrow(/healthy company/);
    expect(auth.snapshot().checksum).toBe(beforeInvalid);

    await auth.finance({commandId:'valid-rescue',action:{type:'rescue',offerId:'rescue-relief-offer',principalMinor:'20000000'}},auth.snapshot().checksum);
    const funded=await auth.inspectFinance();
    expect(funded.governance.stage).toBe('GRACE');
    const half=BigInt(payable)/2n;
    const fundedChecksum=auth.snapshot().checksum;
    await expect(auth.finance({commandId:'overpay-arrears',action:{type:'pay-payroll-arrears',amountMinor:String(BigInt(payable)+1n)}},fundedChecksum)).rejects.toThrow(/exceeds arrears/);
    expect(auth.snapshot().checksum).toBe(fundedChecksum);
    await auth.finance({commandId:'part-pay-arrears',action:{type:'pay-payroll-arrears',amountMinor:String(half)}},fundedChecksum);
    const partial=await auth.inspectFinance();
    const remaining=String(BigInt(payable)-half);
    expect(partial.governance.stage).toBe('GRACE');
    expect(partial.accounting.balanceSheet.payrollPayableMinor).toBe(remaining);
    const pay={commandId:'pay-arrears',action:{type:'pay-payroll-arrears',amountMinor:remaining}};
    await auth.finance(pay,auth.snapshot().checksum);
    const paid=await auth.inspectFinance();
    expect(paid.governance.stage).toBe('HEALTHY');
    expect(paid.accounting.balanceSheet.payrollPayableMinor).toBeUndefined();
    expect(paid.accounting.operatingCostsMinor).toBe(funded.accounting.operatingCostsMinor);
    expect(BigInt(funded.accounting.liquidityView.cashMinor)-BigInt(paid.accounting.liquidityView.cashMinor)).toBe(BigInt(payable));
    expectBalanced(paid.accounting.journal.slice(funded.accounting.journal.length));
    const afterPayment=auth.snapshot().checksum;
    await expect(auth.finance(pay,afterPayment)).rejects.toThrow(/finance command already used/);
    expect(auth.snapshot().checksum).toBe(afterPayment);
  },60000);
});
