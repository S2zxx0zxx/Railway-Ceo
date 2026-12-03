import {minor,signedMinor} from '../../domain/units';
import type {JournalEntry} from '../../domain/models';

type Posting=JournalEntry['postings'][number];

/** Marginal, settled trip economics. Read only the authoritative entries
 * explicitly linked to this trip. Inventory was paid at purchase, so its
 * used value impacts contribution but not cash spent at settlement.
 * Company overhead, financing, maintenance and depreciation are excluded. */
export function projectTripContribution(input:{base:readonly Posting[];incentives:readonly Posting[];quotedCostMinor:string;quotedSalesMinor:string}){
 const {base,incentives}=input;
 const net=(rows:readonly Posting[],account:string)=>rows.reduce((n,p)=>p.accountId===account?
   n+BigInt(p.debitMinor)-BigInt(p.creditMinor):n,0n);
 const track=net(base,'track'),terminal=net(base,'terminal'),crew=net(base,'crew'),fuel=net(base,'energy-expense');
 const refunds=net(base,'refund'),delay=net(base,'delay');
 const sales=-net(base,'passenger-revenue')-net(base,'cargo-revenue'),gridExport=-net(base,'grid-export-revenue');
 const subsidy=-net(incentives,'subsidy-revenue'),fine=-net(incentives,'fine-revenue');
 const expense=track+terminal+crew+fuel+refunds+delay;
 const cash=net(base,'cash')+net(incentives,'cash'),margin=sales+gridExport+subsidy+fine-expense;
 if(margin!==cash-fuel)throw new Error('Unreconciled trip contribution versus cash and prepaid energy');
 const amount=(n:bigint)=>minor(String(n));
 return Object.freeze({trackMinor:amount(track),terminalMinor:amount(terminal),crewMinor:amount(crew),
  energyMinor:amount(fuel),refundMinor:amount(refunds),delayMinor:amount(delay),grossSalesMinor:amount(sales),
  subsidyMinor:amount(subsidy),fineMinor:amount(fine),gridExportMinor:amount(gridExport),variableExpenseMinor:amount(expense),
  contributionMinor:signedMinor(String(margin)),cashMovementMinor:signedMinor(String(cash)),
  actualVsQuotedCostMinor:signedMinor(String(expense-BigInt(minor(input.quotedCostMinor)))),
  actualVsQuotedSalesMinor:signedMinor(String(sales-BigInt(minor(input.quotedSalesMinor))))});
}
