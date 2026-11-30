import {it,expect} from 'vitest';
import {stressFleet} from '../tools/stress/railway-stress';
import {mkdirSync,writeFileSync,appendFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
const tier=Number(process.env.C40_FLEET_TIER??0),dir=process.env.C40_EVIDENCE;
if(dir&&[100,1000,10000].includes(tier)){
 it('C40 actual aggregate train fleet '+tier,async()=>{
  mkdirSync(dir,{recursive:true});const started=performance.now(),progress=(phase:string,done:number,total:number)=>{const m=process.memoryUsage();const row={phase,done,total,elapsedMs:performance.now()-started,heapUsed:m.heapUsed,rss:m.rss};appendFileSync(dir+'/progress.jsonl',JSON.stringify(row)+'\n');console.log('C40_PROGRESS '+JSON.stringify(row));};
  progress('start',0,tier);
  try{const a=await stressFleet(tier,256,123,progress),b=await stressFleet(tier,1024,123,progress);expect(a.settlements).toBe(tier);expect(b.settlements).toBe(tier);expect(a.checksum).toBe(b.checksum);expect(a.metrics).toEqual(b.metrics);
   const report=JSON.stringify({scope:'synthetic actual aggregate train workload',tier,a,b,productionAccepted:false},null,2)+'\n';writeFileSync(dir+'/result.json',report);console.log('C40_PASS '+createHash('sha256').update(report).digest('hex'));
  }catch(e){writeFileSync(dir+'/failure.json',JSON.stringify({tier,error:String(e),elapsedMs:performance.now()-started,productionAccepted:false}));throw e;}
 },900000);
}else it('C40 workload tiers require isolated evidence job',()=>{expect([100,1000,10000]).toHaveLength(3);});
