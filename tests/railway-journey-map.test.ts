import {describe,it,expect} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {pointAlongEdge} from '../src/rail/map/projection';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {journeyCalls,mapRoutePath,previewJourneyCalls,verifiedTweenPoints,type JourneyMotion} from '../private-play/journey-map-model';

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
});
