import {expect,it} from 'vitest';
import {previewRouteHold,projectBaseTripSettlement} from '../src/ui/railway/route-financial-view';

it('separates the actual cash hold from an expense, handling shortfall without precision loss',()=>{
 expect(previewRouteHold('100000000','9720000')).toEqual({kind:'available',remainingMinor:'90280000'});
 expect(previewRouteHold('100','100')).toEqual({kind:'available',remainingMinor:'0'});
 expect(previewRouteHold('9007199254740994','9007199254741000')).toEqual({kind:'shortfall',shortfallMinor:'6'});
});

it('reads cash flows from the base posting only; prepaid energy is not cash paid twice',()=>{
 const postings=[
  {accountId:'cash',debitMinor:'17574400',creditMinor:'0'},
  {accountId:'passenger-revenue',debitMinor:'0',creditMinor:'17574400'},
  {accountId:'refund',debitMinor:'1280000',creditMinor:'0'},
  {accountId:'cash',debitMinor:'0',creditMinor:'1280000'},
  {accountId:'energy-expense',debitMinor:'4909204',creditMinor:'0'},
  {accountId:'energy-inventory',debitMinor:'0',creditMinor:'4909204'},
 ] as const;
 expect(projectBaseTripSettlement(postings)).toEqual({cashReceivedMinor:'17574400',cashPaidMinor:'1280000',energyExpenseMinor:'4909204'});
 expect(projectBaseTripSettlement([])).toBeNull();
 expect(postings[0].creditMinor).toBe('0');
});

it('matches the durable Mumbai–Pune receipt without changing an issued quote or settlement',async()=>{
 const {createIndianPlayableScenario}=await import('../src/rail/guest/private-indian-scenarios');
 const choice={companyName:'RC21 Purity',seed:20261130,baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',economyStart:'starter-v2'} as const;
 const sc=await createIndianPlayableScenario(choice);
 const authority=await sc.runtime.initialize(0,choice.seed,sc.opening);
 const opened=authority.snapshot();
 const finance=await authority.inspectFinance();
 const offer=await authority.quoteTrip({quoteId:'rc21-quoted',templateId:'csmt-pune--rc-dp-01',trainId:sc.starterTrainId},opened.checksum);
 expect(offer.quote.quote.reserveMinor).toBe('9720000');
 expect(previewRouteHold(finance.accounting.liquidityView.availableCashMinor,offer.quote.quote.reserveMinor))
  .toEqual({kind:'available',remainingMinor:'90280000'});
 expect(authority.snapshot().checksum).toBe(opened.checksum);
 const departure=await authority.dispatch({commandId:'rc21-depart',quoteId:offer.quote.quote.id},opened.checksum);
 expect(departure.receipt.quote).toEqual(offer.quote);
 await authority.advance(6329,500,departure.snapshot.checksum);
 await authority.settle({commandId:'rc21-terminal',tripId:departure.receipt.tripId},authority.snapshot().checksum);
 const snapshot=authority.snapshot();
 const post=(await authority.inspectManagement()).trips.find(x=>x.receipt.tripId===departure.receipt.tripId)!;
 expect(post.closure?.distanceM).toBe(192000);
 expect(projectBaseTripSettlement(post.postings)).toEqual({cashReceivedMinor:'17574400',cashPaidMinor:'3078387',energyExpenseMinor:'4909204'});
 expect(authority.snapshot().checksum).toBe(snapshot.checksum);
 const reopened=await sc.runtime.open(snapshot);
 expect((await reopened.inspectManagement()).trips[0].closure).toEqual(post.closure);
});
