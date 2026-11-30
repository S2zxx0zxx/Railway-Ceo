import {it,expect} from 'vitest';
import {createScheduler} from '../src/rail/scheduler';
import {object} from '../src/domain/validation';
import {integer} from '../src/domain/units';
it('C40 immutable instance snapshot fast path preserves external validation and replay',async()=>{
 const config={policySha256:'a'.repeat(64),graphSha256s:[],maxPending:100,decodeState:object({total:integer}),events:{add:object({amount:integer})},reduce:(s:Readonly<{total:number}>)=>({state:{total:s.total+1}})};
 const e=createScheduler(config),other=createScheduler(config),start=await e.initialize(0,1,{total:0});
 const q=await e.enqueue(start,Array.from({length:10},()=>({simTimeS:1,kind:'add',payload:{amount:1}})));
 expect(await e.restore(q)).toBe(q);expect(Object.isFrozen(q.pendingEvents[0].payload)).toBe(true);
 const external=await other.restore(q);expect(external).toEqual(q);expect(external).not.toBe(q);
 const a=await e.advance(q,2,100),b=await other.advance(JSON.parse(JSON.stringify(q)),2,100);expect(a).toEqual(b);
 await expect(e.restore({...q,state:{total:9}})).rejects.toThrow();await expect(other.restore({...q,checksum:'0'.repeat(64)})).rejects.toThrow();
});
