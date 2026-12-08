import {expect,it} from 'vitest';
import {reviewedFleetTerms} from '../src/ui/railway/FleetScreen';

it('does not renew an unchanged fleet purchase only because unrelated loan payoff accrues',()=>{
 const before={action:{type:'buy-train'},cashBeforeMinor:'100000',cashAfterMinor:'50000',availableAfterMinor:'50000',
  debtBeforeMinor:'999',debtAfterMinor:'999',capex:{priceMinor:'50000',index:{indexBps:10000,tick:1}},
  journal:[{simTimeS:10,postings:[{accountId:'cash',creditMinor:'50000'}]}]};
 const later={...before,debtBeforeMinor:'1000',debtAfterMinor:'1000',journal:[{...before.journal[0],simTimeS:11}]};
 expect(reviewedFleetTerms('finance',later)).toEqual(reviewedFleetTerms('finance',before));
 expect(reviewedFleetTerms('finance',{...later,cashAfterMinor:'49000'})).not.toEqual(reviewedFleetTerms('finance',before));
 expect(reviewedFleetTerms('finance',{...later,capex:{...later.capex,priceMinor:'51000'}})).not.toEqual(reviewedFleetTerms('finance',before));
 expect(reviewedFleetTerms('finance',{...later,journal:[{postings:[{accountId:'cash',creditMinor:'51000'}]}]})).not.toEqual(reviewedFleetTerms('finance',before));
 const activeLoan={...before,action:{type:'repay-full'}};
 expect(reviewedFleetTerms('finance',{...activeLoan,debtBeforeMinor:'1000'})).not.toEqual(reviewedFleetTerms('finance',activeLoan));
});
