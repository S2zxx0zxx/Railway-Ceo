import {afterEach,describe,expect,it,vi} from 'vitest';
import {createRailwayWorkQueue} from '../src/rail/offline/wake-coalescer';

const {newStore}=vi.hoisted(()=>({newStore:vi.fn()}));
vi.mock('../src/rail/persistence',()=>({createRailwayStore:newStore}));
import {bindRailwayLifecycle,createOfflineRunner} from '../src/rail/offline/lifecycle';

const policy={schemaVersion:1,maxWallDeltaMs:60000,simSecondsPerWallSecond:2,maxBacklogSimS:100,maxBatchSimS:20,maxBatchEvents:2,maxBatchesPerWake:3,autoSettleArrivals:true};
type Runtime=Parameters<typeof createOfflineRunner>[0];
type View=Awaited<ReturnType<ReturnType<typeof createOfflineRunner>['open']>>;
type Sample={wallMs:number;sessionId:string;monotonicMs:number};
type WakeCommand={kind:string;input:{sample:Sample|null}};
function gate(){let release!:()=>void;const promise=new Promise<void>(r=>{release=r;});return {promise,release};}

function storeFixture(wakeViews:{catchupPending:boolean}[]=[]){
 let revision=0;
 let head={revision,tag:'head-'+revision,recoveryRequired:false,catchupPending:false};
 const samples:(Sample|null)[]=[];
 const execute=vi.fn(async (command:WakeCommand,cursor:{revision:number;tag:string})=>{
  expect(command.kind).toBe('catchup');
  expect(cursor).toEqual({revision:head.revision,tag:head.tag});
  samples.push(command.input.sample);
  revision++;
  head={...head,revision,tag:'head-'+revision,catchupPending:wakeViews.shift()?.catchupPending??false};
  return {view:head};
 });
 const store={open:vi.fn(async()=>head),execute,close:vi.fn(),reconcileRequest:vi.fn(async()=>undefined)};
 newStore.mockReturnValue(store);
 return {store,samples};
}
const newRunner=()=>createOfflineRunner({} as Runtime,{},{
 offlinePolicy:policy,workerTimeoutMs:1000,mode:'direct',databaseName:'railway-private-clock-p0-unit',
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();newStore.mockReset();});

describe('P0 single authoritative foreground clock',()=>{
 it('serializes an actual mutation before the next host sample; capture at dequeue',async()=>{
  const {samples}=storeFixture();
  const runner=newRunner(),entered=gate(),command=gate(),clock=vi.spyOn(Date,'now').mockReturnValue(1000);
  const action=runner.runExclusive(async()=>{entered.release();await command.promise;return 'saved';});
  await entered.promise;
  const afterAction=runner.wakeFromHost();
  clock.mockReturnValue(4007);
  expect(samples).toEqual([]);
  command.release();
  await expect(action).resolves.toBe('saved');
  await afterAction;
  expect(samples).toHaveLength(1);
  expect(samples[0]?.wallMs).toBe(4007);
  runner.close();
 });
 it('synchronizes a confirmed action before it reads the CAS cursor and uses the same host identity',async()=>{
  const {store,samples}=storeFixture();
  const runner=newRunner(),clock=vi.spyOn(Date,'now').mockReturnValue(1000);
  await runner.wakeFromHost();
  clock.mockReturnValue(2000);
  await runner.runExclusive(async()=>{expect((await store.open()).revision).toBe(2);},{synchronizeClock:true});
  expect(samples.map(s=>s?.wallMs)).toEqual([1000,2000]);
  expect(samples[0]?.sessionId).toBe(samples[1]?.sessionId);
  runner.close();
 });
 it('never invokes a confirmed transaction when the durable catch-up budget is exhausted',async()=>{
  const {samples}=storeFixture([{catchupPending:true},{catchupPending:true},{catchupPending:true}]);
  const runner=newRunner(),action=vi.fn();
  await expect(runner.runExclusive(action,{synchronizeClock:true})).rejects.toThrow('finish durable catch-up');
  expect(action).not.toHaveBeenCalled();
  expect(samples).toHaveLength(3);
  expect(samples.slice(1)).toEqual([null,null]);
  runner.close();
 });
 it('publishes one final host projection after a multi-batch wake',async()=>{
  const {samples}=storeFixture([{catchupPending:true},{catchupPending:true},{catchupPending:false}]);
  const runner=newRunner(),project=vi.fn();
  const finish=await runner.wakeFromHost(project);
  expect(samples).toHaveLength(3);
  expect(finish.revision).toBe(3);
  expect(project.mock.calls).toEqual([[finish]]);
  runner.close();
 });
 it('projects a successful partial durable commit once when the following batch fails',async()=>{
  const {store}=storeFixture([{catchupPending:true}]);
  const original=store.execute.getMockImplementation()!;
  store.execute.mockImplementationOnce(original).mockRejectedValueOnce(Error('worker result unknown'));
  const runner=newRunner(),project=vi.fn();
  await expect(runner.wakeFromHost(project)).rejects.toThrow('worker result unknown');
  expect(project).toHaveBeenCalledTimes(1);
  expect(project.mock.calls[0]?.[0]?.revision).toBe(1);
  expect(store.execute).toHaveBeenCalledTimes(2);
  runner.close();
 });
 it('disabling projection does not pause authority; hidden tabs do not use heartbeat',async()=>{
  vi.useFakeTimers();
  const document=Object.assign(new EventTarget(),{visibilityState:'visible'});
  vi.stubGlobal('document',document);vi.stubGlobal('window',new EventTarget());
  let revision=0,render=false;
  const view=()=>({revision:++revision} as View);
  const host=vi.fn(async (project:(value:View)=>void)=>{const result=view();project(result);return result;});
  const fake={wakeFromHost:host,close:vi.fn()} as unknown as ReturnType<typeof newRunner>;
  const onProgress=vi.fn();
  const lifecycle=await bindRailwayLifecycle(fake,{onProgress,onError:vi.fn(),foregroundHeartbeatMs:5000,shouldProject:()=>render});
  await vi.advanceTimersByTimeAsync(10000);
  expect(host).toHaveBeenCalledTimes(3);
  expect(onProgress).not.toHaveBeenCalled();
  document.visibilityState='hidden';
  await vi.advanceTimersByTimeAsync(10000);
  expect(host).toHaveBeenCalledTimes(3);
  document.visibilityState='visible';render=true;
  await vi.advanceTimersByTimeAsync(5000);
  expect(host).toHaveBeenCalledTimes(4);
  expect(onProgress).toHaveBeenCalledTimes(1);
  await lifecycle.dispose();
 });
 it('reports a projection exception while leaving the foreground wake running',async()=>{
  vi.useFakeTimers();
  vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));
  vi.stubGlobal('window',new EventTarget());
  const view={revision:1} as View;
  const host=vi.fn(async (project:(value:View)=>void)=>{project(view);return view;});
  const runner={wakeFromHost:host,close:vi.fn()} as unknown as ReturnType<typeof newRunner>;
  const error=new Error('projection failed');
  const progress=vi.fn().mockImplementationOnce(()=>{throw error;});
  const report=vi.fn();
  const lifecycle=await bindRailwayLifecycle(runner,{onProgress:progress,onError:report,foregroundHeartbeatMs:5000});
  await vi.advanceTimersByTimeAsync(5000);
  expect(report.mock.calls).toEqual([[error]]);
  expect(host).toHaveBeenCalledTimes(2);
  expect(progress).toHaveBeenCalledTimes(2);
  await lifecycle.dispose();
 });
 it('keeps durable heartbeats running when projection and error observers both throw',async()=>{
  vi.useFakeTimers();
  vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));
  vi.stubGlobal('window',new EventTarget());
  const view={revision:1} as View;
  const wakeFromHost=vi.fn(async (project:(value:View)=>void)=>{project(view);return view;});
  const runner={wakeFromHost,close:vi.fn()} as unknown as ReturnType<typeof newRunner>;
  const onProgress=vi.fn().mockImplementationOnce(()=>{throw Error('projection failed');});
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  const onError=vi.fn(()=>{throw Error('UI error observer failed');});
  const lifecycle=await bindRailwayLifecycle(runner,{onProgress,onError,foregroundHeartbeatMs:5000});
  try{
   await vi.advanceTimersByTimeAsync(10000);
   expect(wakeFromHost).toHaveBeenCalledTimes(3);
   expect(onProgress).toHaveBeenCalledTimes(3);
   expect(onError).toHaveBeenCalledTimes(1);
   expect(log).toHaveBeenCalledTimes(1);
  }finally{await lifecycle.dispose();}
 });
 it('lane failures do not block a later independent wake or replay a mutation',async()=>{
  const q=createRailwayWorkQueue(),write=vi.fn(()=>{throw Error('unknown commit');});
  const failure=q.enqueue(write),after=q.enqueue(()=>456);
  await expect(failure).rejects.toThrow('unknown commit');
  await expect(after).resolves.toBe(456);
  expect(write).toHaveBeenCalledTimes(1);
 });
});
