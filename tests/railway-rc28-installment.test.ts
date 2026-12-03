import {expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
const day=86400;
it('pays exactly the scheduled principal plus accrued interest in a private company',async()=>{
 const seed=153,s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Installment authority',
   baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
 try{
  const a=await s.runtime.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum;
  await a.finance({commandId:'rc28-borrow',action:{type:'borrow-offer',offerId:'bharat-rail-term-loan',principalMinor:'50000000'}},sum());
  const id=(await a.inspectFinance()).loanPayoff.loans[0].loanId;
  const pay={commandId:'rc28-due',action:{type:'repay-due',loanId:id}};
  await a.advance(15*day-1,1000,sum());
  const beforeDue=sum();
  await expect(a.finance(pay,beforeDue)).rejects.toThrow('no installment currently due');
  expect(sum()).toBe(beforeDue);
  const next=(await a.inspectFinance()).loanServicing.loans[0];
  expect(next).toMatchObject({nextDueSimS:15*day,principalDueMinor:'0',paymentDueMinor:'0'});
  await a.advance(15*day,1000,sum());
  const before=(await a.inspectFinance()).loanServicing.loans[0];
  expect(before).toMatchObject({nextDueSimS:30*day,principalDueMinor:'12500000',interestToClearMinor:'1625000',paymentDueMinor:'14125000'});
  await expect(a.finance(pay,beforeDue)).rejects.toThrow();
  const result=await a.finance(pay,sum());
  expect(BigInt(result.result.cashBeforeMinor)-BigInt(result.result.cashAfterMinor)).toBe(14125000n);
  const reopened=await s.runtime.open(JSON.parse(JSON.stringify(result.snapshot)));
  const f=await reopened.inspectFinance();
  expect(f.loanServicing.loans[0]).toMatchObject({principalDueMinor:'0',paymentDueMinor:'0'});
  expect(f.accounting.liquidityView.loans[0]).toMatchObject({principalPaidMinor:'12500000',interestPaidMinor:'1625000'});
  await expect(reopened.finance(pay,reopened.snapshot().checksum)).rejects.toThrow();
 }finally{s.session.close();}
},30000);
