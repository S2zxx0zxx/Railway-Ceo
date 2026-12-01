import {object,distinct,list,id,sha256,version1,enumeration} from '../../domain/validation';
import {integer,minor} from '../../domain/units';
import {RailGraph} from '../graph';
import {RollingStockCatalog} from './index';
import {decodeOperating,findRoute,policyHash,profileHash,freezeResult} from '../routing';
import {decodeCompatibilityPolicy} from '../compatibility';

const starter=object({modelId:id,baseStationId:id,destinationStationId:id,operating:decodeOperating});
const review=object({
 schemaVersion:version1,decisionId:id,scope:enumeration(['candidate-review']),
 catalogSha256:sha256,graphSha256:sha256,policySha256:sha256,regionId:id,
 startingBudgetMinor:minor,minimumCashAfterPurchaseMinor:minor,
 starters:distinct(list(starter,2,20),s=>s.modelId),
 maxLabels:(v,p)=>integer(v,p,1,100000),maxWork:(v,p)=>integer(v,p,1,1000000)
});
function fail(reason:string):never{throw new TypeError('C10 launch review: '+reason);}
/** Bounded candidate validation only. The approval record must be supplied by the
 * independent caller, not constructed from catalog input. This does not approve
 * the policy, prove the graph is real/licensed, grant a train, or mutate game state.
 * No runtime path invokes this until C09/C03 and owner approval are resolved. */
export async function reviewLaunchRoster(catalog:RollingStockCatalog,graph:RailGraph,policyInput:unknown,reviewInput:unknown){
 const r=review(reviewInput),p=decodeCompatibilityPolicy(policyInput);
 if(r.catalogSha256!==catalog.sha256||r.graphSha256!==graph.graphSha256||r.regionId!==graph.regionId||r.policySha256!==await policyHash(p))fail('stale or mismatched review basis');
 const entries=catalog.snapshot().entries;
 if(entries.length<15||entries.length>20)fail('expected 15–20 launch models');
 const names=new Set<string>();
 for(const e of entries){
  const name=e.name.normalize('NFKC').toLowerCase();
  if(names.has(name))fail('duplicate model name: '+e.name);names.add(name);
  if('energyPerKm' in e){
   const modes=e.model.traction==='dual'?['diesel','electric']:[e.model.traction];
   if(modes.some(mode=>!e.energyPerKm.some(rate=>rate.mode===mode)))fail('missing nominal consumption: '+e.model.id);
  }
 }
 const modes=new Set<string>(),checks=[];
 for(const s of [...r.starters].sort((a,b)=>a.modelId<b.modelId?-1:a.modelId>b.modelId?1:0)){
  const e=catalog.entry(s.modelId);
  if(e.kind!=='passenger-train'||!('energyPerKm' in e))fail('starter must be a powered passenger train: '+s.modelId);
  if(e.model.traction!==s.operating.mode||!['diesel','electric'].includes(s.operating.mode))fail('starter traction mismatch: '+s.modelId);
  if(BigInt(e.model.purchasePriceMinor)+BigInt(r.minimumCashAfterPurchaseMinor)>BigInt(r.startingBudgetMinor))fail('starter exceeds budget/reserve: '+s.modelId);
  if(s.baseStationId===s.destinationStationId)fail('starter route requires distinct stations');
  const ref=catalog.reference(s.modelId),profile=catalog.profile(ref);
  const result=await findRoute(graph,{routeId:'c10:'+s.modelId,graphSha256:r.graphSha256,trainProfileSha256:await profileHash(profile),policySha256:r.policySha256,profile,policy:p,stopIds:[s.baseStationId,s.destinationStationId],objective:'distance',initialOperating:s.operating,maxLabels:r.maxLabels,maxWork:r.maxWork});
  if(!result.ok)fail('starter route rejected: '+s.modelId+' '+result.code+' '+result.reason);
  if(result.route.distanceM<=0||result.route.edgeIds.length===0)fail('starter route has no movement');
  modes.add(s.operating.mode);checks.push({reference:ref,baseStationId:s.baseStationId,destinationStationId:s.destinationStationId,mode:s.operating.mode,route:result.route,inferences:result.inferences});
 }
 if(!modes.has('diesel')||!modes.has('electric'))fail('diesel and electric starter choices required');
 return freezeResult({scope:'candidate-review' as const,productionAccepted:false,decisionId:r.decisionId,catalogSha256:r.catalogSha256,graphSha256:r.graphSha256,policySha256:r.policySha256,modelCount:entries.length,checks,limitations:'Compatibility and budget preflight only; no approved real geography, balance, profitable route, acquisition, artwork or release asserted.'});
}
