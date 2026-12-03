import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createIndianPlayableScenario } from '../src/rail/guest/private-indian-scenarios';
import { FinanceStatements } from '../src/ui/railway/FinanceStatements';

const DAY=86400, SEED=20261130;
const sections=(html:string)=>{
 const balance=html.split('<h2>Balance sheet</h2>')[1]?.split('</section>')[0];
 const pnl=html.split('<h2>Recognized income &amp; cost itemization</h2>')[1]?.split('</section>')[0];
 expect(balance).toBeDefined();
 expect(pnl).toBeDefined();
 return {balance:balance!,pnl:pnl!};
};
const actualAmount=(minor:string)=>{
 const n=BigInt(minor);
 return '₹'+(n/100n).toLocaleString('en-IN')+'.'+String(n%100n).padStart(2,'0');
};

describe('RC-26 finance summary uses the authenticated payroll liability (private V6)',()=>{
 it('shows arrears as a liability and never as income/cost; partial repayment changes the balance, not profit',async()=>{
  const sc=await createIndianPlayableScenario({companyName:'Accrual Statement Test',seed:SEED,baseStationId:'s-hwh',starterModelId:'rc-dp-01',difficulty:'easy',economyStart:'starter-v2'});
  try{
   const company=await sc.runtime.initialize(0,SEED,sc.opening);
   await company.advance(42*DAY,500,company.snapshot().checksum);
   const checkpoint=company.snapshot();
   const reopened=await sc.runtime.open(JSON.parse(JSON.stringify(checkpoint)));
   expect(reopened.snapshot().checksum).toBe(checkpoint.checksum);
   const {accounting:accrued}=await reopened.inspectFinance();
   const owing=accrued.balanceSheet.payrollPayableMinor!;
   expect(BigInt(owing)).toBeGreaterThan(0n);
   const initial=sections(renderToStaticMarkup(<FinanceStatements accounting={accrued}/>));
   expect(initial.balance).toContain('Payroll payable</span><strong>'+actualAmount(owing));
   expect(initial.pnl).not.toContain('payroll-payable');
   expect(initial.pnl).toContain('staff');

   await reopened.finance({commandId:'report-fixture-rescue',action:{type:'rescue',offerId:'rescue-relief-offer',principalMinor:'20000000'}},reopened.snapshot().checksum);
   const funded=(await reopened.inspectFinance()).accounting;
   const paid=BigInt(owing)/2n;
   await reopened.finance({commandId:'report-fixture-partial-pay',action:{type:'pay-payroll-arrears',amountMinor:String(paid)}},reopened.snapshot().checksum);
   const partial=(await reopened.inspectFinance()).accounting;
   const remaining=String(BigInt(owing)-paid);
   expect(partial.balanceSheet.payrollPayableMinor).toBe(remaining);
   expect(BigInt(funded.liquidityView.cashMinor)-BigInt(partial.liquidityView.cashMinor)).toBe(paid);
   expect(partial.accountingProfitMinor).toBe(funded.accountingProfitMinor);
   const after=sections(renderToStaticMarkup(<FinanceStatements accounting={partial}/>));
   expect(after.balance).toContain('Payroll payable</span><strong>'+actualAmount(remaining));
   expect(after.pnl).toBe(initial.pnl);

   await reopened.finance({commandId:'report-fixture-final-pay',action:{type:'pay-payroll-arrears',amountMinor:remaining}},reopened.snapshot().checksum);
   const closed=(await reopened.inspectFinance()).accounting;
   expect(closed.balanceSheet.payrollPayableMinor).toBeUndefined();
   const settled=sections(renderToStaticMarkup(<FinanceStatements accounting={closed}/>));
   expect(settled.balance).not.toContain('Payroll payable');
   expect(settled.pnl).toBe(initial.pnl);
  }finally{sc.session.close();}
 },45_000);
});
