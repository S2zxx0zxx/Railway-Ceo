import {it,expect} from 'vitest';
import {stressFleet} from '../tools/stress/railway-stress';
import {performance} from 'node:perf_hooks';
if(process.env.RC38_LIFETIME_WORKLOAD==='1'){
 it('processes and reopens 5,001 actual terminal receipts in a synthetic aggregate',async()=>{
  const start=performance.now();
  const r=await stressFleet(5001,1024,123,(phase,done)=>{
   if(phase!=='quotes'||done%1000===0)console.log(JSON.stringify({phase,done,ms:performance.now()-start}));
  },()=>{if(performance.now()-start>=900000)throw Error('lifetime workload deadline');});
  expect(r.settlements).toBe(5001);
  console.log('RC38_SYNTHETIC_TERMINAL_EVIDENCE '+JSON.stringify(r));
 },900000);
}else it('RC38 lifetime proof is an opt-in workload',()=>{expect(process.env.RC38_LIFETIME_WORKLOAD).not.toBe('1');});
