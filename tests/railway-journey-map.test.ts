import {describe,it,expect} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {pointAlongEdge} from '../src/rail/map/projection';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {configuredSkippedCalls,journeyCalls,nextJourneyPass,mapRoutePath,previewJourneyCalls,verifiedTweenPoints,type JourneyMotion} from '../private-play/journey-map-model';

describe('map projections from the booked rail itinerary',()=>{
 it('keeps a three-call service on the route and does not draw a shortcut across the junction',async()=>{
  const seed=111,scenario=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Map evidence',
   seed,baseStationId:'s-hwh',difficulty:'easy',starterModelId:'rc-dp-01'});
  try{
   const {runtime,opening,starterTrainId}=scenario,{graph}=runtime;
   const a=await runtime.initialize(0,seed,opening),sum=()=>a.snapshot().checksum;
   const m=await a.inspectManagement();
   const local=m.templates.find(t=>t.id==='hwh-tata-local--rc-dp-01')!;
   expect(local.stations.map(s=>s.id)).toEqual(['s-hwh','s-kgp','s-tata']);
   const preview=previewJourneyCalls(graph,local.stations,local.route.edgeIds);
   expect(preview.map(x=>[x.id,x.kind,x.state])).toEqual([['s-hwh','origin','planned'],['s-kgp','stop','planned'],['s-tata','destination','planned']]);
   expect(preview.at(-1)?.distanceM).toBe(local.route.distanceM);
   expect(mapRoutePath(graph,local.route.edgeIds).match(/M/g)).toHaveLength(local.route.edgeIds.length);
   expect(previewJourneyCalls(graph,[local.stations[0],{id:'s-ndls',name:'Delhi'},local.stations[2]],local.route.edgeIds)).toEqual([]);

   const registry=m.licensedRoutes!,existing=registry.assignments.find(x=>x.trainId===starterTrainId)!;
   const prior=registry.routes.find(r=>r.routeId===existing.routeId)!;
   await a.licensedRoute({eventId:'release-map',type:'unassign',trainId:starterTrainId,routeId:prior.routeId,
    routeVersion:prior.version,expectedRouteRevision:registry.revision},sum());
   const current=(await a.inspectManagement()).licensedRoutes!;
   const created=await a.licensedRoute({eventId:'create-map',type:'create',templateId:local.id,name:'Test journey',color:'#125778',
    expectedRouteRevision:current.revision},sum());
   const licence=created.result.registry.routes.find(r=>r.routeId===local.route.id)!;
   await a.licensedRoute({eventId:'assign-map',type:'assign',trainId:starterTrainId,routeId:licence.routeId,routeVersion:licence.version,
     expectedRouteRevision:created.result.routeRevision},sum());
   const q=await a.quoteTrip({quoteId:'north-quote',trainId:starterTrainId,templateId:local.id},sum());
   const d=await a.dispatch({commandId:'north-depart',quoteId:q.quote.quote.id},sum());
   const route=d.receipt.quote.routeSnapshot;
   const state=await a.inspectManagement();
   const row=state.rows.find(r=>r.trainId===starterTrainId)!;
   const trip=state.trips.find(t=>t.receipt.tripId===d.receipt.tripId)!;
   expect(row.trip).not.toBeNull();
   expect(trip.receipt.quote.routeSnapshot.route.edgeIds).toEqual(local.route.edgeIds);
   const calls=journeyCalls(graph,local.stations,route);
   expect(calls.map(c=>c.id)).toEqual(preview.map(c=>c.id));
   expect(calls.map(c=>c.coordinate)).toEqual(preview.map(c=>c.coordinate));
   const e0=graph.edge(route.steps[0].edgeId),e1=graph.edge(route.steps[1].edgeId);
   const base=row.trip!.motion!;
   const first={...base,status:'RUNNING',edgeId:e0.id,edgeDistanceM:e0.lengthM-250,distanceM:e0.lengthM-250} as JourneyMotion;
   const second={...base,status:'RUNNING',edgeId:e1.id,edgeDistanceM:500,distanceM:e0.lengthM+500} as JourneyMotion;
   const line=verifiedTweenPoints(graph,first,second,route);
   expect(line[0]).toEqual(pointAlongEdge(e0,e0.lengthM-250));
   expect(line).toContainEqual(e0.geometry.at(-1));
   expect(line.at(-1)).toEqual(pointAlongEdge(e1,500));
   expect(verifiedTweenPoints(graph,first,{...second,tripId:'different-trip'},route)).toEqual([]);
   expect(verifiedTweenPoints(graph,first,{...second,distanceM:second.distanceM+1},route)).toEqual([]);
   expect(verifiedTweenPoints(graph,first,{...second,status:'DWELL'},route)).toEqual([]);
   expect(journeyCalls(graph,local.stations,route,first).map(c=>c.state)).toEqual(['passed','next','planned']);

   let motion=row.trip?.motion,now=a.snapshot().simTimeS;
   // Step to the actual intermediate dwell, not a fabricated station status.
   for(let i=0;i<150&&motion?.status!=='DWELL';i++){
    const pending=a.snapshot().pendingEvents.find(x=>x.kind==='movement.phase'&&x.simTimeS>=now);
    if(!pending)break;
    await a.advance(pending.simTimeS,500,sum());now=a.snapshot().simTimeS;
    motion=(await a.inspectManagement()).rows[0].trip?.motion;
   }
   expect(motion?.status).toBe('DWELL');
   expect(journeyCalls(graph,local.stations,route,motion).map(c=>[c.id,c.state])).toEqual([['s-hwh','passed'],['s-kgp','at'],['s-tata','next']]);
  }finally{scenario.session.close();}
 },90000);
 it('keeps a bypassed station outside the scheduled calls and passes it without a booked dwell',async()=>{
  const seed=112,sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Direct proof',
   seed,baseStationId:'s-hwh',difficulty:'easy',starterModelId:'rc-dp-01'});
  try{
   const {runtime,opening,starterTrainId}=sc,{graph}=runtime;
   const a=await runtime.initialize(0,seed,opening),sum=()=>a.snapshot().checksum;
   const m=await a.inspectManagement();
   const direct=m.templates.find(t=>t.id==='b01-howrah-chord-regional-hwh-bwn--rc-dp-01')!;
   const withStops=m.templates.find(t=>t.id==='b01-chord-stops-hwh-bwn--rc-dp-01')!;
   expect(direct.route.edgeIds).toEqual(withStops.route.edgeIds);
   expect(direct.route.distanceM).toBe(withStops.route.distanceM);
   const alternate=m.templates.find(t=>t.id==='b01-howrah-main-regional-hwh-bwn--rc-dp-01')!;
   const skipped=configuredSkippedCalls(graph,direct,[direct,withStops,withStops,alternate]);
   expect(skipped.map(x=>x.id)).toEqual(['s-dkae','s-kqu']);
   expect(skipped.map(x=>x.distanceM)).toEqual([...skipped.map(x=>x.distanceM)].sort((a,b)=>a-b));
   expect(configuredSkippedCalls(graph,withStops,[direct,withStops])).toEqual([]);
   expect(configuredSkippedCalls(graph,direct,[alternate])).toEqual([]);
   const registry=m.licensedRoutes!,existing=registry.assignments.find(x=>x.trainId===starterTrainId)!;
   const prior=registry.routes.find(r=>r.routeId===existing.routeId)!;
   await a.licensedRoute({eventId:'direct-release',type:'unassign',trainId:starterTrainId,routeId:prior.routeId,
    routeVersion:prior.version,expectedRouteRevision:registry.revision},sum());
   const current=(await a.inspectManagement()).licensedRoutes!;
   const created=await a.licensedRoute({eventId:'direct-create',type:'create',templateId:direct.id,name:'Direct proof',color:'#125778',
    expectedRouteRevision:current.revision},sum());
   const licence=created.result.registry.routes.find(r=>r.routeId===direct.route.id)!;
   await a.licensedRoute({eventId:'direct-assign',type:'assign',trainId:starterTrainId,routeId:licence.routeId,routeVersion:licence.version,
     expectedRouteRevision:created.result.routeRevision},sum());
   const q=await a.quoteTrip({quoteId:'direct-quote',trainId:starterTrainId,templateId:direct.id},sum());
   const d=await a.dispatch({commandId:'direct-depart',quoteId:q.quote.quote.id},sum());
   const route=d.receipt.quote.routeSnapshot;
   const before=(await a.inspectManagement()).rows[0].trip!;
   const passAnchor=graph.station('s-dkae').nodeIds[0];
   const passIndex=route.steps.findIndex(e=>e.to===passAnchor);
   expect(passIndex).toBeGreaterThan(0);
   const passM=route.steps.slice(0,passIndex+1).reduce((x,e)=>x+e.distanceM,0);
   let sawBefore=false,sawAfter=false,lastM=0;
   for(let t=before.departureSimS+15;t<before.expectedArrivalSimS;t+=15){
    await a.advance(t,500,sum());
    const motion=(await a.inspectManagement()).rows[0].trip!.motion;
    if(!motion)continue;
    const calls=journeyCalls(graph,direct.stations,route,motion);
    expect(calls.map(c=>c.id)).toEqual(['s-hwh','s-bwn']);
    expect(motion.stationId).not.toBe('s-dkae');
    if(motion.status==='RUNNING'){
     expect(calls.find(c=>c.state==='next')?.id).toBe('s-bwn');
     const pass=nextJourneyPass(graph,route,motion,calls);
     if(pass?.name==='Dankuni Junction'){sawBefore=true;expect(pass.distanceM+motion.distanceM).toBe(passM);}
     if(motion.distanceM>passM){sawAfter=true;expect(pass?.name).not.toBe('Dankuni Junction');}
    }
    expect(motion.distanceM).toBeGreaterThanOrEqual(lastM);lastM=motion.distanceM;
   }
   expect(sawBefore).toBe(true);expect(sawAfter).toBe(true);
   await a.advance(before.expectedArrivalSimS,500,sum());
   await a.settle({commandId:'direct-close',tripId:d.receipt.tripId},sum());
   expect((await a.inspectManagement()).rows[0].nodeId).toBe(direct.destination);
  }finally{sc.session.close();}
 },90000);
});
