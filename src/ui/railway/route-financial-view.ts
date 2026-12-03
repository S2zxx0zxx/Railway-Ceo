import {minor} from '../../domain/units';

type MinorPosting={accountId:string;debitMinor:string;creditMinor:string};

/** Read-only view of a locked hold; available cash is not the same as either
 * the reserve or the cost estimate. Do not mutate/invalidate the saved quote. */
export function previewRouteHold(availableMinor:string,holdMinor:string){
 const available=BigInt(minor(availableMinor)),hold=BigInt(minor(holdMinor));
 return hold<=available
  ?{kind:'available' as const,remainingMinor:minor(String(available-hold))}
  :{kind:'shortfall' as const,shortfallMinor:minor(String(hold-available))};
}

/** These rows cover the base terminal command only. No inference about final
 * trip profitability or separate subsidies/fines/depreciation. Prepaid energy
 * consumption is an inventory expense, not another debit to cash. */
export function projectBaseTripSettlement(postings:readonly MinorPosting[]){
 if(!postings.length)return null;
 let received=0n,paid=0n,energy=0n;
 for(const row of postings){
  const debit=BigInt(minor(row.debitMinor)),credit=BigInt(minor(row.creditMinor));
  if(row.accountId==='cash'){received+=debit;paid+=credit;}
  if(row.accountId==='energy-expense')energy+=debit-credit;
 }
 return {cashReceivedMinor:minor(String(received)),cashPaidMinor:minor(String(paid)),energyExpenseMinor:minor(String(energy))};
}
