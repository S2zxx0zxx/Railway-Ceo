import {expect,it} from 'vitest';
import {projectTripContribution} from '../src/rail/economy/trip-contribution';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import type {JournalEntry} from '../src/domain/models';

type Posting=JournalEntry['postings'][number];
const pair=(debit:string,credit:string,n:string)=>[
 {accountId:debit,debitMinor:n,creditMinor:'0',currency:'INR'},
 {accountId:credit,debitMinor:'0',creditMinor:n,currency:'INR'},
] as Posting[];

it('counts charges, penalties, grants and prepaid fuel exactly once',()=>{
 const base=[...pair('cash','passenger-revenue','10000'),...pair('cash','cargo-revenue','2000'),
  ...pair('track','cash','750'),...pair('terminal','cash','250'),...pair('crew','cash','1800'),
  ...pair('refund','cash','900'),...pair('delay','cash','250'),...pair('energy-expense','energy-inventory','3300')];
 const incentives=[...pair('cash','subsidy-revenue','1500'),...pair('cash','fine-revenue','250')];
 const view=projectTripContribution({base,incentives,quotedCostMinor:'8000',quotedSalesMinor:'12100'});
 expect(view).toMatchObject({energyMinor:'3300',grossSalesMinor:'12000',delayMinor:'250',variableExpenseMinor:'7250',
  contributionMinor:'6500',cashMovementMinor:'9800',actualVsQuotedCostMinor:'-750',actualVsQuotedSalesMinor:'-100'});
 expect(()=>projectTripContribution({base,incentives:pair('cash','subsidy-revenue','1500').slice(0,1),quotedCostMinor:'8000',quotedSalesMinor:'12100'})).toThrow('Unreconciled');
});
it.each(['easy','realism'] as const)('replays actual %s contribution and reconciles it to journal entries',async difficulty=>{
 const seed=20261203,s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'RC25 incurred cost reconciliation',
   baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty,seed});
 try{
   const a=await s.runtime.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum,trainId=s.starterTrainId,templateId=s.starterTemplateId;
   const q=await a.quoteTrip({quoteId:'contribution-q',trainId,templateId},sum());
   const d=await a.dispatch({commandId:'contribution-start',quoteId:q.quote.quote.id},sum());
   const before=(await a.inspectManagement()).trips[0];
   expect(before.contribution).toBeNull();
   const eta=(await a.inspectManagement()).rows.find(x=>x.trainId===trainId)!.trip!.expectedArrivalSimS;
   await a.advance(eta,500,sum());
   const result=await a.settle({commandId:'contribution-terminal',tripId:d.receipt.tripId},sum());
   const c=(await a.inspectManagement()).trips[0].contribution!;
   if(difficulty==='easy')expect(BigInt(c.subsidyMinor)).toBeGreaterThan(0n);
   else expect(c.subsidyMinor).toBe('0');
   expect(BigInt(c.trackMinor)).toBeGreaterThan(0n);
   expect(BigInt(c.terminalMinor)).toBeGreaterThan(0n);
   expect(BigInt(c.crewMinor)).toBeGreaterThan(0n);
   expect(BigInt(c.energyMinor)).toBeGreaterThan(0n);
   expect(BigInt(c.cashMovementMinor)-BigInt(c.energyMinor)).toBe(BigInt(c.contributionMinor));
   const reopened=await s.runtime.open(JSON.parse(JSON.stringify(result.snapshot)));
   expect((await reopened.inspectManagement()).trips[0].contribution).toEqual(c);
 }finally{s.session.close();}
},30000);
