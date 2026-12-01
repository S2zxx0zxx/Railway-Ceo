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
it('trusted accounting continuation equals cold replay and failed siblings cannot poison the prefix',async()=>{
 const {RollingStockCatalog}=await import('../src/rail/catalog');
 const f=await fixture(),s=f.authority.snapshot().state;
 const c:AccountingSources={catalog:f.catalog,demand:s.demand,revenue:s.revenue,energy:s.energy,operations:s.operations,incentives:s.incentives};
 const cold:AccountingSources={...c,catalog:await RollingStockCatalog.prepare(JSON.parse(JSON.stringify(f.catalog.snapshot())))};
 const expectedSources={demand:s.demand.revision,revenue:s.revenue.revision,energy:s.energy.revision,operations:s.operations.revision,incentives:s.incentives.revision};
 const command=(book:any,id:string,action:unknown)=>({expectedRevision:book.revision,expectedSources,commandId:id,action});
 let book=s.accounting;
 for(let i=0;i<12;i++){
  const before=JSON.stringify(book);
  const [a,b]=await Promise.all([applyAccountingCommand(book,c,command(book,'left-'+i,{type:'advance',atSimS:i})),applyAccountingCommand(book,c,command(book,'right-'+i,{type:'advance',atSimS:i+1}))]);
  await expect(applyAccountingCommand(book,c,command(book,'bad-'+i,{type:'repay',atSimS:i,loanId:'absent',amountMinor:'1'}))).rejects.toThrow();
  expect(JSON.stringify(book)).toBe(before);
  expect(await inspectAccountingBook(a,c)).toEqual(await inspectAccountingBook(a,cold));
  expect(await inspectAccountingBook(b,c)).toEqual(await inspectAccountingBook(b,cold));book=a;
 }
 const tampered=JSON.parse(JSON.stringify(book));tampered.transactions[0].payloadSha256='e'.repeat(64);
 await expect(applyAccountingCommand(tampered,c,command(tampered,'after-tamper',{type:'advance',atSimS:100}))).rejects.toThrow('historical transaction evidence changed');
 const changed=JSON.parse(JSON.stringify(c.operations));changed.events[0].asset.purchaseMinor='9999';
 await expect(inspectAccountingBook(book,{...c,operations:changed})).rejects.toThrow();
 expect(await inspectAccountingBook(book,c)).toEqual(await inspectAccountingBook(book,cold));
},30000);
it('dependency continuation matches independent cold replay across source reservations and settlements',async()=>{
 const {RollingStockCatalog}=await import('../src/rail/catalog'),{installRailwayProfile}=await import('../src/rail/profiling');
 const f=await fixture({capacity:3,passengers:500}),c=f.authority;let continuations=0;
 const stop=installRailwayProfile(stage=>{if(stage==='accounting.authenticatedDependencyContinuation')continuations++;return ()=>{};});
 async function compare(){const s=c.snapshot().state,ctx:AccountingSources={catalog:f.catalog,demand:s.demand,revenue:s.revenue,energy:s.energy,operations:s.operations,incentives:s.incentives};const cold={...ctx,catalog:await RollingStockCatalog.prepare(JSON.parse(JSON.stringify(f.catalog.snapshot())))};expect(await inspectAccountingBook(s.accounting,ctx)).toEqual(await inspectAccountingBook(s.accounting,cold));}
 try{
  await compare();
  for(let i=1;i<=3;i++){await c.quoteTrip({quoteId:'dep-q'+i,trainId:'t'+i,templateId:'service-template'},c.snapshot().checksum);await c.dispatch({commandId:'dep-d'+i,quoteId:'dep-q'+i},c.snapshot().checksum);await compare();}
  await c.advance(110,100,c.snapshot().checksum);await compare();
  for(const trip of [...c.snapshot().state.receipts]){await c.settle({commandId:'dep-s'+trip.tripId,tripId:trip.tripId},c.snapshot().checksum);await compare();}
  expect(continuations).toBeGreaterThan(0);
 }finally{stop();}
},30000);
