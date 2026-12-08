import {describe,expect,it} from 'vitest';
import type {JournalEntry} from '../src/domain/models';
import {reconcileCashOutRows} from '../src/ui/railway/finance-cash-drilldown';

function event(id:string,legs:[string,string,string][]):JournalEntry{
 return {eventId:id,commandId:id,simTimeS:87,payloadSha256:'0'.repeat(64),postings:legs.map(([accountId,debitMinor,creditMinor])=>({accountId,debitMinor,creditMinor,currency:'INR'}))} as JournalEntry;
}
const repayment=event('repay',[['interest','15','0'],['interest-payable','0','15'],['loan-principal','5000','0'],['cash','0','5000'],['interest-payable','100','0'],['cash','0','100']]);
const disposal=event('sell',[['cash','1300','0'],['train-assets','0','1300']]);
const purchase=event('buy',[['train-assets','999','0'],['cash','0','999']]);
const totals=[{category:'operating',cashOutMinor:'100'},{category:'investing',cashOutMinor:'999'},{category:'financing',cashOutMinor:'5000'}] as const;
describe('cash out drill-down',()=>{
 it('shows the exact outgoing portions of a mixed entry and never money coming in',()=>{
  const rows=reconcileCashOutRows([repayment,disposal,purchase],totals);
  expect(rows?.operating).toEqual([{entry:repayment,minor:100n}]);
  expect(rows?.financing).toEqual([{entry:repayment,minor:5000n}]);
  expect(rows?.investing).toEqual([{entry:purchase,minor:999n}]);
 });
 it('does not offer a misleading breakdown if records do not reconcile',()=>{
  expect(reconcileCashOutRows([repayment],totals)).toBeNull();
  expect(reconcileCashOutRows([event('unknown',[['new-account','100','0'],['cash','0','100']])],totals)).toBeNull();
  expect(reconcileCashOutRows([event('mispaired',[['train-assets','998','0'],['cash','0','999']]),repayment],totals)).toBeNull();
 });
});
