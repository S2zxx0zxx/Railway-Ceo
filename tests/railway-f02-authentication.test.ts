import {it,expect} from 'vitest';
import {fixture} from './fixtures/railway-r39';
import {applyAccountingCommand,inspectAccountingBook,type AccountingSources} from '../src/rail/economy/accounting';
it('batched accounting authentication rejects tampering on both sides of a 128-row boundary',async()=>{
 const f=await fixture(),s=f.authority.snapshot().state;
 const c:AccountingSources={catalog:f.catalog,demand:s.demand,revenue:s.revenue,energy:s.energy,operations:s.operations,incentives:s.incentives};
 const expectedSources={demand:s.demand.revision,revenue:s.revenue.revision,energy:s.energy.revision,operations:s.operations.revision,incentives:s.incentives.revision};
 let book=s.accounting;
 for(let i=0;i<130;i++)book=await applyAccountingCommand(book,c,{expectedRevision:book.revision,expectedSources,commandId:'auth-'+i,action:{type:'advance',atSimS:i}});
 const good=await inspectAccountingBook(book,c);
 for(const at of [0,127,128,book.transactions.length-1]){
  const corrupt=JSON.parse(JSON.stringify(book));corrupt.transactions[at].payloadSha256='f'.repeat(64);
  await expect(inspectAccountingBook(corrupt,c)).rejects.toThrow('historical transaction evidence changed');
 }
 expect(await inspectAccountingBook(book,c)).toEqual(good);
 const undefinedField={...JSON.parse(JSON.stringify(book)),unknown:undefined};
 await expect(inspectAccountingBook(undefinedField,c)).rejects.toThrow();
 const symbolField=Object.assign(JSON.parse(JSON.stringify(book)),{[Symbol('ignored-by-json')]:1});
 await expect(inspectAccountingBook(symbolField,c)).rejects.toThrow();
},30000);
