import {expect,it} from 'vitest';
import {assessGameCreditRisk} from '../src/rail/economy/game-credit-risk';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';

const d=86400;
const sample={observedS:7*d,completedTrips:3,availableCashMinor:'100000',assetMinor:'200000',payoffMinor:'10000',
 otherLiabilitiesMinor:'0',payrollArrearsMinor:'0',nearDebtServiceMinor:'1000',currentDebtServiceMinor:'0',revenueMinor:'40000',operatingCostsMinor:'5000'};
it('does not rate sparse histories and does not hide arrears behind cash',()=>{
 expect(assessGameCreditRisk({...sample,completedTrips:2})).toMatchObject({grade:'UNRATED',scoreBps:null});
 expect(assessGameCreditRisk({...sample,observedS:7*d-1})).toMatchObject({grade:'UNRATED',scoreBps:null});
 expect(assessGameCreditRisk({...sample,completedTrips:0,currentDebtServiceMinor:'1'})).toMatchObject({grade:'ARREARS',scoreBps:null});
 expect(assessGameCreditRisk({...sample,payrollArrearsMinor:'1'}).grade).toBe('ARREARS');
});
it('uses bounded conservative stress and monotonically penalizes weaker balance sheets',()=>{
 const good=assessGameCreditRisk(sample),weak=assessGameCreditRisk({...sample,availableCashMinor:'3',payoffMinor:'130000',operatingCostsMinor:'30000'});
 expect(good).toMatchObject({grade:'STRONG',scoreBps:9850,stressedSurplusMinor:'23250'});
 expect(weak.grade).toBe('HIGH RISK');
 expect(weak.scoreBps).toBeLessThan(good.scoreBps!);
 expect(weak.scoreBps).toBeGreaterThanOrEqual(0);
});
it('connects debt at the actual private scheduler boundary and preserves it on reopen',async()=>{
 const seed=77,s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Credit stress',
   baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
 try{
  const a=await s.runtime.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum;
  expect((await a.inspectFinance()).creditRisk.grade).toBe('UNRATED');
  await a.finance({commandId:'rc29-loan',action:{type:'borrow-offer',offerId:'bharat-rail-term-loan',principalMinor:'50000000'}},sum());
  await a.advance(8*d,1000,sum());
  expect((await a.inspectFinance()).creditRisk).toMatchObject({grade:'UNRATED',projectedDueMinor:'14125000'});
  await a.advance(15*d,1000,sum());
  const f=await a.inspectFinance();
  expect(f.creditRisk.grade).toBe('ARREARS');
  const opened=await s.runtime.open(JSON.parse(JSON.stringify(a.snapshot())));
  expect((await opened.inspectFinance()).creditRisk).toEqual(f.creditRisk);
 }finally{s.session.close();}
},30000);
