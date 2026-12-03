import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { sha256Sync } from '../src/rail/domain-checkpoint';
import { merkleHashSync, trustAndFreeze } from '../src/rail/authenticated-state';

it('reuses SHA scratch without altering UTF-8, padding, or subsequent input digests',()=>{
  const examples=['','abc','रेल 🚆','\uD800','\uDC00','\u0000',
    ...[54,55,56,57,63,64,65,21797,21821,21822,21823,65539].flatMap(n=>[
      'x'.repeat(n),'🚆'.repeat(n),'中'.repeat(n),
    ])];
  for(const value of examples){
    expect(sha256Sync(value)).toBe(createHash('sha256').update(value).digest('hex'));
    expect(sha256Sync('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  }
});
it('primitive cache preserves JSON type separation and exact material after eviction',()=>{
  const all=[null,false,true,1,'1','true','null','é',...Array.from({length:3000},(_,i)=>'row-'+i)];
  for(const v of [...all,...all.slice(0,10)])expect(merkleHashSync(v)).toBe(sha256Sync(JSON.stringify(v)));
  const row=trustAndFreeze({parts:all.slice(0,20),id:'stable',seals:[true,'true'],revision:2});
  expect(merkleHashSync(row)).toBe(merkleHashSync(structuredClone(row)));
});
