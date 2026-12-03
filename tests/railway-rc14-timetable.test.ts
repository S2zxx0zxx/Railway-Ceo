import { describe, expect, it } from 'vitest';
import { findTimetableDeparture } from '../src/rail/movement/timetable';
import { RailGraph } from '../src/rail/graph';
import { prepareMovement } from '../src/rail/movement';
import { RollingStockCatalog, type CatalogField } from '../src/rail/catalog';
import { findRoute, policyHash, profileHash } from '../src/rail/routing';
import { diesel, edge, pack, policy } from './fixtures/railway-synthetic';

const booked = (s:number) => ({available:false as const,conflict:{resourceId:'block',phaseIndex:0,startSimS:s,endSimS:s+1}});
const pattern = {anchorSimS:0,intervalS:10,earliestSimS:1,latestSimS:140,maxProbes:64};
async function setup() {
 const fields:CatalogField[]=['name','kind','traction','gaugesMm','voltagesV','frequenciesHz','maxSpeedKmh','rangeM','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg','energyPerKm'];
 const g=new RailGraph(pack({a:[0,0],b:[1,0]},[edge('ab','a','b'),edge('ba','b','a')]));
 const cat=await RollingStockCatalog.prepare({schemaVersion:1,id:'timetable-synthetic',revision:1,currency:'INR',entries:[{
   name:'Game fixture engine',kind:'locomotive',identity:'fictional',modelRevision:1,
   model:{id:'fict',traction:'diesel',gaugesMm:[1676],voltagesV:[],frequenciesHz:[],maxSpeedKmh:72,rangeM:10000,capacitySeats:0,cargoCapacityKg:0,purchasePriceMinor:'1000',massKg:1000,provenance:{sourceUrl:'urn:railway:synthetic',sourceId:'fictional',sourceVersion:'1',license:'original-fixture',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']}},
   energyPerKm:[],fieldOrigins:fields.map(field=>({field,classification:'game-balanced',evidenceId:null})),
 }]});
 const ref=cat.reference('fict'), profile=cat.profile(ref), rules=policy();
 const plans=await Promise.all([['out','s-a','s-b'],['back','s-b','s-a']].map(async ([id,from,to])=>{
  const q={routeId:id,graphSha256:g.graphSha256,trainProfileSha256:await profileHash(profile),policySha256:await policyHash(rules),profile,policy:rules,stopIds:[from,to],objective:'time',initialOperating:diesel,maxLabels:100,maxWork:1000};
  const route=await findRoute(g,q);
  if(!route.ok)throw Error(route.reason);
  return {id,catalogReference:ref,request:q,route,dynamics:{accelerationS:10,brakingS:10,dwellS:[]}};
 }));
 const m=await prepareMovement(g,cat,{schemaVersion:1,resources:[{id:'block',capacity:1}],edges:['ab','ba'].map(edgeId=>({edgeId,resourceId:'block'})),nodes:[]},plans,[
  {trainId:'t1',catalogReference:ref,nodeId:'a'},{trainId:'t2',catalogReference:ref,nodeId:'b'},
 ],{maxTrips:10,maxPending:10});
 return m;
}

describe('RC14 canonical recurring timetable slot search',()=>{
 it('finds the earliest same-clock slot after an opposing movement and reserves through the scheduler',async()=>{
  const m=await setup();
  const first=await m.reserve(await m.initialize(0,1),{tripId:'first',trainId:'t1',planId:'out',departureSimS:10});
  const bytes=JSON.stringify(first);
  const request={tripId:'second',trainId:'t2',planId:'back',pattern};
  const search=(s:typeof first)=>m.previewTimetableReservation(s,request,s.checksum);
  const result=await search(first);
  expect(result).toEqual({status:'FOUND',departureSimS:120,probes:12});
  expect(await search(await m.restore(JSON.parse(bytes)))).toEqual(result);
  expect(JSON.stringify(first)).toBe(bytes);
  const {result:booked,snapshot:next}=await m.reserveTimetabled(first,request,first.checksum);
  expect(booked).toEqual(result);
  expect(next.state.trips.map(t=>t.departureSimS)).toEqual([10,120]);
  expect(next.pendingEvents.map(e=>e.simTimeS)).toEqual([10,120]);
 });
 it('validates the caller revision before searching and preserves the snapshot on a bounded failed search',async()=>{
  const m=await setup();
  const s=await m.initialize(0,1);
  const first=await m.reserve(s,{tripId:'first',trainId:'t1',planId:'out',departureSimS:10});
  const request={tripId:'second',trainId:'t2',planId:'back',pattern:{...pattern,maxProbes:1}};
  await expect(m.reserveTimetabled(first,request,s.checksum)).rejects.toThrow('STALE_MOVEMENT_SNAPSHOT');
  await expect(m.previewTimetableReservation(first,request,s.checksum)).rejects.toThrow('STALE_MOVEMENT_SNAPSHOT');
  const rejected=await m.reserveTimetabled(first,request,first.checksum);
  expect(rejected.result).toMatchObject({status:'PROBE_LIMIT',nextSimS:20,probes:1});
  expect(rejected.snapshot).toBe(first);
  const advancing=(await m.advance(first,10,1)).snapshot;
  await expect(m.reserveTimetabled(advancing,request,advancing.checksum)).rejects.toThrow('starts in the past');
  const immediate=await m.reserve(s,{tripId:'first',trainId:'t1',planId:'out',departureSimS:0});
  await expect(m.reserveTimetabled(immediate,request,immediate.checksum)).rejects.toThrow('due movement');
 });
 it('limits work and returns the next unprobed cadence slot, not a false no-capacity answer',async()=>{
  const probe:number[]=[];
  const found=await findTimetableDeparture({...pattern,anchorSimS:3,earliestSimS:10,maxProbes:2},s=>{probe.push(s);return booked(s);});
  expect(found).toMatchObject({status:'PROBE_LIMIT',nextSimS:33,probes:2});
  expect(probe).toEqual([13,23]);
 });
 it('never probes after the closing window, never computes overflowing slots, and distinguishes no slot',async()=>{
  const max=Number.MAX_SAFE_INTEGER;
  expect(await findTimetableDeparture({...pattern,anchorSimS:max-1,latestSimS:max,intervalS:7},s=>{expect(s).toBe(max-1);return booked(s);})).toMatchObject({status:'NO_SLOT',probes:1});
  expect(await findTimetableDeparture({...pattern,anchorSimS:150},()=>{throw Error('outside window');})).toEqual({status:'NO_SLOT',probes:0,lastConflict:null});
 });
 it('rejects invalid policy and propagates authoritative invariant failures',async()=>{
  await expect(findTimetableDeparture({...pattern,intervalS:0},booked)).rejects.toThrow('interval');
  await expect(findTimetableDeparture({...pattern,earliestSimS:160},booked)).rejects.toThrow('reversed');
  await expect(findTimetableDeparture(pattern,()=>{throw Error('duplicate trip');})).rejects.toThrow('duplicate trip');
 });
});
