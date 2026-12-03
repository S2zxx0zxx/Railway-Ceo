import {describe,it,expect} from 'vitest';
import {appendTrustedArray,editTrustedArray,merkleHashSync,trustAndFreeze} from '../src/rail/authenticated-state';

describe('canonical digest on verified append',()=>{
 it('matches cold verification across complete blocks and independent operations',()=>{
  const first=trustAndFreeze(Array.from({length:519},(_,i)=>({id:'receipt-'+i,cash:i})));
  const original=merkleHashSync(first);
  let current:readonly {id:string;cash:number}[]=first;
  for(let i=0;i<31;i++){
   const entries=Array.from({length:1+i%36},(_,j)=>({id:'append-'+i+'-'+j,cash:i+j}));
   current=appendTrustedArray(current,entries);
   const cold=JSON.parse(JSON.stringify(current));
   expect(merkleHashSync(current)).toBe(merkleHashSync(cold));
   expect(Object.isFrozen(current)).toBe(true);
  }
  expect(merkleHashSync(first)).toBe(original);
 });
 it('does not apply a trusted prefix to a foreign array',()=>{
  const before=Array.from({length:700},(_,i)=>({n:i}));const old=merkleHashSync(before);
  before[12]={n:500};
  const longer=appendTrustedArray(before,[{n:900}]);
  expect(merkleHashSync(longer)).toBe(merkleHashSync(JSON.parse(JSON.stringify(longer))));
  expect(merkleHashSync(before)).not.toBe(old);
 });
});


describe('positional block reuse from authoritative array edits',()=>{
 it('matches entirely cold hashing after replacements and offsets crossing full blocks',()=>{
  const fixture=trustAndFreeze(Array.from({length:1677},(_,n)=>({n,key:'row-'+n})));
  const original=merkleHashSync(fixture);let next=fixture;
  const expected=JSON.parse(JSON.stringify(fixture)) as typeof fixture;
  for(const [at,deleted,added] of [[0,1,1],[255,2,2],[256,1,1],[507,3,5],[768,0,2],[1256,9,0],[1500,1,1],[1010,6,6]] as const){
   const insert=Array.from({length:added},(_,n)=>({n:n+100_000,key:'edit-'+at+'-'+n}));
   next=editTrustedArray(next,at,deleted,insert);
   expected.splice(at,deleted,...insert);
   expect(next).toEqual(expected);
   expect(merkleHashSync(next)).toBe(merkleHashSync(expected));
  }
  expect(merkleHashSync(fixture)).toBe(original);
  expect(()=>editTrustedArray(next,-1,1,[])).toThrow();
  expect(()=>editTrustedArray(next,next.length,1,[])).toThrow();
 });
 it('does not bless a detached copy before hashing its actual contents',()=>{
  const trusted=trustAndFreeze(Array.from({length:1025},(_,n)=>({n})));
  const digest=merkleHashSync(trusted),detached=JSON.parse(JSON.stringify(trusted)) as typeof trusted;
  detached[300]={n:88238};
  const updated=editTrustedArray(detached,721,1,[{n:122}]);
  expect(merkleHashSync(updated)).toBe(merkleHashSync(JSON.parse(JSON.stringify(updated))));
  expect(merkleHashSync(updated)).not.toBe(digest);
 });
});
