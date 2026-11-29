// C28 offline reference comparison only: R32/R33 remain authoritative.
// A native spacing result cannot authorize a train rejected by R33.
import type {prepareMovement} from '../../../src/rail/movement';
import {integer,checkedAdd,MAX_INTEGER} from '../../../src/domain/units';
import {object,list,distinct,id,sha256,enumeration,version1,refine} from '../../../src/domain/validation';
import {digest,freezeResult} from '../../../src/rail/routing';
import {PIN,TREE} from './compare';
type Runtime=Awaited<ReturnType<typeof prepareMovement>>;
const fail=(s:string):never=>{throw Error('C28 reference: '+s);};
const positive=refine(integer,n=>n>0,'positive integer');
const signedMs=(v:unknown,p='milliseconds')=>typeof v==='number'&&Number.isSafeInteger(v)?v:fail(p+' invalid');
const interval=refine(object({zone:id,beginMs:signedMs,endMs:signedMs}),v=>v.endMs>v.beginMs,'invalid reference spacing interval');
const path=object({trainId:id,planId:id,departureS:integer,distanceM:positive,durationMs:positive,spacing:list(interval,1,10000)});
const probe=object({caseId:id,split:enumeration(['fit','holdout']),inputSha256:sha256,referenceSha256:sha256,first:path,second:path,referenceConflict:enumeration(['conflict','clear'])});
const manifest=object({schemaVersion:version1,kind:enumeration(['SYNTHETIC_HARNESS_TEST','EXECUTED_OSRD_RESEARCH']),sourceCommit:id,sourceTree:id,railjsonVersion:id,runtimeSha256:sha256,policySha256:sha256,cases:distinct(list(probe,2,1000),x=>x.caseId)});
const policy=object({policyId:id,minHoldouts:positive,durationAbsoluteMs:integer,durationRelativeBps:integer,minDepartureGapS:integer});
export const timetableManifestHash=(v:unknown)=>digest(manifest(v));
function offset(seconds:number,ms:number){const n=BigInt(seconds)*1000n+BigInt(ms);if(n>BigInt(MAX_INTEGER)||n< -BigInt(MAX_INTEGER))fail('reference time overflow');return n;}
/** Independent half-open native spacing check; never allocates track. */
export function referenceSpacingConflict(a:unknown,b:unknown){
 const x=path(a),y=path(b),groups=new Map<string,{start:bigint;end:bigint}[]>();
 for(const w of x.spacing){const g=groups.get(w.zone)??[];g.push({start:offset(x.departureS,w.beginMs),end:offset(x.departureS,w.endMs)});groups.set(w.zone,g);}
 for(const w of y.spacing){const start=offset(y.departureS,w.beginMs),end=offset(y.departureS,w.endMs);if(groups.get(w.zone)?.some(a=>a.start<end&&start<a.end))return true;}
 return false;
}
async function execute(runtime:Runtime,c:ReturnType<typeof probe>,p:ReturnType<typeof policy>){
 const a=c.first,b=c.second;
 if(a.trainId===b.trainId||b.departureS<a.departureS||!a.departureS)fail('invalid distinct-train probe ordering');
 const plans=[a,b].map(x=>runtime.plans.find(z=>z.id===x.planId)??fail('unknown movement plan'));
 if(plans.some((z,i)=>z.distanceM!==[a,b][i].distanceM))fail('unmatched path length');
 const native=referenceSpacingConflict(a,b);
 if(native!==(c.referenceConflict==='conflict'))fail('native spacing evidence mismatch');
 const base=await runtime.initialize(0,123);
 const first=await runtime.reserve(base,{tripId:'c28-first',trainId:a.trainId,planId:a.planId,departureSimS:a.departureS});
 let combined=first,gameConflict=false;
 try{combined=await runtime.reserve(first,{tripId:'c28-second',trainId:b.trainId,planId:b.planId,departureSimS:b.departureS});}
 catch(e){if(!String(e).includes('track or node capacity exhausted'))throw e;gameConflict=true;}
 const arrivals=plans.map((z,i)=>checkedAdd([a,b][i].departureS,z.durationS));
 const target=gameConflict?arrivals[0]:Math.max(...arrivals);
 // Advance the actual scheduler, not a parallel timetable simulator.
 const done=(await runtime.advance(combined,target,10000)).snapshot;
 if(done.simTimeS!==target)fail('scheduler did not reach target');
 const view=await runtime.inspect(done);
 const journeys=[];
 for(let i=0;i<(gameConflict?1:2);i++){
  const id=i?'c28-second':'c28-first',obs=await runtime.actualJourney(done.state,done.simTimeS,id);
  if(obs.arrivalSimS!==arrivals[i]||obs.distanceM!==plans[i].distanceM||obs.status!=='ARRIVED')fail('terminal evidence mismatch');
  const actualMs=BigInt(obs.elapsedS)*1000n,expected=BigInt([a,b][i].durationMs),d=actualMs-expected,err=d<0n?-d:d;
  journeys.push({tripId:id,arrivalS:obs.arrivalSimS,observedDurationMs:String(actualMs),referenceDurationMs:String(expected),absoluteErrorMs:String(err),withinTolerance:err<=BigInt(p.durationAbsoluteMs)||err*10000n<=expected*BigInt(p.durationRelativeBps),journeySha256:obs.sha256,phases:obs.phases.map(z=>({kind:z.kind,resourceId:z.resourceId,distanceM:z.distanceM,runningS:z.runningS,idleS:z.idleS}))});
 }
 if(view.occupied.length)fail('terminal occupancy not released');
 return {caseId:c.caseId,referenceSha256:c.referenceSha256,nativeConflict:native,gameConflict,falseNegative:native&&!gameConflict,falsePositive:!native&&gameConflict,departureGapS:b.departureS-a.departureS,withinSuppliedDepartureGap:b.departureS-a.departureS>=p.minDepartureGapS,journeys,classification:native&&!gameConflict?'UNSAFE_REFERENCE_DISAGREEMENT':!native&&gameConflict?'CONSERVATIVE_DISAGREEMENT':'MATCH'};
}
export async function compareBoundTimetable(runtime:Runtime,input:unknown,policyInput:unknown,trustedManifestSha256:unknown){
 const m=manifest(input),p=policy(policyInput),hash=await timetableManifestHash(m);
 if(hash!==sha256(trustedManifestSha256)||m.policySha256!==await digest(p)||m.runtimeSha256!==runtime.scenarioSha256)fail('manifest, policy or runtime identity mismatch');
 if(m.kind==='EXECUTED_OSRD_RESEARCH'&&(m.sourceCommit!==PIN||m.sourceTree!==TREE||m.railjsonVersion!=='3.5.3'))fail('incorrect pinned OSRD identity');
 const fit=m.cases.filter(c=>c.split==='fit'),held=m.cases.filter(c=>c.split==='holdout');
 if(!fit.length||held.length<p.minHoldouts)fail('insufficient holdout cases');
 if(new Set(m.cases.map(c=>c.inputSha256)).size!==m.cases.length)fail('fit/holdout input overlap');
 const rows=[];for(const c of held)rows.push(await execute(runtime,c,p));
 const result={schemaVersion:1 as const,kind:m.kind,status:'RESEARCH_ONLY_NOT_CALIBRATED' as const,manifestSha256:hash,policySha256:m.policySha256,rows,falseNegatives:rows.filter(x=>x.falseNegative).length,falsePositives:rows.filter(x=>x.falsePositive).length,withinSuppliedTolerance:rows.every(x=>!x.falseNegative&&x.withinSuppliedDepartureGap&&x.journeys.every(y=>y.withinTolerance)),productionAccepted:false as const,limitations:['Native spacing windows are not native interlocking/routing evidence','The supplied manifest and hashes require external authentication; no upstream execution attestation','Departure gap is diagnostic only; dispatch must still use R34','No real geography or physical safety approval']};
 return freezeResult({...result,sha256:await digest(result)});
}
