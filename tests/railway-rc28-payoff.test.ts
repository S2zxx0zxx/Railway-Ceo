import {describe,it,expect} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

describe('RC-28 canonical full loan payoff',()=>{
 it('accrues interest at the gameplay second and closes the exact loan through the real finance gateway',async()=>{
  const seed=20261130;
  const sc=await createIndianPlayableScenario({companyName:'Canonical payoff',baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed,economyStart:'starter-v2'});
  try{
   const a=await sc.runtime.initialize(0,seed,sc.opening);
   const initial=(await a.inspectFinance()).accounting.liquidityView.cashMinor;
   await a.finance({commandId:'rc28-open-loan',action:{type:'borrow-offer',offerId:'bharat-rail-term-loan',principalMinor:'50000000'}},a.snapshot().checksum);
   const loan=(await a.inspectFinance()).accounting.liquidityView.loans[0].loan.id;
   await a.advance(3600,30,a.snapshot().checksum);
   const before=a.snapshot().checksum,f=await a.inspectFinance();
   expect(f.simTimeS).toBe(3600);
   expect(f.accounting.liquidityView.simTimeS).toBe(0);
   expect(f.accounting.liquidityView.totalPayoffMinor).toBe('50000000');
   const oldPath=await sc.runtime.open(a.snapshot());
   const partial=await oldPath.finance({commandId:'rc28-old-recorded-amount',action:{type:'repay',loanId:loan,amountMinor:f.accounting.liquidityView.totalPayoffMinor}},before);
   expect(partial.result.debtAfterMinor).toBe('4513');
   // 50,000,000 paise × 650 bps × 3,600 s ÷ (10,000 × 2,592,000 s).
   expect(f.loanPayoff).toMatchObject({asOfSimS:3600,totalPayoffMinor:'50004513',loans:[{loanId:loan,unpostedInterestMinor:'4513',payoffMinor:'50004513'}]});
   expect(a.snapshot().checksum).toBe(before);
   await expect(a.finance({commandId:'rc28-invalid-override',action:{type:'repay-full',loanId:loan,amountMinor:'1'}},before)).rejects.toThrow();
   expect(a.snapshot().checksum).toBe(before);
   const command={commandId:'rc28-payoff',action:{type:'repay-full',loanId:loan}};
   const later=await sc.runtime.open(a.snapshot());
   await later.advance(7200,30,later.snapshot().checksum);
   const laterHash=later.snapshot().checksum;
   await expect(later.finance(command,before)).rejects.toThrow();
   expect(later.snapshot().checksum).toBe(laterHash);
   const changed=await later.finance(command,laterHash);
   expect(changed.result.debtBeforeMinor).toBe('50009027');
   expect(changed.result.debtAfterMinor).toBe('0');
   const paid=await a.finance(command,before);
   expect(paid.result.debtBeforeMinor).toBe('50004513');
   expect(paid.result.debtAfterMinor).toBe('0');
   expect(changed.result.journal.map(j=>j.postings)).not.toEqual(paid.result.journal.map(j=>j.postings));
   const post=await a.inspectFinance(),cash=BigInt(initial)-4513n;
   expect(post.accounting.liquidityView.cashMinor).toBe(String(cash));
   expect(post.accounting.liquidityView.loans[0]).toMatchObject({status:'repaid',interestPaidMinor:'4513',principalPaidMinor:'50000000'});
   expect(post.accounting.liquidityView.totalPayoffMinor).toBe('0');
   const restored=await sc.runtime.open(JSON.parse(JSON.stringify(a.snapshot())));
   expect((await restored.inspectFinance()).loanPayoff.totalPayoffMinor).toBe('0');
   expect(restored.snapshot().checksum).toBe(a.snapshot().checksum);
  }finally{sc.session.close();}
 },30000);
});
