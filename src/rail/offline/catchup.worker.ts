import {rebuildRailwayRuntime,type RailwayWorkerRecipe} from './runtime';
import {createRailwayStore} from '../persistence';
import {beginRailwayProfile,installRailwayProfile} from '../profiling';
export type CatchupWorkerRequest={recipe?:RailwayWorkerRecipe;configurationSha256:string;limits:unknown;options:{databaseName?:string;offlinePolicy:unknown};command:unknown;expected:unknown};
export type CatchupWorkerReply={ok:true;result:Awaited<ReturnType<ReturnType<typeof createRailwayStore>['execute']>>}|{ok:false;error:string};
const scope=self as unknown as {onmessage:((e:MessageEvent<CatchupWorkerRequest>)=>void)|null;postMessage:(v:CatchupWorkerReply)=>void};
// This worker belongs to a single runner. Reuse only that company's
// validated simulation. Every batch still reads and checks the durable head.
let runtime:Awaited<ReturnType<typeof rebuildRailwayRuntime>>|undefined;
scope.onmessage=async e=>{
 let store:ReturnType<typeof createRailwayStore>|undefined;
 // QA build only. Chromium tracing captures these worker-local spans; no
 // diagnostic input, timings or result enters the save or command authority.
 const stop=import.meta.env.VITE_F01_PROFILE==='1'?installRailwayProfile(stage=>{
  const start=performance.now();return ()=>{const name='railway:'+stage;performance.measure(name,{start,end:performance.now()});performance.clearMeasures(name);};
 }):undefined;
 try{
  const q=e.data;
  if(!runtime){
    if(!q.recipe)throw Error('R40: missing initial worker recipe');
    const finishRebuild=beginRailwayProfile('worker.rebuild');
    try{runtime=await rebuildRailwayRuntime(q.recipe,q.configurationSha256);}finally{finishRebuild();}
  }else if(q.recipe||runtime.configurationSha256!==q.configurationSha256){
    throw Error('R40: worker recipe changed');
  }
  store=createRailwayStore(runtime,q.limits,q.options);
  const finishExecute=beginRailwayProfile('worker.execute');
  const result=await (async()=>{try{return await store!.execute(q.command,q.expected);}finally{finishExecute();}})();
  scope.postMessage({ok:true,result});
 }catch(err){scope.postMessage({ok:false,error:err instanceof Error?err.message:String(err)});}
 finally{store?.close();stop?.();}
};
