import {PRIVATE_WEAR_LINER,canFitWearLiner} from './reliability-refit';
import {beginRailwayProfile} from '../profiling';
import {
  compactAppendLog,
  DOMAIN_COMPACT_TRIGGER,
  DOMAIN_MAX_LIST_SIZE,
  verifyDomainArchive,
  type DomainArchive,
} from '../domain-checkpoint';
// R25 E12–E14: original, scenario-configured operating cost and wear contracts.
// No actual railway tariffs, employee wages or calibrated wear constants.
import { decodeOwnedTrain, decodeServiceJob } from '../../domain/models';
import { integer, metres, seconds, basisPoints, minor, signedMinor, checkedAdd, MAX_INTEGER } from '../../domain/units';
import { object, list, distinct, id, sha256, enumeration, refine, version1, record, type Decoded } from '../../domain/validation';
import type { RollingStockCatalog } from '../catalog';
import { RailGraph, type ReadonlyTree } from '../graph';
import { canonicalRequest, profileHash, digest } from '../routing';
import { appendTrustedArray,trustAndFreeze } from '../authenticated-state';
import { validateRouteSnapshot } from '../quotes';

const fail=(s:string):never=>{throw new TypeError('Operations: '+s);};
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const key=(...a:(string|number)[])=>JSON.stringify(a);
const positiveM=refine(metres,x=>x>0,'positive distance required');
const positiveS=refine(seconds,x=>x>0,'positive time required');
const factor=(v:unknown,p?:string)=>integer(v,p,10000,100000);
const money=(n:bigint)=>minor(String(n));
const ceil=(n:bigint,d:bigint)=>(n+d-1n)/d;
const min=(a:bigint,b:bigint)=>a<b?a:b;
function freeze<T>(v:T):ReadonlyTree<T>{return trustAndFreeze(v) as ReadonlyTree<T>;}
const trackRate=object({regionId:id,trackClass:id,minorPerKm:minor});
const activity=enumeration(['departure','arrival','transit','handling']);
const terminalRate=object({stationId:id,activity,chargeMinor:minor});
const crewRate=object({roleId:id,minorPerHour:minor});
const crewMember=object({employeeId:id,roleId:id});
const staffMember=object({employeeId:id,minorPerPeriod:minor});
const wearRule=object({modelId:id,maintenanceIntervalM:positiveM,agePeriodS:positiveS,ageIncrementBps:basisPoints,maxAgeFactorBps:factor,maxLoadFactorBps:factor,maxWornFactorBps:factor});
const roleTerms=object({roleId:id,kind:enumeration(['crew','staff']),minorPerPeriod:minor,regularDutyS:seconds,maxDutyS:seconds,overtimeFactorBps:factor});
const roleRequirement=object({roleId:id,count:(v,p)=>integer(v,p,1,1000)});
const staffing=object({modelId:id,roles:distinct(list(roleRequirement,1,1000),x=>x.roleId)});
const workforceShape={roles:distinct(list(roleTerms,1,1000),r=>r.roleId),staffing:distinct(list(staffing,1,10000),r=>r.modelId)};
const legacyWorkforce=object(workforceShape),restedWorkforce=object({...workforceShape,crewRestS:positiveS});
const workforcePolicy=(v:unknown,p='workforce'):Decoded<typeof legacyWorkforce>&{crewRestS?:number}=>
 Object.hasOwn(record(v,p),'crewRestS')?restedWorkforce(v,p):legacyWorkforce(v,p);
const policyShape={id,trackRates:distinct(list(trackRate,0,10000),x=>key(x.regionId,x.trackClass)),terminalRates:distinct(list(terminalRate,0,10000),x=>key(x.stationId,x.activity)),crewRates:distinct(list(crewRate,0,10000),x=>x.roleId),crew:distinct(list(crewMember,0,10000),x=>x.employeeId),staff:distinct(list(staffMember,0,10000),x=>x.employeeId),payrollOriginSimS:seconds,payrollPeriodS:positiveS,wearRules:distinct(list(wearRule,1,10000),x=>x.modelId)};
const depotRule=object({depotId:id,slots:(v,p)=>integer(v,p,1,1000),modelIds:distinct(list(id,1,10000),x=>x),feeMinor:minor});
const resaleRule=refine(object({modelId:id,minProceedsMinor:minor,maxProceedsMinor:minor}),x=>BigInt(x.minProceedsMinor)<=BigInt(x.maxProceedsMinor),'resale bounds inverted');
const lifecyclePolicy=object({depots:distinct(list(depotRule,1,10000),x=>x.depotId),resaleRules:distinct(list(resaleRule,1,10000),x=>x.modelId)});
const legacyPolicy=object(policyShape),dynamicPolicy=object({...policyShape,workforce:workforcePolicy}),lifecycleOnly=object({...policyShape,lifecycle:lifecyclePolicy}),combinedPolicy=object({...policyShape,workforce:workforcePolicy,lifecycle:lifecyclePolicy});
type PolicyRow=Decoded<typeof legacyPolicy>&{workforce?:Decoded<typeof workforcePolicy>;lifecycle?:Decoded<typeof lifecyclePolicy>};
const policy=(v:unknown,p='policy'):PolicyRow=>{const x=record(v,p);return Object.hasOwn(x,'lifecycle')?(Object.hasOwn(x,'workforce')?combinedPolicy(v,p):lifecycleOnly(v,p)):(Object.hasOwn(x,'workforce')?dynamicPolicy(v,p):legacyPolicy(v,p));};
const segment=object({edgeId:id,regionId:id,trackClass:id,distanceM:positiveM});
const terminal=object({stopIndex:integer,activity});
const shift=refine(object({shiftId:id,employeeId:id,startSimS:seconds,endSimS:seconds}),s=>s.endSimS>s.startSimS,'empty shift');
const trip=refine(object({tripId:id,trainId:id,departureSimS:seconds,arrivalSimS:seconds,settledAtSimS:seconds,stopIds:list(id,2,32),distanceM:positiveM,segments:list(segment,1,100000),terminals:distinct(list(terminal,0,128),x=>key(x.stopIndex,x.activity)),shifts:distinct(list(shift,0,1000),x=>x.shiftId),loadFactorBps:factor}),t=>t.departureSimS<t.arrivalSimS&&t.arrivalSimS<=t.settledAtSimS,'invalid trip time');
const overhead=object({periodIndex:integer,settledAtSimS:seconds});
const ref=object({catalogId:id,catalogRevision:refine(integer,n=>n>0,'positive revision'),catalogSha256:sha256,modelId:id,modelRevision:refine(integer,n=>n>0,'positive revision')});
const opening=object({train:decodeOwnedTrain,catalogReference:ref,acquiredAtSimS:seconds,ageAtAcquisitionS:seconds,odometerM:metres});
// R26 E15/E16: explicit scenario service terms and actual acquisition basis.
const serviceRule=object({intervalS:positiveS,repairThresholdBps:basisPoints,restoreToBps:basisPoints,scheduledCostMinor:minor,repairMinorPerBps:minor,scheduledDurationS:positiveS,repairBaseDurationS:positiveS,repairSecondsPerBps:seconds});
const assetTerms=object({purchaseMinor:minor,residualMinor:minor,usefulLifeS:positiveS});
const serviceTerms=refine(serviceRule,x=>x.restoreToBps>x.repairThresholdBps,'restoration must exceed repair threshold');
const evidenceBase={evidenceId:id,evidenceSha256:sha256};
const acquisitionEvidence=object({...evidenceBase,acquiredAtSimS:seconds,paidMinor:minor});
const startEvidence=object({...evidenceBase,depotId:id,atDepot:enumeration(['confirmed']),tripClearance:enumeration(['clear'])});
const finishEvidence=object({...evidenceBase,depotId:id,inspectedConditionBps:basisPoints});
const saleEvidence=object({...evidenceBase,buyerId:id,quoteId:id,issuedAtSimS:seconds,expiresAtSimS:seconds,quotedProceedsMinor:minor,tripClearance:enumeration(['clear']),encumbrance:enumeration(['clear'])});
const configureShape={type:enumeration(['configure-maintenance']),trainId:id,atSimS:seconds,service:serviceTerms,asset:assetTerms};
const startShape={type:enumeration(['service-start']),jobId:id,trainId:id,atSimS:seconds,availableCashMinor:minor};
const finishShape={type:enumeration(['service-complete']),jobId:id,trainId:id,atSimS:seconds};
const disposalShape={type:enumeration(['dispose']),trainId:id,atSimS:seconds,proceedsMinor:minor};
const legacyConfigure=object(configureShape),boundConfigure=object({...configureShape,evidence:acquisitionEvidence});
const legacyStart=object(startShape),boundStart=object({...startShape,evidence:startEvidence});
const legacyFinish=object(finishShape),boundFinish=object({...finishShape,evidence:finishEvidence});
const legacyDispose=object(disposalShape),boundDispose=object({...disposalShape,evidence:saleEvidence});
type Configure=Decoded<typeof legacyConfigure>&{evidence?:Decoded<typeof acquisitionEvidence>};
type Start=Decoded<typeof legacyStart>&{evidence?:Decoded<typeof startEvidence>};
type Finish=Decoded<typeof legacyFinish>&{evidence?:Decoded<typeof finishEvidence>};
type Dispose=Decoded<typeof legacyDispose>&{evidence?:Decoded<typeof saleEvidence>};
const configureEvent=(v:unknown,p='configure'):Configure=>Object.hasOwn(record(v,p),'evidence')?boundConfigure(v,p):legacyConfigure(v,p);
const startEvent=(v:unknown,p='start'):Start=>Object.hasOwn(record(v,p),'evidence')?boundStart(v,p):legacyStart(v,p);
const finishEvent=(v:unknown,p='finish'):Finish=>Object.hasOwn(record(v,p),'evidence')?boundFinish(v,p):legacyFinish(v,p);
const depreciationEvent=object({type:enumeration(['depreciate']),trainId:id,atSimS:seconds});
const disposalEvent=(v:unknown,p='dispose'):Dispose=>Object.hasOwn(record(v,p),'evidence')?boundDispose(v,p):legacyDispose(v,p);
const tripEvent=object({type:enumeration(['trip']),trip});
const payrollEvent=object({type:enumeration(['overhead']),period:overhead});
const fitWearLiner=object({type:enumeration(['fit-wear-liner']),installId:id,trainId:id,atSimS:seconds});
const hireEvent=object({type:enumeration(['hire-staff']),employeeId:id,roleId:id,atSimS:seconds});
const fireEvent=object({type:enumeration(['fire-staff']),employeeId:id,atSimS:seconds});
const dutyMember=object({employeeId:id,shiftId:id});
const dutyEvent=refine(object({type:enumeration(['assign-duty']),tripId:id,trainId:id,atSimS:seconds,startSimS:seconds,endSimS:seconds,members:distinct(distinct(list(dutyMember,1,1000),x=>x.employeeId),x=>x.shiftId)}),x=>x.atSimS<=x.startSimS&&x.startSimS<x.endSimS,'invalid prospective duty window');
const cancelDutyEvent=object({type:enumeration(['cancel-duty']),tripId:id,atSimS:seconds});
function event(input:unknown,path='event'){
  const r=record(input,path);
  if(r.type==='fit-wear-liner')return fitWearLiner(input,path);
  if(r.type==='hire-staff')return hireEvent(input,path);
  if(r.type==='fire-staff')return fireEvent(input,path);
  if(r.type==='assign-duty')return dutyEvent(input,path);
  if(r.type==='cancel-duty')return cancelDutyEvent(input,path);
  if(r.type==='trip')return tripEvent(input,path);
  if(r.type==='overhead')return payrollEvent(input,path);
  if(r.type==='configure-maintenance')return configureEvent(input,path);
  if(r.type==='service-start')return startEvent(input,path);
  if(r.type==='service-complete')return finishEvent(input,path);
  if(r.type==='depreciate')return depreciationEvent(input,path);
  if(r.type==='dispose')return disposalEvent(input,path);
  return fail('unknown operating event');
}
const version2=(v:unknown,p='schemaVersion'):2=>v===2?2:fail('unsupported schema version');
const archiveSegmentShape=object({
  segmentIndex:integer,
  startOffset:integer,
  endOffset:integer,
  count:integer,
  prevSegmentSha256:sha256,
  entriesSha256:sha256,
  stateDigest:sha256,
  checkpointSha256:sha256,
  entries:list(event,1,DOMAIN_MAX_LIST_SIZE),
});
const archiveShape=object({
  segments:list(archiveSegmentShape,0,DOMAIN_MAX_LIST_SIZE),
  totalArchivedCount:integer,
  tailSegmentSha256:sha256,
});
const bookV1=object({schemaVersion:version1,revision:integer,companyId:id,policy,opening:distinct(list(opening,1,DOMAIN_MAX_LIST_SIZE),x=>x.train.id),events:list(event,0,DOMAIN_MAX_LIST_SIZE)});
const bookV2=object({schemaVersion:version2,revision:integer,companyId:id,policy,opening:distinct(list(opening,1,DOMAIN_MAX_LIST_SIZE),x=>x.train.id),events:list(event,0,DOMAIN_MAX_LIST_SIZE),archive:archiveShape});
type Book=(Decoded<typeof bookV1>|Decoded<typeof bookV2>)&{archive?:DomainArchive<Event>};
type Event=Decoded<typeof event>;
const book=(input:unknown,path='operating book'):Book=>{
  const r=record(input,path);
  return r.schemaVersion===2?bookV2(input,path):bookV1(input,path);
};
type Policy=Decoded<typeof policy>;
type Trip=Decoded<typeof trip>;
type Rule=Decoded<typeof wearRule>;
export type OperatingBook=ReadonlyTree<Book>;
const command=object({expectedRevision:integer,event});
function canonicalEvent(e:Event):Event{
  if(e.type==='assign-duty')e.members.sort((a,b)=>order(a.employeeId,b.employeeId));
  else if(e.type==='trip'){
    e.trip.terminals.sort((a,b)=>a.stopIndex-b.stopIndex||order(a.activity,b.activity));
    e.trip.shifts.sort((a,b)=>order(a.employeeId,b.employeeId)||a.startSimS-b.startSimS||order(a.shiftId,b.shiftId));
  }
  return e;
}
function canonical(s:Book){
  const p=s.policy;
  p.trackRates.sort((a,b)=>order(key(a.regionId,a.trackClass),key(b.regionId,b.trackClass)));
  p.terminalRates.sort((a,b)=>order(key(a.stationId,a.activity),key(b.stationId,b.activity)));
  p.crewRates.sort((a,b)=>order(a.roleId,b.roleId));
  p.crew.sort((a,b)=>order(a.employeeId,b.employeeId));
  p.staff.sort((a,b)=>order(a.employeeId,b.employeeId));p.wearRules.sort((a,b)=>order(a.modelId,b.modelId));
  if(p.workforce){p.workforce.roles.sort((a,b)=>order(a.roleId,b.roleId));p.workforce.staffing.sort((a,b)=>order(a.modelId,b.modelId));for(const x of p.workforce.staffing)x.roles.sort((a,b)=>order(a.roleId,b.roleId));}
  if(p.lifecycle){p.lifecycle.depots.sort((a,b)=>order(a.depotId,b.depotId));for(const d of p.lifecycle.depots)d.modelIds.sort(order);p.lifecycle.resaleRules.sort((a,b)=>order(a.modelId,b.modelId));}
  s.opening.sort((a,b)=>order(a.train.id,b.train.id));
  if(s.archive)for(const seg of s.archive.segments)for(const e of seg.entries)canonicalEvent(e);
  for(const e of s.events)canonicalEvent(e);
  return s;
}
/** E12: aggregate exact distance by region/class; ceil each rate group once.
 * Terminal occurrences are separate fixed costs; repeated edge traversal is
 * legitimate and charged each time. Caller supplies authoritative route facts. */
function accessWithMaps(
  trackRates:Map<string,Decoded<typeof trackRate>>,
  terminalRates:Map<string,Decoded<typeof terminalRate>>,
  t:Trip,
){
  const groups=new Map<string,bigint>();let sum=0n;
  for(const s of t.segments){const k=key(s.regionId,s.trackClass);if(!trackRates.has(k))fail('missing regional track rate');groups.set(k,(groups.get(k)??0n)+BigInt(s.distanceM));sum+=BigInt(s.distanceM);}
  if(sum!==BigInt(t.distanceM))fail('track distance mismatch');
  const track=[...groups].sort((a,b)=>order(a[0],b[0])).map(([k,n])=>{const r=trackRates.get(k)!;return {regionId:r.regionId,trackClass:r.trackClass,distanceM:Number(n),costMinor:money(ceil(n*BigInt(r.minorPerKm),1000n))};});
  const terminals=t.terminals.map(x=>{
    const stationId=t.stopIds[x.stopIndex]??fail('terminal stop index outside trip');
    if((x.activity==='departure'&&x.stopIndex!==0)||(x.activity==='arrival'&&x.stopIndex!==t.stopIds.length-1)||(x.activity==='transit'&&(x.stopIndex===0||x.stopIndex===t.stopIds.length-1)))fail('terminal activity does not match stop occurrence');
    const r=terminalRates.get(key(stationId,x.activity))??fail('missing terminal rate');
    return {...x,stationId,costMinor:r.chargeMinor};
  });
  return {track,terminals,trackMinor:money(track.reduce((n,r)=>n+BigInt(r.costMinor),0n)),terminalMinor:money(terminals.reduce((n,r)=>n+BigInt(r.costMinor),0n))};
}
/** E14: age factor grows by explicit increments at age-period boundaries;
 * load factor is trusted actual consist input, condition multiplier increases
 * with existing wear. All factors in bps. Round deterioration up once per trip,
 * saturating at remaining condition. No cash expense for wear itself. */
function wear(r:Rule,distanceM:number,ageS:bigint,load:number,condition:number){
  if(load>r.maxLoadFactorBps)fail('load factor exceeds configured bound');
  const ageFactor=min(BigInt(r.maxAgeFactorBps),10000n+ageS/BigInt(r.agePeriodS)*BigInt(r.ageIncrementBps));
  const conditionFactor=10000n+BigInt(10000-condition)*BigInt(r.maxWornFactorBps-10000)/10000n;
  const raw=ceil(BigInt(distanceM)*10000n*ageFactor*BigInt(load)*conditionFactor,BigInt(r.maintenanceIntervalM)*1000000000000n);
  const loss=Number(min(BigInt(condition),raw));
  return {beforeConditionBps:condition,ageFactorBps:Number(ageFactor),loadFactorBps:load,conditionFactorBps:Number(conditionFactor),wearBps:loss,afterConditionBps:condition-loss};
}
export function estimateTrainWear(input:unknown){
  const q=object({rule:wearRule,distanceM:metres,ageS:seconds,loadFactorBps:factor,conditionBps:basisPoints})(input);
  return freeze(wear(q.rule,q.distanceM,BigInt(q.ageS),q.loadFactorBps,q.conditionBps));
}
type ServicePolicy=Decoded<typeof serviceTerms>;
type AssetTerms=Decoded<typeof assetTerms>;
type ServiceRecord={job:Decoded<typeof decodeServiceJob>;scheduled:boolean;repair:boolean;conditionBeforeBps:number;targetConditionBps:number;scheduledCostMinor:string;repairCostMinor:string;depotId?:string;depotFeeMinor?:string};
type MaintenanceRuntime={service:ServicePolicy;asset:AssetTerms;lastServiceSimS:number;lastServiceOdometerM:number;active:ServiceRecord|null;depreciatedThroughSimS:number;disposedAtSimS:number|null};
type TrainRuntime={opening:Decoded<typeof opening>;conditionBps:number;odometerM:number;lastArrivalSimS:number;lastActivitySimS:number;maintenance:MaintenanceRuntime|null;configEvent?:Decoded<typeof configureEvent>;wearLiner?:WearLinerReceipt};
function cumulative(a:AssetTerms,elapsed:bigint){
  const purchase=BigInt(a.purchaseMinor),residual=min(purchase,BigInt(a.residualMinor)),life=BigInt(a.usefulLifeS);
  return (purchase-residual)*min(elapsed,life)/life;
}
function assetView(a:AssetTerms,elapsed:bigint){
  const accumulated=cumulative(a,elapsed);
  return {purchaseMinor:a.purchaseMinor,residualMinor:a.residualMinor,effectiveResidualMinor:money(min(BigInt(a.purchaseMinor),BigInt(a.residualMinor))),accumulatedDepreciationMinor:money(accumulated),bookValueMinor:money(BigInt(a.purchaseMinor)-accumulated)};
}
/** E16 straight-line noncash expense, difference of cumulative floors.
 * Final useful-life boundary reconciles every paise. No resale price inference. */
export function calculateDepreciation(input:unknown){
  const q=object({asset:assetTerms,fromElapsedS:seconds,toElapsedS:seconds})(input);
  if(q.toElapsedS<q.fromElapsedS)fail('depreciation time reversed');
  return freeze({...assetView(q.asset,BigInt(q.toElapsedS)),noncashExpenseMinor:money(cumulative(q.asset,BigInt(q.toElapsedS))-cumulative(q.asset,BigInt(q.fromElapsedS)))});
}
function due(tr:TrainRuntime,r:Rule,at:number){
  const m=tr.maintenance??fail('maintenance not configured');
  return {scheduled:tr.odometerM-m.lastServiceOdometerM>=r.maintenanceIntervalM||at-m.lastServiceSimS>=m.service.intervalS,repair:tr.conditionBps<=m.service.repairThresholdBps};
}
function availability(tr:TrainRuntime,r:Rule,at:number){
  const m=tr.maintenance;
  if(!m)return 'UNCONFIGURED' as const;
  if(m.disposedAtSimS!==null)return 'DISPOSED' as const;
  if(m.active)return 'SERVICE' as const;
  const d=due(tr,r,at);
  if(d.repair)return 'REPAIR_DUE' as const;
  if(d.scheduled)return 'SERVICE_DUE' as const;
  return 'AVAILABLE' as const;
}
type WearLinerReceipt=Readonly<{type:'fit-wear-liner';installId:string;trainId:string;atSimS:number;expenseMinor:string;wearReductionBps:number}>;
type Employment={employeeId:string;roleId:string;hiredAtSimS:number;firedAtSimS:number|null};
type Duty=Decoded<typeof dutyEvent>&{status:'assigned'|'settled'|'cancelled';closedAtSimS:number|null};
type ShiftInterval={start:number;end:number};
type StaticPolicyCtx={
  policy:Policy;
  crew:Map<string,string>;
  rates:Map<string,string>;
  trackRates:Map<string,Decoded<typeof trackRate>>;
  terminalRates:Map<string,Decoded<typeof terminalRate>>;
  wf:Policy['workforce'];
  roles:Map<string,NonNullable<Policy['workforce']>['roles'][number]>;
  staffingByModel:Map<string,NonNullable<Policy['workforce']>['staffing'][number]['roles']>;
  lifecycle:Policy['lifecycle'];
  depots:Map<string,Decoded<typeof depotRule>>;
  resaleRules:Map<string,Decoded<typeof resaleRule>>;
  rules:Map<string,Rule>;
};
type OpState={
  ctx:StaticPolicyCtx;
  trains:Map<string,TrainRuntime>;
  employees:Map<string,Employment>;
  duties:Map<string,Duty>;
  activeDuties:Map<string,Duty>;
  dutyShiftIds:Set<string>;
  depotJobs:Map<string,Set<string>>;
  evidenceIds:Set<string>;
  saleQuoteIds:Set<string>;
  tripIds:Set<string>;
  shiftIds:Set<string>;
  periodIds:Set<number>;
  jobIds:Set<string>;
  shifts:Map<string,ShiftInterval[]>;
  receipts:unknown[];
  tripEvents:Map<string,Decoded<typeof tripEvent>>;
  tripReceipts:Map<string,Extract<OperatingReceipt,{type:'trip'}>>;
  configuredAssetCount:number;
  disposedAssetCount:number;
  activeJobCount:number;
  lastSettlement:number;
  cachedView?:unknown;
};
interface OpDelta{
  parent:OpNode;
  lastSettlement:number;
  trainChange?:[string,TrainRuntime];
  employeeChange?:[string,Employment];
  dutyChange?:[string,Duty];
  activeDutyAdd?:Duty;
  activeDutyRemove?:string;
  depotJobAdd?:[string,string];
  depotJobRemove?:[string,string];
  dutyShiftIdsAdd?:readonly string[];
  evidenceIdAdd?:string;
  saleQuoteIdAdd?:string;
  tripIdAdd?:string;
  shiftIdsAdd?:readonly string[];
  periodIdAdd?:number;
  jobIdAdd?:string;
  shiftsAppend?:readonly [string,ShiftInterval][];
  receiptAdded?:unknown;
  tripEventAdd?:[string,Decoded<typeof tripEvent>];
  configuredIncrement?:number;
  disposedIncrement?:number;
  activeJobDelta?:number;
}
interface OpLineageStep{
  prevId:number;
  event:Event;
}
let nextOpLineageId=1;
const opLineageIds=new WeakMap<object,number>();
function opLineageId(book:object):number{
  let id2=opLineageIds.get(book);
  if(id2===undefined){id2=nextOpLineageId++;opLineageIds.set(book,id2);}
  return id2;
}
interface OpNode{
  book:OperatingBook;
  state?:OpState;
  delta?:OpDelta;
  depth:number;
  lineageTrail?:readonly OpLineageStep[];
}
function lookupOpTrain(node:OpNode,trainId:string):TrainRuntime|undefined{
  let cur:OpNode|undefined=node;
  while(cur){
    if(cur.state)return cur.state.trains.get(trainId);
    if(cur.delta?.trainChange&&cur.delta.trainChange[0]===trainId)return cur.delta.trainChange[1];
    cur=cur.delta?.parent;
  }
  return undefined;
}
function lookupOpEmployee(node:OpNode,empId:string):Employment|undefined{
  let cur:OpNode|undefined=node;
  while(cur){
    if(cur.state)return cur.state.employees.get(empId);
    if(cur.delta?.employeeChange&&cur.delta.employeeChange[0]===empId)return cur.delta.employeeChange[1];
    cur=cur.delta?.parent;
  }
  return undefined;
}
function lookupOpDuty(node:OpNode,tripId:string):Duty|undefined{
  let cur:OpNode|undefined=node;
  while(cur){
    if(cur.state)return cur.state.duties.get(tripId);
    if(cur.delta?.dutyChange&&cur.delta.dutyChange[0]===tripId)return cur.delta.dutyChange[1];
    cur=cur.delta?.parent;
  }
  return undefined;
}
function hasInOpSet(node:OpNode,pickSet:(s:OpState)=>Set<string>,pickAdd:(d:OpDelta)=>string|readonly string[]|undefined,val:string):boolean{
  let cur:OpNode|undefined=node;
  while(cur){
    if(cur.state)return pickSet(cur.state).has(val);
    const add=cur.delta?pickAdd(cur.delta):undefined;
    if(typeof add==='string'){if(add===val)return true;}
    else if(add&&add.includes(val))return true;
    cur=cur.delta?.parent;
  }
  return false;
}
function hasPeriodInNode(node:OpNode,periodIndex:number):boolean{
  let cur:OpNode|undefined=node;
  while(cur){
    if(cur.state)return cur.state.periodIds.has(periodIndex);
    if(cur.delta?.periodIdAdd===periodIndex)return true;
    cur=cur.delta?.parent;
  }
  return false;
}
function getStaticCtx(node:OpNode):StaticPolicyCtx{
  let cur:OpNode|undefined=node;
  while(cur&&!cur.state)cur=cur.delta?.parent;
  return cur!.state!.ctx;
}
function getLastSettlement(node:OpNode):number{
  return node.state?node.state.lastSettlement:node.delta!.lastSettlement;
}
function collectActiveDuties(node:OpNode):Duty[]{
  const removed=new Set<string>();
  const out:Duty[]=[];
  let cur:OpNode|undefined=node;
  while(cur){
    if(cur.state){
      for(const [k,v] of cur.state.activeDuties)if(!removed.has(k))out.push(v);
      break;
    }
    if(cur.delta?.activeDutyRemove)removed.add(cur.delta.activeDutyRemove);
    if(cur.delta?.activeDutyAdd&&!removed.has(cur.delta.activeDutyAdd.tripId)){
      out.push(cur.delta.activeDutyAdd);
      removed.add(cur.delta.activeDutyAdd.tripId);
    }
    cur=cur.delta?.parent;
  }
  return out;
}
function countDepotJobs(node:OpNode,depotId:string):number{
  const removed=new Set<string>(),added=new Set<string>();
  let cur:OpNode|undefined=node;
  while(cur){
    if(cur.state){
      const base=cur.state.depotJobs.get(depotId);
      let count=added.size;
      if(base)for(const j of base)if(!removed.has(j)&&!added.has(j))count++;
      return count;
    }
    if(cur.delta?.depotJobRemove&&cur.delta.depotJobRemove[0]===depotId)removed.add(cur.delta.depotJobRemove[1]);
    if(cur.delta?.depotJobAdd&&cur.delta.depotJobAdd[0]===depotId&&!removed.has(cur.delta.depotJobAdd[1]))added.add(cur.delta.depotJobAdd[1]);
    cur=cur.delta?.parent;
  }
  return added.size;
}
function collectEmployeeShifts(node:OpNode,employeeId:string):ShiftInterval[]{
  const suffix:ShiftInterval[]=[];
  let cur:OpNode|undefined=node;
  while(cur){
    if(cur.state){
      const base=cur.state.shifts.get(employeeId);
      if(!suffix.length)return base??[];
      if(!base||!base.length)return suffix.reverse();
      return [...base,...suffix.reverse()];
    }
    if(cur.delta?.shiftsAppend){
      for(let i=cur.delta.shiftsAppend.length-1;i>=0;i--){
        const [eid,iv]=cur.delta.shiftsAppend[i];
        if(eid===employeeId)suffix.push(iv);
      }
    }
    cur=cur.delta?.parent;
  }
  return suffix.reverse();
}
function cloneTrainRuntime(tr:TrainRuntime):TrainRuntime{
  return {
    opening:tr.opening,
    conditionBps:tr.conditionBps,
    odometerM:tr.odometerM,
    lastArrivalSimS:tr.lastArrivalSimS,
    lastActivitySimS:tr.lastActivitySimS,
    maintenance:tr.maintenance?{...tr.maintenance}:null,
    ...(tr.configEvent?{configEvent:tr.configEvent}:{}),
    ...(tr.wearLiner?{wearLiner:tr.wearLiner}:{}),
  };
}
function conflictsWithRest(start:number,end:number,otherStart:number,otherEnd:number,rest:number){
 // Differences avoid overflowing the supported time domain when applying
 // rest to a last duty near the upper bound of the simulation clock.
 return start-otherEnd<rest&&otherStart-end<rest;
}
function stepDelta(node:OpNode,e:Event):Omit<OpDelta,'parent'>{
  const ctx=getStaticCtx(node),p=ctx.policy,wf=ctx.wf,roles=ctx.roles,staffingByModel=ctx.staffingByModel,lifecycle=ctx.lifecycle,depots=ctx.depots,resaleRules=ctx.resaleRules,rules=ctx.rules,crew=ctx.crew,rates=ctx.rates;
  const at=e.type==='trip'?e.trip.settledAtSimS:e.type==='overhead'?e.period.settledAtSimS:e.atSimS;
  if(at<getLastSettlement(node))fail('settlement time moved backward');
  const d:Omit<OpDelta,'parent'>={lastSettlement:at};
  if(e.type==='fit-wear-liner'){
    const prev=lookupOpTrain(node,e.trainId)??fail('unknown train for wear liner'),m=prev.maintenance;
    if(prev.wearLiner||!m||m.disposedAtSimS!==null||m.active||prev.conditionBps<PRIVATE_WEAR_LINER.minimumConditionBps||
      !canFitWearLiner(prev.opening.train.modelId)||collectActiveDuties(node).some(x=>x.trainId===e.trainId))
      fail('train unavailable or incompatible with wear liner');
    if(hasInOpSet(node,s=>s.evidenceIds,x=>x.evidenceIdAdd,e.installId))fail('duplicate wear liner installation');
    const receipt:WearLinerReceipt={type:e.type,installId:e.installId,trainId:e.trainId,atSimS:at,expenseMinor:PRIVATE_WEAR_LINER.expenseMinor,
      wearReductionBps:PRIVATE_WEAR_LINER.wearReductionBps};
    d.trainChange=[e.trainId,{...cloneTrainRuntime(prev),wearLiner:receipt,lastActivitySimS:at}];
    d.evidenceIdAdd=e.installId;d.receiptAdded=receipt;
    return d;
  }
  if(e.type==='hire-staff'||e.type==='fire-staff'||e.type==='assign-duty'||e.type==='cancel-duty'){
    if(!wf)fail('dynamic workforce policy unavailable');
    if(e.type==='hire-staff'){
      if(lookupOpEmployee(node,e.employeeId))fail('duplicate employee ID');
      if(!roles.has(e.roleId))fail('unknown employment role');
      d.employeeChange=[e.employeeId,{employeeId:e.employeeId,roleId:e.roleId,hiredAtSimS:e.atSimS,firedAtSimS:null}];
    }else if(e.type==='fire-staff'){
      const prev=lookupOpEmployee(node,e.employeeId)??fail('unknown employee');
      if(prev.firedAtSimS!==null)fail('employee already fired');
      if(collectActiveDuties(node).some(duty=>duty.members.some(m=>m.employeeId===prev.employeeId)))fail('employee has outstanding assigned duty');
      d.employeeChange=[prev.employeeId,{...prev,firedAtSimS:e.atSimS}];
    }else if(e.type==='cancel-duty'){
      const prev=lookupOpDuty(node,e.tripId)??fail('unknown duty');
      if(prev.status!=='assigned'||e.atSimS>prev.startSimS)fail('only predeparture duty cancellation allowed');
      const next:Duty={...prev,status:'cancelled',closedAtSimS:e.atSimS};
      d.dutyChange=[e.tripId,next];d.activeDutyRemove=e.tripId;
    }else{
      if(lookupOpDuty(node,e.tripId)||hasInOpSet(node,s=>s.tripIds,x=>x.tripIdAdd,e.tripId))fail('duplicate duty trip ID');
      const t=lookupOpTrain(node,e.trainId)??fail('unknown owned train');
      if(e.startSimS<t.lastArrivalSimS||e.startSimS<t.lastActivitySimS||t.conditionBps===0||t.maintenance?.disposedAtSimS!=null||t.maintenance?.active)fail('train unavailable for duty');
      const counts=new Map<string,number>(),members=new Set(e.members.map(m=>m.employeeId));
      for(const duty of collectActiveDuties(node))if(e.startSimS<duty.endSimS&&duty.startSimS<e.endSimS&&(duty.trainId===e.trainId||duty.members.some(m=>members.has(m.employeeId))))fail('overlapping assigned duty');
      const addDutyShiftIds:string[]=[];
      for(const m of e.members){
        const x=lookupOpEmployee(node,m.employeeId)??fail('unknown duty employee'),r=roles.get(x.roleId)!;
        if(x.firedAtSimS!==null||r.kind!=='crew'||x.hiredAtSimS>e.startSimS||e.endSimS-e.startSimS>r.maxDutyS)fail('invalid crew duty employment or duration');
        if(wf?.crewRestS){
          const rest=wf.crewRestS;
          if(collectEmployeeShifts(node,m.employeeId).some(x=>conflictsWithRest(e.startSimS,e.endSimS,x.start,x.end,rest))||
            collectActiveDuties(node).some(x=>x.members.some(c=>c.employeeId===m.employeeId)&&conflictsWithRest(e.startSimS,e.endSimS,x.startSimS,x.endSimS,rest)))
            fail('crew rest window conflicts with duty');
        }
        if(hasInOpSet(node,s=>s.dutyShiftIds,x=>x.dutyShiftIdsAdd,m.shiftId)||hasInOpSet(node,s=>s.shiftIds,x=>x.shiftIdsAdd,m.shiftId))fail('duplicate duty shift ID');
        addDutyShiftIds.push(m.shiftId);counts.set(x.roleId,(counts.get(x.roleId)??0)+1);
      }
      const required=staffingByModel.get(t.opening.train.modelId)??fail('missing model staffing');
      if(required.length!==counts.size||required.some(r=>counts.get(r.roleId)!==r.count))fail('crew role requirements mismatch');
      const next:Duty={...e,status:'assigned',closedAtSimS:null};
      d.dutyShiftIdsAdd=addDutyShiftIds;
      d.dutyChange=[e.tripId,next];d.activeDutyAdd=next;
    }
    return d;
  }
  if(e.type==='overhead'){
    const q=e.period;
    if(hasPeriodInNode(node,q.periodIndex))fail('duplicate payroll period');
    const start=BigInt(p.payrollOriginSimS)+BigInt(q.periodIndex)*BigInt(p.payrollPeriodS),end=start+BigInt(p.payrollPeriodS);
    if(end>BigInt(q.settledAtSimS))fail('payroll period not complete');
    d.periodIdAdd=q.periodIndex;
    const mat=wf?materializeOpNode(node):undefined;
    const staff=wf?[...mat!.employees.values()].filter(x=>roles.get(x.roleId)?.kind==='staff').sort((a,b)=>order(a.employeeId,b.employeeId)).flatMap(x=>{
      const from=BigInt(x.hiredAtSimS)>start?BigInt(x.hiredAtSimS):start;
      const to=x.firedAtSimS===null?end:min(end,BigInt(x.firedAtSimS));
      if(to<=from)return [];
      const rate=BigInt(roles.get(x.roleId)!.minorPerPeriod),den=BigInt(p.payrollPeriodS);
      return [{employeeId:x.employeeId,costMinor:money((to-start)*rate/den-(from-start)*rate/den)}];
    }):p.staff.map(x=>({employeeId:x.employeeId,costMinor:x.minorPerPeriod}));
    d.receiptAdded={type:'overhead' as const,periodIndex:q.periodIndex,startSimS:Number(start),endSimS:Number(end),staff,totalCostMinor:money(staff.reduce((n,x)=>n+BigInt(x.costMinor),0n))};
    return d;
  }
  if(e.type!=='trip'){
    const prevTr=lookupOpTrain(node,e.trainId)??fail('unknown owned train');
    const tr=cloneTrainRuntime(prevTr);
    const r=rules.get(tr.opening.train.modelId)!;
    if(e.atSimS<tr.lastActivitySimS)fail('maintenance event before train activity');
    if(e.type!=='depreciate'){
      if(Boolean(e.evidence)!==Boolean(lifecycle))fail('lifecycle evidence policy mismatch');
      if(e.evidence){
        if(hasInOpSet(node,s=>s.evidenceIds,x=>x.evidenceIdAdd,e.evidence.evidenceId))fail('duplicate lifecycle evidence');
        d.evidenceIdAdd=e.evidence.evidenceId;
      }
    }
    if(e.type==='configure-maintenance'){
      if(e.evidence&&(e.evidence.paidMinor!==e.asset.purchaseMinor||e.evidence.acquiredAtSimS!==tr.opening.acquiredAtSimS||BigInt(e.asset.residualMinor)>BigInt(e.asset.purchaseMinor)))fail('acquisition basis mismatch');
      if(tr.maintenance)fail('maintenance already configured');
      tr.maintenance={service:e.service,asset:e.asset,lastServiceSimS:Number(tr.opening.acquiredAtSimS),lastServiceOdometerM:Number(tr.opening.odometerM),active:null,depreciatedThroughSimS:Number(tr.opening.acquiredAtSimS),disposedAtSimS:null};
      tr.configEvent=e;
      tr.lastActivitySimS=e.atSimS;
      d.trainChange=[e.trainId,tr];
      d.configuredIncrement=1;
      return d;
    }
    const m=tr.maintenance??fail('maintenance not configured');
    if(m.disposedAtSimS!==null)fail('train already disposed');
    if(e.type==='service-start'){
      if(m.active)fail('train already in service');
      if(hasInOpSet(node,s=>s.jobIds,x=>x.jobIdAdd,e.jobId))fail('duplicate service job');
      const dueRes=due(tr,r,e.atSimS);
      if(!dueRes.scheduled&&!dueRes.repair)fail('service or repair not due');
      const target=Math.max(tr.conditionBps,m.service.restoreToBps),deficit=target-tr.conditionBps;
      const scheduledCost=dueRes.scheduled?BigInt(m.service.scheduledCostMinor):0n;
      const repairCost=dueRes.repair?BigInt(deficit)*BigInt(m.service.repairMinorPerBps):0n;
      const duration=(dueRes.scheduled?BigInt(m.service.scheduledDurationS):0n)+(dueRes.repair?BigInt(m.service.repairBaseDurationS)+BigInt(deficit)*BigInt(m.service.repairSecondsPerBps):0n);
      const depot=e.evidence?(depots.get(e.evidence.depotId)??fail('unknown service depot')):undefined;
      if(depot){
        if(!depot.modelIds.includes(tr.opening.train.modelId))fail('depot incompatible with model');
        if(countDepotJobs(node,depot.depotId)>=depot.slots)fail('depot capacity exhausted');
      }
      if(collectActiveDuties(node).some(duty=>duty.trainId===e.trainId))fail('outstanding assigned duty blocks maintenance');
      const end=BigInt(e.atSimS)+duration,cost=money(scheduledCost+repairCost+BigInt(depot?.feeMinor??'0'));
      if(end>BigInt(MAX_INTEGER))fail('service time overflow');
      if(BigInt(cost)>BigInt(e.availableCashMinor))fail('insufficient maintenance cash');
      const job=decodeServiceJob({id:e.jobId,trainId:e.trainId,startS:e.atSimS,endS:Number(end),costMinor:cost});
      const locked={job,scheduled:dueRes.scheduled,repair:dueRes.repair,conditionBeforeBps:tr.conditionBps,targetConditionBps:target,scheduledCostMinor:money(scheduledCost),repairCostMinor:money(repairCost),...(depot?{depotId:depot.depotId,depotFeeMinor:depot.feeMinor}:{})};
      m.active=locked;d.jobIdAdd=e.jobId;tr.lastActivitySimS=e.atSimS;
      if(depot)d.depotJobAdd=[depot.depotId,job.id];
      d.trainChange=[e.trainId,tr];
      d.activeJobDelta=1;
      d.receiptAdded={type:'service-start' as const,...locked,totalCostMinor:cost};
    }else if(e.type==='service-complete'){
      const a=m.active??fail('no active service job');
      if(a.job.id!==e.jobId)fail('service job identity mismatch');
      if(e.atSimS<a.job.endS)fail('service not complete');
      if(e.evidence&&(e.evidence.depotId!==a.depotId||e.evidence.inspectedConditionBps!==a.targetConditionBps))fail('service inspection mismatch');
      tr.conditionBps=a.targetConditionBps;tr.lastActivitySimS=e.atSimS;
      if(a.scheduled){m.lastServiceSimS=e.atSimS;m.lastServiceOdometerM=tr.odometerM;}
      if(a.depotId)d.depotJobRemove=[a.depotId,a.job.id];
      m.active=null;
      d.trainChange=[e.trainId,tr];
      d.activeJobDelta=-1;
      d.receiptAdded={type:'service-complete' as const,jobId:e.jobId,trainId:e.trainId,completedAtSimS:e.atSimS,conditionBeforeBps:a.conditionBeforeBps,conditionAfterBps:tr.conditionBps,totalCostMinor:money(0n)};
    }else{
      if(e.type==='dispose'){
        if(m.active)fail('cannot dispose train in service');
        if(collectActiveDuties(node).some(duty=>duty.trainId===e.trainId))fail('outstanding assigned duty blocks disposal');
        if(e.evidence){const x=e.evidence,rule=resaleRules.get(tr.opening.train.modelId)??fail('missing resale rule');
          if(x.issuedAtSimS>e.atSimS||x.expiresAtSimS<=e.atSimS||x.quotedProceedsMinor!==e.proceedsMinor||BigInt(e.proceedsMinor)<BigInt(rule.minProceedsMinor)||BigInt(e.proceedsMinor)>BigInt(rule.maxProceedsMinor))fail('invalid or expired resale quote');
          if(hasInOpSet(node,s=>s.saleQuoteIds,x=>x.saleQuoteIdAdd,x.quoteId))fail('duplicate resale quote');d.saleQuoteIdAdd=x.quoteId;
        }
      }
      if(e.type==='depreciate'&&e.atSimS<=m.depreciatedThroughSimS)fail('depreciation interval already recognized');
      const from=BigInt(m.depreciatedThroughSimS)-BigInt(tr.opening.acquiredAtSimS),to=BigInt(e.atSimS)-BigInt(tr.opening.acquiredAtSimS);
      const expense=money(cumulative(m.asset,to)-cumulative(m.asset,from)),value=assetView(m.asset,to);
      m.depreciatedThroughSimS=e.atSimS;
      if(e.type==='dispose')tr.lastActivitySimS=e.atSimS;
      d.trainChange=[e.trainId,tr];
      if(e.type==='depreciate')d.receiptAdded={type:'depreciation' as const,trainId:e.trainId,throughSimS:e.atSimS,...value,noncashExpenseMinor:expense,cashExpenseMinor:money(0n)};
      else{
        m.disposedAtSimS=e.atSimS;
        d.disposedIncrement=1;
        d.receiptAdded={type:'disposal' as const,trainId:e.trainId,disposedAtSimS:e.atSimS,...value,noncashExpenseMinor:expense,resaleProceedsMinor:e.proceedsMinor,disposalGainLossMinor:signedMinor(String(BigInt(e.proceedsMinor)-BigInt(value.bookValueMinor)))};
      }
    }
    return d;
  }
  const t=e.trip,prevTr=lookupOpTrain(node,t.trainId)??fail('unknown owned train');
  if(hasInOpSet(node,s=>s.tripIds,x=>x.tripIdAdd,t.tripId))fail('duplicate trip cost');
  if(t.departureSimS<prevTr.lastArrivalSimS)fail('overlapping or backward train trip');
  if(prevTr.maintenance){
    const m=prevTr.maintenance;
    if(m.disposedAtSimS!==null)fail('train disposed');
    if(m.active)fail('train locked in service');
    if(t.departureSimS<prevTr.lastActivitySimS)fail('trip before maintenance activity');
    if(availability(prevTr,rules.get(prevTr.opening.train.modelId)!,t.departureSimS)!=='AVAILABLE')fail('train requires maintenance');
  }
  if(prevTr.conditionBps===0)fail('zero condition train cannot operate');
  const a=accessWithMaps(ctx.trackRates,ctx.terminalRates,t),durations=new Map<string,bigint>();
  const duty=wf?(lookupOpDuty(node,t.tripId)??fail('missing assigned duty')):undefined;
  if(duty){if(duty.status!=='assigned'||duty.trainId!==t.trainId||t.departureSimS!==duty.startSimS||t.arrivalSimS>duty.endSimS||t.shifts.length!==duty.members.length||duty.members.some(m=>!t.shifts.some(s=>s.shiftId===m.shiftId&&s.employeeId===m.employeeId&&s.startSimS===t.departureSimS&&s.endSimS===t.arrivalSimS)))fail('actual duty does not match assigned crew/window');}
  const addShifts:string[]=[],shiftsAppend:[string,ShiftInterval][]=[];
  for(const x of t.shifts){
    if(hasInOpSet(node,s=>s.shiftIds,x=>x.shiftIdsAdd,x.shiftId)||addShifts.includes(x.shiftId))fail('duplicate shift ID');
    const role=(wf?lookupOpEmployee(node,x.employeeId)?.roleId:crew.get(x.employeeId))??fail('worker not on crew roster');
    if(x.startSimS<t.departureSimS||x.endSimS>t.arrivalSimS)fail('shift outside trip');
    const prior=collectEmployeeShifts(node,x.employeeId);
    if(prior.some(v=>x.startSimS<v.end&&v.start<x.endSimS)||shiftsAppend.some(([eid,v])=>eid===x.employeeId&&x.startSimS<v.end&&v.start<x.endSimS))fail('overlapping crew shift');
    shiftsAppend.push([x.employeeId,{start:x.startSimS,end:x.endSimS}]);addShifts.push(x.shiftId);
    durations.set(x.employeeId,(durations.get(x.employeeId)??0n)+BigInt(x.endSimS-x.startSimS));
    if(!rates.has(role))fail('missing crew rate');
  }
  const payroll=[...durations].sort((a,b)=>order(a[0],b[0])).map(([employeeId,n])=>{
    const roleId=(wf?lookupOpEmployee(node,employeeId)?.roleId:crew.get(employeeId))!,r=roles.get(roleId),rate=BigInt(rates.get(roleId)!);
    const regular=r?min(n,BigInt(r.regularDutyS)):n,extra=n-regular;
    return {employeeId,roleId,durationS:Number(n),costMinor:money(ceil(rate*(regular*10000n+extra*BigInt(r?.overtimeFactorBps??10000)),36000000n))};
  });
  if(duty){
    d.dutyChange=[t.tripId,{...duty,status:'settled',closedAtSimS:t.arrivalSimS}];
    d.activeDutyRemove=t.tripId;
  }
  const crewMinor=money(payroll.reduce((n,x)=>n+BigInt(x.costMinor),0n));
  const tr=cloneTrainRuntime(prevTr);
  const age=BigInt(tr.opening.ageAtAcquisitionS)+BigInt(t.departureSimS-tr.opening.acquiredAtSimS);
  const unmodified=wear(rules.get(tr.opening.train.modelId)!,t.distanceM,age,t.loadFactorBps,tr.conditionBps);
  const loss=tr.wearLiner?Number(ceil(BigInt(unmodified.wearBps)*BigInt(10000-tr.wearLiner.wearReductionBps),10000n)):unmodified.wearBps;
  const w=tr.wearLiner?{...unmodified,wearBps:loss,afterConditionBps:tr.conditionBps-loss}:unmodified;
  tr.conditionBps=w.afterConditionBps;tr.odometerM=checkedAdd(tr.odometerM,t.distanceM);tr.lastArrivalSimS=t.arrivalSimS;tr.lastActivitySimS=t.arrivalSimS;
  d.trainChange=[t.trainId,tr];
  d.tripIdAdd=t.tripId;
  d.tripEventAdd=[t.tripId,e];
  if(addShifts.length)d.shiftIdsAdd=addShifts;
  if(shiftsAppend.length)d.shiftsAppend=shiftsAppend;
  d.receiptAdded={type:'trip' as const,tripId:t.tripId,trainId:t.trainId,...a,payroll,crewMinor,wear:w,odometerM:tr.odometerM,totalCostMinor:money(BigInt(a.trackMinor)+BigInt(a.terminalMinor)+BigInt(crewMinor))};
  return d;
}
function applyOpDeltaInPlace(state:OpState,d:Omit<OpDelta,'parent'>){
  state.lastSettlement=d.lastSettlement;
  if(d.trainChange)state.trains.set(d.trainChange[0],d.trainChange[1]);
  if(d.employeeChange)state.employees.set(d.employeeChange[0],d.employeeChange[1]);
  if(d.dutyChange)state.duties.set(d.dutyChange[0],d.dutyChange[1]);
  if(d.activeDutyRemove)state.activeDuties.delete(d.activeDutyRemove);
  if(d.activeDutyAdd)state.activeDuties.set(d.activeDutyAdd.tripId,d.activeDutyAdd);
  if(d.depotJobRemove){state.depotJobs.get(d.depotJobRemove[0])?.delete(d.depotJobRemove[1]);}
  if(d.depotJobAdd){let set=state.depotJobs.get(d.depotJobAdd[0]);if(!set){set=new Set();state.depotJobs.set(d.depotJobAdd[0],set);}set.add(d.depotJobAdd[1]);}
  if(d.dutyShiftIdsAdd)for(const x of d.dutyShiftIdsAdd)state.dutyShiftIds.add(x);
  if(d.evidenceIdAdd)state.evidenceIds.add(d.evidenceIdAdd);
  if(d.saleQuoteIdAdd)state.saleQuoteIds.add(d.saleQuoteIdAdd);
  if(d.tripIdAdd)state.tripIds.add(d.tripIdAdd);
  if(d.shiftIdsAdd)for(const x of d.shiftIdsAdd)state.shiftIds.add(x);
  if(d.periodIdAdd!==undefined)state.periodIds.add(d.periodIdAdd);
  if(d.jobIdAdd)state.jobIds.add(d.jobIdAdd);
  if(d.shiftsAppend)for(const [eid,iv] of d.shiftsAppend){const arr=state.shifts.get(eid)??[];arr.push(iv);state.shifts.set(eid,arr);}
  if(d.tripEventAdd)state.tripEvents.set(d.tripEventAdd[0],d.tripEventAdd[1]);
  if(d.configuredIncrement)state.configuredAssetCount+=d.configuredIncrement;
  if(d.disposedIncrement)state.disposedAssetCount+=d.disposedIncrement;
  if(d.activeJobDelta)state.activeJobCount+=d.activeJobDelta;
  if(d.receiptAdded!==undefined){
    state.receipts.push(d.receiptAdded);
    const rec=d.receiptAdded as OperatingReceipt;
    if(rec.type==='trip')state.tripReceipts.set(rec.tripId,rec);
  }
}
function cloneOpState(base:OpState):OpState{
  const trains=new Map<string,TrainRuntime>();
  for(const [k,v] of base.trains)trains.set(k,v);
  const depotJobs=new Map<string,Set<string>>();
  for(const [k,v] of base.depotJobs)depotJobs.set(k,new Set(v));
  const shifts=new Map<string,ShiftInterval[]>();
  for(const [k,v] of base.shifts)shifts.set(k,[...v]);
  return {
    ctx:base.ctx,
    trains,
    employees:new Map(base.employees),
    duties:new Map(base.duties),
    activeDuties:new Map(base.activeDuties),
    dutyShiftIds:new Set(base.dutyShiftIds),
    depotJobs,
    evidenceIds:new Set(base.evidenceIds),
    saleQuoteIds:new Set(base.saleQuoteIds),
    tripIds:new Set(base.tripIds),
    shiftIds:new Set(base.shiftIds),
    periodIds:new Set(base.periodIds),
    jobIds:new Set(base.jobIds),
    shifts,
    receipts:[...base.receipts],
    tripEvents:new Map(base.tripEvents),
    tripReceipts:new Map(base.tripReceipts),
    configuredAssetCount:base.configuredAssetCount,
    disposedAssetCount:base.disposedAssetCount,
    activeJobCount:base.activeJobCount,
    lastSettlement:base.lastSettlement,
  };
}
function materializeOpNode(node:OpNode):OpState{
  if(node.state)return node.state;
  const chain:OpDelta[]=[];
  let cur:OpNode|undefined=node;
  while(cur&&!cur.state){chain.push(cur.delta!);cur=cur.delta!.parent;}
  const next=cloneOpState(cur!.state!);
  for(let i=chain.length-1;i>=0;i--)applyOpDeltaInPlace(next,chain[i]);
  node.state=next;node.delta=undefined;node.depth=0;
  return next;
}
function replay(catalog:RollingStockCatalog,input:unknown):OpNode{
  const finishProfile=beginRailwayProfile('operations.replay');
  try {
  const s=canonical(book(input)),p=s.policy;
  const archivedCount=s.schemaVersion===2?(verifyDomainArchive(s.archive),s.archive!.totalArchivedCount):0;
  if(s.revision!==archivedCount+s.events.length)fail('revision does not match event history');
  const crew=new Map(p.crew.map(x=>[x.employeeId,x.roleId])),rates=new Map(p.crewRates.map(x=>[x.roleId,x.minorPerHour]));
  for(const x of p.crew)if(!rates.has(x.roleId))fail('missing crew role rate');
  for(const x of p.staff)if(crew.has(x.employeeId))fail('crew and overhead roster overlap');
  const wf=p.workforce,roles=new Map(wf?.roles.map(r=>[r.roleId,r])??[]),staffingByModel=new Map(wf?.staffing.map(r=>[r.modelId,r.roles])??[]);
  if(wf){
    if(p.crew.length||p.staff.length)fail('dynamic workforce requires separate empty legacy rosters');
    for(const r of wf.roles){
      if(r.kind==='crew'){if(!rates.has(r.roleId)||r.minorPerPeriod!=='0'||r.regularDutyS<=0||r.maxDutyS<r.regularDutyS)fail('invalid crew employment terms');}
      else if(r.regularDutyS!==0||r.maxDutyS!==0||r.overtimeFactorBps!==10000||rates.has(r.roleId))fail('invalid periodic staff terms');
    }
    for(const x of wf.staffing){catalog.entry(x.modelId);for(const r of x.roles)if(roles.get(r.roleId)?.kind!=='crew')fail('staffing requirement must be crew role');}
    for(const x of p.wearRules)if(!staffingByModel.has(x.modelId))fail('missing model staffing rule');
  }
  const lifecycle=p.lifecycle,depots=new Map(lifecycle?.depots.map(d=>[d.depotId,d])??[]),resaleRules=new Map(lifecycle?.resaleRules.map(r=>[r.modelId,r])??[]);
  if(lifecycle){for(const d of lifecycle.depots)for(const modelId of d.modelIds)catalog.entry(modelId);for(const r of lifecycle.resaleRules)catalog.entry(r.modelId);for(const r of p.wearRules)if(!resaleRules.has(r.modelId)||!lifecycle.depots.some(d=>d.modelIds.includes(r.modelId)))fail('missing model lifecycle rule');}
  const rules=new Map(p.wearRules.map(r=>[r.modelId,r]));
  for(const r of p.wearRules)catalog.entry(r.modelId);
  const trackRates=new Map(p.trackRates.map(r=>[key(r.regionId,r.trackClass),r]));
  const terminalRates=new Map(p.terminalRates.map(r=>[key(r.stationId,r.activity),r]));
  const ctx:StaticPolicyCtx={policy:p,crew,rates,trackRates,terminalRates,wf,roles,staffingByModel,lifecycle,depots,resaleRules,rules};
  const trains=new Map<string,TrainRuntime>(s.opening.map((x):[string,TrainRuntime]=>{
    const m=catalog.resolve(x.catalogReference);
    if(!('energyPerKm' in m)||m.model.id!==x.train.modelId||x.train.companyId!==s.companyId||!rules.has(x.train.modelId))fail('opening train identity or wear rule mismatch');
    return [x.train.id,{opening:x,conditionBps:Number(x.train.conditionBps),odometerM:Number(x.odometerM),lastArrivalSimS:Number(x.acquiredAtSimS),lastActivitySimS:Number(x.acquiredAtSimS),maintenance:null}];
  }));
  const state:OpState={
    ctx,trains,
    employees:new Map(),duties:new Map(),activeDuties:new Map(),
    dutyShiftIds:new Set(),depotJobs:new Map(),evidenceIds:new Set(),saleQuoteIds:new Set(),
    tripIds:new Set(),shiftIds:new Set(),periodIds:new Set(),jobIds:new Set(),shifts:new Map(),
    receipts:[],tripEvents:new Map(),tripReceipts:new Map(),configuredAssetCount:0,disposedAssetCount:0,activeJobCount:0,lastSettlement:-1,
  };
  const frozenBook=freeze(s);
  const node:OpNode={book:frozenBook,state,depth:0};
  const applyInit=(e:Event)=>{
    const d=stepDelta(node,e);
    applyOpDeltaInPlace(state,d);
  };
  if(s.archive)for(const seg of s.archive.segments)for(const e of seg.entries)applyInit(e);
  for(const e of s.events)applyInit(e);
  return node;
  } finally { finishProfile(); }
}
type OperatingReceipt=
  |{type:'overhead';periodIndex:number;startSimS:number;endSimS:number;staff:{employeeId:string;costMinor:string}[];totalCostMinor:string}
  |{type:'service-start';job:Decoded<typeof decodeServiceJob>;scheduled:boolean;repair:boolean;conditionBeforeBps:number;targetConditionBps:number;scheduledCostMinor:string;repairCostMinor:string;depotId?:string;depotFeeMinor?:string;totalCostMinor:string}
  |{type:'service-complete';jobId:string;trainId:string;completedAtSimS:number;conditionBeforeBps:number;conditionAfterBps:number;totalCostMinor:string}
  |{type:'depreciation';trainId:string;throughSimS:number;purchaseMinor:string;residualMinor:string;effectiveResidualMinor:string;accumulatedDepreciationMinor:string;bookValueMinor:string;noncashExpenseMinor:string;cashExpenseMinor:string}
  |{type:'disposal';trainId:string;disposedAtSimS:number;purchaseMinor:string;residualMinor:string;effectiveResidualMinor:string;accumulatedDepreciationMinor:string;bookValueMinor:string;noncashExpenseMinor:string;resaleProceedsMinor:string;disposalGainLossMinor:string}
  |WearLinerReceipt
  |{type:'trip';tripId:string;trainId:string;track:{regionId:string;trackClass:string;distanceM:number;costMinor:string}[];terminals:{stopIndex:number;activity:Decoded<typeof activity>;stationId:string;costMinor:string}[];trackMinor:string;terminalMinor:string;payroll:{employeeId:string;roleId:string;durationS:number;costMinor:string}[];crewMinor:string;wear:{beforeConditionBps:number;ageFactorBps:number;loadFactorBps:number;conditionFactorBps:number;wearBps:number;afterConditionBps:number};odometerM:number;totalCostMinor:string};
interface OperatingView{
  revision:number;
  receipts:OperatingReceipt[];
  trains:{trainId:string;conditionBps:number;odometerM:number;lastArrivalSimS:number}[];
  maintenance:{trainId:string;availability:'UNCONFIGURED'|'DISPOSED'|'SERVICE'|'REPAIR_DUE'|'SERVICE_DUE'|'AVAILABLE';lastServiceSimS:number|null;lastServiceOdometerM:number|null;activeJob:ServiceRecord|null;asset:null|(ReturnType<typeof assetView>&{depreciatedThroughSimS:number;disposedAtSimS:number|null})}[];
  lifecycle:null|{depots:{depotId:string;slots:number;occupied:number;available:number;jobIds:string[]}[]};
  workforce:null|{employees:Employment[];duties:Duty[]};
}
function buildOperatingView(node:OpNode):ReadonlyTree<OperatingView>{
  const st=materializeOpNode(node);
  if(!st.cachedView){
    const lifecycle=st.ctx.lifecycle,wf=st.ctx.wf,rules=st.ctx.rules,lastSettlement=st.lastSettlement;
    const maintenance=[...st.trains].map(([trainId,t])=>{
      const m=t.maintenance,at=Math.max(lastSettlement,t.lastActivitySimS),r=rules.get(t.opening.train.modelId)!;
      return {trainId,availability:availability(t,r,at),lastServiceSimS:m?.lastServiceSimS??null,lastServiceOdometerM:m?.lastServiceOdometerM??null,activeJob:m?.active??null,asset:m?{...assetView(m.asset,BigInt(m.depreciatedThroughSimS)-BigInt(t.opening.acquiredAtSimS)),depreciatedThroughSimS:m.depreciatedThroughSimS,disposedAtSimS:m.disposedAtSimS}:null};
    });
    st.cachedView=freeze({
      revision:node.book.revision,
      receipts:st.receipts as OperatingReceipt[],
      trains:[...st.trains].map(([trainId,t])=>({trainId,conditionBps:t.conditionBps,odometerM:t.odometerM,lastArrivalSimS:t.lastArrivalSimS})),
      maintenance,
      lifecycle:lifecycle?{depots:lifecycle.depots.map(d=>{const jobs=[...(st.depotJobs.get(d.depotId)??[])].sort(order);return {depotId:d.depotId,slots:d.slots,occupied:jobs.length,available:d.slots-jobs.length,jobIds:jobs};})}:null,
      workforce:wf?{employees:[...st.employees.values()].sort((a,b)=>order(a.employeeId,b.employeeId)),duties:[...st.duties.values()].sort((a,b)=>order(a.tripId,b.tripId))}:null,
    });
  }
  return st.cachedView as ReadonlyTree<OperatingView>;
}
/** Pure revisioned candidates, not journal postings. R26 service restoration,
 * R29 journal and R34 actual trip/crew event authority integrate downstream. */
export function createOperatingBook(catalog:RollingStockCatalog,companyId:unknown,policyInput:unknown,openingInput:unknown):OperatingBook{
  return decodeOperatingBook(catalog,{schemaVersion:1,revision:0,companyId,policy:policyInput,opening:openingInput,events:[]});
}
const operatingNodes=new WeakMap<RollingStockCatalog,WeakMap<object,OpNode>>();
function readOperatingNode(catalog:RollingStockCatalog,input:unknown):OpNode{
 let cache=operatingNodes.get(catalog);
 if(!cache){cache=new WeakMap();operatingNodes.set(catalog,cache);}
 if(input!==null&&typeof input==='object'){const hit=cache.get(input);if(hit)return hit;}
 const node=replay(catalog,input);
 cache.set(node.book,node);
 return node;
}
export function allOperatingEvents(input:OperatingBook):OperatingBook['events'][number][]{
  if(!input.archive||input.archive.segments.length===0)return [...input.events];
  const out:OperatingBook['events'][number][]=[];
  for(const seg of input.archive.segments)for(const e of seg.entries)out.push(e);
  for(const e of input.events)out.push(e);
  return out;
}
export function findOperatingOpening(catalog:RollingStockCatalog,input:unknown,trainId:string){
  return lookupOpTrain(readOperatingNode(catalog,input),trainId)?.opening;
}
export function findOperatingConfigEvent(catalog:RollingStockCatalog,input:unknown,trainId:string){
  return lookupOpTrain(readOperatingNode(catalog,input),trainId)?.configEvent;
}
export function findOperatingTripReceipt(catalog:RollingStockCatalog,input:unknown,tripId:string){
  let cur:OpNode|undefined=readOperatingNode(catalog,input);
  while(cur){
    if(cur.state)return cur.state.tripReceipts.get(tripId);
    const r=cur.delta?.receiptAdded as OperatingReceipt|undefined;
    if(r&&r.type==='trip'&&r.tripId===tripId)return r;
    cur=cur.delta?.parent;
  }
  return undefined;
}
function findOperatingReceipt(catalog:RollingStockCatalog,input:unknown,pred:(r:OperatingReceipt)=>boolean):OperatingReceipt|undefined{
  let cur:OpNode|undefined=readOperatingNode(catalog,input);
  while(cur){
    if(cur.delta?.receiptAdded&&pred(cur.delta.receiptAdded as OperatingReceipt))return cur.delta.receiptAdded as OperatingReceipt;
    if(cur.state){
      const arr=cur.state.receipts;
      for(let i=arr.length-1;i>=0;i--)if(pred(arr[i] as OperatingReceipt))return arr[i] as OperatingReceipt;
      return undefined;
    }
    cur=cur.delta?.parent;
  }
  return undefined;
}
export function findOperatingDepreciationReceipt(catalog:RollingStockCatalog,input:unknown,trainId:string,throughSimS:number){
  return findOperatingReceipt(catalog,input,r=>r.type==='depreciation'&&r.trainId===trainId&&r.throughSimS===throughSimS);
}
export function findOperatingDisposalReceipt(catalog:RollingStockCatalog,input:unknown,trainId:string){
  return findOperatingReceipt(catalog,input,r=>r.type==='disposal'&&r.trainId===trainId);
}
export function findOperatingOverheadReceipt(catalog:RollingStockCatalog,input:unknown,periodIndex:number){
  return findOperatingReceipt(catalog,input,r=>r.type==='overhead'&&r.periodIndex===periodIndex);
}
export function findOperatingServiceStartReceipt(catalog:RollingStockCatalog,input:unknown,jobId:string){
  return findOperatingReceipt(catalog,input,r=>r.type==='service-start'&&r.job.id===jobId);
}
export function findOperatingTripEvent(catalog:RollingStockCatalog,input:unknown,tripId:string){
  let cur:OpNode|undefined=readOperatingNode(catalog,input);
  while(cur){
    if(cur.state)return cur.state.tripEvents.get(tripId);
    if(cur.delta?.tripEventAdd&&cur.delta.tripEventAdd[0]===tripId)return cur.delta.tripEventAdd[1];
    cur=cur.delta?.parent;
  }
  return undefined;
}
export function findTrainWearLiner(catalog:RollingStockCatalog,input:unknown,trainId:string){
  return lookupOpTrain(readOperatingNode(catalog,input),trainId)?.wearLiner??null;
}
export function findOperatingTrain(catalog:RollingStockCatalog,input:unknown,trainId:string){
  const t=lookupOpTrain(readOperatingNode(catalog,input),trainId);
  if(!t)return undefined;
  return {trainId,conditionBps:t.conditionBps,odometerM:t.odometerM,lastArrivalSimS:t.lastArrivalSimS,lastActivitySimS:t.lastActivitySimS};
}
/** Use the same cumulative depreciation as a disposal at the given time. */
export function projectOperatingAssetAt(catalog:RollingStockCatalog,input:unknown,trainId:string,atSimS:number){
  const t=lookupOpTrain(readOperatingNode(catalog,input),trainId),m=t?.maintenance;
  if(!t||!m||m.disposedAtSimS!==null||atSimS<m.depreciatedThroughSimS)fail('train asset is not available for valuation');
  return calculateDepreciation({asset:m!.asset,fromElapsedS:m!.depreciatedThroughSimS-t!.opening.acquiredAtSimS,toElapsedS:atSimS-t!.opening.acquiredAtSimS});
}

export function findOperatingMaintenance(catalog:RollingStockCatalog,input:unknown,trainId:string){
  const node=readOperatingNode(catalog,input),t=lookupOpTrain(node,trainId);
  if(!t)return undefined;
  const ctx=getStaticCtx(node),r=ctx.rules.get(t.opening.train.modelId)!,m=t.maintenance,at=Math.max(getLastSettlement(node),t.lastActivitySimS);
  return {trainId,availability:availability(t,r,at),lastServiceSimS:m?.lastServiceSimS??null,lastServiceOdometerM:m?.lastServiceOdometerM??null,activeJob:m?.active??null,asset:m?{...assetView(m.asset,BigInt(m.depreciatedThroughSimS)-BigInt(t.opening.acquiredAtSimS)),depreciatedThroughSimS:m.depreciatedThroughSimS,disposedAtSimS:m.disposedAtSimS}:null};
}
export function findOperatingDuty(catalog:RollingStockCatalog,input:unknown,tripId:string){
  return lookupOpDuty(readOperatingNode(catalog,input),tripId);
}
// Production dispatcher uses the same eligibility rule that the operating
// reducer independently rechecks. Prefer the employee rested longest, then
// stable ID; use recorded worked intervals, not wall-clock timestamps.
export function selectRestedOperatingCrew(catalog:RollingStockCatalog,input:unknown,trainId:string,start:number,end:number){
 const node=readOperatingNode(catalog,input),ctx=getStaticCtx(node),rest=ctx.wf?.crewRestS??0;
 const train=lookupOpTrain(node,trainId)??fail('unknown owned train');
 const requirement=ctx.staffingByModel.get(train.opening.train.modelId)??fail('missing model staffing');
 const duties=collectActiveDuties(node),roster=buildOperatingView(node).workforce?.employees??[];
 const result:string[]=[];
 for(const {roleId,count} of requirement){
  const role=ctx.roles.get(roleId)??fail('unknown crew role');
  if(end<=start||end-start>role.maxDutyS)fail('crew duty duration exceeded');
  const eligible=roster.flatMap(e=>{
   if(e.roleId!==roleId||e.firedAtSimS!==null||e.hiredAtSimS>start||
     duties.some(d=>d.members.some(m=>m.employeeId===e.employeeId)&&conflictsWithRest(start,end,d.startSimS,d.endSimS,rest)))return [];
   const past=collectEmployeeShifts(node,e.employeeId);
   if(past.some(x=>conflictsWithRest(start,end,x.start,x.end,rest)))return [];
   return [{id:e.employeeId,last:past.reduce((latest,x)=>x.end<=start?Math.max(latest,x.end):latest,-1)}];
  }).sort((a,b)=>a.last-b.last||order(a.id,b.id));
  if(eligible.length<count)fail('no rested crew available');
  result.push(...eligible.slice(0,count).map(e=>e.id));
 }
 return result.sort(order);
}
export function hasOperatingShiftOverlap(catalog:RollingStockCatalog,input:unknown,employeeIds:readonly string[],startSimS:number,endSimS:number):boolean{
  const node=readOperatingNode(catalog,input);
  for(const empId of employeeIds){
    for(const x of collectEmployeeShifts(node,empId)){
      if(startSimS<x.end&&x.start<endSimS)return true;
    }
  }
  return false;
}
export function operatingOverheadPeriods(catalog:RollingStockCatalog,input:unknown):number[]{
  let cur:OpNode|undefined=readOperatingNode(catalog,input);
  const added:number[]=[];
  while(cur){
    if(cur.state){
      const out=[...cur.state.periodIds];
      for(const p of added)out.push(p);
      return out.sort((a,b)=>a-b);
    }
    if(cur.delta?.periodIdAdd!==undefined)added.push(cur.delta.periodIdAdd);
    cur=cur.delta?.parent;
  }
  return added.sort((a,b)=>a-b);
}
export function allOperatingReceipts(catalog:RollingStockCatalog,input:unknown):ReadonlyTree<OperatingReceipt[]>{
  return materializeOpNode(readOperatingNode(catalog,input)).receipts as ReadonlyTree<OperatingReceipt[]>;
}
export function operatingConfiguredAssetCount(catalog:RollingStockCatalog,input:unknown):number{
  let cur:OpNode|undefined=readOperatingNode(catalog,input),delta=0;
  while(cur){
    if(cur.state)return cur.state.configuredAssetCount+delta;
    delta+=cur.delta?.configuredIncrement??0;
    cur=cur.delta?.parent;
  }
  return delta;
}
export function inspectOperatingSummary(catalog:RollingStockCatalog,input:unknown){
  let cur:OpNode|undefined=readOperatingNode(catalog,input);
  let cfgInc=0,dispInc=0,jobDelta=0,dutyDelta=0;
  while(cur){
    if(cur.state){
      const cfg=cur.state.configuredAssetCount+cfgInc,disp=cur.state.disposedAssetCount+dispInc;
      return {
        trainCount:cur.state.trains.size,
        configuredAssetCount:cfg,
        activeAssetCount:cfg-disp,
        activeJobCount:cur.state.activeJobCount+jobDelta,
        assignedDutyCount:cur.state.activeDuties.size+dutyDelta,
      };
    }
    const d:OpDelta=cur.delta!;
    if(d.configuredIncrement)cfgInc+=d.configuredIncrement;
    if(d.disposedIncrement)dispInc+=d.disposedIncrement;
    if(d.activeJobDelta)jobDelta+=d.activeJobDelta;
    if(d.activeDutyAdd)dutyDelta++;
    if(d.activeDutyRemove)dutyDelta--;
    cur=d.parent;
  }
  return {trainCount:0,configuredAssetCount:cfgInc,activeAssetCount:cfgInc-dispInc,activeJobCount:jobDelta,assignedDutyCount:dutyDelta};
}
export function sliceOperatingReceipts(catalog:RollingStockCatalog,input:unknown,fromCount:number):{total:number;receipts:readonly OperatingReceipt[]}{
  let cur:OpNode|undefined=readOperatingNode(catalog,input);
  const stack:OperatingReceipt[]=[];
  while(cur){
    if(cur.state){
      const base=cur.state.receipts as OperatingReceipt[];
      const total=base.length+stack.length;
      if(fromCount>=total)return {total,receipts:[]};
      if(fromCount>=base.length){
        const endIdx=stack.length-(fromCount-base.length);
        const out:OperatingReceipt[]=[];
        for(let i=endIdx-1;i>=0;i--)out.push(stack[i]);
        return {total,receipts:out};
      }
      const out=base.slice(fromCount);
      for(let i=stack.length-1;i>=0;i--)out.push(stack[i]);
      return {total,receipts:out};
    }
    if(cur.delta?.receiptAdded!==undefined)stack.push(cur.delta.receiptAdded as OperatingReceipt);
    cur=cur.delta?.parent;
  }
  return {total:0,receipts:[]};
}
export function operatingConfiguredMaintenanceEntries(catalog:RollingStockCatalog,input:unknown){
  const st=materializeOpNode(readOperatingNode(catalog,input));
  const out:{trainId:string;asset:{purchaseMinor:string;residualMinor:string;depreciatedThroughSimS:number;accumulatedDepreciationMinor:string;bookValueMinor:string;effectiveResidualMinor:string;disposedAtSimS:number|null}}[]=[];
  for(const [trainId,t] of st.trains){
    if(!t.maintenance)continue;
    const m=t.maintenance;
    out.push({trainId,asset:{...assetView(m.asset,BigInt(m.depreciatedThroughSimS)-BigInt(t.opening.acquiredAtSimS)),depreciatedThroughSimS:m.depreciatedThroughSimS,disposedAtSimS:m.disposedAtSimS}});
  }
  return out;
}
export function diffOperatingSince(catalog:RollingStockCatalog,older:OperatingBook,newer:OperatingBook):readonly Event[]|null{
  if(older===newer)return [];
  const cache=operatingNodes.get(catalog);
  const node=cache?.get(newer);
  if(!node?.lineageTrail)return null;
  const olderId=opLineageIds.get(older);
  if(olderId===undefined)return null;
  const events:Event[]=[];
  for(const step of node.lineageTrail){
    events.push(step.event);
    if(step.prevId===olderId)return events;
  }
  return null;
}
export function decodeOperatingBook(catalog:RollingStockCatalog,input:unknown):OperatingBook{return readOperatingNode(catalog,input).book;}
export function inspectOperatingBook(catalog:RollingStockCatalog,input:unknown){return buildOperatingView(readOperatingNode(catalog,input));}
/** Explicit simulation-time gate for R34 dispatch. Never unlock on clock alone. */
export function inspectMaintenanceAvailability(catalog:RollingStockCatalog,input:unknown,trainId:unknown,atSimS:unknown){
  const node=readOperatingNode(catalog,input),t=lookupOpTrain(node,id(trainId))??fail('unknown owned train'),at=seconds(atSimS);
  const ctx=getStaticCtx(node),lastSettlement=getLastSettlement(node);
  if(at<Math.max(lastSettlement,t.lastActivitySimS))fail('availability time before current history');
  return availability(t,ctx.rules.get(t.opening.train.modelId)!,at);
}
function appendOperatingEvent(catalog:RollingStockCatalog,input:unknown,q:Decoded<typeof command>):OperatingBook{
  const prevNode=readOperatingNode(catalog,input),prev=prevNode.book;
  if(q.expectedRevision!==prev.revision)fail('STALE_OPERATING_REVISION');
  const cleanEvent=canonicalEvent(q.event);
  const delta=stepDelta(prevNode,cleanEvent);
  const nextEvents=appendTrustedArray(prev.events as Event[],[cleanEvent]) as Event[];
  let archive=prev.archive as DomainArchive<Event>|undefined;
  let finalEvents=nextEvents;
  let compacted=false;
  if(finalEvents.length>=DOMAIN_COMPACT_TRIGGER){
    const res=compactAppendLog(archive,finalEvents);
    if(res.compacted){archive=res.archive;finalEvents=res.tail;compacted=true;}
  }
  const nextObj:Book=archive
    ?{schemaVersion:2,revision:prev.revision+1,companyId:prev.companyId,policy:prev.policy as Policy,opening:[...(prev.opening as Book['opening'])],events:finalEvents,archive}
    :{schemaVersion:1,revision:prev.revision+1,companyId:prev.companyId,policy:prev.policy as Policy,opening:[...(prev.opening as Book['opening'])],events:finalEvents};
  const nextBook=freeze(nextObj);
  opLineageId(nextBook);
  const trail:OpLineageStep[]=[{prevId:opLineageId(prev),event:cleanEvent},...(prevNode.lineageTrail?prevNode.lineageTrail.slice(0,31):[])];
  const nextNode:OpNode={book:nextBook,delta:{parent:prevNode,...delta},depth:prevNode.depth+1,lineageTrail:trail};
  if(compacted||nextNode.depth>=256)materializeOpNode(nextNode);
  let cache=operatingNodes.get(catalog);
  if(!cache){cache=new WeakMap();operatingNodes.set(catalog,cache);}
  cache.set(nextBook,nextNode);
  return nextBook;
}
function guarded(e:Decoded<typeof event>):e is Configure|Start|Finish|Dispose{return e.type==='configure-maintenance'||e.type==='service-start'||e.type==='service-complete'||e.type==='dispose';}
export function applyOperatingEvent(catalog:RollingStockCatalog,input:unknown,cmd:unknown):OperatingBook{
  const q=command(cmd),s=decodeOperatingBook(catalog,input);
  if(guarded(q.event)&&(q.event.evidence||s.policy.lifecycle))fail('lifecycle action requires trusted candidate');
  return appendOperatingEvent(catalog,s,q);
}
/** Atomic configuration of an unconfigured opening roster. No evidence-bound lifecycle
 * action is accepted; each event must match the train's own acquisition time.
 * Canonical order and all R26 validation use the same replay as individual commands. */
export function configureOpeningMaintenance(catalog:RollingStockCatalog,input:unknown,expectedRevision:unknown,events:unknown):OperatingBook{
 const prevNode=readOperatingNode(catalog,input),s=prevNode.book,revision=integer(expectedRevision);
 if(s.revision!==revision||revision!==0||s.events.length!==0||(s.archive?.totalArchivedCount??0)!==0)fail('opening configuration requires empty history');
 if(s.policy.lifecycle)fail('lifecycle action requires trusted candidate');
 const rows=list(configureEvent,1,DOMAIN_MAX_LIST_SIZE)(events);
 for(const e of rows){
   const owned=lookupOpTrain(prevNode,e.trainId)?.opening;
   if(e.evidence||!owned||owned.acquiredAtSimS!==e.atSimS)fail('opening configuration identity or evidence mismatch');
 }
 if(rows.length>=DOMAIN_COMPACT_TRIGGER){
   const res=compactAppendLog(undefined,rows);
   if(res.compacted){
     return decodeOperatingBook(catalog,{schemaVersion:2,revision:rows.length,companyId:s.companyId,policy:s.policy,opening:s.opening,events:res.tail,archive:res.archive});
   }
 }
 return decodeOperatingBook(catalog,{schemaVersion:1,revision:rows.length,companyId:s.companyId,policy:s.policy,opening:s.opening,events:rows});
}
const lifecycleCommand=object({expectedRevision:integer,expectedOperatingSha256:sha256});
const cashContext=object({ledgerRevision:integer,availableCashMinor:minor});
export const operatingSnapshotHash=async(catalog:RollingStockCatalog,input:unknown)=>digest(decodeOperatingBook(catalog,input));
/** Trusted caller supplies actual acquisition, depot/inspection or sale evidence.
 * Candidate only; evidence digests are references, not signatures or authentication.
 * At service start the full immutable cost/slot is reserved and charged through
 * the existing R29 maintenance posting. No refund/cancellation after start until
 * a policy is approved. Caller must atomically commit ledger, fleet and operating
 * revisions; no production cash movement or independent journal. */
export async function prepareLifecycleAction(catalog:RollingStockCatalog,input:unknown,trustedCash:unknown,cmd:unknown,trustedEvent:unknown){
  const s=decodeOperatingBook(catalog,input),q=lifecycleCommand(cmd),cash=cashContext(trustedCash),e=event(trustedEvent);
  if(!s.policy.lifecycle||!guarded(e)||!e.evidence)return fail('explicit lifecycle policy and trusted evidence required');
  if(s.revision!==q.expectedRevision||await digest(s)!==q.expectedOperatingSha256)fail('STALE_LIFECYCLE_BASIS');
  if(e.type==='service-start'&&e.availableCashMinor!==cash.availableCashMinor)fail('service cash basis mismatch');
  const next=appendOperatingEvent(catalog,s,{expectedRevision:s.revision,event:e});
  const view=inspectOperatingBook(catalog,next);
  const receipt=e.type==='service-start'?view.receipts.find(x=>x.type==='service-start'&&x.job.id===e.jobId):e.type==='dispose'?view.receipts.find(x=>x.type==='disposal'&&x.trainId===e.trainId):e.type==='service-complete'?view.receipts.find(x=>x.type==='service-complete'&&x.jobId===e.jobId):undefined;
  const expense=receipt?.type==='service-start'?BigInt(receipt.totalCostMinor):0n,proceeds=receipt?.type==='disposal'?BigInt(receipt.resaleProceedsMinor):0n;
  if(expense>BigInt(cash.availableCashMinor))fail('insufficient lifecycle cash');
  const result={schemaVersion:1 as const,openingSha256:q.expectedOperatingSha256,expectedLedgerRevision:cash.ledgerRevision,expenseMinor:money(expense),proceedsMinor:money(proceeds),cashAfterMinor:money(BigInt(cash.availableCashMinor)-expense+proceeds),receipt:receipt??null,operating:next};
  return freeze({...result,sha256:await digest(result)});
}

/** C16 route-bound actual operating cost candidate. All route/classification,
 * movement/arrival and duty facts are supplied by the authoritative caller.
 * No invented track classification or terminal tariff, no second cost ledger.
 * Partial movement is a contiguous positive prefix; incomplete last edge is
 * allowed. Actual station occurrences are derived from the validated route.
 * Zero-movement cancellation uses cancel-duty before departure; post-start idle
 * and unscheduled relief/replan remain C25 runtime policy gates. */
const trackBinding=object({edgeId:id,regionId:id,trackClass:id});
const actualEdge=object({edgeId:id,distanceM:positiveM});
const actualTrip=object({expectedRevision:integer,tripId:id,trainId:id,departureSimS:seconds,arrivalSimS:seconds,settledAtSimS:seconds,outcome:enumeration(['completed','cancelled']),segments:list(actualEdge,1,100000),loadFactorBps:factor,handlingStopIndices:distinct(list(integer,0,32),x=>x)});
export async function prepareActualOperatingTrip(catalog:RollingStockCatalog,input:unknown,graph:RailGraph,request:unknown,route:unknown,trustedTrackClasses:unknown,cmd:unknown){
 const node=readOperatingNode(catalog,input),s=node.book,q=actualTrip(cmd);
 if(s.revision!==q.expectedRevision)fail('STALE_OPERATING_REVISION');
 const owned=lookupOpTrain(node,q.trainId)?.opening??fail('unknown owned train');
 const requestCanonical=canonicalRequest(request);
 if(await profileHash(catalog.profile(owned.catalogReference))!==requestCanonical.trainProfileSha256)fail('operating route profile mismatch');
 const r=await validateRouteSnapshot(graph,requestCanonical,route);
 const classes=distinct(list(trackBinding,1,100000),x=>x.edgeId)(trustedTrackClasses),byEdge=new Map(classes.map(x=>[x.edgeId,x]));
 if(new Set(r.steps.map(x=>x.edgeId)).size!==classes.length||r.steps.some(x=>!byEdge.has(x.edgeId)))fail('exact route track class coverage required');
 if(q.segments.length>r.steps.length)fail('actual segment count exceeds route');
 let distance=0,minimumTravelS=0,stopIndex=0;
 const reached=[0];
 const segments=q.segments.map((x,i)=>{
   const step=r.steps[i];if(x.edgeId!==step.edgeId||x.distanceM>step.distanceM||(i<q.segments.length-1&&x.distanceM!==step.distanceM))fail('actual operating segments must be contiguous prefix');
   const rate=byEdge.get(x.edgeId)!;
   distance=checkedAdd(distance,x.distanceM);
   minimumTravelS=checkedAdd(minimumTravelS,checkedAdd(step.turnPenaltyS,Number(ceil(BigInt(x.distanceM)*BigInt(step.travelS),BigInt(step.distanceM)))));
   if(x.distanceM===step.distanceM&&stopIndex+1<r.stopAnchors.length&&step.to===r.stopAnchors[stopIndex+1]){stopIndex++;reached.push(stopIndex);}
   return {...x,regionId:rate.regionId,trackClass:rate.trackClass};
 });
 const complete=q.segments.length===r.steps.length&&q.segments.every((x,i)=>x.distanceM===r.steps[i].distanceM);
 if((q.outcome==='completed')!==complete)fail('actual completion mismatch');
 if(q.arrivalSimS-q.departureSimS<minimumTravelS)fail('actual duration below route bound');
 const reachedTerminal=complete||(q.segments[q.segments.length-1].distanceM===r.steps[q.segments.length-1].distanceM&&stopIndex>0&&r.steps[q.segments.length-1].to===r.stopAnchors[stopIndex]);
 // Keep original stops for a mid-edge closure, without an invented arrival charge.
 const stops=reachedTerminal?r.route.stopIds.slice(0,stopIndex+1):r.route.stopIds;
 const terminals:{stopIndex:number;activity:Decoded<typeof activity>}[]=[{stopIndex:0,activity:'departure'}];
 for(const i of reached.slice(1))terminals.push({stopIndex:i,activity:reachedTerminal&&i===stopIndex?'arrival':'transit'});
 for(const i of q.handlingStopIndices){if(!reached.includes(i))fail('handling at unreached stop');terminals.push({stopIndex:i,activity:'handling'});}
 const duty=lookupOpDuty(node,q.tripId)??fail('actual operating trip requires assigned workforce duty');
 const shifts=duty.members.map(x=>({...x,startSimS:q.departureSimS,endSimS:q.arrivalSimS}));
 const next=applyOperatingEvent(catalog,s,{expectedRevision:s.revision,event:{type:'trip',trip:{tripId:q.tripId,trainId:q.trainId,departureSimS:q.departureSimS,arrivalSimS:q.arrivalSimS,settledAtSimS:q.settledAtSimS,stopIds:stops,distanceM:distance,segments,terminals,shifts,loadFactorBps:q.loadFactorBps}}});
 const result={schemaVersion:1 as const,openingRevision:s.revision,openingSha256:await digest(s),routeSha256:await digest(r),requestSha256:await digest(requestCanonical),trackClassSha256:await digest([...classes].sort((a,b)=>order(a.edgeId,b.edgeId))),actual:q,operating:next};
 return freeze({...result,sha256:await digest(result)});
}

/** C26: extend the owned roster and configure actual acquisition basis in
 * one R25/R26 revision. The trusted fleet/finance bridge validates the price
 * lock, delivery location and cash; this primitive never posts or grants cash.
 * The opening row carries its actual acquisition time, not scenario start.
 * The C17 evidence ID is single-use across all historical acquisitions. */
const acquiredTrainCommand=object({expectedRevision:integer,expectedOperatingSha256:sha256});
export async function appendAcquiredTrain(catalog:RollingStockCatalog,input:unknown,cmd:unknown,trustedOpening:unknown,trustedConfiguration:unknown){
 const prevNode=readOperatingNode(catalog,input),s=prevNode.book,q=acquiredTrainCommand(cmd),o=opening(trustedOpening),e=configureEvent(trustedConfiguration);
 if(s.revision!==q.expectedRevision||await digest(s)!==q.expectedOperatingSha256)fail('STALE_ACQUISITION_BASIS');
 if(!s.policy.lifecycle||!e.evidence||e.trainId!==o.train.id||e.atSimS!==o.acquiredAtSimS||e.evidence.acquiredAtSimS!==o.acquiredAtSimS||e.asset.purchaseMinor!==e.evidence.paidMinor)fail('bound acquisition evidence required');
 if(lookupOpTrain(prevNode,o.train.id)||o.train.companyId!==s.companyId||o.train.state!=='PARKED'||o.train.baseId===null||o.train.routeId!==null||o.odometerM!==0||o.ageAtAcquisitionS!==0)fail('invalid or duplicate acquisition opening');
 if(hasInOpSet(prevNode,st=>st.evidenceIds,x=>x.evidenceIdAdd,e.evidence!.evidenceId))fail('acquisition evidence already consumed');
 if(s.opening.length>=DOMAIN_MAX_LIST_SIZE)fail('operating history limit');
 const nextOpening=[...(s.opening as Book['opening']),o].sort((a,b)=>order(a.train.id,b.train.id));
 const nextEvents=appendTrustedArray(s.events as Event[],[e]) as Event[];
 let archive=s.archive as DomainArchive<Event>|undefined;
 let finalEvents=nextEvents;
 if(finalEvents.length>=DOMAIN_COMPACT_TRIGGER){
   const res=compactAppendLog(archive,finalEvents);
   if(res.compacted){archive=res.archive;finalEvents=res.tail;}
 }
 return decodeOperatingBook(catalog,archive
   ?{schemaVersion:2,revision:s.revision+1,companyId:s.companyId,policy:s.policy,opening:nextOpening,events:finalEvents,archive}
   :{schemaVersion:1,revision:s.revision+1,companyId:s.companyId,policy:s.policy,opening:nextOpening,events:finalEvents});
}

export async function appendDynamicTrain(catalog:RollingStockCatalog,input:unknown,trustedOpening:unknown,trustedConfiguration:unknown){
 const prevNode=readOperatingNode(catalog,input),s=prevNode.book,o=opening(trustedOpening),e=configureEvent(trustedConfiguration);
 if(e.trainId!==o.train.id||e.atSimS!==o.acquiredAtSimS)fail('dynamic train acquisition identity mismatch');
 if(lookupOpTrain(prevNode,o.train.id)||o.train.companyId!==s.companyId||o.train.state!=='PARKED'||o.train.baseId===null||o.train.routeId!==null||o.odometerM!==0||o.ageAtAcquisitionS!==0)fail('invalid or duplicate dynamic train');
 if(s.opening.length>=DOMAIN_MAX_LIST_SIZE)fail('operating history limit');
 const nextOpening=[...(s.opening as Book['opening']),o].sort((a,b)=>order(a.train.id,b.train.id));
 const nextEvents=appendTrustedArray(s.events as Event[],[e]) as Event[];
 let archive=s.archive as DomainArchive<Event>|undefined;
 let finalEvents=nextEvents;
 if(finalEvents.length>=DOMAIN_COMPACT_TRIGGER){
  const res=compactAppendLog(archive,finalEvents);
  if(res.compacted){archive=res.archive;finalEvents=res.tail;}
 }
 return decodeOperatingBook(catalog,archive
  ?{schemaVersion:2,revision:s.revision+1,companyId:s.companyId,policy:s.policy,opening:nextOpening,events:finalEvents,archive}
  :{schemaVersion:1,revision:s.revision+1,companyId:s.companyId,policy:s.policy,opening:nextOpening,events:finalEvents});
}
