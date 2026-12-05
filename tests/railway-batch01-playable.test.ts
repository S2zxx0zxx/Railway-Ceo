import {describe,it,expect} from 'vitest';
import {RailGraph} from '../src/rail/graph';
import {buildExpandedIndianCorridorGraphPack,buildBatch01Services,PLAYABLE_NETWORK_LINES,PLAYABLE_NETWORK_REVISION} from '../src/rail/guest/playable-network';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {findRoute} from '../src/rail/routing';
import {privatePlayableClock,privateRuntimePolicyV1} from '../src/rail/guest/private-runtime-policy';

describe('Batch 01 playable network',()=>{
 it('retains audited chainages, named alternatives and a single shared track identity',()=>{
  const g=new RailGraph(buildExpandedIndianCorridorGraphPack()),s=buildBatch01Services();
  const line=(id:string)=>PLAYABLE_NETWORK_LINES.find(x=>x.id===id)!;
  expect(['howrah-main','howrah-chord','bandel-katwa'].map(id=>line(id).nodes.at(-1)![1])).toEqual([290490,94400,179650]);
  const main=s.find(x=>x.id==='b01-howrah-main-regional-hwh-bwn')!;
  const chord=s.find(x=>x.id==='b01-howrah-chord-regional-hwh-bwn')!;
  expect(g.pathLength(main.exactEdgeIds)).toBe(106730);
  expect(g.pathLength(chord.exactEdgeIds)).toBe(94400);
  expect(main.exactEdgeIds.filter(x=>chord.exactEdgeIds.includes(x)).length).toBe(5);
  expect(g.weakComponents()).toHaveLength(1);
  expect(g.station('s-ipra').provenance.qualityFlags).toContain('CHAINAGE-APPROXIMATION');
  expect(g.edge(chord.exactEdgeIds[0]).provenance.qualityFlags).toContain('DATED_PUBLISHED_CHAINAGE');
  const game=s.find(x=>x.id.includes('mumbai-ghat-regional-csmt-pune'))!;
  expect(g.edge(game.exactEdgeIds[0]).provenance.qualityFlags).toContain('GAME_ESTIMATE');
 });
 it('boots the authored plans and applies independent train limits, not hardcoded ETA',async()=>{
  const t0=performance.now();
  const sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Batch 01 QA',difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01'},{allowPrivateMap:true});
  try{
   const {workerRecipe,graph}=sc.runtime;
   const ids=['rc-dp-01','rc-dp-02','rc-dp-03','rc-ep-01','rc-ep-03'];
   const routeId='b01-howrah-main-regional-hwh-bwn';
   const templates=ids.map(id=>workerRecipe.config.templates.find(p=>p.id===routeId+'--'+id)!);
   expect(templates.every(Boolean)).toBe(true);
   const ctl=await sc.runtime.initialize(0,20261130,sc.opening);
   const view=await ctl.inspectManagement();
   const move=templates.map(t=>view.templates.find(p=>p.id===t.id)!);
   expect(move.every(Boolean)).toBe(true);
   expect(move.map(t=>t.route.distanceM)).toEqual(ids.map(()=>106730));
   const real=move.map(m=>m.durationS/60);
   expect(real.every(v=>v>30)).toBe(true);
   expect(new Set(move.map(m=>m.durationS)).size).toBeGreaterThan(2);
   expect(workerRecipe.config.templates.some(t=>t.id.endsWith('--rc-ep-01')&&t.id.startsWith('b01-bengaluru-north-'))).toBe(false);
   const mismatch=await findRoute(graph,{...(templates[0].request as Record<string,unknown>),exactEdgeIds:[...(templates[0].route as {route:{edgeIds:readonly string[]}}).route.edgeIds].reverse()});
   expect(mismatch).toMatchObject({ok:false,code:'INVALID_INPUT'});
   console.log(JSON.stringify({network:PLAYABLE_NETWORK_REVISION,elapsedMs:Math.round(performance.now()-t0),templates:workerRecipe.config.templates.length,real}));
  }finally{sc.session.close();}
 },90000);
 it('boots Realism for short refunds and checks holding the same physical block',async()=>{
  const sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,difficulty:'realism',companyName:'Batch 01 Realism QA',baseStationId:'s-hwh',starterModelId:'rc-ep-01'},{allowPrivateMap:true});
  try{
   const {runtime,graph}=sc, {infrastructure}=runtime.workerRecipe.movement;
   const a=await runtime.initialize(0,20261130,sc.opening);
   const view=await a.inspectManagement();
   const sh=buildBatch01Services().find(s=>s.id==='b01-howrah-main-local-hwh-llh')!;
   const inverse=buildBatch01Services().find(s=>s.id==='b01-howrah-main-local-llh-hwh')!;
   const e=graph.edge(sh.exactEdgeIds[0]),r=graph.edge(inverse.exactEdgeIds[0]);
   const ids=infrastructure.edges.filter(x=>[e.id,r.id].includes(x.edgeId)).map(x=>x.resourceId);
   expect(ids[0]).toBe(ids[1]);
   expect(infrastructure.resources.find(x=>x.id===ids[0])?.capacity).toBe(1);
   expect(view.templates.some(t=>t.id===sh.id+'--rc-ep-01')).toBe(true);
   expect(view.templates.some(t=>t.id===inverse.id+'--rc-ep-01')).toBe(true);
   expect(view.rows).toHaveLength(1);
   expect(view.liquidity.availableCashMinor).toBe('100000000');
  }finally{sc.session.close();}
 },90000);
 it('preserves the legacy rate and uses one slower authoritative current clock',()=>{
  const fast=privateRuntimePolicyV1('easy').offlinePolicy;
  const slow=privatePlayableClock(fast,'easy');
  expect(fast.simSecondsPerWallSecond).toBe(300);
  expect(slow.simSecondsPerWallSecond).toBe(60);
  expect(privatePlayableClock(privateRuntimePolicyV1('realism').offlinePolicy,'realism').simSecondsPerWallSecond).toBe(36);
 });
});
