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

import {compareBoundTimetable,timetableManifestHash,referenceSpacingConflict} from '../tools/calibration/osrd/bound-timetable';
import {digest} from '../src/rail/routing';
async function comparison(shift=110,opposing=false){
 const f=await setup(),p={policyId:'synthetic',minHoldouts:1,durationAbsoluteMs:0,durationRelativeBps:0,minDepartureGapS:0};
 const first={trainId:'t1',planId:'short',departureS:10,distanceM:1000,durationMs:110000,spacing:[{zone:'ab-block',beginMs:0,endMs:110000}]};
 const second={...first,trainId:opposing?'t2':'t3',planId:opposing?'reverse':'short',departureS:10+shift};
 const base={first,second,referenceConflict:shift<110?'conflict':'clear',referenceSha256:'a'.repeat(64)};
 const m={schemaVersion:1,kind:'SYNTHETIC_HARNESS_TEST',sourceCommit:'synthetic',sourceTree:'synthetic',railjsonVersion:'synthetic',runtimeSha256:f.runtime.scenarioSha256,policySha256:await digest(p),cases:[{...base,caseId:'fit',split:'fit',inputSha256:'b'.repeat(64)},{...base,caseId:'hold',split:'holdout',inputSha256:'c'.repeat(64)}]};
 const run=async(x:unknown=m,pol:unknown=p,hash?:string)=>compareBoundTimetable(f.runtime,x,pol,hash??await timetableManifestHash(x));
 return {f,p,m,run};
}
describe('C28 canonical timetable reference probes (synthetic only)',()=>{
 it('exact boundary handoff uses R33 and verifies actual arrivals and deterministic hashes',async()=>{const x=await comparison(),r=await x.run();expect(r.productionAccepted).toBe(false);expect(r.rows[0]).toMatchObject({nativeConflict:false,gameConflict:false,classification:'MATCH',journeys:[{arrivalS:120},{arrivalS:230}]});expect(r.withinSuppliedTolerance).toBe(true);expect(await x.run()).toEqual(r);});
 it('opposing trains share the actual block and conflict at overlapping offsets',async()=>{const x=await comparison(109,true),r=await x.run();expect(r.rows[0]).toMatchObject({nativeConflict:true,gameConflict:true,classification:'MATCH'});expect(r.rows[0].journeys).toHaveLength(1);});
 it('conservative discrepancy is retained rather than weakening occupancy',async()=>{const x=await comparison(90),m=clone(x.m);m.cases[1].first.spacing[0].endMs=90000;m.cases[1].referenceConflict='clear';const r=await x.run(m);expect(r.falsePositives).toBe(1);expect(r.rows[0].classification).toBe('CONSERVATIVE_DISAGREEMENT');});
 it('reference unsafe disagreement remains visible and fails tolerance',async()=>{const x=await comparison(110),m=clone(x.m);m.cases[1].first.spacing[0].endMs=111000;m.cases[1].referenceConflict='conflict';const r=await x.run(m);expect(r.falseNegatives).toBe(1);expect(r.withinSuppliedTolerance).toBe(false);});
 it('rejects changed manifest, policy, runtime and overlapping held-out inputs',async()=>{const x=await comparison();await expect(x.run(x.m,x.p,'0'.repeat(64))).rejects.toThrow('identity');await expect(x.run(x.m,{...x.p,minDepartureGapS:1})).rejects.toThrow('identity');const m=clone(x.m);m.cases[1].inputSha256=m.cases[0].inputSha256;await expect(x.run(m)).rejects.toThrow('overlap');});
 it('rejects mismatched reference classification and arithmetic overflow',async()=>{const x=await comparison(),m=clone(x.m);m.cases[1].referenceConflict='conflict';await expect(x.run(m)).rejects.toThrow('spacing evidence mismatch');const a=clone(x.m.cases[1].first);a.departureS=MAX_INTEGER;expect(()=>referenceSpacingConflict(a,x.m.cases[1].second)).toThrow('overflow');});
 it('reports non-capacity dispatch errors instead of disguising them as oracle conflicts',async()=>{const x=await comparison(),m=clone(x.m);m.cases[1].second.trainId='missing';await expect(x.run(m)).rejects.toThrow();});
});
