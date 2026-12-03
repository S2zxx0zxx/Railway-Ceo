import {describe,it,expect} from 'vitest';
import {appendTrustedArray,merkleHashSync,trustAndFreeze} from '../src/rail/authenticated-state';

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
