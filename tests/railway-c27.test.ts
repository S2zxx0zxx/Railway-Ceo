import {describe,it,expect} from 'vitest';
import {RollingStockCatalog,type CatalogField} from '../src/rail/catalog';
import {RailGraph} from '../src/rail/graph';
import {findRoute,profileHash,policyHash} from '../src/rail/routing';
import {TripEnergyPlan,createEnergyBook,applyEnergyEvent,inspectEnergyBook,decodeEnergyBook,type EnergyBook,estimateEnergy} from '../src/rail/economy/energy';
import {pack,edge,turn,policy,diesel,ac} from './fixtures/railway-synthetic';
// All numerical values in this test are fictional engineering fixtures.
const fields:CatalogField[]=['name','kind','traction','gaugesMm','voltagesV','frequenciesHz','maxSpeedKmh','rangeM','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg','energyPerKm'];
async function fixture(traction:'diesel'|'electric'|'dual'='diesel',tripId='trip'){
 const electrical=traction!=='diesel',mixed=traction==='dual';
 const catalog=await RollingStockCatalog.prepare({schemaVersion:1,id:'c14-fixture',revision:1,currency:'INR',entries:[{name:'Fictional engine',kind:'locomotive',identity:'fictional',modelRevision:1,model:{id:'engine',traction,gaugesMm:[1676],voltagesV:electrical?[25000]:[],frequenciesHz:electrical?[50]:[],maxSpeedKmh:72,rangeM:100000,massKg:1000,capacitySeats:0,cargoCapacityKg:0,purchasePriceMinor:'1',provenance:{sourceUrl:'urn:railway:c14-fixture',sourceId:'synthetic-only',sourceVersion:'1',license:'original-fixture',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']}},energyPerKm:[...(electrical?[{mode:'electric',unit:'Wh',quantityPerKm:'5000'}]:[]),...(traction!=='electric'?[{mode:'diesel',unit:'mL',quantityPerKm:'2000'}]:[])],fieldOrigins:fields.map(field=>({field,classification:'game-balanced',evidenceId:null}))}]});
 const graph=new RailGraph(pack({a:[0,0],b:[1,0],c:[2,0]},[edge('ab','a','b',1000,36),edge('bc','b','c',1000,36,mixed?{electrification:'no',voltageV:null,frequencyHz:null}:{})],[turn('ab','bc',5)]));
 const reference=catalog.reference('engine'),profile=catalog.profile(reference),p=policy(mixed?{modeChanges:[{nodeId:'b',penaltyS:30}]}:{});
 const request={routeId:'c14-route',graphSha256:graph.graphSha256,profile,trainProfileSha256:await profileHash(profile),policy:p,policySha256:await policyHash(p),stopIds:['s-a','s-c'],objective:'distance',initialOperating:electrical?ac:diesel,maxLabels:1000,maxWork:10000};
 const route=await findRoute(graph,request);if(!route.ok)throw Error('fixture route '+route.code);
 const factor=(edgeId:string,i:number)=>({edgeId,maxLoadFactorBps:15000,gradeFactorBps:i?12000:10000,speedBands:[{maxSpeedKmh:18,speedFactorBps:5000},{maxSpeedKmh:36,speedFactorBps:15000}],maxRunningS:240,maxIdleS:60,idleQuantityPerHour:'3600',auxQuantityPerHour:'3600',maxRegenBps:route.steps[i].operating.mode==='electric'?2000:0});
 const config={schemaVersion:1,tripId,trainId:'fixture-train',calibrationId:'synthetic-only',segments:route.steps.map((s,i)=>factor(s.edgeId,i))};
 const prepare=(input:unknown=config,ref:unknown=reference,r:unknown=route)=>TripEnergyPlan.prepare(catalog,graph,request,r,ref,input);
 return {catalog,graph,reference,request,route,config,prepare,plan:await prepare()};
}

import {compareBoundReferences,referenceManifestHash} from '../tools/calibration/altrios/bound-reference';
import {digest} from '../src/rail/routing';
import {segmentDuration} from '../src/rail/movement';
async function setup(traction:'diesel'|'electric'|'dual'='diesel'){
 const f=await fixture(traction),observation={outcome:'completed',segments:f.plan.snapshot.segments.map(s=>({edgeId:s.edgeId,mode:s.mode,distanceM:s.distanceM,runningS:s.minRunningS,idleS:s.minTurnIdleS,loadFactorBps:10000,requestedRegenWh:'0'}))};
 const measured=await f.plan.measure(observation);
 const p={policyId:'synthetic-tolerance',minHoldouts:1,energyRelativeBps:0,durationRelativeBps:0,energyAbsolute:[{unit:'mL',quantity:'0'},{unit:'Wh',quantity:'0'}],durationAbsoluteS:0};
 const base={planSha256:f.plan.sha256,referenceSha256:'a'.repeat(64),consistMassKg:1000,referenceEnergy:measured.actual,referenceDurationS:f.plan.snapshot.segments.reduce((n,s)=>n+segmentDuration(s.distanceM,s.speedLimitKmh,10,10),0),accelerationS:10,brakingS:10,observation};
 const m={schemaVersion:1,kind:'SYNTHETIC_HARNESS_TEST',sourceCommit:'synthetic',policySha256:await digest(p),cases:[{...base,caseId:'fit',split:'fit',inputSha256:'b'.repeat(64)},{...base,caseId:'hold',split:'holdout',inputSha256:'c'.repeat(64)}]};
 const plans=new Map([['hold',f.plan]]);
 const run=async(x:unknown=m,pol:unknown=p,hash?:string)=>compareBoundReferences(x,pol,hash??await referenceManifestHash(x),plans);
 return {f,p,m,run};
}
describe('C27 bounded reference comparison (synthetic only)',()=>{
 it('reuses C14 actual energy and R33 duration; never asserts production acceptance',async()=>{const x=await setup(),a=await x.run();expect(a.withinSuppliedTolerance).toBe(true);expect(a.productionAccepted).toBe(false);expect(a.heldOutCases[0].energy[0].unit).toBe('mL');expect(await x.run()).toEqual(a);});
 it('keeps Wh and mL separate on dual traction',async()=>{const x=await setup('dual'),a=await x.run();expect(a.heldOutCases[0].energy.map(e=>e.unit).sort()).toEqual(['Wh','mL']);});
 it('rejects holdout overlap and stale plan',async()=>{const x=await setup();const a=structuredClone(x.m);a.cases[1].inputSha256=a.cases[0].inputSha256;await expect(x.run(a)).rejects.toThrow('overlap');const b=structuredClone(x.m);b.cases[1].planSha256='0'.repeat(64);await expect(x.run(b)).rejects.toThrow('stale');});
 it('rejects changed tolerance or manifest and incorrect executed source pin',async()=>{const x=await setup();await expect(x.run(x.m,{...x.p,minHoldouts:2})).rejects.toThrow('identity');await expect(x.run(x.m,x.p,'0'.repeat(64))).rejects.toThrow('identity');await expect(x.run({...x.m,kind:'EXECUTED_ALTRIOS_RESEARCH'})).rejects.toThrow('source pin');});
 it('reports large error without silently refitting and supports zero reference with absolute tolerance',async()=>{const x=await setup(),a=structuredClone(x.m);a.cases[1].referenceEnergy=[{unit:'mL',quantity:'0'}] as unknown as typeof a.cases[1]['referenceEnergy'];const r=await x.run(a);expect(r.withinSuppliedTolerance).toBe(false);expect(r.heldOutCases[0].energy[0].observed).toBe('0');expect(r.productionAccepted).toBe(false);});
});
