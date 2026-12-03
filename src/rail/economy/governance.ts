// R31 E27/E28: pure scenario governance over existing financial authority.
// All thresholds are explicit game-policy inputs. No paid dependency or mint.
import { decodeMission } from '../../domain/models';
import { integer, minor, seconds, basisPoints, MAX_INTEGER } from '../../domain/units';
import { object, list, distinct, id, enumeration, refine, record, sha256, type Decoded } from '../../domain/validation';
import { immutableReplayCache } from '../immutable-replay';
import { beginRailwayProfile } from '../profiling';
import { sha256Sync } from '../domain-checkpoint';
import type { RollingStockCatalog } from '../catalog';
import { inspectAccountingTimelineIndex, applyAccountingCommand, decodeAccountingSourceVersions, allAccountingTransactions, findAccountingTransaction, type AccountingSources, type AccountingBook } from './accounting';
import { valueCompany } from './company';
import { decodeDemandBook, allDemandTrips, diffDemandSince, findDemandTrip, type DemandBook } from './demand';
import { decodeRevenueBook, allRevenueRecords, diffRevenueSince, findRevenueRecord, type RevenueBook } from './revenue';
import { decodeOperatingBook, inspectOperatingBook, inspectOperatingSummary, applyOperatingEvent, calculateDepreciation, prepareLifecycleAction, operatingSnapshotHash, diffOperatingSince, allOperatingEvents, findOperatingOpening, findOperatingConfigEvent, type OperatingBook } from './operations';
import { decodeEnergyBook, inspectEnergyBook, inspectEnergySummary, applyEnergyEvent, diffEnergySince, findEnergyReservation, energyActiveReservationCount, type EnergyBook } from './energy';
import { countActiveLiquidityReservations, findLiquidityReservation } from './liquidity';
import { decodeEnergyMarket, inspectEnergyMarket, applyMarketAction, type EnergyMarketBook } from './market';
import { inspectIncentiveBook } from './incentives';
import type { ReadonlyTree } from '../graph';

const fail=(s:string):never=>{throw new TypeError('Governance: '+s);};
const money=(n:bigint)=>minor(String(n));
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const min=(a:bigint,b:bigint)=>a<b?a:b;
const positiveS=refine(seconds,x=>x>0,'positive duration required');
const positiveCount=refine(integer,x=>x>0,'positive count required');
const positiveMoney=refine(minor,x=>x!=='0','positive money required');
const shortId=refine(id,x=>x.length<=64&&!x.includes(':'),'short recovery ID required');
function freeze<T>(v:T):ReadonlyTree<T>{if(v!==null&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v as ReadonlyTree<T>;}
const metric=enumeration(['completed-trips','on-time-trips','served-routes','service-completions','subsidy-claims','paid-passenger-trips','paid-freight-trips']);
const milestone=object({id,metric,target:positiveCount});
const unlock=object({id,minCompletedTrips:integer,minReliabilityBps:basisPoints,minAvailableCashMinor:minor,minEquityMinor:minor,requiredMilestones:distinct(list(id,0,1000),x=>x),fleetLimit:integer});
const policyShape={id,companyId:id,startSimS:seconds,reviewPeriodS:positiveS,gracePeriodS:positiveS,minOperatingCashMinor:minor,minPayoffEquityMinor:minor,rescueBudgetMinor:minor,maxRescues:integer,rescueTermS:positiveS,rescueInterestBps:basisPoints,liquidationRecoveryBps:basisPoints,milestones:distinct(list(milestone,0,1000),x=>x.id),unlocks:distinct(list(unlock,0,1000),x=>x.id)};
const progression=object({difficulty:enumeration(['easy','realism']),scenarioPolicySha256:sha256,rewards:distinct(list(object({milestoneId:shortId,points:positiveCount}),0,1000),x=>x.milestoneId),recoveryOfferIds:distinct(list(id,0,1000),x=>x)});
const legacyPolicy=object(policyShape),extendedPolicy=object({...policyShape,progression});
type Policy=Decoded<typeof legacyPolicy>&{progression?:Decoded<typeof progression>};
const policy=(v:unknown,p='policy'):Policy=>Object.hasOwn(record(v,p),'progression')?extendedPolicy(v,p):legacyPolicy(v,p);
export type GovernancePolicy=ReadonlyTree<Policy>;
const decodedPolicyCache=new WeakMap<object,GovernancePolicy>();
const policyHashCache=new WeakMap<object,string>();
const canonicalPolicies=new Map<string,GovernancePolicy>();
export function decodeGovernancePolicy(input:unknown):GovernancePolicy{
  if(input!==null&&typeof input==='object'&&Object.isFrozen(input)){const cached=decodedPolicyCache.get(input);if(cached)return cached;}
  const p=policy(input);p.milestones.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);p.unlocks.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  for(const u of p.unlocks){u.requiredMilestones.sort();if(u.requiredMilestones.some(id=>!p.milestones.some(m=>m.id===id)))fail('unknown required milestone');}
  if(p.progression){p.progression.rewards.sort((a,b)=>a.milestoneId<b.milestoneId?-1:a.milestoneId>b.milestoneId?1:0);p.progression.recoveryOfferIds.sort();if(p.progression.rewards.some(r=>!p.milestones.some(m=>m.id===r.milestoneId)))fail('reward milestone unavailable');}
  const out=freeze(p);
  if(input!==null&&typeof input==='object'&&Object.isFrozen(input))decodedPolicyCache.set(input,out);
  return out;
}
function canonicalPolicyAndHash(p:GovernancePolicy):{canon:GovernancePolicy;hash:string}{
  let h=policyHashCache.get(p);
  if(!h){h=sha256Sync(JSON.stringify(p));policyHashCache.set(p,h);}
  let canon=canonicalPolicies.get(h);
  if(!canon){
    canon=p;
    canonicalPolicies.set(h,canon);
    while(canonicalPolicies.size>64)canonicalPolicies.delete(canonicalPolicies.keys().next().value!);
  }
  return {canon,hash:h};
}
type Timeline=Awaited<ReturnType<typeof inspectAccountingTimelineIndex>>;
type Snapshot=Timeline['initial'];
type Stage='HEALTHY'|'GRACE'|'LIQUIDATION'|'RESTART_AUTHORIZED';
const safeTime=(n:bigint)=>n>BigInt(MAX_INTEGER)?null:Number(n);
const tag=(kind:string,id:string)=>'r31:'+kind+':'+id;
function parseTag(commandId:string){
  if(!commandId.startsWith('r31:'))return null;
  const parts=commandId.split(':');
  if(parts.length!==3)fail('invalid recovery command identity');
  return {kind:parts[1],id:shortId(parts[2])};
}
function reasons(p:GovernancePolicy,x:Snapshot){
  return [BigInt(x.availableCashMinor)<BigInt(p.minOperatingCashMinor)?'LOW_LIQUIDITY':null,BigInt(x.payoffAdjustedEquityMinor)<BigInt(p.minPayoffEquityMinor)?'LOW_EQUITY':null,x.overdueLoans?'OVERDUE_DEBT':null,x.payrollPayableMinor?'PAYROLL_ARREARS':null].filter((x):x is string=>x!==null);
}
const graceBlocked=new Set(['acquire-asset','campaign','borrow','write-off-energy','disposal','equity-issue','route-licence']);
const liquidationAllowed=new Set(['advance','repay','settle-trip','overhead','accrue-payroll-arrears','pay-payroll-arrears','maintenance','depreciation','subsidy','fine','reclassify','reverse']);
/** Replay the actual journal, not caller-submitted insolvency observations.
 * Require every periodic review boundary to be represented by an accounting
 * timestamp. Evaluate after automatic interest advance and after each action.
 * Grace ends exclusively: a recovery at its deadline cannot undo liquidation.
 * Scheduler R32 must emit due boundaries before subsequent commands. */
class GovCowSet{
  private base:Set<string>|undefined;
  private additions=new Set<string>();
  private deletions=new Set<string>();
  private parent:GovCowSet|undefined;
  readonly depth:number;
  size:number;
  constructor(parent?:GovCowSet,base?:Set<string>){
    if(base){this.base=base;this.depth=0;this.size=base.size;}
    else if(parent){this.parent=parent;this.depth=parent.depth+1;this.size=parent.size;}
    else{this.base=new Set();this.depth=0;this.size=0;}
  }
  has(k:string):boolean{
    let cur:GovCowSet|undefined=this;
    while(cur){
      if(cur.deletions.has(k))return false;
      if(cur.additions.has(k))return true;
      if(cur.base)return cur.base.has(k);
      cur=cur.parent;
    }
    return false;
  }
  add(k:string){if(this.has(k))return;this.deletions.delete(k);this.additions.add(k);this.size++;}
  delete(k:string){if(!this.has(k))return;this.additions.delete(k);this.deletions.add(k);this.size--;}
  flatten():GovCowSet{
    if(this.depth===0)return this;
    const chain:GovCowSet[]=[];
    let cur:GovCowSet|undefined=this;
    while(cur&&!cur.base){chain.push(cur);cur=cur.parent;}
    const out=new Set<string>(cur?.base);
    for(let i=chain.length-1;i>=0;i--){
      for(const k of chain[i].deletions)out.delete(k);
      for(const k of chain[i].additions)out.add(k);
    }
    return new GovCowSet(undefined,out);
  }
  toArray():string[]{return [...(this.flatten().base!)];}
}
class GovCowMap<K,V>{
  private base:Map<K,V>|undefined;
  private local=new Map<K,V>();
  private parent:GovCowMap<K,V>|undefined;
  readonly depth:number;
  constructor(parent?:GovCowMap<K,V>,base?:Map<K,V>){
    if(base){this.base=base;this.depth=0;}
    else if(parent){this.parent=parent;this.depth=parent.depth+1;}
    else{this.base=new Map();this.depth=0;}
  }
  get(k:K):V|undefined{
    let cur:GovCowMap<K,V>|undefined=this;
    while(cur){if(cur.local.has(k))return cur.local.get(k);if(cur.base)return cur.base.get(k);cur=cur.parent;}
    return undefined;
  }
  set(k:K,v:V){this.local.set(k,v);}
  flatten():GovCowMap<K,V>{
    if(this.depth===0)return this;
    const layers:Map<K,V>[]=[];
    let cur:GovCowMap<K,V>|undefined=this;
    while(cur){layers.push(cur.local);if(cur.base)layers.push(cur.base);cur=cur.parent;}
    const out=new Map<K,V>();
    for(let i=layers.length-1;i>=0;i--)for(const [k,v] of layers[i])out.set(k,v);
    return new GovCowMap(undefined,out);
  }
}
type LifecycleSeed={
  policyHash:string;startSimS:number;openingCashMinor:string;initial:Snapshot;processedLen:number;
  firstPoint:NonNullable<ReturnType<Timeline['timeline']['at']>>|null;lastPoint:NonNullable<ReturnType<Timeline['timeline']['at']>>|null;lastTx:ReturnType<typeof allAccountingTransactions>[number]|null;
  stage:Stage;since:number|null;deadline:bigint|null;liquidatedAt:number|null;boundary:bigint;used:bigint;count:number;restartId:string|null;policyBound:boolean;
  recoveryIds:Set<string>;claimedRewards:Set<string>;earnedPoints:bigint;history:{atSimS:number;state:Stage;reasons:string[]}[];
  settledTrips:GovCowSet;recognizedGrants:Set<string>;
};
const lifecycleSeeds=new WeakMap<RollingStockCatalog,Map<string,LifecycleSeed>>();
function accountingTxCount(b:AccountingBook):number{
  return (b.archive?b.archive.totalArchivedCount:0)+b.transactions.length;
}
function accountingTxAt(b:AccountingBook,idx:number){
  const archived=b.archive?b.archive.totalArchivedCount:0;
  if(idx>=archived)return b.transactions[idx-archived];
  for(const seg of b.archive!.segments){
    if(idx>=seg.startOffset&&idx<seg.endOffset)return seg.entries[idx-seg.startOffset];
  }
  return undefined as never;
}
function lifecycle(p:GovernancePolicy,x:Timeline,c:AccountingSources,policyHash:string){
  if(x.book.startSimS!==p.startSimS)fail('policy start does not match accounting');
  const txCount=accountingTxCount(x.book);
  if(txCount!==x.timeline.length)fail('accounting timeline mismatch');
  const seedMap=lifecycleSeeds.get(c.catalog);
  const prev=seedMap?.get(policyHash);
  const canContinue=prev!==undefined&&prev.startSimS===x.book.startSimS&&prev.openingCashMinor===x.book.openingCashMinor&&same(x.initial,prev.initial)&&x.timeline.length>=prev.processedLen&&(prev.processedLen===0||(x.timeline.at(0)===prev.firstPoint&&x.timeline.at(prev.processedLen-1)===prev.lastPoint&&accountingTxAt(x.book,prev.processedLen-1)===prev.lastTx));
  let stage:Stage=canContinue?prev!.stage:'HEALTHY';
  let since:number|null=canContinue?prev!.since:null;
  let deadline:bigint|null=canContinue?prev!.deadline:null;
  let liquidatedAt:number|null=canContinue?prev!.liquidatedAt:null;
  let boundary=canContinue?prev!.boundary:BigInt(p.startSimS)+BigInt(p.reviewPeriodS);
  let used=canContinue?prev!.used:0n;
  let count=canContinue?prev!.count:0;
  let restartId:string|null=canContinue?prev!.restartId:null;
  let policyBound=canContinue?prev!.policyBound:false;
  const recoveryIds=canContinue?new Set(prev!.recoveryIds):new Set<string>();
  const claimedRewards=canContinue?new Set(prev!.claimedRewards):new Set<string>();
  let earnedPoints=canContinue?prev!.earnedPoints:0n;
  const history:{atSimS:number;state:Stage;reasons:string[]}[]=canContinue?[...prev!.history]:[];
  let settledTrips=canContinue?new GovCowSet(prev!.settledTrips):new GovCowSet();
  const recognizedGrants=canContinue?new Set(prev!.recognizedGrants):new Set<string>();
  function change(next:Stage,at:number,why:string[]){stage=next;history.push({atSimS:at,state:next,reasons:why});}
  function assess(s:Snapshot){
    if(stage==='LIQUIDATION'||stage==='RESTART_AUTHORIZED')return;
    if(deadline!==null&&BigInt(s.atSimS)>=deadline){liquidatedAt=Number(deadline);change('LIQUIDATION',liquidatedAt,reasons(p,s));return;}
    const r=reasons(p,s);
    if(r.length&&stage==='HEALTHY'){since=s.atSimS;deadline=BigInt(s.atSimS)+BigInt(p.gracePeriodS);change('GRACE',s.atSimS,r);}
    else if(!r.length&&stage==='GRACE'){since=null;deadline=null;change('HEALTHY',s.atSimS,r);}
  }
  const state=()=>stage as Stage;
  function consume(id:string,n:bigint){
    if(recoveryIds.has(id))fail('recovery ID already used');
    recoveryIds.add(id);used+=n;count++;
    if(used>BigInt(p.rescueBudgetMinor)||count>p.maxRescues)fail('rescue authorization exhausted');
  }
  function unique(id:string){if(recoveryIds.has(id))fail('recovery ID already used');recoveryIds.add(id);}
  let cachedOps:ReturnType<typeof inspectOperatingBook>|null=null;
  let cachedEnergy:ReturnType<typeof inspectEnergyBook>|null=null;
  let cachedDemand:ReturnType<typeof decodeDemandBook>|null=null;
  let cachedRevenue:ReturnType<typeof decodeRevenueBook>|null=null;
  const getOps=()=>cachedOps??(cachedOps=inspectOperatingBook(c.catalog,c.operations));
  const getEnergy=()=>cachedEnergy??(cachedEnergy=inspectEnergyBook(c.energy));
  const getDemand=()=>cachedDemand??(cachedDemand=decodeDemandBook(c.demand));
  const getRevenue=()=>cachedRevenue??(cachedRevenue=decodeRevenueBook(c.revenue,getDemand()));
  function historicalCount(m:Decoded<typeof metric>,at:number):number{
    const demand=getDemand(),revenue=getRevenue();
    const served=new Set(allDemandTrips(demand).filter(t=>t.status==='served').map(t=>t.tripId));
    const completed=allRevenueRecords(revenue).filter(r=>served.has(r.terms.tripId)&&settledTrips.has(r.terms.tripId)&&!r.binding.serviceId.startsWith('r36:relocation:')&&r.closed?.evidence.arrivalSimS!=null&&r.closed.evidence.arrivalSimS<=at);
    switch(m){case 'completed-trips':return completed.length;case 'on-time-trips':return completed.filter(r=>r.closed!.evidence.arrivalSimS!-r.binding.dispatchSimS<=r.terms.promisedDurationS).length;case 'served-routes':return new Set(completed.map(r=>JSON.stringify(r.binding.stopIds))).size;case 'service-completions':return getOps().receipts.filter(r=>r.type==='service-complete'&&r.completedAtSimS<=at).length;case 'paid-passenger-trips':return completed.filter(r=>BigInt(r.closed!.totals.passengerGrossMinor)>BigInt(r.closed!.totals.passengerRefundMinor)).length;case 'paid-freight-trips':return completed.filter(r=>BigInt(r.closed!.totals.cargoGrossMinor)>0n).length;case 'subsidy-claims':return inspectIncentiveBook(c.incentives,demand,revenue).receipts.filter(r=>r.type==='subsidy'&&r.subsidyRevenueMinor!=='0'&&recognizedGrants.has(r.tripId)).length;}
  }
  if(p.progression){
    const ordinary=x.book.policy.ordinary;
    if(p.progression.recoveryOfferIds.some(id=>!ordinary?.offers.some(o=>o.offerId===id&&o.termS===p.rescueTermS&&o.interestBps===p.rescueInterestBps)))fail('recovery offer not compatible with financing policy');
  }
  if(!canContinue)assess(x.initial);
  const startJ=canContinue?prev!.processedLen:0;
  for(let j=startJ;j<x.timeline.length;j++){
    const point=x.timeline.at(j)!,a=accountingTxAt(x.book,j).action,t=parseTag(point.commandId),at=point.before.atSimS;
    if(state()==='RESTART_AUTHORIZED')fail('archived company history cannot advance');
    if(BigInt(at)>boundary)fail('missing periodic solvency review boundary');
    if(BigInt(at)===boundary)boundary+=BigInt(p.reviewPeriodS);
    assess(point.before);
    if(t?.kind==='policy'){
      if(policyBound||t.id!==policyHash||a.type!=='advance')fail('governance policy binding mismatch');policyBound=true;
    }else if(t&&!policyBound)fail('recovery requires bound governance policy');
    else if(t?.kind==='reward'){
      if(state()!=='HEALTHY'||a.type!=='advance'||claimedRewards.has(t.id))fail('reward not eligible or already claimed');
      const reward=p.progression?.rewards.find(r=>r.milestoneId===t.id),m=p.milestones.find(m=>m.id===t.id);
      if(!reward||!m||historicalCount(m.metric,at)<m.target)fail('reward milestone not earned');
      claimedRewards.add(t.id);earnedPoints+=BigInt(reward!.points);if(earnedPoints>BigInt(MAX_INTEGER))fail('earned reward overflow');
    }else if(t?.kind==='rescue'||t?.kind==='refinance'){
      if(state()!=='GRACE')fail('recovery loan requires grace state');
      let borrow=a;
      if(t.kind==='refinance'){
        const next=accountingTxAt(x.book,j+1),nextPoint=x.timeline.at(j+1);
        if(a.type!=='repay'||!next||!nextPoint||next.commandId!==tag('refinance-loan',t.id)||next.action.type!=='borrow'||next.action.atSimS!==at)return fail('refinance must be an atomic payoff and replacement loan');
        const old=x.view.liquidityView.loans.find(l=>l.loan.id===a.loanId);
        const payment=x.view.liquidityView.receipts.find(r=>r.type==='repay'&&r.commandId.startsWith('r29-'+j+'-'));
        if(point.repaymentClosed!==true||!old||old.closedAtSimS!==at||!payment||payment.type!=='repay'||BigInt(next.action.principalMinor)>BigInt(payment.principalPaidMinor)||next.action.maturityS<=old.loan.maturityS)fail('refinance must close debt and extend maturity without principal increase');
        borrow=next.action;j++;
      }
      if(borrow.type!=='borrow'||borrow.loanId!==tag('loan',t.id)||borrow.interestBps!==p.rescueInterestBps||BigInt(borrow.maturityS)!==BigInt(at)+BigInt(p.rescueTermS)||borrow.principalMinor==='0')return fail('recovery terms not authorized');
      if(x.book.policy.ordinary&&(!borrow.offerId||!p.progression?.recoveryOfferIds.includes(borrow.offerId)))fail('recovery requires designated lender offer');
      consume(t.id,BigInt(borrow.principalMinor));
    }else if(t?.kind==='train'){
      if(state()!=='LIQUIDATION'||point.before.activeReservations!==0||a.type!=='disposal')return fail('train liquidation not authorized');
      const r=getOps().receipts.find(r=>r.type==='disposal'&&r.trainId===a.trainId);
      if(!r||r.type!=='disposal'||r.disposedAtSimS!==at||BigInt(r.resaleProceedsMinor)!==BigInt(r.bookValueMinor)*BigInt(p.liquidationRecoveryBps)/10000n)fail('liquidation proceeds outside policy');
      unique(t.id);
    }else if(t?.kind==='stock'){
      if(state()!=='LIQUIDATION'||point.before.activeReservations!==0||a.type!=='write-off-energy'||a.reservationId!==tag('stock',t.id))return fail('stock liquidation not authorized');
      const r=getEnergy().reservations.find(r=>r.id===a.reservationId);
      if(!r?.closed||r.closed.outcome!=='consumed')fail('missing stock writeoff');unique(t.id);
    }else if(t?.kind==='restart'){
      if(state()!=='LIQUIDATION'||point.before.activeReservations!==0||a.type!=='advance')fail('restart not authorized');
      unique(t.id);restartId=t.id;change('RESTART_AUTHORIZED',at,[]);
    }else if(t)fail('unknown or unpaired recovery action');
    else if(state()==='LIQUIDATION'&&!liquidationAllowed.has(a.type))fail('action prohibited during liquidation');
    else if(state()==='LIQUIDATION'&&a.type==='maintenance'){
      const r=getOps().receipts.find(r=>r.type==='service-start'&&r.job.id===a.jobId);
      if(!r||r.type!=='service-start'||liquidatedAt===null||r.job.startS>=liquidatedAt)fail('new maintenance prohibited during liquidation');
    }
    else if(state()==='GRACE'&&graceBlocked.has(a.type))fail('action prohibited during grace');
    else if(a.type==='write-off-energy')fail('writeoff requires controlled liquidation');
    else if(a.type==='borrow'&&a.offerId&&p.progression?.recoveryOfferIds.includes(a.offerId))fail('designated recovery offer cannot be used ordinarily');
    if(a.type==='settle-trip')settledTrips.add(a.tripId);
    if(a.type==='subsidy')recognizedGrants.add(a.tripId);
    assess(point.after);
  }
  if(settledTrips.depth>=63)settledTrips=settledTrips.flatten();
  let map=seedMap;if(!map){map=new Map();lifecycleSeeds.set(c.catalog,map);}
  const lastTx=txCount>0?accountingTxAt(x.book,txCount-1):null;
  map.set(policyHash,{policyHash,startSimS:x.book.startSimS,openingCashMinor:x.book.openingCashMinor,initial:x.initial,processedLen:x.timeline.length,firstPoint:x.timeline.at(0)??null,lastPoint:x.timeline.at(-1)??null,lastTx,stage,since,deadline,liquidatedAt,boundary,used,count,restartId,policyBound,recoveryIds:new Set(recoveryIds),claimedRewards:new Set(claimedRewards),earnedPoints,history:[...history],settledTrips,recognizedGrants:new Set(recognizedGrants)});
  while(map.size>8)map.delete(map.keys().next().value!);
  return {stage:state(),policyBound,since,deadline:deadline===null?null:safeTime(deadline),liquidatedAt,nextReviewSimS:state()==='RESTART_AUTHORIZED'?null:safeTime(boundary),nextActionDueSimS:state()==='RESTART_AUTHORIZED'?null:safeTime(deadline!==null&&state()==='GRACE'?min(boundary,deadline):boundary),rescueUsedMinor:money(used),rescueRemainingMinor:money(BigInt(p.rescueBudgetMinor)-used),rescueCount:count,restartId,history,...(p.progression?{progression:{difficulty:p.progression.difficulty,scenarioPolicySha256:p.progression.scenarioPolicySha256,claimedMilestones:[...claimedRewards].sort(),earnedPoints:Number(earnedPoints)}}:{})};
}
type TripFlags={inActiveD:boolean;inServed:boolean;inActiveR:boolean;commercial:boolean;closed:boolean;completed:boolean;onTime:boolean;paidPassenger:boolean;paidFreight:boolean;routeKey:string|null};
type CommercialMeta={
  dBook:DemandBook;rBook:RevenueBook;tripMeta:GovCowMap<string,TripFlags>;
  activeDemand:GovCowSet;activeSorted:string[]|null;activeDRMismatch:number;
  closedCommercialCount:number;completedCount:number;onTimeCount:number;paidPassengerCount:number;paidFreightCount:number;
  routeCounts:GovCowMap<string,number>;distinctRouteCount:number;
  maxDispatchSimS:number;maxArrivalSimS:number;
  lastTouched:readonly string[];
};
type OpsMeta={oBook:OperatingBook;receiptLen:number;maxOpAtSimS:number;serviceCompleteCount:number};
const commercialMetas=new WeakMap<RollingStockCatalog,CommercialMeta[]>();
const opsMetas=new WeakMap<RollingStockCatalog,OpsMeta[]>();
const resSyncMetas=new WeakMap<RollingStockCatalog,{eBook:EnergyBook;lBook:unknown;txCount:number;dBook:DemandBook;rBook:RevenueBook}>();
function cmpStr(a:string,b:string){return a<b?-1:a>b?1:0;}
function insertSortedStr(arr:string[],s:string){let lo=0,hi=arr.length;while(lo<hi){const m=(lo+hi)>>>1;if(cmpStr(arr[m],s)<0)lo=m+1;else hi=m;}arr.splice(lo,0,s);}
function removeSortedStr(arr:string[],s:string){let lo=0,hi=arr.length;while(lo<hi){const m=(lo+hi)>>>1;const c=cmpStr(arr[m],s);if(c<0)lo=m+1;else if(c>0)hi=m;else{arr.splice(m,1);return;}}}
function getCommercialMeta(catalog:RollingStockCatalog,d:DemandBook,r:RevenueBook):CommercialMeta{
  const list=commercialMetas.get(catalog)??[];
  for(const m of list)if(m.dBook===d&&m.rBook===r)return m;
  let next:CommercialMeta|null=null;
  for(let i=list.length-1;i>=0;i--){
    const prev=list[i];
    const dDiff=prev.dBook===d?new Set<string>():diffDemandSince(prev.dBook,d);
    const rDiff=prev.rBook===r?new Set<string>():diffRevenueSince(prev.rBook,r);
    if(dDiff===null||rDiff===null)continue;
    let tripMeta=new GovCowMap(prev.tripMeta);
    let activeDemand=new GovCowSet(prev.activeDemand);
    const activeSorted=prev.activeSorted?[...prev.activeSorted]:null;
    let mismatch=prev.activeDRMismatch,closedCount=prev.closedCommercialCount,completedCount=prev.completedCount,onTimeCount=prev.onTimeCount,paidPassengerCount=prev.paidPassengerCount,paidFreightCount=prev.paidFreightCount;
    let routeCounts=new GovCowMap(prev.routeCounts);
    let distinctRouteCount=prev.distinctRouteCount,maxDispatchSimS=prev.maxDispatchSimS,maxArrivalSimS=prev.maxArrivalSimS;
    const touched=new Set<string>(dDiff);
    for(const tid of rDiff)touched.add(tid);
    for(const tid of touched){
      const old=tripMeta.get(tid);
      if(old){
        if(old.inActiveD){activeDemand.delete(tid);if(activeSorted)removeSortedStr(activeSorted,tid);}
        if(old.inActiveD!==old.inActiveR)mismatch--;
        if(old.closed)closedCount--;
        if(old.completed)completedCount--;
        if(old.onTime)onTimeCount--;
        if(old.paidPassenger)paidPassengerCount--;if(old.paidFreight)paidFreightCount--;
        if(old.routeKey!==null){const c2=(routeCounts.get(old.routeKey)??0)-1;routeCounts.set(old.routeKey,c2);if(c2===0)distinctRouteCount--;}
      }
      const dt=findDemandTrip(d,tid),rt=findRevenueRecord(r,tid);
      const inActiveD=dt?.status==='reserved';
      const inServed=dt?.status==='served';
      const inActiveR=rt!==undefined&&!rt.closed;
      const commercial=rt!==undefined&&!rt.binding.serviceId.startsWith('r36:relocation:');
      const closed=commercial&&rt!.closed!==null;
      const arr=closed?rt!.closed!.evidence.arrivalSimS:null;
      const completed=closed&&inServed&&arr!==null;
      const onTime=completed&&BigInt(arr!)-BigInt(rt!.binding.dispatchSimS)<=BigInt(rt!.terms.promisedDurationS);
      const paidPassenger=completed&&BigInt(rt!.closed!.totals.passengerGrossMinor)>BigInt(rt!.closed!.totals.passengerRefundMinor);
      const paidFreight=completed&&BigInt(rt!.closed!.totals.cargoGrossMinor)>0n;
      const routeKey=completed?JSON.stringify(rt!.binding.stopIds):null;
      if(inActiveD){activeDemand.add(tid);if(activeSorted)insertSortedStr(activeSorted,tid);}
      if(inActiveD!==inActiveR)mismatch++;
      if(closed)closedCount++;
      if(completed)completedCount++;
      if(onTime)onTimeCount++;
      if(paidPassenger)paidPassengerCount++;if(paidFreight)paidFreightCount++;
      if(routeKey!==null){const c2=(routeCounts.get(routeKey)??0)+1;routeCounts.set(routeKey,c2);if(c2===1)distinctRouteCount++;}
      if(dt&&dt.dispatchSimS>maxDispatchSimS)maxDispatchSimS=dt.dispatchSimS;
      if(arr!==null&&arr!==undefined&&arr>maxArrivalSimS)maxArrivalSimS=arr;
      tripMeta.set(tid,{inActiveD,inServed,inActiveR,commercial,closed,completed,onTime,paidPassenger,paidFreight,routeKey});
    }
    if(tripMeta.depth>=63)tripMeta=tripMeta.flatten();
    if(activeDemand.size===0||list.length>=2)activeDemand=activeDemand.flatten();
    if(routeCounts.depth>=63)routeCounts=routeCounts.flatten();
    next={dBook:d,rBook:r,tripMeta,activeDemand,activeSorted,activeDRMismatch:mismatch,closedCommercialCount:closedCount,completedCount,onTimeCount,paidPassengerCount,paidFreightCount,routeCounts,distinctRouteCount,maxDispatchSimS,maxArrivalSimS,lastTouched:[...touched]};
    break;
  }
  if(!next){
    const dAll=allDemandTrips(d),rAll=allRevenueRecords(r);
    const revMap=new Map<string,(typeof rAll)[number]>();for(const rec of rAll)revMap.set(rec.terms.tripId,rec);
    const demMap=new Map<string,(typeof dAll)[number]>();for(const dt of dAll)demMap.set(dt.tripId,dt);
    const ids=new Set<string>();for(const dt of dAll)ids.add(dt.tripId);for(const rec of rAll)ids.add(rec.terms.tripId);
    const tripMap=new Map<string,TripFlags>(),activeSet=new Set<string>(),routeMap=new Map<string,number>();
    let mismatch=0,closedCount=0,completedCount=0,onTimeCount=0,paidPassengerCount=0,paidFreightCount=0,maxDispatchSimS=-Infinity,maxArrivalSimS=-Infinity;
    for(const tid of ids){
      const dt=demMap.get(tid),rt=revMap.get(tid);
      const inActiveD=dt?.status==='reserved';
      const inServed=dt?.status==='served';
      const inActiveR=rt!==undefined&&!rt.closed;
      const commercial=rt!==undefined&&!rt.binding.serviceId.startsWith('r36:relocation:');
      const closed=commercial&&rt!.closed!==null;
      const arr=closed?rt!.closed!.evidence.arrivalSimS:null;
      const completed=closed&&inServed&&arr!==null;
      const onTime=completed&&BigInt(arr!)-BigInt(rt!.binding.dispatchSimS)<=BigInt(rt!.terms.promisedDurationS);
      const paidPassenger=completed&&BigInt(rt!.closed!.totals.passengerGrossMinor)>BigInt(rt!.closed!.totals.passengerRefundMinor);
      const paidFreight=completed&&BigInt(rt!.closed!.totals.cargoGrossMinor)>0n;
      const routeKey=completed?JSON.stringify(rt!.binding.stopIds):null;
      if(inActiveD)activeSet.add(tid);
      if(inActiveD!==inActiveR)mismatch++;
      if(closed)closedCount++;
      if(completed)completedCount++;
      if(onTime)onTimeCount++;
      if(paidPassenger)paidPassengerCount++;if(paidFreight)paidFreightCount++;
      if(routeKey!==null)routeMap.set(routeKey,(routeMap.get(routeKey)??0)+1);
      if(dt&&dt.dispatchSimS>maxDispatchSimS)maxDispatchSimS=dt.dispatchSimS;
      if(arr!==null&&arr!==undefined&&arr>maxArrivalSimS)maxArrivalSimS=arr;
      tripMap.set(tid,{inActiveD,inServed,inActiveR,commercial,closed,completed,onTime,paidPassenger,paidFreight,routeKey});
    }
    next={dBook:d,rBook:r,tripMeta:new GovCowMap(undefined,tripMap),activeDemand:new GovCowSet(undefined,activeSet),activeSorted:[...activeSet].sort(cmpStr),activeDRMismatch:mismatch,closedCommercialCount:closedCount,completedCount,onTimeCount,paidPassengerCount,paidFreightCount,routeCounts:new GovCowMap(undefined,routeMap),distinctRouteCount:routeMap.size,maxDispatchSimS,maxArrivalSimS,lastTouched:[]};
  }
  list.push(next);
  while(list.length>4)list.shift();
  commercialMetas.set(catalog,list);
  return next;
}
function getOpsMeta(catalog:RollingStockCatalog,o:OperatingBook):OpsMeta{
  const list=opsMetas.get(catalog)??[];
  for(const m of list)if(m.oBook===o)return m;
  let next:OpsMeta|null=null;
  for(let i=list.length-1;i>=0;i--){
    const prev=list[i];
    const diff=diffOperatingSince(catalog,prev.oBook,o);
    if(diff===null)continue;
    let maxAt=prev.maxOpAtSimS,sc=prev.serviceCompleteCount;
    for(const e of diff){
      const t=e.type==='trip'?e.trip.settledAtSimS:e.type==='overhead'?e.period.settledAtSimS:e.atSimS;
      if(t>maxAt)maxAt=t;
      if(e.type==='service-complete')sc++;
    }
    next={oBook:o,receiptLen:prev.receiptLen,maxOpAtSimS:maxAt,serviceCompleteCount:sc};
    break;
  }
  if(!next){
    let maxAt=-Infinity,sc=0;
    for(const e of allOperatingEvents(o)){
      const t=e.type==='trip'?e.trip.settledAtSimS:e.type==='overhead'?e.period.settledAtSimS:e.atSimS;
      if(t>maxAt)maxAt=t;
      if(e.type==='service-complete')sc++;
    }
    next={oBook:o,receiptLen:0,maxOpAtSimS:maxAt,serviceCompleteCount:sc};
  }
  list.push(next);
  while(list.length>4)list.shift();
  opsMetas.set(catalog,list);
  return next;
}
const evalReplayCache=immutableReplayCache<Awaited<ReturnType<typeof computeEvaluate>>>();
async function computeEvaluate(input:unknown,c:AccountingSources,p:GovernancePolicy,policyHash:string){
  const endT=beginRailwayProfile('governance.eval.timeline');
  const x=await inspectAccountingTimelineIndex(input,c);
  endT();
  const endV=beginRailwayProfile('governance.eval.value');
  const v=await valueCompany(input,c,{companyId:p.companyId,shares:null,stock:null});
  endV();
  const endRest=beginRailwayProfile('governance.eval.rest');
  try{
  const d=decodeDemandBook(c.demand),r=decodeRevenueBook(c.revenue,d),o=decodeOperatingBook(c.catalog,c.operations),eBook=decodeEnergyBook(c.energy),opSum=inspectOperatingSummary(c.catalog,o),energy=inspectEnergySummary(eBook),inc=inspectIncentiveBook(c.incentives,d,r),l=x.view.liquidityView,liqBook=x.view.liquidity;
  const cm=getCommercialMeta(c.catalog,d,r),om=getOpsMeta(c.catalog,o);
  // Active trip IDs must agree across all three reservation authorities.
  if(cm.activeDRMismatch!==0)fail('active reservations not reconciled');
  const prevSync=resSyncMetas.get(c.catalog);
  const enDiff=prevSync?(prevSync.eBook===eBook?[]:diffEnergySince(prevSync.eBook,eBook)):null;
  const dDiffSync=prevSync?(prevSync.dBook===d?new Set<string>():diffDemandSince(prevSync.dBook,d)):null;
  const rDiffSync=prevSync?(prevSync.rBook===r?new Set<string>():diffRevenueSince(prevSync.rBook,r)):null;
  const curTxCount=x.book.transactions.length+(x.book.archive?.totalArchivedCount??0);
  if(prevSync&&enDiff!==null&&dDiffSync!==null&&rDiffSync!==null&&curTxCount>=prevSync.txCount&&curTxCount-prevSync.txCount<=32){
    if(energyActiveReservationCount(eBook)!==cm.activeDemand.size||countActiveLiquidityReservations(liqBook)!==cm.activeDemand.size)fail('active reservations not reconciled');
    const touchedIds=new Set<string>(cm.lastTouched);
    for(const tid of dDiffSync)touchedIds.add(tid);
    for(const tid of rDiffSync)touchedIds.add(tid);
    for(const ev of enDiff)if(ev.type==='reserve'||ev.type==='close')touchedIds.add(ev.reservationId);
    const tailLen=curTxCount-prevSync.txCount;
    for(let i=x.book.transactions.length-tailLen;i<x.book.transactions.length;i++){
      if(i>=0){const a=x.book.transactions[i].action;if(a.type==='reserve-trip'||a.type==='settle-trip')touchedIds.add(a.tripId);}
    }
    for(const tid of touchedIds){
      const shouldActive=cm.activeDemand.has(tid);
      const er=findEnergyReservation(eBook,tid),lr=findLiquidityReservation(liqBook,tid);
      if((er!==undefined&&!er.closed)!==shouldActive||(lr!==undefined&&!lr.closed)!==shouldActive)fail('active reservations not reconciled');
    }
  }else{
    const fullEnergy=inspectEnergyBook(eBook);
    let enActiveCount=0;
    for(const t of fullEnergy.reservations){if(!t.closed){if(!cm.activeDemand.has(t.id))fail('active reservations not reconciled');enActiveCount++;}}
    if(enActiveCount!==cm.activeDemand.size)fail('active reservations not reconciled');
    let lActiveCount=0;
    for(const t of l.reservations){if(!t.closed){if(!cm.activeDemand.has(t.id))fail('active reservations not reconciled');lActiveCount++;}}
    if(lActiveCount!==cm.activeDemand.size)fail('active reservations not reconciled');
  }
  resSyncMetas.set(c.catalog,{eBook,lBook:liqBook,txCount:curTxCount,dBook:d,rBook:r});
  if(!cm.activeSorted)cm.activeSorted=cm.activeDemand.toArray().sort(cmpStr);
  const active=cm.activeSorted;
  if(om.maxOpAtSimS>l.simTimeS)fail('operations ahead of accounting clock');
  if(cm.maxArrivalSimS>l.simTimeS)fail('trip ahead of accounting clock');
  if(cm.maxDispatchSimS>l.simTimeS){
    const locked=new Map<string,number>();
    for(const tx of allAccountingTransactions(x.book)){
      const a=tx.action;
      if(a.type==='reserve-trip'&&a.plannedDepartureSimS!==undefined&&a.atSimS<=l.simTimeS)
        locked.set(a.tripId,a.plannedDepartureSimS);
    }
    if(d.trips.some(t=>t.dispatchSimS>l.simTimeS&&(locked.get(t.tripId)!==t.dispatchSimS||!['reserved','released'].includes(t.status))))
      fail('trip ahead of accounting clock without a matching future cash reservation');
  }
  const life=lifecycle(p,x,c,policyHash);
  const completedCount=cm.completedCount,closedCount=cm.closedCommercialCount,onTime=cm.onTimeCount;
  const reliability=closedCount?Number(BigInt(onTime)*10000n/BigInt(closedCount)):null;
  const fleet=opSum.activeAssetCount;
  const activeJobs=opSum.activeJobCount;
  const counts:Record<Decoded<typeof metric>,number>={'completed-trips':completedCount,'on-time-trips':onTime,'served-routes':cm.distinctRouteCount,'service-completions':om.serviceCompleteCount,'paid-passenger-trips':cm.paidPassengerCount,'paid-freight-trips':cm.paidFreightCount,'subsidy-claims':inc.receipts.filter(t=>t.type==='subsidy'&&t.subsidyRevenueMinor!=='0').length};
  const missions=p.milestones.map(m=>({...decodeMission({id:m.id,target:m.target,progress:Math.min(m.target,counts[m.metric])}),metric:m.metric,completed:counts[m.metric]>=m.target}));
  const unlocks=p.unlocks.map(u=>{
    const missing:string[]=[];
    if(life.stage!=='HEALTHY')missing.push('SOLVENCY');
    if(completedCount<u.minCompletedTrips)missing.push('COMPLETED_TRIPS');
    if(u.minReliabilityBps>0&&(reliability===null||reliability<u.minReliabilityBps))missing.push('RELIABILITY');
    if(BigInt(v.availableCashMinor)<BigInt(u.minAvailableCashMinor))missing.push('LIQUIDITY');
    if(BigInt(v.payoffAdjustedEquityMinor)<BigInt(u.minEquityMinor))missing.push('EQUITY');
    if(u.requiredMilestones.some(id=>!missions.some(m=>m.id===id&&m.completed)))missing.push('MILESTONES');
    return {id:u.id,eligible:missing.length===0,missing,fleetLimit:u.fleetLimit,canExpand:missing.length===0&&fleet<u.fleetLimit,remainingFleetCapacity:missing.length===0?Math.max(0,u.fleetLimit-fleet):0};
  });
  const stockEmpty=energy.inventory.every(t=>t.onHand==='0'),debt=BigInt(l.totalPayoffMinor),cash=BigInt(l.cashMinor);
  const payrollPayableMinor=x.view.balanceSheet.payrollPayableMinor;
  const outstandingDuties=opSum.assignedDutyCount;
  const terminal=fleet===0&&activeJobs===0&&outstandingDuties===0&&active.length===0&&l.reservedCashMinor==='0'&&stockEmpty&&((debt===0n&&!payrollPayableMinor)||cash===0n);
  if(life.stage==='RESTART_AUTHORIZED'&&!terminal)fail('restart cannot abandon live assets or payable cash');
  return {p,x,v,o,energy,life,policyHash,view:freeze({companyId:p.companyId,accountingRevision:x.book.revision,sourceVersions:x.view.sourceVersions,atSimS:l.simTimeS,...life,policySha256:policyHash,currentReasons:reasons(p,x.timeline.at(-1)?.after??x.initial),completedTrips:completedCount,closedTrips:closedCount,onTimeTrips:onTime,reliabilityBps:reliability,activeFleet:fleet,activeJobs,activeTripIds:active,missions,unlocks,availableCashMinor:v.availableCashMinor,netEquityMinor:v.netEquityMinor,payoffAdjustedEquityMinor:v.payoffAdjustedEquityMinor,remainingDebtMinor:l.totalPayoffMinor,...(payrollPayableMinor?{payrollPayableMinor}:{}),stockEmpty,liquidationComplete:life.stage==='LIQUIDATION'&&terminal,restart:life.stage==='RESTART_AUTHORIZED'?{archivedCompanyId:p.companyId,authorizationId:life.restartId,archivedCashMinor:l.cashMinor,archivedDebtMinor:l.totalPayoffMinor,...(payrollPayableMinor?{archivedPayrollPayableMinor:payrollPayableMinor}:{}),newOpeningCashMinor:'0',requiresSeparateScenarioAuthorization:true}:null})};
  }finally{endRest();}
}
async function evaluate(input:unknown,c:AccountingSources,policyInput:unknown){
  const end=beginRailwayProfile('governance.evaluate');
  try{
    const p=decodeGovernancePolicy(policyInput);
    const {canon,hash}=canonicalPolicyAndHash(p);
    return await evalReplayCache(canon,[input,c.catalog,c.demand,c.revenue,c.operations,c.energy,c.incentives,c.market,c.equity,c.routes,c.feeder?.policy,c.feeder?.book],()=>computeEvaluate(input,c,canon,hash));
  }finally{end();}
}
export async function evaluateSolvency(input:unknown,c:AccountingSources,policy:unknown){return (await evaluate(input,c,policy)).view;}
export async function evaluateUnlock(input:unknown,c:AccountingSources,policy:unknown,unlockId:unknown){
  const v=await evaluateSolvency(input,c,policy);return v.unlocks.find(x=>x.id===id(unlockId))??fail('unknown unlock');
}
const rescueShape={type:enumeration(['rescue']),principalMinor:positiveMoney};
const refinanceShape={type:enumeration(['refinance']),loanId:id,replacementPrincipalMinor:positiveMoney};
const baseRescue=object(rescueShape),offerRescue=object({...rescueShape,offerId:id});
const baseRefinance=object(refinanceShape),offerRefinance=object({...refinanceShape,offerId:id});
type Rescue=Decoded<typeof baseRescue>&{offerId?:string};
type Refinance=Decoded<typeof baseRefinance>&{offerId?:string};
const rescue=(v:unknown,p='rescue'):Rescue=>Object.hasOwn(record(v,p),'offerId')?offerRescue(v,p):baseRescue(v,p);
const refinance=(v:unknown,p='refinance'):Refinance=>Object.hasOwn(record(v,p),'offerId')?offerRefinance(v,p):baseRefinance(v,p);
const reward=object({type:enumeration(['claim-reward']),milestoneId:shortId});
const train=object({type:enumeration(['liquidate-train']),trainId:id});
const stock=object({type:enumeration(['liquidate-stock'])});
const restart=object({type:enumeration(['restart'])});
function recovery(v:unknown,path='recovery'){
  switch(record(v,path).type){case 'claim-reward':return reward(v,path);case 'rescue':return rescue(v,path);case 'refinance':return refinance(v,path);case 'liquidate-train':return train(v,path);case 'liquidate-stock':return stock(v,path);case 'restart':return restart(v,path);default:return fail('unknown recovery action');}
}
const versions=decodeAccountingSourceVersions;
const command=object({id:shortId,expectedAccountingRevision:integer,expectedSources:versions,action:recovery});
/** Pure aggregate candidate. Policy is trusted immutable scenario authority,
 * not editable client input. R35/R39 must enforce the gate on all actions and
 * atomically CAS the returned accounting + source books. A restart marker
 * archives the old company and never creates or transfers funds. */
export async function applyRecoveryCommand(input:unknown,c:AccountingSources,policy:unknown,cmd:unknown,marketInput?:unknown,trustedDisposalEvidence?:unknown){
  const q=command(cmd),s=await evaluate(input,c,policy),p=s.p,at=s.view.atSimS;
  if(q.expectedAccountingRevision!==s.x.book.revision||!same(q.expectedSources,s.x.view.sourceVersions))fail('STALE_RECOVERY_REVISION');
  const a=q.action;
  let accounting:AccountingBook=s.x.book,operations=s.o,energy=decodeEnergyBook(c.energy),market:EnergyMarketBook|null=null;
  if(marketInput!==undefined||c.market!==undefined){
    market=decodeEnergyMarket(marketInput??c.market);const v=inspectEnergyMarket(market);
    if(v.simTimeS!==at||!same(v.energy,energy))fail('market projection or clock mismatch');
  }
  const sources=()=>({...c,operations,energy,...(c.market!==undefined&&market?{market}:{})});
  const apply=async(commandId:string,action:unknown)=>{
    if(findAccountingTransaction(accounting,commandId))fail('recovery command already used');
    accounting=await applyAccountingCommand(accounting,sources(),{expectedRevision:accounting.revision,expectedSources:{...s.x.view.sourceVersions,operations:operations.revision,energy:energy.revision,...(c.market!==undefined&&market?{market:market.revision}:{})},commandId,action});
  };
  if(!s.life.policyBound)await apply(tag('policy',s.policyHash),{type:'advance',atSimS:at});
  if(a.type==='claim-reward'){
    await apply(tag('reward',a.milestoneId),{type:'advance',atSimS:at});
  }else if(a.type==='rescue'||a.type==='refinance'){
    if(s.life.stage!=='GRACE')fail('recovery loan requires grace state');
    const n=a.type==='rescue'?a.principalMinor:a.replacementPrincipalMinor,maturity=BigInt(at)+BigInt(p.rescueTermS);
    if(maturity>BigInt(MAX_INTEGER)||BigInt(n)>BigInt(s.life.rescueRemainingMinor)||s.life.rescueCount>=p.maxRescues)fail('rescue authorization exhausted or maturity overflow');
    if(s.x.book.policy.ordinary&&(!a.offerId||!p.progression?.recoveryOfferIds.includes(a.offerId)))fail('recovery requires designated lender offer');
    const b={type:'borrow',atSimS:at,loanId:tag('loan',q.id),principalMinor:n,maturityS:Number(maturity),interestBps:p.rescueInterestBps,...(a.offerId?{offerId:a.offerId}:{})};
    if(a.type==='refinance'){
      const old=s.x.view.liquidityView.loans.find(t=>t.loan.id===a.loanId)??fail('unknown refinance loan');
      if(old.status==='repaid'||BigInt(n)>BigInt(old.loan.remainingMinor)||maturity<=BigInt(old.loan.maturityS))fail('invalid refinance principal or maturity');
      // Pay off first: overdue debt cannot be waived and reserved cash cannot
      // be used. Both commands are returned together or neither is committed.
      await apply(tag('refinance',q.id),{type:'repay',atSimS:at,loanId:a.loanId,amountMinor:old.payoffMinor});
      await apply(tag('refinance-loan',q.id),b);
    }else await apply(tag('rescue',q.id),b);
  }else{
    if(s.life.stage!=='LIQUIDATION')fail('liquidation action requires liquidation state');
    if(s.view.activeTripIds.length||s.view.activeJobs||s.view.availableCashMinor!==s.v.cashMinor)fail('settle active reservations and jobs before liquidation');
    if(a.type==='liquidate-train'){
      const conf=findOperatingConfigEvent(c.catalog,operations,a.trainId),opening=findOperatingOpening(c.catalog,operations,a.trainId);
      if(!conf||conf.type!=='configure-maintenance'||!opening)return fail('unknown liquidation asset');
      const asset=inspectOperatingBook(c.catalog,operations).maintenance.find(t=>t.trainId===a.trainId)?.asset;
      if(!asset||asset.disposedAtSimS!==null)fail('asset already disposed or missing');
      const v=calculateDepreciation({asset:conf.asset,fromElapsedS:0,toElapsedS:at-opening.acquiredAtSimS});
      const proceeds=money(BigInt(v.bookValueMinor)*BigInt(p.liquidationRecoveryBps)/10000n);
      const event={type:'dispose',trainId:a.trainId,atSimS:at,proceedsMinor:proceeds};
      if(operations.policy.lifecycle){
        const candidate=await prepareLifecycleAction(c.catalog,operations,{ledgerRevision:accounting.revision,availableCashMinor:s.view.availableCashMinor},{expectedRevision:operations.revision,expectedOperatingSha256:await operatingSnapshotHash(c.catalog,operations)},{...event,evidence:trustedDisposalEvidence});
        operations=candidate.operating;
      }else operations=applyOperatingEvent(c.catalog,operations,{expectedRevision:operations.revision,event});
      await apply(tag('train',q.id),{type:'disposal',atSimS:at,trainId:a.trainId});
    }else if(a.type==='liquidate-stock'){
      const requirements=s.energy.inventory.filter(x=>x.onHand!=='0').map(x=>({unit:x.unit,quantity:x.onHand}));
      if(!requirements.length)fail('no inventory to write off');
      const reservationId=tag('stock',q.id),events=[{type:'reserve',reservationId,requirements},{type:'close',reservationId,outcome:'consumed',actual:requirements}];
      for(const event of events){
        if(market){market=applyMarketAction(market,{expectedRevision:market.revision,action:event});energy=inspectEnergyMarket(market).energy;}
        else energy=applyEnergyEvent(energy,{expectedRevision:energy.revision,event});
      }
      await apply(tag('stock',q.id),{type:'write-off-energy',atSimS:at,reservationId});
    }else{
      if(!s.view.liquidationComplete)fail('liquidation not complete');
      await apply(tag('restart',q.id),{type:'advance',atSimS:at});
    }
  }
  const next=await evaluate(accounting,sources(),p);
  return freeze({accounting,operations,energy,market,governance:next.view});
}

/** Ordinary finance candidate gate, including prepared upstream settlement
 * candidates. The aggregate controller must call this instead of raw R29.
 * Recovery identities are reserved for applyRecoveryCommand. */
export async function applyGovernedAccountingCommand(input:unknown,c:AccountingSources,policy:unknown,cmd:unknown){
  const r=record(cmd,'command');
  if(id(r.commandId).startsWith('r31:'))fail('reserved recovery command identity');
  let accounting=await applyAccountingCommand(input,c,cmd);
  let next=await evaluate(accounting,c,policy);
  if(!next.life.policyBound){
    accounting=await applyAccountingCommand(accounting,c,{expectedRevision:accounting.revision,expectedSources:next.x.view.sourceVersions,commandId:tag('policy',next.policyHash),action:{type:'advance',atSimS:next.view.atSimS}});
    next=await evaluate(accounting,c,policy);
  }
  return freeze({accounting,governance:next.view});
}
