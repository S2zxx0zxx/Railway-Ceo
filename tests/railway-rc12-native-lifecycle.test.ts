import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {bindRailwayLifecycle, type createOfflineRunner} from '../src/rail/offline/lifecycle';

const {nativeListen}=vi.hoisted(()=>({nativeListen:vi.fn()}));
vi.mock('@capacitor/app',()=>({App:{addListener:nativeListen}}));
vi.mock('../src/platform/native',()=>({nativePlatform:true}));

type Runner=ReturnType<typeof createOfflineRunner>;
type View=Awaited<ReturnType<Runner['open']>>;
type BridgeListener=(state:{isActive:boolean})=>void;

function host(){
 const view={revision:1} as View;
 const runner={wakeFromHost:vi.fn(async (project:(value:View)=>void)=>{project(view);return view;}),close:vi.fn()};
 return {runner, bind:(onError=vi.fn())=>bindRailwayLifecycle(runner as unknown as Runner,{
   onProgress:vi.fn(),onError,foregroundHeartbeatMs:5000,
 })};
}

beforeEach(()=>{
 vi.useFakeTimers();
 vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));
 vi.stubGlobal('window',new EventTarget());
});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();nativeListen.mockReset();});

describe('RC-12 private Android authoritative lifecycle with native bridge degradation',()=>{
 it('anchors and keeps clock wakes live when the native registration rejects',async()=>{
  const absent=Error('bridge registration rejected'),report=vi.fn();
  nativeListen.mockRejectedValueOnce(absent);
  const {runner,bind}=host();
  const adapter=await bind(report);
  await vi.advanceTimersByTimeAsync(0);
  expect(runner.wakeFromHost).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledExactlyOnceWith(absent);
  await vi.advanceTimersByTimeAsync(5000);
  expect(runner.wakeFromHost).toHaveBeenCalledTimes(2);
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0);
  expect(runner.wakeFromHost).toHaveBeenCalledTimes(3);
  await adapter.dispose();
  window.dispatchEvent(new Event('pageshow'));
  await vi.advanceTimersByTimeAsync(10000);
  expect(runner.wakeFromHost).toHaveBeenCalledTimes(3);
  expect(runner.close).toHaveBeenCalledTimes(1);
 });
 it('begins foreground simulation without waiting for native registration, and removes a late handle after disposal',async()=>{
  let finish!:()=>void, bridgeListener!:BridgeListener;
  const remove=vi.fn(async()=>{});
  nativeListen.mockImplementationOnce((_:string,cb:BridgeListener)=>new Promise(resolve=>{
   finish=()=>resolve({remove});bridgeListener=cb;
  }));
  const {runner,bind}=host();
  const registration=bind();
  try{
   await vi.advanceTimersByTimeAsync(5000);
   expect(runner.wakeFromHost).toHaveBeenCalledTimes(2);
   const adapter=await registration;
   await adapter.dispose();
   expect(runner.close).toHaveBeenCalledTimes(1);
  }finally{
   // Also release the old blocked implementation so the baseline exits cleanly.
   finish();
  }
  await vi.advanceTimersByTimeAsync(0);
  expect(remove).toHaveBeenCalledTimes(1);
  bridgeListener({isActive:true});
  expect(runner.wakeFromHost).toHaveBeenCalledTimes(2);
 });
 it('uses successful native background/foreground events without a second clock',async()=>{
  let listener!:BridgeListener;
  const remove=vi.fn(async()=>{});
  nativeListen.mockImplementationOnce(async (_:string,cb:BridgeListener)=>{listener=cb;return {remove};});
  const {runner,bind}=host();
  const adapter=await bind();
  await vi.advanceTimersByTimeAsync(0);
  listener({isActive:false});
  await vi.advanceTimersByTimeAsync(10000);
  expect(runner.wakeFromHost).toHaveBeenCalledTimes(2); // initial + native pause; no hidden timers
  listener({isActive:true});
  await vi.advanceTimersByTimeAsync(5000);
  expect(runner.wakeFromHost).toHaveBeenCalledTimes(4); // resume + one heartbeat
  await adapter.dispose();
  expect(remove).toHaveBeenCalledTimes(1);
 });
});
