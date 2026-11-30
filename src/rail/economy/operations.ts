import {beginRailwayProfile} from '../profiling';
import {deeplyImmutable} from '../immutable-replay';
// R25 E12–E14: original, scenario-configured operating cost and wear contracts.
// No actual railway tariffs, employee wages or calibrated wear constants.
import { decodeOwnedTrain, decodeServiceJob } from '../../domain/models';
import { integer, metres, seconds, basisPoints, minor, signedMinor, checkedAdd, MAX_INTEGER } from '../../domain/units';
import { object, list, distinct, id, sha256, enumeration, refine, version1, record, type Decoded } from '../../domain/validation';
import type { RollingStockCatalog } from '../catalog';
import { RailGraph, type ReadonlyTree } from '../graph';
import { canonicalRequest, profileHash, digest } from '../routing';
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
function freeze<T>(v:T):ReadonlyTree<T>{
  if(v!==null&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}
  return v as ReadonlyTree<T>;
}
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
const workforcePolicy=object({roles:distinct(list(roleTerms,1,1000),r=>r.roleId),staffing:distinct(list(staffing,1,10000),r=>r.modelId)});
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
const hireEvent=object({type:enumeration(['hire-staff']),employeeId:id,roleId:id,atSimS:seconds});
const fireEvent=object({type:enumeration(['fire-staff']),employeeId:id,atSimS:seconds});
const dutyMember=object({employeeId:id,shiftId:id});
const dutyEvent=refine(object({type:enumeration(['assign-duty']),tripId:id,trainId:id,atSimS:seconds,startSimS:seconds,endSimS:seconds,members:distinct(distinct(list(dutyMember,1,1000),x=>x.employeeId),x=>x.shiftId)}),x=>x.atSimS<=x.startSimS&&x.startSimS<x.endSimS,'invalid prospective duty window');
const cancelDutyEvent=object({type:enumeration(['cancel-duty']),tripId:id,atSimS:seconds});
function event(input:unknown,path='event'){
  const r=record(input,path);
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
const book=object({schemaVersion:version1,revision:integer,companyId:id,policy,opening:distinct(list(opening,1,10000),x=>x.train.id),events:list(event,0,10000)});
type Book=Decoded<typeof book>;
type Policy=Decoded<typeof policy>;
type Trip=Decoded<typeof trip>;
type Rule=Decoded<typeof wearRule>;
export type OperatingBook=ReadonlyTree<Book>;
const command=object({expectedRevision:integer,event});
function canonical(s:Book){
  const p=s.policy;
  p.trackRates.sort((a,b)=>order(key(a.regionId,a.trackClass),key(b.regionId,b.trackClass)));
  p.terminalRates.sort((a,b)=>order(key(a.stationId,a.activity),key(b.stationId,b.activity)));
  p.crewRates.sort((a,b)=>order(a.roleId,b.roleId));p.crew.sort((a,b)=>order(a.employeeId,b.employeeId));
  p.staff.sort((a,b)=>order(a.employeeId,b.employeeId));p.wearRules.sort((a,b)=>order(a.modelId,b.modelId));
  if(p.workforce){p.workforce.roles.sort((a,b)=>order(a.roleId,b.roleId));p.workforce.staffing.sort((a,b)=>order(a.modelId,b.modelId));for(const x of p.workforce.staffing)x.roles.sort((a,b)=>order(a.roleId,b.roleId));}
  for(const e of s.events)if(e.type==='assign-duty')e.members.sort((a,b)=>order(a.employeeId,b.employeeId));
  if(p.lifecycle){p.lifecycle.depots.sort((a,b)=>order(a.depotId,b.depotId));for(const d of p.lifecycle.depots)d.modelIds.sort(order);p.lifecycle.resaleRules.sort((a,b)=>order(a.modelId,b.modelId));}
  s.opening.sort((a,b)=>order(a.train.id,b.train.id));
  for(const e of s.events)if(e.type==='trip'){
    e.trip.terminals.sort((a,b)=>a.stopIndex-b.stopIndex||order(a.activity,b.activity));
    e.trip.shifts.sort((a,b)=>order(a.employeeId,b.employeeId)||a.startSimS-b.startSimS||order(a.shiftId,b.shiftId));
  }
  return s;
}
/** E12: aggregate exact distance by region/class; ceil each rate group once.
 * Terminal occurrences are separate fixed costs; repeated edge traversal is
 * legitimate and charged each time. Caller supplies authoritative route facts. */
function access(p:Policy,t:Trip){
  const rates=new Map(p.trackRates.map(r=>[key(r.regionId,r.trackClass),r]));
  const groups=new Map<string,bigint>();let sum=0n;
  for(const s of t.segments){const k=key(s.regionId,s.trackClass);if(!rates.has(k))fail('missing regional track rate');groups.set(k,(groups.get(k)??0n)+BigInt(s.distanceM));sum+=BigInt(s.distanceM);}
  if(sum!==BigInt(t.distanceM))fail('track distance mismatch');
  const track=[...groups].sort((a,b)=>order(a[0],b[0])).map(([k,n])=>{const r=rates.get(k)!;return {regionId:r.regionId,trackClass:r.trackClass,distanceM:Number(n),costMinor:money(ceil(n*BigInt(r.minorPerKm),1000n))};});
  const terminalRates=new Map(p.terminalRates.map(r=>[key(r.stationId,r.activity),r]));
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
type TrainRuntime={opening:Decoded<typeof opening>;conditionBps:number;odometerM:number;lastArrivalSimS:number;lastActivitySimS:number;maintenance:MaintenanceRuntime|null};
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
function replay(catalog:RollingStockCatalog,input:unknown){
  const finishProfile=beginRailwayProfile('operations.replay');
  try {
  const s=canonical(book(input)),p=s.policy;
  if(s.revision!==s.events.length)fail('revision does not match event history');
  const crew=new Map(p.crew.map(x=>[x.employeeId,x.roleId])),rates=new Map(p.crewRates.map(x=>[x.roleId,x.minorPerHour]));
  for(const x of p.crew)if(!rates.has(x.roleId))fail('missing crew role rate');
  for(const x of p.staff)if(crew.has(x.employeeId))fail('crew and overhead roster overlap');
  const wf=p.workforce,roles=new Map(wf?.roles.map(r=>[r.roleId,r])??[]),staffingByModel=new Map(wf?.staffing.map(r=>[r.modelId,r.roles])??[]);
  type Employment={employeeId:string;roleId:string;hiredAtSimS:number;firedAtSimS:number|null};
  type Duty=Decoded<typeof dutyEvent>&{status:'assigned'|'settled'|'cancelled';closedAtSimS:number|null};
  const employees=new Map<string,Employment>(),duties=new Map<string,Duty>(),dutyShiftIds=new Set<string>();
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
  const evidenceIds=new Set<string>(),saleQuoteIds=new Set<string>();
  if(lifecycle){for(const d of lifecycle.depots)for(const modelId of d.modelIds)catalog.entry(modelId);for(const r of lifecycle.resaleRules)catalog.entry(r.modelId);for(const r of p.wearRules)if(!resaleRules.has(r.modelId)||!lifecycle.depots.some(d=>d.modelIds.includes(r.modelId)))fail('missing model lifecycle rule');}
  const rules=new Map(p.wearRules.map(r=>[r.modelId,r]));
  for(const r of p.wearRules)catalog.entry(r.modelId);
  const trains=new Map<string,TrainRuntime>(s.opening.map((x):[string,TrainRuntime]=>{
    const m=catalog.resolve(x.catalogReference);
    if(!('energyPerKm' in m)||m.model.id!==x.train.modelId||x.train.companyId!==s.companyId||!rules.has(x.train.modelId))fail('opening train identity or wear rule mismatch');
    return [x.train.id,{opening:x,conditionBps:Number(x.train.conditionBps),odometerM:Number(x.odometerM),lastArrivalSimS:Number(x.acquiredAtSimS),lastActivitySimS:Number(x.acquiredAtSimS),maintenance:null}];
  }));
  const tripIds=new Set<string>(),shiftIds=new Set<string>(),periodIds=new Set<number>(),jobIds=new Set<string>();
  const shifts=new Map<string,{start:number;end:number}[]>();
  const receipts=[];
  let lastSettlement=-1;
  for(const e of s.events){
    const at=e.type==='trip'?e.trip.settledAtSimS:e.type==='overhead'?e.period.settledAtSimS:e.atSimS;
    if(at<lastSettlement)fail('settlement time moved backward');lastSettlement=at;
    if(e.type==='hire-staff'||e.type==='fire-staff'||e.type==='assign-duty'||e.type==='cancel-duty'){
      if(!wf)fail('dynamic workforce policy unavailable');
      if(e.type==='hire-staff'){
        if(employees.has(e.employeeId))fail('duplicate employee ID');
        if(!roles.has(e.roleId))fail('unknown employment role');
        employees.set(e.employeeId,{employeeId:e.employeeId,roleId:e.roleId,hiredAtSimS:e.atSimS,firedAtSimS:null});
      }else if(e.type==='fire-staff'){
        const x=employees.get(e.employeeId)??fail('unknown employee');
        if(x.firedAtSimS!==null)fail('employee already fired');
        if([...duties.values()].some(d=>d.status==='assigned'&&d.members.some(m=>m.employeeId===x.employeeId)))fail('employee has outstanding assigned duty');
        x.firedAtSimS=e.atSimS;
      }else if(e.type==='cancel-duty'){
        const d=duties.get(e.tripId)??fail('unknown duty');
        if(d.status!=='assigned'||e.atSimS>d.startSimS)fail('only predeparture duty cancellation allowed');
        d.status='cancelled';d.closedAtSimS=e.atSimS;
      }else{
        if(duties.has(e.tripId)||tripIds.has(e.tripId))fail('duplicate duty trip ID');
        const t=trains.get(e.trainId)??fail('unknown owned train');
        if(e.startSimS<t.lastArrivalSimS||e.startSimS<t.lastActivitySimS||t.conditionBps===0||t.maintenance?.disposedAtSimS!=null||t.maintenance?.active)fail('train unavailable for duty');
        const counts=new Map<string,number>(),members=new Set(e.members.map(m=>m.employeeId));
        for(const d of duties.values())if(d.status==='assigned'&&e.startSimS<d.endSimS&&d.startSimS<e.endSimS&&(d.trainId===e.trainId||d.members.some(m=>members.has(m.employeeId))))fail('overlapping assigned duty');
        for(const m of e.members){
          const x=employees.get(m.employeeId)??fail('unknown duty employee'),r=roles.get(x.roleId)!;
          if(x.firedAtSimS!==null||r.kind!=='crew'||x.hiredAtSimS>e.startSimS||e.endSimS-e.startSimS>r.maxDutyS)fail('invalid crew duty employment or duration');
          if(dutyShiftIds.has(m.shiftId)||shiftIds.has(m.shiftId))fail('duplicate duty shift ID');
          dutyShiftIds.add(m.shiftId);counts.set(x.roleId,(counts.get(x.roleId)??0)+1);
        }
        const required=staffingByModel.get(t.opening.train.modelId)??fail('missing model staffing');
        if(required.length!==counts.size||required.some(r=>counts.get(r.roleId)!==r.count))fail('crew role requirements mismatch');
        duties.set(e.tripId,{...e,status:'assigned',closedAtSimS:null});
      }
      continue;
    }
    if(e.type==='overhead'){
      const q=e.period;
      if(periodIds.has(q.periodIndex))fail('duplicate payroll period');
      const start=BigInt(p.payrollOriginSimS)+BigInt(q.periodIndex)*BigInt(p.payrollPeriodS),end=start+BigInt(p.payrollPeriodS);
      if(end>BigInt(q.settledAtSimS))fail('payroll period not complete');
      periodIds.add(q.periodIndex);
      // Staff-only recurring overhead; crew receives trip duty pay only.
      // Cumulative floors across employment/period overlap; no retroactive hire
      // or wage changes, one period receipt. Legacy fixed overhead preserved.
      const staff=wf?[...employees.values()].filter(x=>roles.get(x.roleId)?.kind==='staff').sort((a,b)=>order(a.employeeId,b.employeeId)).flatMap(x=>{
        const from=BigInt(x.hiredAtSimS)>start?BigInt(x.hiredAtSimS):start;
        const to=x.firedAtSimS===null?end:min(end,BigInt(x.firedAtSimS));
        if(to<=from)return [];
        const rate=BigInt(roles.get(x.roleId)!.minorPerPeriod),den=BigInt(p.payrollPeriodS);
        return [{employeeId:x.employeeId,costMinor:money((to-start)*rate/den-(from-start)*rate/den)}];
      }):p.staff.map(x=>({employeeId:x.employeeId,costMinor:x.minorPerPeriod}));
      receipts.push({type:'overhead' as const,periodIndex:q.periodIndex,startSimS:Number(start),endSimS:Number(end),staff,totalCostMinor:money(staff.reduce((n,x)=>n+BigInt(x.costMinor),0n))});
      continue;
    }
    if(e.type!=='trip'){
      const tr=trains.get(e.trainId)??fail('unknown owned train');
      const r=rules.get(tr.opening.train.modelId)!;
      if(e.atSimS<tr.lastActivitySimS)fail('maintenance event before train activity');
      if(e.type!=='depreciate'){
        if(Boolean(e.evidence)!==Boolean(lifecycle))fail('lifecycle evidence policy mismatch');
        if(e.evidence){if(evidenceIds.has(e.evidence.evidenceId))fail('duplicate lifecycle evidence');evidenceIds.add(e.evidence.evidenceId);}
      }
      if(e.type==='configure-maintenance'){
        if(e.evidence&&(e.evidence.paidMinor!==e.asset.purchaseMinor||e.evidence.acquiredAtSimS!==tr.opening.acquiredAtSimS||BigInt(e.asset.residualMinor)>BigInt(e.asset.purchaseMinor)))fail('acquisition basis mismatch');
        if(tr.maintenance)fail('maintenance already configured');
        // Opening baseline is acquisition, not an invented prior maintenance.
        // Existing R25 history is retained; depreciation begins at acquisition.
        tr.maintenance={service:e.service,asset:e.asset,lastServiceSimS:Number(tr.opening.acquiredAtSimS),lastServiceOdometerM:Number(tr.opening.odometerM),active:null,depreciatedThroughSimS:Number(tr.opening.acquiredAtSimS),disposedAtSimS:null};
        tr.lastActivitySimS=e.atSimS;
        continue;
      }
      const m=tr.maintenance??fail('maintenance not configured');
      if(m.disposedAtSimS!==null)fail('train already disposed');
      if(e.type==='service-start'){
        if(m.active)fail('train already in service');
        if(jobIds.has(e.jobId))fail('duplicate service job');
        const d=due(tr,r,e.atSimS);
        if(!d.scheduled&&!d.repair)fail('service or repair not due');
        const target=Math.max(tr.conditionBps,m.service.restoreToBps),deficit=target-tr.conditionBps;
        const scheduledCost=d.scheduled?BigInt(m.service.scheduledCostMinor):0n;
        const repairCost=d.repair?BigInt(deficit)*BigInt(m.service.repairMinorPerBps):0n;
        const duration=(d.scheduled?BigInt(m.service.scheduledDurationS):0n)+(d.repair?BigInt(m.service.repairBaseDurationS)+BigInt(deficit)*BigInt(m.service.repairSecondsPerBps):0n);
        const depot=e.evidence?(depots.get(e.evidence.depotId)??fail('unknown service depot')):undefined;
        if(depot){
          if(!depot.modelIds.includes(tr.opening.train.modelId))fail('depot incompatible with model');
          if([...trains.values()].filter(t=>t.maintenance?.active?.depotId===depot.depotId).length>=depot.slots)fail('depot capacity exhausted');
        }
        // Even a delayed job holds its slot until explicit completion.
        // Conservative: outstanding assigned duties must be cancelled first.
        if([...duties.values()].some(d=>d.trainId===e.trainId&&d.status==='assigned'))fail('outstanding assigned duty blocks maintenance');
        const end=BigInt(e.atSimS)+duration,cost=money(scheduledCost+repairCost+BigInt(depot?.feeMinor??'0'));
        if(end>BigInt(MAX_INTEGER))fail('service time overflow');
        if(BigInt(cost)>BigInt(e.availableCashMinor))fail('insufficient maintenance cash');
        const job=decodeServiceJob({id:e.jobId,trainId:e.trainId,startS:e.atSimS,endS:Number(end),costMinor:cost});
        const locked={job,scheduled:d.scheduled,repair:d.repair,conditionBeforeBps:tr.conditionBps,targetConditionBps:target,scheduledCostMinor:money(scheduledCost),repairCostMinor:money(repairCost),...(depot?{depotId:depot.depotId,depotFeeMinor:depot.feeMinor}:{})};
        m.active=locked;jobIds.add(e.jobId);tr.lastActivitySimS=e.atSimS;
        receipts.push({type:'service-start' as const,...locked,totalCostMinor:cost});
      }else if(e.type==='service-complete'){
        const a=m.active??fail('no active service job');
        if(a.job.id!==e.jobId)fail('service job identity mismatch');
        if(e.atSimS<a.job.endS)fail('service not complete');
        if(e.evidence&&(e.evidence.depotId!==a.depotId||e.evidence.inspectedConditionBps!==a.targetConditionBps))fail('service inspection mismatch');
        tr.conditionBps=a.targetConditionBps;tr.lastActivitySimS=e.atSimS;
        if(a.scheduled){m.lastServiceSimS=e.atSimS;m.lastServiceOdometerM=tr.odometerM;}
        m.active=null;
        receipts.push({type:'service-complete' as const,jobId:e.jobId,trainId:e.trainId,completedAtSimS:e.atSimS,conditionBeforeBps:a.conditionBeforeBps,conditionAfterBps:tr.conditionBps,totalCostMinor:money(0n)});
      }else{
        if(e.type==='dispose'){
          if(m.active)fail('cannot dispose train in service');
          if([...duties.values()].some(d=>d.trainId===e.trainId&&d.status==='assigned'))fail('outstanding assigned duty blocks disposal');
          if(e.evidence){const x=e.evidence,rule=resaleRules.get(tr.opening.train.modelId)??fail('missing resale rule');
            if(x.issuedAtSimS>e.atSimS||x.expiresAtSimS<=e.atSimS||x.quotedProceedsMinor!==e.proceedsMinor||BigInt(e.proceedsMinor)<BigInt(rule.minProceedsMinor)||BigInt(e.proceedsMinor)>BigInt(rule.maxProceedsMinor))fail('invalid or expired resale quote');
            if(saleQuoteIds.has(x.quoteId))fail('duplicate resale quote');saleQuoteIds.add(x.quoteId);
          }
        }
        if(e.type==='depreciate'&&e.atSimS<=m.depreciatedThroughSimS)fail('depreciation interval already recognized');
        const from=BigInt(m.depreciatedThroughSimS)-BigInt(tr.opening.acquiredAtSimS),to=BigInt(e.atSimS)-BigInt(tr.opening.acquiredAtSimS);
        const expense=money(cumulative(m.asset,to)-cumulative(m.asset,from)),value=assetView(m.asset,to);
        m.depreciatedThroughSimS=e.atSimS;
        if(e.type==='dispose')tr.lastActivitySimS=e.atSimS;
        if(e.type==='depreciate')receipts.push({type:'depreciation' as const,trainId:e.trainId,throughSimS:e.atSimS,...value,noncashExpenseMinor:expense,cashExpenseMinor:money(0n)});
        else{
          m.disposedAtSimS=e.atSimS;
          receipts.push({type:'disposal' as const,trainId:e.trainId,disposedAtSimS:e.atSimS,...value,noncashExpenseMinor:expense,resaleProceedsMinor:e.proceedsMinor,disposalGainLossMinor:signedMinor(String(BigInt(e.proceedsMinor)-BigInt(value.bookValueMinor)))});
        }
      }
      continue;
    }
    const t=e.trip,tr=trains.get(t.trainId)??fail('unknown owned train');
    if(tripIds.has(t.tripId))fail('duplicate trip cost');
    if(t.departureSimS<tr.lastArrivalSimS)fail('overlapping or backward train trip');
    if(tr.maintenance){
      // Financial recognition during a trip need not block that trip: only
      // service/config/disposal chronology and service eligibility matter.
      const m=tr.maintenance;
      if(m.disposedAtSimS!==null)fail('train disposed');
      if(m.active)fail('train locked in service');
      if(t.departureSimS<tr.lastActivitySimS)fail('trip before maintenance activity');
      if(availability(tr,rules.get(tr.opening.train.modelId)!,t.departureSimS)!=='AVAILABLE')fail('train requires maintenance');
    }
    if(tr.conditionBps===0)fail('zero condition train cannot operate');
    const a=access(p,t),durations=new Map<string,bigint>();
    const duty=wf?(duties.get(t.tripId)??fail('missing assigned duty')):undefined;
    if(duty){if(duty.status!=='assigned'||duty.trainId!==t.trainId||t.departureSimS!==duty.startSimS||t.arrivalSimS>duty.endSimS||t.shifts.length!==duty.members.length||duty.members.some(m=>!t.shifts.some(s=>s.shiftId===m.shiftId&&s.employeeId===m.employeeId&&s.startSimS===t.departureSimS&&s.endSimS===t.arrivalSimS)))fail('actual duty does not match assigned crew/window');}
    for(const x of t.shifts){
      if(shiftIds.has(x.shiftId))fail('duplicate shift ID');
      const role=(wf?employees.get(x.employeeId)?.roleId:crew.get(x.employeeId))??fail('worker not on crew roster');
      if(x.startSimS<t.departureSimS||x.endSimS>t.arrivalSimS)fail('shift outside trip');
      const prior=shifts.get(x.employeeId)??[];
      if(prior.some(v=>x.startSimS<v.end&&v.start<x.endSimS))fail('overlapping crew shift');
      prior.push({start:x.startSimS,end:x.endSimS});shifts.set(x.employeeId,prior);shiftIds.add(x.shiftId);
      durations.set(x.employeeId,(durations.get(x.employeeId)??0n)+BigInt(x.endSimS-x.startSimS));
      if(!rates.has(role))fail('missing crew rate');
    }
    // E13: group each employee's disjoint shifts and round once per trip.
    const payroll=[...durations].sort((a,b)=>order(a[0],b[0])).map(([employeeId,n])=>{
      const roleId=(wf?employees.get(employeeId)?.roleId:crew.get(employeeId))!,r=roles.get(roleId),rate=BigInt(rates.get(roleId)!);
      const regular=r?min(n,BigInt(r.regularDutyS)):n,extra=n-regular;
      return {employeeId,roleId,durationS:Number(n),costMinor:money(ceil(rate*(regular*10000n+extra*BigInt(r?.overtimeFactorBps??10000)),36000000n))};
    });
    if(duty){duty.status='settled';duty.closedAtSimS=t.arrivalSimS;}
    const crewMinor=money(payroll.reduce((n,x)=>n+BigInt(x.costMinor),0n));
    const age=BigInt(tr.opening.ageAtAcquisitionS)+BigInt(t.departureSimS-tr.opening.acquiredAtSimS);
    const w=wear(rules.get(tr.opening.train.modelId)!,t.distanceM,age,t.loadFactorBps,tr.conditionBps);
    tr.conditionBps=w.afterConditionBps;tr.odometerM=checkedAdd(tr.odometerM,t.distanceM);tr.lastArrivalSimS=t.arrivalSimS;tr.lastActivitySimS=t.arrivalSimS;
    tripIds.add(t.tripId);
    receipts.push({type:'trip' as const,tripId:t.tripId,trainId:t.trainId,...a,payroll,crewMinor,wear:w,odometerM:tr.odometerM,totalCostMinor:money(BigInt(a.trackMinor)+BigInt(a.terminalMinor)+BigInt(crewMinor))});
  }
  const maintenance=[...trains].map(([trainId,t])=>{
    const m=t.maintenance,at=Math.max(lastSettlement,t.lastActivitySimS),r=rules.get(t.opening.train.modelId)!;
    return {trainId,availability:availability(t,r,at),lastServiceSimS:m?.lastServiceSimS??null,lastServiceOdometerM:m?.lastServiceOdometerM??null,activeJob:m?.active??null,asset:m?{...assetView(m.asset,BigInt(m.depreciatedThroughSimS)-BigInt(t.opening.acquiredAtSimS)),depreciatedThroughSimS:m.depreciatedThroughSimS,disposedAtSimS:m.disposedAtSimS}:null};
  });
  return {book:s,trains,rules,lastSettlement,view:{revision:s.revision,receipts,trains:[...trains].map(([trainId,t])=>({trainId,conditionBps:t.conditionBps,odometerM:t.odometerM,lastArrivalSimS:t.lastArrivalSimS})),maintenance,lifecycle:lifecycle?{depots:lifecycle.depots.map(d=>{const jobs=[...trains.values()].flatMap(t=>t.maintenance?.active?.depotId===d.depotId?[t.maintenance.active.job.id]:[]).sort(order);return {depotId:d.depotId,slots:d.slots,occupied:jobs.length,available:d.slots-jobs.length,jobIds:jobs};})}:null,workforce:wf?{employees:[...employees.values()].sort((a,b)=>order(a.employeeId,b.employeeId)),duties:[...duties.values()].sort((a,b)=>order(a.tripId,b.tripId))}:null}};
  } finally { finishProfile(); }
}
/** Pure revisioned candidates, not journal postings. R26 service restoration,
 * R29 journal and R34 actual trip/crew event authority integrate downstream. */
export function createOperatingBook(catalog:RollingStockCatalog,companyId:unknown,policyInput:unknown,openingInput:unknown):OperatingBook{
  return decodeOperatingBook(catalog,{schemaVersion:1,revision:0,companyId,policy:policyInput,opening:openingInput,events:[]});
}
// Only read projections are memoized. Append paths retain their fresh mutable
// replay workspace and never mutate a shared projection or accept a checkpoint.
const operatingProjections=new WeakMap<RollingStockCatalog,WeakMap<object,ReturnType<typeof replay>>>();
function readOperating(catalog:RollingStockCatalog,input:unknown){
 let cache=operatingProjections.get(catalog);
 if(!cache){cache=new WeakMap();operatingProjections.set(catalog,cache);}
 const key=input!==null&&typeof input==='object'&&deeplyImmutable(input)?input:null;
 const prior=key?cache.get(key):undefined;if(prior)return prior;
 const result=replay(catalog,input);freeze(result.book);freeze(result.view);
 cache.set(result.book,result);if(key)cache.set(key,result);
 return result;
}
export function decodeOperatingBook(catalog:RollingStockCatalog,input:unknown):OperatingBook{return readOperating(catalog,input).book;}
export function inspectOperatingBook(catalog:RollingStockCatalog,input:unknown){return readOperating(catalog,input).view;}
/** Explicit simulation-time gate for R34 dispatch. Never unlock on clock alone. */
export function inspectMaintenanceAvailability(catalog:RollingStockCatalog,input:unknown,trainId:unknown,atSimS:unknown){
  const q=readOperating(catalog,input),t=q.trains.get(id(trainId))??fail('unknown owned train'),at=seconds(atSimS);
  if(at<Math.max(q.lastSettlement,t.lastActivitySimS))fail('availability time before current history');
  return availability(t,q.rules.get(t.opening.train.modelId)!,at);
}
function appendOperatingEvent(catalog:RollingStockCatalog,input:unknown,q:Decoded<typeof command>):OperatingBook{
  const s=replay(catalog,input).book;
  if(q.expectedRevision!==s.revision)fail('STALE_OPERATING_REVISION');
  s.events.push(q.event);s.revision++;
  return decodeOperatingBook(catalog,s);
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
 const s=replay(catalog,input).book,revision=integer(expectedRevision);
 if(s.revision!==revision||revision!==0||s.events.length!==0)fail('opening configuration requires empty history');
 if(s.policy.lifecycle)fail('lifecycle action requires trusted candidate');
 const rows=list(configureEvent,1,10000)(events),owned=new Map(s.opening.map(x=>[x.train.id,x.acquiredAtSimS]));
 for(const e of rows)if(e.evidence||owned.get(e.trainId)!==e.atSimS)fail('opening configuration identity or evidence mismatch');
 return decodeOperatingBook(catalog,{...s,revision:rows.length,events:rows});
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
 const s=decodeOperatingBook(catalog,input),q=actualTrip(cmd);
 if(s.revision!==q.expectedRevision)fail('STALE_OPERATING_REVISION');
 const owned=s.opening.find(t=>t.train.id===q.trainId)??fail('unknown owned train');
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
 const view=inspectOperatingBook(catalog,s),duty=view.workforce?.duties.find(x=>x.tripId===q.tripId)??fail('actual operating trip requires assigned workforce duty');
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
 const s=replay(catalog,input).book,q=acquiredTrainCommand(cmd),o=opening(trustedOpening),e=configureEvent(trustedConfiguration);
 if(s.revision!==q.expectedRevision||await digest(s)!==q.expectedOperatingSha256)fail('STALE_ACQUISITION_BASIS');
 if(!s.policy.lifecycle||!e.evidence||e.trainId!==o.train.id||e.atSimS!==o.acquiredAtSimS||e.evidence.acquiredAtSimS!==o.acquiredAtSimS||e.asset.purchaseMinor!==e.evidence.paidMinor)fail('bound acquisition evidence required');
 if(s.opening.some(x=>x.train.id===o.train.id)||o.train.companyId!==s.companyId||o.train.state!=='PARKED'||o.train.baseId===null||o.train.routeId!==null||o.odometerM!==0||o.ageAtAcquisitionS!==0)fail('invalid or duplicate acquisition opening');
 if(s.events.some(x=>guarded(x)&&x.evidence?.evidenceId===e.evidence!.evidenceId))fail('acquisition evidence already consumed');
 if(s.opening.length>=10000||s.events.length>=10000)fail('operating history limit');
 s.opening.push(o);s.events.push(e);s.revision++;
 return decodeOperatingBook(catalog,s);
}
