import {installRailwayProfile} from '../../src/rail/profiling';
export type Sample={wallMs:number;cpuUserUs?:number;cpuSystemUs?:number;rssBytes?:number;heapUsedBytes?:number};
type Stage={started:number;completed:number;active:number;wallTotalMs:number;wallMinMs:number|null;wallMaxMs:number;cpuUserTotalUs:number|null;cpuSystemTotalUs:number|null;sampledPeakRssBytes:number|null;sampledPeakHeapUsedBytes:number|null};
const max=(a:number|null,b:number|undefined)=>b===undefined?a:Math.max(a??0,b);
export function createProfile(sample:()=>Sample,checkpoint?:(snapshot:()=>Record<string,Stage>)=>void){
 const stages:Record<string,Stage>={};
 const snapshot=()=>structuredClone(stages);
 const emit=()=>checkpoint?.(snapshot);
 const stop=installRailwayProfile(stage=>{
  const a=sample(),r=stages[stage]??(stages[stage]={started:0,completed:0,active:0,wallTotalMs:0,wallMinMs:null,wallMaxMs:0,cpuUserTotalUs:null,cpuSystemTotalUs:null,sampledPeakRssBytes:null,sampledPeakHeapUsedBytes:null});
  r.started++;r.active++;r.sampledPeakRssBytes=max(r.sampledPeakRssBytes,a.rssBytes);r.sampledPeakHeapUsedBytes=max(r.sampledPeakHeapUsedBytes,a.heapUsedBytes);
  emit();let done=false;
  return ()=>{if(done)return;done=true;const b=sample(),d=b.wallMs-a.wallMs;
   r.completed++;r.active--;r.wallTotalMs+=d;r.wallMinMs=r.wallMinMs===null?d:Math.min(r.wallMinMs,d);r.wallMaxMs=Math.max(r.wallMaxMs,d);
   if(a.cpuUserUs!==undefined&&b.cpuUserUs!==undefined)r.cpuUserTotalUs=(r.cpuUserTotalUs??0)+b.cpuUserUs-a.cpuUserUs;
   if(a.cpuSystemUs!==undefined&&b.cpuSystemUs!==undefined)r.cpuSystemTotalUs=(r.cpuSystemTotalUs??0)+b.cpuSystemUs-a.cpuSystemUs;
   r.sampledPeakRssBytes=max(r.sampledPeakRssBytes,b.rssBytes);r.sampledPeakHeapUsedBytes=max(r.sampledPeakHeapUsedBytes,b.heapUsedBytes);emit();
  };
 });
 return {snapshot,stop};
}
