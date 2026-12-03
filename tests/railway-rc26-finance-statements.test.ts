import {expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';

it('reconciles live private cash holds, balance sheet and terminal period postings across reopen',async()=>{
 const seed=62,s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,
   companyName:'Finance statement reconciliation',baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'realism',seed});
 try{
   const a=await s.runtime.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum;
   const opening=(await a.inspectFinance()).accounting;
   expect(opening.liquidityView).toMatchObject({cashMinor:'100000000',reservedCashMinor:'0',availableCashMinor:'100000000'});
   const q=await a.quoteTrip({quoteId:'rc26-quote',trainId:s.starterTrainId,templateId:s.starterTemplateId},sum());
   const d=await a.dispatch({commandId:'rc26-start',quoteId:q.quote.quote.id},sum());
   const pending=(await a.inspectFinance()).accounting;
   expect(BigInt(pending.liquidityView.reservedCashMinor)).toBeGreaterThan(0n);
   expect(BigInt(pending.balanceSheet.cashMinor)-BigInt(pending.liquidityView.reservedCashMinor)).toBe(BigInt(pending.liquidityView.availableCashMinor));
   const eta=(await a.inspectManagement()).rows.find(x=>x.trainId===s.starterTrainId)!.trip!.expectedArrivalSimS;
   await a.advance(eta,1000,sum());
   await a.settle({commandId:'rc26-arrival',tripId:d.receipt.tripId},sum());
   const boundary=await a.inspectFinance();
   expect(boundary.accounting.liquidityView.reservedCashMinor).toBe('0');
   expect(BigInt(boundary.accounting.revenueMinor)).toBeGreaterThan(BigInt(boundary.period!.revenueMinor));
   await a.advance(eta+1,1000,sum());
   const f=await a.inspectFinance(),b=f.accounting.balanceSheet;
   expect(f.period).toMatchObject({endSimS:eta+1,complete:true,closingCashMinor:b.cashMinor,revenueMinor:f.accounting.revenueMinor});
   expect(BigInt(b.totalAssetsMinor)).toBe(BigInt(b.totalLiabilitiesMinor)+BigInt(b.equityMinor));
   expect(BigInt(f.period!.openingCashMinor)+BigInt(f.period!.cashFlowNetMinor)).toBe(BigInt(f.period!.closingCashMinor));
   const reopened=await s.runtime.open(JSON.parse(JSON.stringify(a.snapshot())));
   const replay=await reopened.inspectFinance();
   expect(replay.accounting.balanceSheet).toEqual(b);
   expect(replay.period).toEqual(f.period);
 }finally{s.session.close();}
},30000);
