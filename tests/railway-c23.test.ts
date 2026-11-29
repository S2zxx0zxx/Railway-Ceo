import {describe,it,expect} from 'vitest';
import {prepareMovement,segmentDuration,segmentPosition} from '../src/rail/movement';
import {RailGraph} from '../src/rail/graph';
import {RollingStockCatalog,type CatalogField} from '../src/rail/catalog';
import {findRoute,profileHash,policyHash} from '../src/rail/routing';
import {pack,edge,turn,policy,diesel} from './fixtures/railway-synthetic';
import {MAX_INTEGER} from '../src/domain/units';
const fields:CatalogField[]=['name','kind','traction','gaugesMm','voltagesV','frequenciesHz','maxSpeedKmh','rangeM','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg','energyPerKm'];
const prov={sourceUrl:'urn:railway:r33-fixture',sourceId:'fictional',sourceVersion:'1',license:'original-fixture',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']};
const model=(id:string,speed=72)=>({name:'Fictional '+id,kind:'locomotive',identity:'fictional',modelRevision:1,model:{id,traction:'diesel',gaugesMm:[1676],voltagesV:[],frequenciesHz:[],maxSpeedKmh:speed,rangeM:10000,capacitySeats:0,cargoCapacityKg:0,purchasePriceMinor:'1000',massKg:1000,provenance:prov},energyPerKm:[],fieldOrigins:fields.map(field=>({field,classification:'game-balanced',evidenceId:null}))});
const catalog=()=>RollingStockCatalog.prepare({schemaVersion:1,id:'fictional-r33',revision:1,currency:'INR',entries:[model('engine'),model('slow',18)]});
const graph=()=>new RailGraph(pack({a:[0,0],b:[1,0],c:[2,0]},[edge('ab','a','b'),edge('ba','b','a'),edge('bc','b','c')],[turn('ab','bc',5)]));
const infra=(capacity=1)=>({schemaVersion:1,resources:[{id:'ab-block',capacity},{id:'bc-block',capacity:1},{id:'b-node',capacity:1}],edges:[{edgeId:'ab',resourceId:'ab-block'},{edgeId:'ba',resourceId:'ab-block'},{edgeId:'bc',resourceId:'bc-block'}],nodes:[{nodeId:'b',resourceId:'b-node'}]});
const dynamics={accelerationS:10,brakingS:10,dwellS:[20]};
async function plan(g:RailGraph,c:RollingStockCatalog,id:string,stops:string[],dwellS:number[]=[],modelId='engine'){
 const ref=c.reference(modelId),profile=c.profile(ref),p=policy();
 const q={routeId:id,graphSha256:g.graphSha256,trainProfileSha256:await profileHash(profile),policySha256:await policyHash(p),profile,policy:p,stopIds:stops,objective:'time',initialOperating:diesel,maxLabels:10000,maxWork:100000};
 const r=await findRoute(g,q);if(!r.ok)throw Error(r.reason);
 return {id,catalogReference:ref,request:q,route:r,dynamics:{...dynamics,dwellS}};
}
async function fixtures(capacity=1){
 const g=graph(),c=await catalog(),plans=await Promise.all([plan(g,c,'forward',['s-a','s-b','s-c'],[20]),plan(g,c,'short',['s-a','s-b']),plan(g,c,'reverse',['s-b','s-a']),plan(g,c,'slow',['s-a','s-b'],[],'slow')]);
 const roster=[{trainId:'t1',catalogReference:c.reference('engine'),nodeId:'a'},{trainId:'t2',catalogReference:c.reference('engine'),nodeId:'b'},{trainId:'t3',catalogReference:c.reference('engine'),nodeId:'a'},{trainId:'t4',catalogReference:c.reference('slow'),nodeId:'a'}];
 const resources=infra(capacity),limits={maxTrips:20,maxPending:20};
 return {g,c,plans,roster,resources,limits};
}
async function setup(capacity=1){
 const f=await fixtures(capacity),runtime=await prepareMovement(f.g,f.c,f.resources,f.plans,f.roster,f.limits),s=await runtime.initialize(0,123);
 return {...f,runtime,s};
}
const reservation=(tripId='trip',trainId='t1',planId='forward',departureSimS=10)=>({tripId,trainId,planId,departureSimS});
const clone=(v:unknown):any=>JSON.parse(JSON.stringify(v));

import {createWakeCoalescer} from '../src/rail/offline/wake-coalescer';
describe('C23 canonical movement prefix and foreground wake',()=>{
 it('projects a running train from the sole authoritative clock and occupied lane',async()=>{const {runtime,s}=await setup(),a=await runtime.reserve(s,reservation()),b=(await runtime.advance(a,65,20)).snapshot,p=runtime.projectFleet(b.state,b.simTimeS),e=await runtime.actualJourney(b.state,b.simTimeS,'trip');expect(p.trips[0]).toMatchObject({status:'RUNNING',edgeId:'ab',distanceM:500,speedMmPerS:10000});expect(p.occupied).toHaveLength(1);expect(e).toMatchObject({distanceM:500,elapsedS:55,arrivalSimS:null,phases:[{edgeId:'ab',distanceM:500,runningS:55,idleS:0,complete:false}]});expect(Object.isFrozen(e.phases)).toBe(true);});
 it('station dwell contributes idle seconds but no distance',async()=>{const {runtime,s}=await setup(),a=await runtime.reserve(s,reservation()),b=(await runtime.advance(a,130,20)).snapshot,e=await runtime.actualJourney(b.state,b.simTimeS,'trip');expect(e).toMatchObject({distanceM:1000,elapsedS:120,status:'DWELL',nodeId:'b',phases:[{kind:'MOVE',distanceM:1000,runningS:110,complete:true},{kind:'DWELL',distanceM:0,idleS:10,complete:false}]});});
 it('arrived evidence clamps at actual arrival and replays identically',async()=>{const {runtime,s}=await setup(),a=await runtime.reserve(s,reservation()),b=(await runtime.advance(a,300,20)).snapshot,e=await runtime.actualJourney(b.state,b.simTimeS,'trip');expect(e).toMatchObject({distanceM:2000,elapsedS:245,arrivalSimS:255,status:'ARRIVED'});expect(e.phases.map(x=>[x.kind,x.runningS,x.idleS])).toEqual([['MOVE',110,0],['DWELL',0,20],['TURN',0,5],['MOVE',110,0]]);expect(await runtime.actualJourney(clone(b.state),300,'trip')).toEqual(e);});
 it('reserved trip has zero evidence and invalid clocks cannot skip phases',async()=>{const {runtime,s}=await setup(),a=await runtime.reserve(s,reservation());expect(await runtime.actualJourney(a.state,0,'trip')).toMatchObject({distanceM:0,elapsedS:0,phases:[],status:'RESERVED'});expect(()=>runtime.projectFleet(a.state,11)).toThrow('overdue');const b=(await runtime.advance(a,20,20)).snapshot;expect(()=>runtime.projectFleet(b.state,9)).toThrow('future');expect(()=>runtime.projectFleet(b.state,121)).toThrow('overdue');await expect(runtime.actualJourney(b.state,20,'missing')).rejects.toThrow('unknown observed trip');});
 it('heartbeat drops concurrent timer ticks; explicit wake coalesces one trailing sample',async()=>{const gates:(()=>void)[]=[];let calls=0;const c=createWakeCoalescer(()=>{calls++;return new Promise<void>(resolve=>gates.push(resolve));},()=>{});c.request();c.request();c.request(true);c.request(true);expect(calls).toBe(1);gates.shift()!();await Promise.resolve();expect(calls).toBe(2);gates.shift()!();await Promise.resolve();expect(c.status().running).toBe(false);c.dispose();c.request(true);expect(calls).toBe(2);});
 it('unknown commit failure suspends timer, explicit wake can reopen; dispose drops trailing',async()=>{let calls=0,errors=0;const c=createWakeCoalescer(async()=>{calls++;if(calls===1)throw Error('unknown commit');},()=>{errors++;});c.request();await Promise.resolve();expect(errors).toBe(1);expect(c.status().paused).toBe(true);c.request();expect(calls).toBe(1);c.request(true);await Promise.resolve();expect(calls).toBe(2);c.dispose();c.request(true);expect(calls).toBe(2);});
});
