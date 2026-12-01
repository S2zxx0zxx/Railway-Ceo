// C27 research-only exact-reference adapter. Never exports a production
// coefficient or replaces R23/R33. Energy comparison conditions on reference
// motion; duration comparison uses explicit prior ramp parameters.
import {TripEnergyPlan} from '../../../src/rail/economy/energy';
import {segmentDuration} from '../../../src/rail/movement';
import {integer,energyQuantity} from '../../../src/domain/units';
import {object,list,distinct,id,sha256,enumeration,version1,refine,record} from '../../../src/domain/validation';
import {digest,freezeResult} from '../../../src/rail/routing';
const fail=(s:string):never=>{throw Error('C27 reference: '+s);};
const positive=refine(integer,n=>n>0,'positive value required');
const unit=enumeration(['mL','Wh']);
const quantity=object({unit,quantity:energyQuantity});
const tolerance=object({policyId:id,minHoldouts:positive,energyRelativeBps:integer,durationRelativeBps:integer,energyAbsolute:distinct(list(quantity,1,2),x=>x.unit),durationAbsoluteS:integer});
const row=object({caseId:id,split:enumeration(['fit','holdout']),inputSha256:sha256,planSha256:sha256,referenceSha256:sha256,consistMassKg:positive,referenceEnergy:distinct(list(quantity,1,2),x=>x.unit),referenceDurationS:positive,accelerationS:positive,brakingS:positive,observation:(v:unknown)=>v});
const manifest=object({schemaVersion:version1,kind:enumeration(['SYNTHETIC_HARNESS_TEST','EXECUTED_ALTRIOS_RESEARCH']),sourceCommit:id,policySha256:sha256,cases:distinct(list(row,2,1000),x=>x.caseId)});
export const referenceManifestHash=(v:unknown)=>digest(manifest(v));
export async function compareBoundReferences(input:unknown,policyInput:unknown,trustedManifestSha256:unknown,plans:ReadonlyMap<string,TripEnergyPlan>){
 const p=tolerance(policyInput),m=manifest(input),hash=await referenceManifestHash(m);
 if(hash!==sha256(trustedManifestSha256)||m.policySha256!==await digest(p))fail('manifest or tolerance identity mismatch');
 if(m.kind==='EXECUTED_ALTRIOS_RESEARCH'&&m.sourceCommit!=='aecad5e702403c3a39947e7668af54ebfaefddd5')fail('wrong oracle source pin');
 const fit=m.cases.filter(x=>x.split==='fit'),held=m.cases.filter(x=>x.split==='holdout');
 if(!fit.length||held.length<p.minHoldouts)fail('insufficient held-out reference cases');
 const seen=new Set(fit.map(x=>x.inputSha256));
 if(seen.size!==fit.length||held.some(x=>seen.has(x.inputSha256)))fail('fit/holdout overlap');
 if(new Set(held.map(x=>x.inputSha256)).size!==held.length)fail('duplicate holdout input');
 const results=[];
 for(const x of held){
  const plan=plans.get(x.caseId)??fail('missing bound energy plan');
  if(plan.sha256!==x.planSha256)fail('stale bound plan');
  if(record(x.observation,'observation').outcome!=='completed')fail('complete reference motion required');
  const measured=await plan.measure(x.observation);
  const actual=new Map(measured.actual.map(a=>[unit(a.unit),BigInt(a.quantity)]));
  const refs=new Map(x.referenceEnergy.map(a=>[a.unit,BigInt(a.quantity)]));
  const absolute=new Map(p.energyAbsolute.map(a=>[a.unit,BigInt(a.quantity)]));
  const units=[...new Set([...actual.keys(),...refs.keys()])].sort();
  const energy=units.map(unit=>{
   if(!refs.has(unit)||!absolute.has(unit))fail('missing explicit unit reference or tolerance');
   const estimate=actual.get(unit)??0n,observed=refs.get(unit)!,delta=estimate-observed,err=delta<0n?-delta:delta;
   return {unit,estimate:String(estimate),observed:String(observed),absoluteError:String(err),withinTolerance:err<=absolute.get(unit)!||err*10000n<=observed*BigInt(p.energyRelativeBps)};
  });
  // R33 rest-to-rest motion only; excludes station dwell and turns.
  const predicted=plan.snapshot.segments.reduce((n,s)=>n+BigInt(segmentDuration(s.distanceM,s.speedLimitKmh,x.accelerationS,x.brakingS)),0n);
  const observed=BigInt(x.referenceDurationS),delta=predicted-observed,err=delta<0n?-delta:delta;
  results.push({caseId:x.caseId,referenceSha256:x.referenceSha256,consistMassKg:x.consistMassKg,planSha256:plan.sha256,measurementSha256:measured.evidenceSha256,energy,movement:{predictedRunningS:String(predicted),referenceRunningS:String(observed),absoluteErrorS:String(err),withinTolerance:err<=BigInt(p.durationAbsoluteS)||err*10000n<=observed*BigInt(p.durationRelativeBps)}});
 }
 const result={schemaVersion:1 as const,kind:m.kind,status:'RESEARCH_ONLY_NOT_CALIBRATED' as const,manifestSha256:hash,policySha256:m.policySha256,heldOutCases:results,withinSuppliedTolerance:results.every(r=>r.movement.withinTolerance&&r.energy.every(a=>a.withinTolerance)),productionAccepted:false as const,limitations:['Reference motion is a conditional energy input, not independent time prediction','Rest-to-rest predicted running time excludes dwell and turn time','Mass is reference metadata, not a fitted traction or resistance coefficient','Manifest digest must be authenticated by the host; this adapter does not authenticate ALTRIOS execution or owner approval']};
 return freezeResult({...result,sha256:await digest(result)});
}
