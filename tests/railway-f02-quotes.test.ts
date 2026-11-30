import {it,expect} from 'vitest';
import {fixture} from './fixtures/railway-r39';

it('quote expiry frees bounded active capacity but retains retired identity through reload',async()=>{
 const f=await fixture({maxQuotes:1,ttl:1});let c=f.authority;
 for(let i=0;i<8;i++){
  await c.quoteTrip({quoteId:'q'+i,trainId:'t1',templateId:'service-template'},c.snapshot().checksum);
  await expect(c.quoteTrip({quoteId:'overflow'+i,trainId:'t2',templateId:'service-template'},c.snapshot().checksum)).rejects.toThrow('registry limit');
  await c.advance(i+1,20,c.snapshot().checksum);
  const registry=c.persistedQuotes();expect(registry.active).toHaveLength(0);expect(registry.retired).toHaveLength(i+1);
  c=await f.runtime.openPersisted(c.snapshot(),JSON.parse(JSON.stringify(registry)));
  await expect(c.quoteTrip({quoteId:'q'+i,trainId:'t1',templateId:'service-template'},c.snapshot().checksum)).rejects.toThrow('retired');
 }
});
it('consumed identity is preserved by the dispatch receipt while active quote space is reused',async()=>{
 const f=await fixture({maxQuotes:1}),c=f.authority;
 const first=await c.quoteTrip({quoteId:'used',trainId:'t1',templateId:'service-template'},c.snapshot().checksum);
 await c.dispatch({commandId:'dispatch',quoteId:'used'},c.snapshot().checksum);
 expect(c.persistedQuotes().active).toHaveLength(0);
 const restored=await f.runtime.openPersisted(c.snapshot(),c.persistedQuotes());
 expect(await restored.quoteTrip({quoteId:'used',trainId:'t1',templateId:'service-template'},restored.snapshot().checksum)).toEqual(first);
 await expect(restored.quoteTrip({quoteId:'used',trainId:'t2',templateId:'service-template'},restored.snapshot().checksum)).rejects.toThrow('conflict');
 await restored.quoteTrip({quoteId:'new',trainId:'t2',templateId:'service-template'},restored.snapshot().checksum);
 await expect(restored.dispatch({commandId:'second',quoteId:'used'},restored.snapshot().checksum)).rejects.toThrow();
 expect(restored.snapshot().state.receipts).toHaveLength(1);
});
it('legacy quote arrays migrate losslessly and malformed retirement cannot authorize a quote',async()=>{
 const f=await fixture({maxQuotes:1,ttl:1}),c=f.authority;
 await c.quoteTrip({quoteId:'legacy',trainId:'t1',templateId:'service-template'},c.snapshot().checksum);
 const legacy=c.issuedQuotes();await c.advance(1,20,c.snapshot().checksum);
 const restored=await f.runtime.openPersisted(c.snapshot(),legacy),registry=restored.persistedQuotes();
 expect(registry.retired[0].quoteId).toBe('legacy');
 await expect(f.runtime.openPersisted(c.snapshot(),{...registry,retired:[{...registry.retired[0],trainId:'foreign'}]})).rejects.toThrow('retired quote');
 await expect(f.runtime.openPersisted(c.snapshot(),{...registry,retired:[registry.retired[0],registry.retired[0]]})).rejects.toThrow('duplicate');
 await expect(restored.dispatch({commandId:'stale',quoteId:'legacy'},restored.snapshot().checksum)).rejects.toThrow('expired or stale quote');
 expect(restored.snapshot().checksum).toBe(c.snapshot().checksum);
});
