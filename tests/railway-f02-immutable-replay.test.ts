import {it,expect} from 'vitest';
import {deeplyImmutable,immutableReplayCache} from '../src/rail/immutable-replay';
import {fixture} from './fixtures/railway-r39';
import {inspectAccountingBook,inspectAccountingTimeline,inspectAccountingTimelineIndex,decodeAccountingBook} from '../src/rail/economy/accounting';
import {installRailwayProfile} from '../src/rail/profiling';
import {decodeOperatingBook,inspectOperatingBook,inspectMaintenanceAvailability} from '../src/rail/economy/operations';

const freeze=<T>(v:T):T=>{if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;};
it('immutable replay shares concurrent validation only for exact immutable source identities',async()=>{
 const cached=immutableReplayCache<number>(),engine={},book=freeze({revision:1,rows:[{amount:'1'}]}),source=freeze({revision:1});let calls=0;
 const compute=async()=>++calls;
 expect(await Promise.all([cached(engine,[book,source],compute),cached(engine,[book,source],compute)])).toEqual([1,1]);
 expect(await cached(engine,[book,freeze({revision:1})],compute)).toBe(2);
 expect(await cached({},[book,source],compute)).toBe(3);
 const shallow=Object.freeze({rows:[1]});
 expect(deeplyImmutable(shallow)).toBe(false);
 await cached(engine,[shallow,source],compute);shallow.rows.push(2);
 expect(await cached(engine,[shallow,source],compute)).toBe(5);
 const cyclic:any={};cyclic.self=cyclic;Object.freeze(cyclic);expect(deeplyImmutable(cyclic)).toBe(false);
 expect(deeplyImmutable(Object.freeze(new Map()))).toBe(false);
 expect(deeplyImmutable(Object.freeze({get value(){return 1;}}))).toBe(false);
});
it('failed immutable validation is retried, never retained as a trusted checkpoint',async()=>{
 const cached=immutableReplayCache<number>(),engine={},input=freeze({x:1});let calls=0;
 const compute=async()=>{calls++;throw Error('invalid evidence');};
 await expect(cached(engine,[input],compute)).rejects.toThrow('invalid evidence');
 await expect(cached(engine,[input],compute)).rejects.toThrow('invalid evidence');expect(calls).toBe(2);
});
it('accounting cached projections equal cold full replay and invalidate each changed source',async()=>{
 const f=await fixture(),state=f.authority.snapshot().state;
 const sources={catalog:f.catalog,demand:state.demand,revenue:state.revenue,energy:state.energy,operations:state.operations,incentives:state.incentives};
 let replays=0;const stop=installRailwayProfile(stage=>{if(stage==='accounting.replay')replays++;return ()=>{};});
 try{
  const before=replays,view=await inspectAccountingBook(state.accounting,sources);
  await decodeAccountingBook(state.accounting,sources);const timeline=await inspectAccountingTimeline(state.accounting,sources);
  expect(replays-before).toBeLessThanOrEqual(1);expect(timeline.view).toEqual(view);
  for(const key of ['market','equity','routes'] as const)await expect(inspectAccountingBook(state.accounting,{...sources,[key]:null})).rejects.toThrow();
  const coldSources={...structuredClone({...sources,catalog:undefined}),catalog:f.catalog};
  expect(await inspectAccountingBook(structuredClone(state.accounting),coldSources)).toEqual(view);
  expect(Object.isFrozen(view.journal)).toBe(true);expect(()=>{(view.journal as any).push({});}).toThrow();
  for(const key of ['demand','revenue','energy','operations','incentives'] as const){
   const invalid=freeze({...structuredClone(sources[key]),unexpectedAuthority:true});
   await expect(inspectAccountingBook(state.accounting,{...sources,[key]:invalid})).rejects.toThrow();
  }
  const tampered=freeze({...structuredClone(state.accounting),openingCashMinor:'0'});
  await expect(inspectAccountingBook(tampered,sources)).rejects.toThrow();
  const mutable={...structuredClone(state.accounting)};expect(await inspectAccountingBook(mutable,sources)).toEqual(view);
  mutable.revision++;await expect(inspectAccountingBook(mutable,sources)).rejects.toThrow();
 }finally{stop();}
},30000);
it('operating projections preserve cold validation, availability time and mutation rejection',async()=>{
 const f=await fixture(),input=f.authority.snapshot().state.operations;
 const view=inspectOperatingBook(f.catalog,input);
 expect(inspectOperatingBook(f.catalog,structuredClone(input))).toEqual(view);
 expect(inspectMaintenanceAvailability(f.catalog,input,'t1',0)).toBe('AVAILABLE');
 expect(()=>inspectMaintenanceAvailability(f.catalog,input,'t1',-1)).toThrow();
 const mutable={...structuredClone(input)};expect(decodeOperatingBook(f.catalog,mutable)).toEqual(input);
 mutable.revision++;expect(()=>decodeOperatingBook(f.catalog,mutable)).toThrow();
 expect(()=>decodeOperatingBook(f.catalog,freeze({...structuredClone(input),unexpected:true}))).toThrow();
 expect(()=>{(view.trains as any).pop();}).toThrow();
 expect(inspectOperatingBook(f.catalog,input)).toEqual(view);
});
it('indexed governance timeline matches frozen public replay including later chunks',async()=>{
 const f=await fixture({stressFleet:70, cash:'1000000'});
 const s=f.authority.snapshot().state;
 const c={catalog:f.catalog,demand:s.demand,revenue:s.revenue,energy:s.energy,operations:s.operations,incentives:s.incentives};
 const full=await inspectAccountingTimeline(s.accounting,c),indexed=await inspectAccountingTimelineIndex(s.accounting,c);
 expect(indexed.timeline.length).toBeGreaterThan(64);
 expect(indexed.timeline.length).toBe(full.timeline.length);
 for(let i=0;i<full.timeline.length;i++)expect(indexed.timeline.at(i)).toBe(full.timeline[i]);
 expect(indexed.timeline.at(-1)).toBe(full.timeline.at(-1));
 expect(indexed.timeline.at(Infinity)).toBeUndefined();
 expect(indexed.timeline.at(full.timeline.length)).toBeUndefined();
 expect(indexed.timeline.at(-1)?.before).toBeDefined();
 expect(Object.isFrozen(indexed.timeline.at(-1)?.before)).toBe(true);
 expect(structuredClone(indexed.view)).toEqual(structuredClone(full.view));
 expect(indexed.view.journal).toBe(indexed.view.journal);
});
