import {describe,it,expect} from 'vitest';
import {RailGraph} from '../src/rail/graph';
import {buildExpandedIndianCorridorGraphPack,buildBatch01Services,PLAYABLE_NETWORK_LINES,PLAYABLE_NETWORK_V2,PLAYABLE_NETWORK_REVISION} from '../src/rail/guest/playable-network';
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
 it('uses the actual Bhadrak station chainage rather than the division boundary',()=>{
  const original=new RailGraph(buildExpandedIndianCorridorGraphPack());
  const expanded=new RailGraph(buildExpandedIndianCorridorGraphPack(true));
  expect(expanded.graphSha256).not.toBe(original.graphSha256);
  expect(expanded.weakComponents()).toHaveLength(1);
  const specs=buildBatch01Services(true);
  for(const [hub,destination,metres] of [['kgp','bhc',177851],['rou','jsg',102252]] as const){
   const service=specs.find(t=>t.id==='b01-ser-'+hub+'-'+destination+'-regional-'+hub+'-'+destination)!;
   const reverse=specs.find(t=>t.id==='b01-ser-'+hub+'-'+destination+'-regional-'+destination+'-'+hub)!;
   expect(expanded.pathLength(service.exactEdgeIds)).toBe(metres);
   expect(expanded.pathLength(reverse.exactEdgeIds)).toBe(metres);
   const feeder=specs.find(t=>t.id==='b01-ser-access-hwh-'+hub)!;
   expect(feeder.distanceKind).toBe('game-distance');
   expect(feeder.exactEdgeIds.every(id=>expanded.edge(id).lengthM===original.edge(id).lengthM)).toBe(true);
  }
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
   expect(view.templates.find(t=>t.id==='b01-ser-kgp-bhc-regional-kgp-bhc--rc-ep-01')?.route.distanceM).toBe(177851);
   expect(view.rows).toHaveLength(1);
   expect(view.liquidity.availableCashMinor).toBe('100000000');
  }finally{sc.session.close();}
 },90000);
 it('dispatches a capped stopping service with its reviewed stops and preserves the same trip after restart',async()=>{
  const seed=20261208;
  const sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Chord stopping QA',difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01',seed});
  try{
   let a=await sc.runtime.initialize(0,seed,sc.opening);
   let m=await a.inspectManagement();
   const get=(id:string)=>m.templates.find(t=>t.id===id+'--rc-dp-01')!;
   const normal=get('b01-howrah-chord-regional-hwh-bwn'),stopping=get('b01-chord-stops-hwh-bwn');
   const capped=get('b01-chord-stops-cap80-hwh-bwn');
   expect(capped.route.edgeIds).toEqual(normal.route.edgeIds);
   expect(capped.route.distanceM).toBe(94400);
   expect(capped.stations.map(x=>x.id)).toEqual(['s-hwh','s-dkae','s-kqu','s-bwn']);
   expect(stopping.durationS).toBeGreaterThan(normal.durationS);
   expect(capped.durationS).toBeGreaterThan(stopping.durationS);
   const sum=()=>a.snapshot().checksum,trainId=sc.starterTrainId;
   await a.licensedRoute({eventId:'license-chord',type:'create',templateId:capped.id,expectedRouteRevision:m.licensedRoutes!.revision,name:'Chord local',color:'#295e99'},sum());
   m=await a.inspectManagement();
   const existing=m.licensedRoutes!.assignments.find(x=>x.trainId===trainId)!;
   const prior=m.licensedRoutes!.routes.find(x=>x.routeId===existing.routeId)!;
   await a.licensedRoute({eventId:'unassign-opening',type:'unassign',trainId,routeId:prior.routeId,routeVersion:prior.version,expectedRouteRevision:m.licensedRoutes!.revision},sum());
   m=await a.inspectManagement();
   const licence=m.licensedRoutes!.routes.find(x=>x.routeId===capped.route.id)!;
   await a.licensedRoute({eventId:'assign-chord',type:'assign',trainId,routeId:licence.routeId,routeVersion:licence.version,expectedRouteRevision:m.licensedRoutes!.revision},sum());
   const quoted=await a.quoteTrip({quoteId:'chord-local-quote',trainId,templateId:capped.id},sum());
   expect(quoted.quote.routeSnapshot.route.stopIds).toEqual(['s-hwh','s-dkae','s-kqu','s-bwn']);
   expect(quoted.quote.quote.energy[0].unit).toBe('mL');
   const dispatched=await a.dispatch({commandId:'depart-chord',quoteId:quoted.quote.quote.id},sum());
   const launched=await a.inspectManagement(),eta=launched.rows[0].trip!.expectedArrivalSimS;
   const stored=a.snapshot();a=await sc.runtime.open(JSON.parse(JSON.stringify(stored)));
   expect(a.snapshot()).toEqual(stored);
   let sawDwell=false,peak=0;
   for(let at=60;at<eta;at+=60){
    await a.advance(at,500,sum());
    const progress=(await a.inspectManagement()).rows[0];
    if(progress.state==='DWELL'){sawDwell=true;expect(progress.trip?.motion?.speedMmPerS).toBe(0);}
    peak=Math.max(peak,progress.trip?.motion?.speedMmPerS??0);
   }
   expect(sawDwell).toBe(true);expect(peak).toBeGreaterThan(0);expect(peak).toBeLessThanOrEqual(22223);
   await a.advance(eta,500,sum());
   await a.settle({commandId:'settle-chord',tripId:dispatched.receipt.tripId},sum());
   const done=await a.inspectManagement();
   expect(done.rows[0].nodeId).toBe(capped.destination);
   expect(done.trips.find(t=>t.receipt.tripId===dispatched.receipt.tripId)?.closure?.outcome).toBe('settled');
  }finally{sc.session.close();}
 },90000);
 it('reaches Bhadrak by paid feeder and regional service with a station handoff',async()=>{
  const seed=20261208;
  const sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'SER branch QA',difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-ep-01',seed});
  try{
   const a=await sc.runtime.initialize(0,seed,sc.opening),sum=()=>a.snapshot().checksum,trainId=sc.starterTrainId;
   for(const [i,id] of ['b01-ser-access-hwh-kgp--rc-ep-01','b01-ser-kgp-bhc-regional-kgp-bhc--rc-ep-01'].entries()){
    let m=await a.inspectManagement();
    const plan=m.templates.find(t=>t.id===id)!;
    expect(m.rows[0].nodeId).toBe(plan.origin);
    const old=m.licensedRoutes!.assignments.find(x=>x.trainId===trainId)!;
    const oldRoute=m.licensedRoutes!.routes.find(r=>r.routeId===old.routeId)!;
    await a.licensedRoute({eventId:'ser-unassign-'+i,type:'unassign',routeId:old.routeId,routeVersion:oldRoute.version,
     trainId,expectedRouteRevision:m.licensedRoutes!.revision},sum());
    m=await a.inspectManagement();
    await a.licensedRoute({eventId:'ser-create-'+i,type:'create',templateId:id,expectedRouteRevision:m.licensedRoutes!.revision,
     name:'SER branch '+i,color:'#295e99'},sum());
    m=await a.inspectManagement();
    const licence=m.licensedRoutes!.routes.find(r=>r.routeId===plan.route.id)!;
    await a.licensedRoute({eventId:'ser-assign-'+i,type:'assign',routeId:licence.routeId,routeVersion:licence.version,trainId,
     expectedRouteRevision:m.licensedRoutes!.revision},sum());
    const q=await a.quoteTrip({quoteId:'ser-quote-'+i,trainId,templateId:id},sum());
    expect(q.quote.quote.route.distanceM).toBe(i===0?116000:177851);
    const trip=await a.dispatch({commandId:'ser-depart-'+i,quoteId:q.quote.quote.id},sum());
    m=await a.inspectManagement();
    await a.advance(m.rows[0].trip!.expectedArrivalSimS,500,sum());
    await a.settle({commandId:'ser-settle-'+i,tripId:trip.receipt.tripId},sum());
   }
   expect((await a.inspectManagement()).rows[0].nodeId).toBe('n-bhc');
   expect(a.snapshot().state.closures.filter(x=>x.outcome==='settled')).toHaveLength(2);
  }finally{sc.session.close();}
 },90000);
 it('reopens the v2 policy without adding new stopping or cap templates',async()=>{
  const sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,playableNetworkRevision:PLAYABLE_NETWORK_V2,
   companyName:'Chord v2 QA',difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01'});
  try{
   const a=await sc.runtime.initialize(0,20261130,sc.opening);
   const saved=a.snapshot();
   expect((await sc.runtime.open(JSON.parse(JSON.stringify(saved)))).snapshot()).toEqual(saved);
   expect((await a.inspectManagement()).templates.some(x=>x.id.startsWith('b01-chord-stops'))).toBe(false);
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
