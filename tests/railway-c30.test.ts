import {describe,it,expect} from 'vitest';
import {anchorClock,observeClock,checkClock} from '../src/rail/offline';
import {catchupResumeSample,isDefiniteStaleRevision} from '../src/rail/offline/resume';
import {createWakeCoalescer} from '../src/rail/offline/wake-coalescer';
import {MAX_INTEGER} from '../src/domain/units';
const day=86400000;
const policy={schemaVersion:1,maxWallDeltaMs:day,simSecondsPerWallSecond:1,maxBacklogSimS:86400,maxBatchSimS:3600,maxBatchEvents:100,maxBatchesPerWake:5,autoSettleArrivals:false};
const sample=(wallMs:number,monotonicMs=wallMs,sessionId='one')=>({wallMs,monotonicMs,sessionId});
describe('C30 lifecycle and clock recovery (synthetic policy, not balance approval)',()=>{
 it('only recognizes definite storage CAS rejection, not unknown worker outcomes',()=>{expect(isDefiniteStaleRevision(Error('R39: STALE_DURABLE_REVISION'))).toBe(true);for(const e of [Error('worker timed out'),Error('worker stopped'),Error('callback failed'),Error('STALE_DURABLE_REVISION'),'R39: STALE_DURABLE_REVISION'])expect(isDefiniteStaleRevision(e)).toBe(false);});
 it('does not resample already credited interval after confirmed CAS loss',()=>{const c=anchorClock(policy,sample(1000),0);expect(catchupResumeSample(sample(999),c)).toBeNull();expect(catchupResumeSample(sample(1000,1,'two'),c)).toBeNull();expect(catchupResumeSample(sample(1001),c)).toEqual(sample(1001));expect(catchupResumeSample(null,c)).toBeNull();expect(catchupResumeSample(sample(1000),undefined)).toEqual(sample(1000));});
 it('90 days of bounded daily accrual and hourly partitions yield equal clock totals',()=>{let a=anchorClock(policy,sample(0),0),b=a;for(let d=1;d<=90;d++){a=observeClock(a,sample(d*day),a.targetSimS).clock;for(let h=1;h<=24;h++)b=observeClock(b,sample((d-1)*day+h*3600000),b.targetSimS).clock;}expect(a).toEqual(b);expect(a.targetSimS).toBe(7776000);expect(a.creditedWallMs).toBe(90*day);});
 it('90-day absence credits only explicit cap and cannot recredit after restart',()=>{const c=anchorClock(policy,sample(0),0),a=observeClock(c,sample(90*day,0,'two'),0);expect(a.creditedSimS).toBe(86400);expect(a.discardedWallMs).toBe(89*day);const b=observeClock(a.clock,sample(90*day,0,'three'),86400);expect(b.creditedSimS).toBe(0);expect(b.clock.wallHighMs).toBe(90*day);});
 it('fails closed on simulation or diagnostic-counter overflow',()=>{const c=anchorClock(policy,sample(0),MAX_INTEGER);expect(()=>observeClock(c,sample(1000),MAX_INTEGER)).toThrow();const b={...anchorClock(policy,sample(1000),0),rollbackCount:MAX_INTEGER};expect(()=>observeClock(b,sample(999,1001),0)).toThrow();});
 it('persisted watermark preserves fractional time over restart and rollback',()=>{const c=anchorClock(policy,sample(1000),0),a=observeClock(c,sample(1500),0).clock,b=observeClock(a,sample(1400,0,'two'),0).clock,d=observeClock(b,sample(2000,600,'two'),0).clock;expect(d.targetSimS).toBe(1);expect(d.rollbackCount).toBe(1);expect(checkClock(d,policy,1)).toEqual(d);});
 it('dispose prevents trailing wake after a pending task resolves',async()=>{let calls=0,finish!:()=>void;const q=createWakeCoalescer(()=>{calls++;return new Promise<void>(r=>{finish=r;});},()=>{});q.request();q.request(true);q.dispose();finish();await Promise.resolve();expect(calls).toBe(1);expect(q.status().disposed).toBe(true);});
});

import {encodeRecoveryFile,readRecoveryFile} from '../src/rail/persistence/import';
describe('C30 guest recovery file routing',()=>{
 const seal={payload:'{}',tag:'a'.repeat(64)};
 const file=(s:string)=>{const data=new TextEncoder().encode(s);return {size:data.length,arrayBuffer:async()=>data.buffer as ArrayBuffer};};
 it('keeps the prior envelope when no archives exist',async()=>{expect(await readRecoveryFile(file(encodeRecoveryFile({seal,archives:[]})))).toEqual({kind:'legacy',value:seal});});
 it('retains the full archive bundle and rejects malformed outer schema',async()=>{const b={seal,archives:[{key:'co:hash',payload:'{}'}]};expect(await readRecoveryFile(file(encodeRecoveryFile(b)))).toEqual({kind:'checkpoint',value:b});await expect(readRecoveryFile(file(JSON.stringify({...b,unexpected:true})))).rejects.toThrow();});
});
