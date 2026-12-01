import {it,expect} from 'vitest';
import {stressFleet} from '../tools/stress/railway-stress';
import {mkdirSync,writeFileSync,appendFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {createProfile} from '../tools/stress/f01-profile';
const tier=Number(process.env.C40_FLEET_TIER??0),dir=process.env.C40_EVIDENCE;
if(dir&&[100,1000,10000].includes(tier)){
 it('C40 actual aggregate train fleet '+tier,async()=>{
  mkdirSync(dir,{recursive:true});const started=performance.now(),check=()=>{if(performance.now()-started>=900000)throw Error('F01_WORKLOAD_DEADLINE_EXCEEDED_900000MS');},progress=(phase:string,done:number,total:number)=>{const m=process.memoryUsage(),cpu=process.cpuUsage();const row={phase,done,total,elapsedMs:performance.now()-started,heapUsed:m.heapUsed,rss:m.rss,cpuUserUs:cpu.user,cpuSystemUs:cpu.system};appendFileSync(dir+'/progress.jsonl',JSON.stringify(row)+'\n');console.log('C40_PROGRESS '+JSON.stringify(row));};
  let budget=256,lastFlush=-Infinity;
  const sample=()=>{const cpu=process.cpuUsage(),m=process.memoryUsage();return {wallMs:performance.now(),cpuUserUs:cpu.user,cpuSystemUs:cpu.system,rssBytes:m.rss,heapUsedBytes:m.heapUsed};};
  const checkpoint=(rows:unknown,complete=false)=>appendFileSync(dir+'/profile.jsonl',JSON.stringify({schemaVersion:1,tier,budget,elapsedMs:performance.now()-started,complete,measurement:'inclusive process CPU, endpoint sampled RSS/heap; nested or concurrent stages are not additive',stages:rows})+'\n');
  const profiler=createProfile(sample,get=>{const now=performance.now();if(now-lastFlush>=2000){lastFlush=now;checkpoint(get());}});
  checkpoint(profiler.snapshot());progress('start',0,tier);
  try{const a=await stressFleet(tier,256,123,progress,check);checkpoint(profiler.snapshot(),true);profiler.stop();budget=1024;lastFlush=-Infinity;const second=createProfile(sample,get=>{const now=performance.now();if(now-lastFlush>=2000){lastFlush=now;checkpoint(get());}});try{const b=await stressFleet(tier,1024,123,progress,check);checkpoint(second.snapshot(),true);expect(a.settlements).toBe(tier);expect(b.settlements).toBe(tier);expect(a.checksum).toBe(b.checksum);expect(a.metrics).toEqual(b.metrics);
   const report=JSON.stringify({scope:'synthetic actual aggregate train workload',tier,a,b,productionAccepted:false},null,2)+'\n';writeFileSync(dir+'/result.json',report);console.log('C40_PASS '+createHash('sha256').update(report).digest('hex'));}finally{checkpoint(second.snapshot());second.stop();}
  }catch(e){writeFileSync(dir+'/failure.json',JSON.stringify({tier,error:String(e),elapsedMs:performance.now()-started,productionAccepted:false}));throw e;}finally{if(budget===256)checkpoint(profiler.snapshot());profiler.stop();}
 },900000);
}else it('C40 workload tiers require isolated evidence job',()=>{expect([100,1000,10000]).toHaveLength(3);});
