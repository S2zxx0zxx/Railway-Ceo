import {decodeFeederStorage,findFeederSettlement,type FeederStorage,type feederPolicy} from './feeder-storage';
import {beginRailwayProfile} from '../profiling';
import {immutableReplayCache} from '../immutable-replay';
import { appendTrustedArray, freezeTrustedArray, merkleHash, trustAndFreeze } from '../authenticated-state';
import {canonicalSchedulerJson} from '../scheduler';
import {
  compactAppendLog,
  DOMAIN_COMPACT_TRIGGER,
  DOMAIN_MAX_LIST_SIZE,
  sha256Sync,
  verifyDomainArchive,
  type DomainArchive,
} from '../domain-checkpoint';
// R29 E22/E23. Source-backed pure accounting candidates; no raw posting/mint API.
import { decodeJournalEntry, type JournalEntry } from '../../domain/models';
import { integer, minor, signedMinor, seconds } from '../../domain/units';
import { object, list, id, enumeration, record, sha256, version1, type Decoded } from '../../domain/validation';
import { allDemandTrips, decodeDemandBook, diffDemandSince, findDemandTrip, type DemandBook } from './demand';
import { allRevenueRecords, decodeRevenueBook, diffRevenueSince, findRevenueRecord, type RevenueBook } from './revenue';
import {
  decodeEnergyBook,
  diffEnergySince,
  findEnergyCloseEvent,
  findEnergyLotView,
  findEnergyReservation,
  findEnergyReserveEvent,
  hasEnergyCapacityUpgrade,
  inspectEnergyBook,
  inspectEnergySummary,
  type EnergyBook,
} from './energy';
import { decodeEnergyMarket, inspectEnergyMarket } from './market';
import {
  allOperatingEvents,
  allOperatingReceipts,
  decodeOperatingBook,
  diffOperatingSince,
  findOperatingConfigEvent,
  findOperatingDepreciationReceipt,
  findOperatingDisposalReceipt,
  findOperatingMaintenance,
  findOperatingOpening,
  findOperatingOverheadReceipt,
  findOperatingServiceStartReceipt,findTrainWearLiner,
  findOperatingTripEvent,
  findOperatingTripReceipt,
  inspectOperatingBook,
  operatingConfiguredAssetCount,
  sliceOperatingReceipts,
  type OperatingBook,
} from './operations';
import { allIncentiveEvents, decodeIncentiveBook, diffIncentiveSince, inspectIncentiveBook, type IncentiveBook } from './incentives';
import {decodeFictionalEquityBook,inspectFictionalEquityBook,dividendLimit,DIVIDEND_PERIOD_S} from './equity';
import {decodeLicensedRouteBook,inspectLicensedRoutes} from '../dispatch/route-book';
import { createLiquidityReplay, inspectLiquidityBook, decodeFinancingPolicy, decodeBorrowEvent, prepareOrdinaryBorrow, inspectLoanServicingAt } from './liquidity';
import type { RollingStockCatalog } from '../catalog';
import type { ReadonlyTree } from '../graph';

const fail=(s:string):never=>{throw new TypeError('Accounting: '+s);};
const money=(n:bigint)=>minor(String(n));
const signed=(n:bigint)=>signedMinor(String(n));
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function freeze<T>(v:T):ReadonlyTree<T>{return trustAndFreeze(v) as ReadonlyTree<T>;}
const frozenViews=new WeakSet<object>();
function freezeView<T>(v:T):ReadonlyTree<T>{
  if(v!==null&&typeof v==='object'){
    if(frozenViews.has(v))return v as ReadonlyTree<T>;
    if(!Object.isFrozen(v)){
      if(Array.isArray(v)){for(let i=0;i<v.length;i++)freezeView(v[i]);}
      else{for(const x of Object.values(v))freezeView(x);}
      Object.freeze(v);
    }
    frozenViews.add(v);
  }
  return v as ReadonlyTree<T>;
}
async function digest(v:unknown){return sha256(sha256Sync(JSON.stringify(v)));}
const expenseAccounts=['track','terminal','crew','staff','maintenance','marketing','refund','delay','energy-expense','capacity-expense','consultant-expense','route-licence'] as const;
const expenseAccount=enumeration(expenseAccounts);
type Expense=Decoded<typeof expenseAccount>;
const revenueAccounts=['passenger-revenue','cargo-revenue','subsidy-revenue','fine-revenue','grid-export-revenue'] as const;
const nonOperatingAccounts=['depreciation','interest','disposal-gain','disposal-loss'] as const;
// Keep historical view ordering. These classifications do not change the postings or saved accounting book.
const accounts=['cash','energy-inventory','train-assets','accumulated-depreciation','loan-principal','interest-payable','opening-equity','issued-equity',...revenueAccounts,...expenseAccounts,...nonOperatingAccounts,'payroll-payable','dividends-paid'] as const;
type Account=typeof accounts[number];
const profitAndLossAccounts=new Set<Account>([...revenueAccounts,...expenseAccounts,...nonOperatingAccounts]);
export function isProfitAndLossAccount(account:Account):boolean{return profitAndLossAccounts.has(account);}
const revenueAccountSet=new Set<string>(revenueAccounts);
const operatingAccountSet=new Set<string>(expenseAccounts);
const financingPolicy=decodeFinancingPolicy;
const advance=object({type:enumeration(['advance']),atSimS:seconds});
const routeLicence=object({type:enumeration(['route-licence']),atSimS:seconds,eventId:id});
const equityDistribution=object({type:enumeration(['equity-distribution']),atSimS:seconds,eventId:id,reserveMinor:minor});
const equityIssue=object({type:enumeration(['equity-issue']),atSimS:seconds,eventId:id});
const borrow=decodeBorrowEvent;
const repay=object({type:enumeration(['repay']),atSimS:seconds,loanId:id,amountMinor:minor});
const reservationFields={type:enumeration(['reserve-trip']),atSimS:seconds,tripId:id,amountMinor:minor};
const immediateReserve=object(reservationFields),plannedReserve=object({...reservationFields,plannedDepartureSimS:seconds});
const reserve=(v:unknown,p='trip cash reservation'):ReturnType<typeof immediateReserve>&{plannedDepartureSimS?:number}=>
 Object.hasOwn(record(v,p),'plannedDepartureSimS')?plannedReserve(v,p):immediateReserve(v,p);
const settle=object({type:enumeration(['settle-trip']),atSimS:seconds,tripId:id});
const purchase=object({type:enumeration(['buy-energy']),atSimS:seconds,lotId:id});
const marketFee=object({type:enumeration(['market-fee']),atSimS:seconds,feeId:id,kind:enumeration(['capacity','consultant'])});
const writeoff=object({type:enumeration(['write-off-energy']),atSimS:seconds,reservationId:id});
const asset=object({type:enumeration(['acquire-asset']),atSimS:seconds,trainId:id});
const overhead=object({type:enumeration(['overhead']),atSimS:seconds,periodIndex:integer});
const payrollAccrual=object({type:enumeration(['accrue-payroll-arrears']),atSimS:seconds,periodIndex:integer});
const payrollPayment=object({type:enumeration(['pay-payroll-arrears']),atSimS:seconds,amountMinor:minor});
const fitWearLiner=object({type:enumeration(['fit-wear-liner']),atSimS:seconds,installId:id,trainId:id});
const service=object({type:enumeration(['maintenance']),atSimS:seconds,jobId:id});
const depreciation=object({type:enumeration(['depreciation']),atSimS:seconds,trainId:id,throughSimS:seconds});
const dispose=object({type:enumeration(['disposal']),atSimS:seconds,trainId:id});
const subsidy=object({type:enumeration(['subsidy']),atSimS:seconds,tripId:id});
const fine=object({type:enumeration(['fine']),atSimS:seconds,tripId:id});
const campaign=object({type:enumeration(['campaign']),atSimS:seconds,campaignId:id});
const reclassify=object({type:enumeration(['reclassify']),atSimS:seconds,from:expenseAccount,to:expenseAccount,amountMinor:minor,reasonId:id});
const reverse=object({type:enumeration(['reverse']),atSimS:seconds,targetCommandId:id,reasonId:id});
const yardUpgrade=object({type:enumeration(['yard-upgrade','yard-acquisition']),atSimS:seconds,eventId:id,yardId:id,costMinor:minor});
function action(v:unknown,path='action'){
  switch(record(v,path).type){
    case 'route-licence':return routeLicence(v,path);case 'equity-issue':return equityIssue(v,path);case 'equity-distribution':return equityDistribution(v,path);case 'advance':return advance(v,path);case 'borrow':return borrow(v,path);case 'repay':return repay(v,path);
    case 'reserve-trip':return reserve(v,path);case 'settle-trip':return settle(v,path);case 'buy-energy':return purchase(v,path);
    case 'market-fee':return marketFee(v,path);case 'write-off-energy':return writeoff(v,path);case 'acquire-asset':return asset(v,path);case 'overhead':return overhead(v,path);case 'accrue-payroll-arrears':return payrollAccrual(v,path);case 'pay-payroll-arrears':return payrollPayment(v,path);case 'maintenance':return service(v,path);case 'fit-wear-liner':return fitWearLiner(v,path);
    case 'depreciation':return depreciation(v,path);case 'disposal':return dispose(v,path);case 'subsidy':return subsidy(v,path);
    case 'fine':return fine(v,path);case 'campaign':return campaign(v,path);case 'reclassify':return reclassify(v,path);case 'reverse':return reverse(v,path);case 'yard-acquisition':case 'yard-upgrade':return yardUpgrade(v,path);
    default:return fail('unknown accounting action');
  }
}
const transaction=object({commandId:id,action,payloadSha256:sha256});
type Transaction=Decoded<typeof transaction>;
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
  entries:list(transaction,1,DOMAIN_MAX_LIST_SIZE),
});
const archiveShape=object({
  segments:list(archiveSegmentShape,0,DOMAIN_MAX_LIST_SIZE),
  totalArchivedCount:integer,
  tailSegmentSha256:sha256,
});
const bookV1=object({schemaVersion:version1,revision:integer,openingCashMinor:minor,startSimS:seconds,policy:financingPolicy,transactions:list(transaction,0,DOMAIN_MAX_LIST_SIZE)});
const bookV2=object({schemaVersion:version2,revision:integer,openingCashMinor:minor,startSimS:seconds,policy:financingPolicy,transactions:list(transaction,0,DOMAIN_MAX_LIST_SIZE),archive:archiveShape});
type Book=(Decoded<typeof bookV1>|Decoded<typeof bookV2>)&{archive?:DomainArchive<Transaction>};
const trustedAccountingBooks=new WeakSet<object>();
const book=(input:unknown,path='accounting book'):Book=>{
  if(input!==null&&typeof input==='object'&&trustedAccountingBooks.has(input))return input as Book;
  const r=record(input,path);
  return r.schemaVersion===2?bookV2(input,path):bookV1(input,path);
};
const versionShape={demand:integer,revenue:integer,energy:integer,operations:integer,incentives:integer};
const legacyVersions=object(versionShape),marketVersions=object({...versionShape,market:integer}),equityVersions=object({...versionShape,equity:integer}),combinedVersions=object({...versionShape,market:integer,equity:integer});
type SourceVersions=Decoded<typeof legacyVersions>&{market?:number;equity?:number;routes?:number;grid?:number};
const versions=(v:unknown,p='sources'):SourceVersions=>{const x=record(v,p);if(Object.hasOwn(x,'grid'))return object({...versionShape,...(Object.hasOwn(x,'market')?{market:integer}:{}),...(Object.hasOwn(x,'equity')?{equity:integer}:{}),...(Object.hasOwn(x,'routes')?{routes:integer}:{}),grid:integer})(v,p);if(Object.hasOwn(x,'routes'))return object({...versionShape,...(Object.hasOwn(x,'market')?{market:integer}:{}),...(Object.hasOwn(x,'equity')?{equity:integer}:{}),routes:integer})(v,p);return Object.hasOwn(x,'equity')?(Object.hasOwn(x,'market')?combinedVersions(v,p):equityVersions(v,p)):(Object.hasOwn(x,'market')?marketVersions(v,p):legacyVersions(v,p));};
export const decodeAccountingSourceVersions=versions;
const command=object({expectedRevision:integer,expectedSources:versions,commandId:id,action});
type Action=Decoded<typeof action>;
export type AccountingBook=ReadonlyTree<Book>;

export function allAccountingTransactions(input:AccountingBook):AccountingBook['transactions'][number][]{
  if(!input.archive||input.archive.segments.length===0)return [...input.transactions];
  const out:AccountingBook['transactions'][number][]=[];
  for(const seg of input.archive.segments)for(const tx of seg.entries)out.push(tx);
  for(const tx of input.transactions)out.push(tx);
  return out;
}
const bookCommandIndex=new WeakMap<object,{get(k:string):Transaction|undefined}>();
const bookAssetIndex=new WeakMap<object,{has(k:string):boolean}>();
export function findAccountingTransaction(input:AccountingBook,commandId:string):AccountingBook['transactions'][number]|undefined{
  let map=bookCommandIndex.get(input);
  if(!map){
    const m=new Map<string,Transaction>();
    if(input.archive)for(const seg of input.archive.segments)for(const tx of seg.entries)m.set(tx.commandId,tx as Transaction);
    for(const tx of input.transactions)m.set(tx.commandId,tx as Transaction);
    map=m;
    bookCommandIndex.set(input,map);
  }
  return map.get(commandId);
}
export function hasAccountingAsset(input:AccountingBook,trainId:string):boolean{
  const assets=bookAssetIndex.get(input);
  if(assets)return assets.has(trainId);
  if(input.archive)for(const seg of input.archive.segments)if(seg.entries.some(x=>x.action.type==='acquire-asset'&&x.action.trainId===trainId))return true;
  return input.transactions.some(x=>x.action.type==='acquire-asset'&&x.action.trainId===trainId);
}
/** Context is trusted authoritative aggregate state, not client-supplied receipts.
 * Caller must validate command authority and CAS all source revisions together
 * with the returned book (R34/R35/R39). Decoders validate every source history. */
export type AccountingSources={catalog:RollingStockCatalog;demand:unknown;revenue:unknown;energy:unknown;operations:unknown;incentives:unknown;market?:unknown;equity?:unknown;routes?:unknown;feeder?:{policy:ReturnType<typeof feederPolicy>;book:FeederStorage}};
const trustedMarketEnergyPairs=new WeakMap<object,WeakSet<object>>();
function sources(c:AccountingSources,includeViews=true){
  const d=decodeDemandBook(c.demand),r=decodeRevenueBook(c.revenue,d),e=decodeEnergyBook(c.energy),o=decodeOperatingBook(c.catalog,c.operations),i=decodeIncentiveBook(c.incentives,d,r);
  const m=c.market===undefined?null:decodeEnergyMarket(c.market),market=m?inspectEnergyMarket(m):null;
  if(market){
    const me=market.energy;
    const cached=trustedMarketEnergyPairs.get(me)?.has(e);
    if(!cached){
      if(!same(me,e))fail('market energy projection mismatch');
      let set=trustedMarketEnergyPairs.get(me);if(!set){set=new WeakSet();trustedMarketEnergyPairs.set(me,set);}
      set.add(e);
    }
  }
  if(!market&&hasEnergyCapacityUpgrade(e))fail('capacity upgrade requires market source');
  const eq=c.equity===undefined?null:decodeFictionalEquityBook(c.equity),equity=eq?inspectFictionalEquityBook(eq):null;
  if(eq&&eq.policy.companyId!==o.companyId)fail('equity company identity mismatch');
  const rb=c.routes===undefined?null:decodeLicensedRouteBook(c.routes),routes=rb?inspectLicensedRoutes(rb):null;
  if(rb&&rb.policy.companyId!==o.companyId)fail('route company identity mismatch');
  const g=c.feeder?decodeFeederStorage(c.feeder.book,c.feeder.policy):null;
  return {
    catalog:c.catalog,d,r,e,o,i,m,market,eq,equity,rb,routes,g,
    energy:null as ReturnType<typeof inspectEnergyBook>|null,
    energySummary:includeViews?inspectEnergySummary(e):null,
    operations:null as ReturnType<typeof inspectOperatingBook>|null,
    incentives:inspectIncentiveBook(i,d,r),
    versions:{demand:d.revision,revenue:r.revision,energy:e.revision,operations:o.revision,incentives:i.revision,...(m?{market:m.revision}:{}),...(eq?{equity:eq.revision}:{}),...(rb?{routes:rb.revision}:{}),...(g?.history.length?{grid:g.history.length}:{})},
  };
}
type Sources=ReturnType<typeof sources>;
type Leg={accountId:Account;debitMinor:string;creditMinor:string;currency:'INR'};
type AssetRuntime={basis:bigint;accumulated:bigint;disposed:boolean};
type LotRuntime={cost:bigint;quantity:bigint;usedCost:bigint;usedQuantity:bigint};
type Flow='operating'|'investing'|'financing';
const key=(...xs:(string|number)[])=>JSON.stringify(xs);
type FinancialSnapshot={atSimS:number;availableCashMinor:string;reservedCashMinor:string;activeReservations:number;payoffAdjustedEquityMinor:string;overdueLoans:number;payrollPayableMinor?:string};
type FinancialPoint={revision:number;commandId:string;type:Action['type'];before:FinancialSnapshot;after:FinancialSnapshot;repaymentClosed:boolean|null};
function firstIndex<T>(rows:readonly T[],identity:(row:T)=>string|undefined){
  const result=new Map<string,T>();for(const row of rows){const k=identity(row);if(k!==undefined&&!result.has(k))result.set(k,row);}return result;
}
class CowSet{
  readonly base?:Set<string>;
  readonly parent?:CowSet;
  readonly local:Set<string>;
  readonly depth:number;
  constructor(parent?:CowSet,initial?:Set<string>){
    if(parent){this.parent=parent;this.depth=parent.depth+1;this.local=new Set();}
    else{this.base=initial??new Set();this.depth=0;this.local=this.base;}
  }
  has(k:string):boolean{
    let cur:CowSet|undefined=this;
    while(cur){
      if(cur.local.has(k))return true;
      cur=cur.parent;
    }
    return false;
  }
  add(k:string){this.local.add(k);}
  flatten():CowSet{
    if(this.depth===0)return this;
    const layers:Set<string>[]=[];
    let cur:CowSet|undefined=this;
    while(cur){layers.push(cur.local);cur=cur.parent;}
    const out=new Set<string>();
    for(let i=layers.length-1;i>=0;i--)for(const v of layers[i])out.add(v);
    return new CowSet(undefined,out);
  }
}
class CowMap<K,V>{
  readonly base?:Map<K,V>;
  readonly parent?:CowMap<K,V>;
  readonly local:Map<K,V>;
  readonly depth:number;
  size:number;
  constructor(parent?:CowMap<K,V>,initial?:Map<K,V>,size?:number){
    if(parent){this.parent=parent;this.depth=parent.depth+1;this.local=new Map();this.size=parent.size;}
    else{this.base=initial??new Map();this.depth=0;this.local=this.base;this.size=size??this.base.size;}
  }
  get(k:K):V|undefined{
    let cur:CowMap<K,V>|undefined=this;
    while(cur){
      if(cur.local.has(k))return cur.local.get(k);
      cur=cur.parent;
    }
    return undefined;
  }
  has(k:K):boolean{
    let cur:CowMap<K,V>|undefined=this;
    while(cur){
      if(cur.local.has(k))return true;
      cur=cur.parent;
    }
    return false;
  }
  set(k:K,v:V){
    if(!this.has(k))this.size++;
    this.local.set(k,v);
  }
  flatten(cloneVal?:(v:V)=>V):CowMap<K,V>{
    if(this.depth===0)return this;
    const layers:Map<K,V>[]=[];
    let cur:CowMap<K,V>|undefined=this;
    while(cur){layers.push(cur.local);cur=cur.parent;}
    const out=new Map<K,V>();
    for(let i=layers.length-1;i>=0;i--)for(const [k,v] of layers[i])out.set(k,cloneVal?cloneVal(v):v);
    return new CowMap(undefined,out,out.size);
  }
  toMap():Map<K,V>{
    return this.flatten().base!;
  }
}
type PendingViewMeta={
  revBook:RevenueBook;pendingTripIds:Set<string>;
  enBook:EnergyBook;pendingEnResIds:Set<string>;
  opBook:OperatingBook;opReceiptLen:number;pendingOpKeys:Map<string,string>;
  incBook:IncentiveBook;incReceiptLen:number;pendingIncKeys:Set<string>;
  verifiedOpBook:OperatingBook|null;
  unsyncedClaims:string[];
  unsyncedAssetIds:string[];
};
type ReplaySeed={
  catalog:RollingStockCatalog;
  liquidity:ReturnType<typeof createLiquidityReplay>;
  balances:Map<Account,bigint>;
  journalChunks:(readonly JournalEntry[])[];
  claims:CowSet;
  commands:CowMap<string,Transaction>;
  reversible:Map<string,{from:Expense;to:Expense;amount:bigint;reversed:boolean}>;
  assets:CowMap<string,AssetRuntime>;
  lots:CowMap<string,LotRuntime>;
  energyInventorySum:bigint;
  activeBasisSum:bigint;
  activeAccumulatedSum:bigint;
  flows:Record<Flow,{in:bigint;out:bigint}>;
  now:number;
  initial:FinancialSnapshot;
  timelineChunks:(readonly FinancialPoint[])[];
  depTrackedAll:boolean;
  reserveDeps:CowMap<string,unknown[]>;
  sources:{d:DemandBook;r:RevenueBook;e:EnergyBook;o:OperatingBook;i:IncentiveBook;m:Sources['m'];eq:Sources['eq'];rb:Sources['rb'];g:Sources['g']};
  pendingMeta?:PendingViewMeta;
};
// Only fully authenticated process-local workspaces enter this cache. Exact
// complete source/book Merkle digests bind every source/book; no caller revision
// or imported projection can authorize continuation. A child always forks private state.
const replayContinuations=new WeakMap<RollingStockCatalog,Map<string,ReplaySeed>>();
const dependencyContinuations=new WeakMap<RollingStockCatalog,Map<string,{footprint:string;seed:ReplaySeed}>>();

function reserveDepTuple(c:Pick<Sources,'d'|'r'|'e'>,tripId:string){
  const t=findDemandTrip(c.d,tripId),r=findRevenueRecord(c.r,tripId),er=findEnergyReservation(c.e,tripId),b=findEnergyReserveEvent(c.e,tripId);
  return [t?.dispatchSimS??null,r?.terms??null,r?.binding??null,er?.allocations??null,b?.type==='reserve'&&b.planSha256?b:null];
}
function matchesIncrementalSources(seed:ReplaySeed,c:Sources):boolean{
  if(!seed.depTrackedAll||seed.catalog!==c.catalog)return false;
  if(c.eq!==seed.sources.eq||c.rb!==seed.sources.rb)return false;
  if(c.g!==seed.sources.g){
    const old=seed.sources.g;
    if(!old||!c.g||c.g.history.length!==old.history.length+1||old.history.some((r,i)=>r!==c.g!.history[i]))return false;
  }
  if(c.m!==seed.sources.m){
    if(!seed.sources.m||!c.m)return false;
    if(seed.sources.m.config.procurementPolicy||c.m.config.procurementPolicy){
      const mPrev=inspectEnergyMarket(seed.sources.m).procurement?.fees,mCurr=c.market?.procurement?.fees;
      if(!mPrev&&!mCurr){}
      else if(mPrev&&mCurr&&mPrev.length<=mCurr.length){
        for(let fi=0;fi<mPrev.length;fi++){
          const pf=mPrev[fi],cf=mCurr[fi];
          if(pf.kind!==cf.kind||pf.id!==cf.id||(seed.claims.has(key('market-fee',pf.kind,pf.id))&&!same(pf,cf)))return false;
        }
      }else return false;
    }
  }
  if(c.i!==seed.sources.i){
    const iDiff=diffIncentiveSince(seed.sources.i,c.i);
    if(!iDiff)return false;
    for(const ev of iDiff){
      const k2=ev.type==='subsidy'?key('subsidy',ev.tripId):ev.type==='inspection'?key('fine',ev.tripId):key('campaign',ev.campaign.id);
      if(seed.claims.has(k2))return false;
    }
  }
  const dDiff=diffDemandSince(seed.sources.d,c.d);
  if(dDiff===null)return false;
  const rDiff=diffRevenueSince(seed.sources.r,c.r);
  if(rDiff===null)return false;
  const eDiff=diffEnergySince(seed.sources.e,c.e);
  if(eDiff===null)return false;
  const oDiff=diffOperatingSince(c.catalog,seed.sources.o,c.o);
  if(oDiff===null)return false;
  const touchedTrips=new Set<string>();
  for(const tid of dDiff)touchedTrips.add(tid);
  for(const tid of rDiff)touchedTrips.add(tid);
  for(const ev of eDiff){
    if(ev.type==='reserve'||ev.type==='close')touchedTrips.add(ev.reservationId);
    else if(ev.type==='purchase'){if(seed.claims.has(key('energy-lot',ev.lotId)))return false;}
    else return false;
  }
  for(const ev of oDiff){
    if(ev.type==='trip')touchedTrips.add(ev.trip.tripId);
    else if(ev.type==='configure-maintenance'){if(seed.claims.has(key('asset',ev.trainId)))return false;}
    else if(ev.type==='depreciate'){if(seed.claims.has(key('depreciation',ev.trainId,ev.atSimS)))return false;}
    else if(ev.type==='dispose'){if(seed.claims.has(key('disposal',ev.trainId,ev.atSimS)))return false;}
    else if(ev.type==='overhead'){if(seed.claims.has(key('overhead',ev.period.periodIndex)))return false;}
    else if(ev.type==='fit-wear-liner'){if(seed.claims.has(key('fit-wear-liner',ev.installId)))return false;}
    else if(ev.type==='service-start'){if(seed.claims.has(key('maintenance',ev.jobId)))return false;}
    else if(ev.type==='assign-duty'||ev.type==='cancel-duty'||ev.type==='service-complete'||ev.type==='hire-staff'||ev.type==='fire-staff'){/* does not alter existing settled accounting evidence */}
    else return false;
  }
  for(const tid of touchedTrips){
    if(seed.claims.has(key('trip',tid))||seed.claims.has(key('energy-writeoff',tid)))return false;
    if(seed.claims.has(key('reserve',tid))){
      const priorDep=seed.reserveDeps.get(tid);
      if(!priorDep||!same(priorDep,reserveDepTuple(c,tid)))return false;
    }
  }
  return true;
}
async function dependencyFootprint(s:Book,c:Sources):Promise<string|null>{
  const txs=allAccountingTransactions(s);
  const rows:unknown[]=[];
  for(const {action:a} of txs){
    if(a.type==='advance'||a.type==='borrow'||a.type==='repay'||a.type==='pay-payroll-arrears'||a.type==='reclassify'||a.type==='reverse'||a.type==='yard-upgrade'||a.type==='yard-acquisition')rows.push([]);
    else if(a.type==='acquire-asset')rows.push([findOperatingOpening(c.catalog,c.o,a.trainId)??null,findOperatingConfigEvent(c.catalog,c.o,a.trainId)??null]);
    else if(a.type==='buy-energy'){const l=findEnergyLotView(c.e,a.lotId);rows.push(l?[l.lot.id,l.lot.energy.unit,l.originalQuantity,l.originalCostMinor,l.source]:null);}
    else if(a.type==='reserve-trip')rows.push(reserveDepTuple(c,a.tripId));
    else if(a.type==='settle-trip'){const b=findEnergyCloseEvent(c.e,a.tripId);rows.push([findDemandTrip(c.d,a.tripId)??null,findRevenueRecord(c.r,a.tripId)??null,findEnergyReservation(c.e,a.tripId)??null,b?.type==='close'&&b.planSha256?b:null,findOperatingTripReceipt(c.catalog,c.o,a.tripId)??null,findOperatingTripEvent(c.catalog,c.o,a.tripId)??null,...(c.g?[findFeederSettlement(c.g,a.tripId)??null]:[])]);}
    else if(a.type==='depreciation')rows.push(findOperatingDepreciationReceipt(c.catalog,c.o,a.trainId,a.throughSimS)??null);
    else if(a.type==='disposal')rows.push(findOperatingDisposalReceipt(c.catalog,c.o,a.trainId)??null);
    else if(a.type==='overhead'||a.type==='accrue-payroll-arrears')rows.push(findOperatingOverheadReceipt(c.catalog,c.o,a.periodIndex)??null);
    else if(a.type==='fit-wear-liner')rows.push(findTrainWearLiner(c.catalog,c.o,a.trainId));
    else if(a.type==='maintenance')rows.push(findOperatingServiceStartReceipt(c.catalog,c.o,a.jobId)??null);
    else return null;
  }
  return merkleHash(rows);
}
async function continuationKey(s:Book,c:Sources){
  return (await merkleHash(s))+':'+(await merkleHash([c.d,c.r,c.e,c.o,c.i,c.m,c.eq,c.rb,...(c.g?[c.g]:[])]));
}
const trustedReplayByBook=new WeakMap<object,ReplaySeed>();
function replaySourcesMatch(a:ReplaySeed['sources'],b:Sources){
  return a.d===b.d&&a.r===b.r&&a.e===b.e&&a.o===b.o&&a.i===b.i&&a.m===b.m&&a.eq===b.eq&&a.rb===b.rb&&a.g===b.g;
}
async function replay(s:Book,c:Sources,append?:{commandId:string;action:Action},captureTimeline=true,needView=true,precomputed?:{bookEvidence:string;sourcesEvidence:string;directSeed?:ReplaySeed}){
  const finishProfile=beginRailwayProfile('accounting.replay');
  try {
  const endPre=beginRailwayProfile('accounting.replay.precheck');
  const archivedCount=s.archive?s.archive.totalArchivedCount:0;
  const totalTxCount=archivedCount+s.transactions.length;
  if(s.revision!==totalTxCount)fail('revision mismatch');
  const direct=precomputed?.directSeed;
  const bookEvidence=direct?'':(precomputed?.bookEvidence??await merkleHash(s));
  const sourcesEvidence=direct?'':(precomputed?.sourcesEvidence??await merkleHash([c.d,c.r,c.e,c.o,c.i,c.m,c.eq,c.rb,...(c.g?[c.g]:[])]));
  const continuationEvidence=direct?'':(bookEvidence+':'+sourcesEvidence);
  let seed:ReplaySeed|undefined=direct;
  if(!seed){
    const continuations=replayContinuations.get(c.catalog);
    seed=continuations?.get(continuationEvidence);
    if(!seed){
      const prior=dependencyContinuations.get(c.catalog)?.get(bookEvidence);
      if(prior){
        if(matchesIncrementalSources(prior.seed,c)){seed=prior.seed;const end=beginRailwayProfile('accounting.authenticatedDependencyContinuation');end();}
        else if(await dependencyFootprint(s,c)===prior.footprint){seed=prior.seed;const end=beginRailwayProfile('accounting.authenticatedDependencyContinuation');end();}
      }
    }
  }else{
    const end=beginRailwayProfile('accounting.authenticatedContinuation');end();
    if(direct&&!replaySourcesMatch(direct.sources,c)){
      const endDep=beginRailwayProfile('accounting.authenticatedDependencyContinuation');endDep();
    }
  }
  endPre();
  if(!seed&&s.schemaVersion===2)verifyDomainArchive(s.archive);
  const allTx=seed?null:allAccountingTransactions(s);
  const needFullIndex=!seed&&totalTxCount>16;
  let tripIndex:Map<string,DemandBook['trips'][number]>|null=null;
  let revenueIndex:Map<string,RevenueBook['records'][number]>|null=null;
  let energyIndex:Map<string,ReturnType<typeof inspectEnergyBook>['reservations'][number]>|null=null;
  let lotIndex:Map<string,ReturnType<typeof inspectEnergyBook>['lots'][number]>|null=null;
  let ownedIndex:Map<string,OperatingBook['opening'][number]>|null=null;
  let configurationIndex:Map<string,OperatingBook['events'][number]>|null=null;
  let operatingTripIndex:Map<string,ReturnType<typeof inspectOperatingBook>['receipts'][number]>|null=null;
  let operatingTripEventIndex:Map<string,OperatingBook['events'][number]>|null=null;
  let boundReserveIndex:Map<string,EnergyBook['events'][number]>|null=null;
  let boundCloseIndex:Map<string,EnergyBook['events'][number]>|null=null;
  let depreciationIndex:Map<string,ReturnType<typeof inspectOperatingBook>['receipts'][number]>|null=null;
  let disposalIndex:Map<string,ReturnType<typeof inspectOperatingBook>['receipts'][number]>|null=null;
  if(needFullIndex){
    const indexEnd=beginRailwayProfile('accounting.sourceIndex');
    const enView=c.energy??inspectEnergyBook(c.e),opReceipts=c.operations?c.operations.receipts:allOperatingReceipts(c.catalog,c.o);
    const opEvents=allOperatingEvents(c.o),enEvents=allEnergyEventsSnapshot(c.e);
    tripIndex=firstIndex(allDemandTrips(c.d),x=>x.tripId);revenueIndex=firstIndex(allRevenueRecords(c.r),x=>x.terms.tripId);
    energyIndex=firstIndex(enView.reservations,x=>x.id);lotIndex=firstIndex(enView.lots,x=>x.lot.id);
    ownedIndex=firstIndex(c.o.opening,x=>x.train.id);configurationIndex=firstIndex(opEvents,x=>x.type==='configure-maintenance'?x.trainId:undefined);
    operatingTripIndex=firstIndex(opReceipts,x=>x.type==='trip'?x.tripId:undefined);operatingTripEventIndex=firstIndex(opEvents,x=>x.type==='trip'?x.trip.tripId:undefined);
    boundReserveIndex=firstIndex(enEvents,x=>x.type==='reserve'?x.reservationId:undefined);boundCloseIndex=firstIndex(enEvents,x=>x.type==='close'?x.reservationId:undefined);
    depreciationIndex=firstIndex(opReceipts,x=>x.type==='depreciation'?key(x.trainId,x.throughSimS):undefined);disposalIndex=firstIndex(opReceipts,x=>x.type==='disposal'?x.trainId:undefined);
    indexEnd();
  }
  const liquidity=seed?seed.liquidity.fork():createLiquidityReplay(s.openingCashMinor,s.startSimS,s.policy);
  const balances=new Map<Account,bigint>(accounts.map(a=>[a,0n]));
  const journalChunks:(readonly JournalEntry[])[]=seed?[...seed.journalChunks]:[];
  const newJournalEntries:JournalEntry[]=[];
  let claims=seed?new CowSet(seed.claims):new CowSet();
  let commands=seed?new CowMap<string,Transaction>(seed.commands):new CowMap<string,Transaction>();
  const reversible=new Map<string,{from:Expense;to:Expense;amount:bigint;reversed:boolean}>();
  let assets=seed?new CowMap<string,AssetRuntime>(seed.assets):new CowMap<string,AssetRuntime>();
  let lots=seed?new CowMap<string,LotRuntime>(seed.lots):new CowMap<string,LotRuntime>();
  const touchAsset=(id:string):AssetRuntime|undefined=>{
    if(assets.local.has(id))return assets.local.get(id);
    const orig=assets.get(id);
    if(!orig)return undefined;
    const c2={...orig};assets.local.set(id,c2);return c2;
  };
  const touchLot=(id:string):LotRuntime|undefined=>{
    if(lots.local.has(id))return lots.local.get(id);
    const orig=lots.get(id);
    if(!orig)return undefined;
    const c2={...orig};lots.local.set(id,c2);return c2;
  };
  let energyInventorySum=seed?seed.energyInventorySum:0n;
  let activeBasisSum=seed?seed.activeBasisSum:0n;
  let activeAccumulatedSum=seed?seed.activeAccumulatedSum:0n;
  const flows:Record<Flow,{in:bigint;out:bigint}>={operating:{in:0n,out:0n},investing:{in:0n,out:0n},financing:{in:0n,out:0n}};
  let now=seed?.now??Number(s.startSimS);
  const newTransactions:Transaction[]=[];
  let depTrackedAll=seed?seed.depTrackedAll:true;
  let reserveDeps=seed?new CowMap<string,unknown[]>(seed.reserveDeps):new CowMap<string,unknown[]>();
  if(seed){
    for(const [k,v] of seed.balances)balances.set(k,v);
    for(const [k,v] of seed.reversible)reversible.set(k,{...v});
    for(const k of ['operating','investing','financing'] as const)flows[k]={...seed.flows[k]};
    const end=beginRailwayProfile('accounting.authenticatedContinuation');end();
  }
  const balance=(a:Account)=>balances.get(a)!;
  function post(legs:Leg[],dr:Account,cr:Account,n:bigint){
    if(n===0n)return;
    const x=money(n);legs.push({accountId:dr,debitMinor:x,creditMinor:'0',currency:'INR'},{accountId:cr,debitMinor:'0',creditMinor:x,currency:'INR'});
    balances.set(dr,balance(dr)+n);balances.set(cr,balance(cr)-n);
  }
  if(!seed&&s.openingCashMinor!=='0'){
    const legs:Leg[]=[];post(legs,'cash','opening-equity',BigInt(s.openingCashMinor));
    newJournalEntries.push(freezeView(decodeJournalEntry({eventId:'r29-opening',commandId:'r29-opening',simTimeS:now,postings:legs,payloadSha256:await digest({openingCashMinor:s.openingCashMinor,startSimS:s.startSimS,policy:s.policy})})) as JournalEntry);
  }
  const timelineChunks:(readonly FinancialPoint[])[]=seed?[...seed.timelineChunks]:[];
  const newTimelinePoints:FinancialPoint[]=[];
  const authentication:Promise<void>[]=[];
  async function authenticate(){
    if(!authentication.length)return;
    const end=beginRailwayProfile('accounting.authenticateBatch');
    try{await Promise.all(authentication.splice(0));}finally{end();}
  }
  function snapshot(l:ReturnType<ReturnType<typeof createLiquidityReplay>['summary']>):FinancialSnapshot{
    const carryingEquity=balance('cash')+balance('energy-inventory')+balance('train-assets')+balance('accumulated-depreciation')+balance('loan-principal')+balance('interest-payable')+balance('payroll-payable');
    return {atSimS:l.simTimeS,availableCashMinor:l.availableCashMinor,reservedCashMinor:l.reservedCashMinor,activeReservations:l.activeReservations,payoffAdjustedEquityMinor:signed(carryingEquity+BigInt(l.totalDebtMinor)-BigInt(l.totalPayoffMinor)),overdueLoans:l.overdueLoans,...(balance('payroll-payable')?{payrollPayableMinor:money(-balance('payroll-payable'))}:{})};
  }
  const initial=seed?.initial??snapshot(liquidity.summary());
  const newClaims:string[]=[];
  const touchedAssetIds=new Set<string>();
  const rows:(Pick<Transaction,'commandId'|'action'>&{payloadSha256:string|null})[]=seed?(append?[{...append,payloadSha256:null}]:[]):[...(allTx!),...(append?[{...append,payloadSha256:null}]:[])];
  const baseIdx=seed?totalTxCount:0;
  for(let k=0;k<rows.length;k++){
    const idx=baseIdx+k;
    const row=rows[k],a=row.action;
    if(a.type==='equity-issue'||a.type==='equity-distribution'||a.type==='route-licence')await authenticate();
    if(row.commandId==='r29-opening'||commands.has(row.commandId))fail('duplicate or reserved command ID');
    if(a.atSimS<now)fail('accounting time reversed');now=a.atSimS;
    const legs:Leg[]=[],evidence:unknown[]=[];
    let serial=0;
    function use(...parts:(string|number)[]){const k2=key(...parts);if(claims.has(k2))fail('source already recognized');claims.add(k2);newClaims.push(k2);}
    function at(t:number){if(now<t)fail('recognition before source event');}
    function liquid(event:unknown){
      const delta=liquidity.append({expectedRevision:liquidity.revision(),commandId:'r29-'+idx+'-'+serial++,event});
      for(const r of delta)if(r.type==='interest')post(legs,'interest','interest-payable',BigInt(r.interestExpenseMinor));
      return delta;
    }
    function cashIn(account:Account,n:bigint,category:'earned-revenue'|'subsidy'|'fine'|'resale'|'equity',flow:Flow='operating'){
      if(!n)return;
      liquid({type:'receipt',atSimS:now,sourceId:'r29-in-'+idx+'-'+serial,category,amountMinor:money(n)});
      post(legs,'cash',account,n);flows[flow].in+=n;
    }
    function cashOut(account:Account,n:bigint,flow:Flow='operating'){
      if(!n)return;
      liquid({type:'expense',atSimS:now,sourceId:'r29-out-'+idx+'-'+serial,amountMinor:money(n)});
      post(legs,account,'cash',n);flows[flow].out+=n;
    }
    liquid({type:'advance',atSimS:now});
    const before=captureTimeline?snapshot(liquidity.summary()):null;
    if(a.type==='advance'){}
    else if(a.type==='equity-issue'){
      use('equity-issue',a.eventId);
      const source=c.eq??fail('missing fictional equity source'),event=source.events.find(e=>e.eventId===a.eventId),r=c.equity?.receipts.find(e=>e.eventId===a.eventId);
      if(!event||event.type!=='issue'||!r||r.type!=='issue')return fail('missing equity issuance receipt');
      const snap=snapshot(liquidity.summary()),b=event.basis;
      const priorEquity=balance('cash')+balance('energy-inventory')+balance('train-assets')+balance('accumulated-depreciation')+balance('loan-principal')+balance('interest-payable')+balance('payroll-payable');
      if(event.atSimS!==now||b.accountingRevision!==idx||b.bookEquityMinor!==signed(priorEquity)||b.payoffEquityMinor!==snap.payoffAdjustedEquityMinor||b.availableCashMinor!==snap.availableCashMinor||b.overdueLoans!==snap.overdueLoans)fail('equity issuance basis mismatch');
      const prefixTxs=allPrefixTxs(s,commands.toMap(),idx);
      if(b.accountingSha256!==await digest({...s,schemaVersion:1,revision:idx,transactions:prefixTxs}))fail('equity issuance opening digest mismatch');
      evidence.push(source.policy,event,r);
      cashIn('issued-equity',BigInt(r.companyContributionMinor),'equity','financing');
    }else if(a.type==='equity-distribution'){
      use('equity-distribution',a.eventId);
      const source=c.eq??fail('missing dividend equity source'),event=source.events.find(e=>e.eventId===a.eventId);
      const receipt=c.equity?.dividends?.find(x=>x.eventId===a.eventId);
      if(event?.type!=='dividend'||!receipt)return fail('missing dividend ownership evidence');
      const snap=snapshot(liquidity.summary()),b=event.basis,l=liquidity.summary();
      const priorProfit=revenueAccounts.reduce((n,k)=>n-balance(k),0n)-expenseAccounts.reduce((n,k)=>n+balance(k),0n)-nonOperatingAccounts.reduce((n,k)=>n+balance(k),0n);
      if(event.atSimS!==now||b.accountingRevision!==idx||b.availableCashMinor!==snap.availableCashMinor||b.payoffEquityMinor!==snap.payoffAdjustedEquityMinor||snap.overdueLoans||snap.payrollPayableMinor)fail('dividend basis mismatch');
      const prefixTxs=allPrefixTxs(s,commands.toMap(),idx);
      if(b.accountingSha256!==await digest({...s,schemaVersion:1,revision:idx,transactions:prefixTxs}))fail('dividend opening digest mismatch');
      const near=inspectLoanServicingAt(liquidity.snapshot(),now+Math.min(DIVIDEND_PERIOD_S,Number.MAX_SAFE_INTEGER-now));
      const reserve=near.loans.reduce((n,l)=>n+BigInt(l.paymentDueMinor),BigInt(source.policy.minAvailableCashMinor));
      if(a.reserveMinor!==String(reserve))fail('dividend cash reserve mismatch');
      const cap=dividendLimit({availableMinor:snap.availableCashMinor,reserveMinor:a.reserveMinor,profitMinor:String(priorProfit),paidMinor:String(balance('dividends-paid')),payoffEquityMinor:snap.payoffAdjustedEquityMinor,unpostedInterestMinor:String(BigInt(l.totalPayoffMinor)-BigInt(l.totalDebtMinor))});
      if(BigInt(receipt.amountMinor)>BigInt(cap))fail('dividend exceeds distributable amount');
      evidence.push(source.policy,event,receipt);
      cashOut('dividends-paid',BigInt(receipt.amountMinor),'financing');
    }else if(a.type==='borrow'){
      liquid(a);const n=BigInt(a.principalMinor);post(legs,'cash','loan-principal',n);flows.financing.in+=n;
    }else if(a.type==='repay'){
      const r=liquid(a).find(x=>x.type==='repay')??fail('missing repayment receipt');
      if(r.type!=='repay')return fail('invalid repayment receipt');
      const p=BigInt(r.principalPaidMinor),i=BigInt(r.interestPaidMinor);
      post(legs,'loan-principal','cash',p);post(legs,'interest-payable','cash',i);flows.financing.out+=p;flows.operating.out+=i;
    }else if(a.type==='reserve-trip'||a.type==='settle-trip'){
      const t=(tripIndex?tripIndex.get(a.tripId):findDemandTrip(c.d,a.tripId))??fail('unknown demand trip');
      const r=(revenueIndex?revenueIndex.get(a.tripId):findRevenueRecord(c.r,a.tripId))??fail('missing revenue terms');
      const er=(energyIndex?energyIndex.get(a.tripId):findEnergyReservation(c.e,a.tripId))??fail('missing energy reservation');
      if(a.type==='reserve-trip'){
        if((a.plannedDepartureSimS??now)!==t.dispatchSimS||(a.plannedDepartureSimS!==undefined&&a.plannedDepartureSimS<=now))fail('reservation must match the immediate or locked future dispatch time');
        if(row.payloadSha256===null&&(t.status!=='reserved'||r.closed||er.closed))fail('new reservation requires active source reservations');
        use('reserve',a.tripId);evidence.push(r.terms,r.binding,er.allocations);
        const bound=boundReserveIndex?boundReserveIndex.get(a.tripId):findEnergyReserveEvent(c.e,a.tripId);
        if(bound?.type==='reserve'&&bound.planSha256)evidence.push(bound);
        if(depTrackedAll)reserveDeps.set(a.tripId,[t.dispatchSimS,r.terms,r.binding,er.allocations,bound?.type==='reserve'&&bound.planSha256?bound:null]);
        liquid({type:'reserve',atSimS:now,reservationId:a.tripId,amountMinor:a.amountMinor});
      }else{
        use('trip',a.tripId);
        const closed=r.closed??fail('trip revenue not settled'),en=er.closed??fail('energy not reconciled');
        const op=operatingTripIndex?operatingTripIndex.get(a.tripId):findOperatingTripReceipt(c.catalog,c.o,a.tripId);
        evidence.push(r,er);
        const bound=boundCloseIndex?boundCloseIndex.get(a.tripId):findEnergyCloseEvent(c.e,a.tripId);
        if(bound?.type==='close'&&bound.planSha256)evidence.push(bound);
        if(t.status==='released'){
          if(closed.evidence.arrivalSimS!==null)fail('cancellation sources mismatch');
          if(en.outcome==='released'&&!op){
            liquid({type:'close',atSimS:now,reservationId:a.tripId,outcome:'released',actualMinor:'0'});
          }else{
            const oe=operatingTripEventIndex?operatingTripEventIndex.get(a.tripId):findOperatingTripEvent(c.catalog,c.o,a.tripId);
            if(en.outcome!=='consumed'||!op||op.type!=='trip'||!oe||oe.type!=='trip')return fail('partial cancellation sources mismatch');
            if(oe.trip.departureSimS!==t.dispatchSimS||oe.trip.arrivalSimS!==now||oe.trip.settledAtSimS!==now||!same(oe.trip.stopIds,t.stopIds)||BigInt(oe.trip.distanceM)>=r.terms.segmentDistancesM.reduce((n,x)=>n+BigInt(x),0n))fail('invalid partial cancellation evidence');
            const tr=assets.get(op.trainId);if(!tr||tr.disposed)fail('train asset not registered or disposed');
            evidence.push(op,oe);
            const costs:[Expense,bigint][]=[['track',BigInt(op.trackMinor)],['terminal',BigInt(op.terminalMinor)],['crew',BigInt(op.crewMinor)]];
            const actual=costs.reduce((n,x)=>n+x[1],0n);
            liquid({type:'close',atSimS:now,reservationId:a.tripId,outcome:'settled',actualMinor:money(actual)});
            for(const [account,n] of costs)post(legs,account,'cash',n);
            flows.operating.out+=actual;
            for(const x of en.consumed){
              const l=touchLot(x.lotId)??fail('consumed lot not purchased in journal');
              l.usedCost+=BigInt(x.costMinor);l.usedQuantity+=BigInt(x.quantity);
              if(l.usedCost>l.cost||l.usedQuantity>l.quantity)fail('inventory consumption exceeds carrying lot');
              energyInventorySum-=BigInt(x.costMinor);
            }
            post(legs,'energy-expense','energy-inventory',BigInt(en.totalCostMinor));
          }
        }else{
          if((t.status!=='served'&&t.status!=='partial')||en.outcome!=='consumed'||!op||op.type!=='trip'||closed.evidence.arrivalSimS===null)return fail('trip sources not completed');
          const oe=operatingTripEventIndex?operatingTripEventIndex.get(a.tripId):findOperatingTripEvent(c.catalog,c.o,a.tripId);
          if(!oe||oe.type!=='trip')return fail('missing operating event');
          const totalDistance=r.terms.segmentDistancesM.reduce((n,x)=>n+BigInt(x),0n),actualDistance=BigInt(oe.trip.distanceM);
          if(oe.trip.departureSimS!==t.dispatchSimS||oe.trip.arrivalSimS!==closed.evidence.arrivalSimS)fail('trip identity or distance mismatch');
          if(t.status==='served'){
            if(!same(oe.trip.stopIds,t.stopIds)||actualDistance!==totalDistance)fail('trip identity or distance mismatch');
          }else{
            const reached=t.delivery?.stopIndex??fail('missing partial delivery evidence');
            const minimum=r.terms.segmentDistancesM.slice(0,reached).reduce((n,x)=>n+BigInt(x),0n);
            if(actualDistance<minimum||actualDistance>totalDistance)fail('partial delivery exceeds actual operating distance');
            let lastReached=0,distance=0n;
            for(const m of r.terms.segmentDistancesM){distance+=BigInt(m);if(distance<=actualDistance)lastReached++;}
            if(!same(oe.trip.stopIds,t.stopIds)&&!same(oe.trip.stopIds,t.stopIds.slice(0,lastReached+1)))fail('partial operating stops mismatch');
            if(oe.trip.terminals.some(x=>x.stopIndex>lastReached))fail('partial terminal charge beyond reached stops');
          }
          at(oe.trip.settledAtSimS);evidence.push(op,oe);
          const tr=assets.get(op.trainId);if(!tr||tr.disposed)fail('train asset not registered or disposed');
          const z=closed.totals;
          cashIn('passenger-revenue',BigInt(z.passengerGrossMinor),'earned-revenue');
          cashIn('cargo-revenue',BigInt(z.cargoGrossMinor),'earned-revenue');
          const costs:[Expense,bigint][]=[['track',BigInt(op.trackMinor)],['terminal',BigInt(op.terminalMinor)],['crew',BigInt(op.crewMinor)],['refund',BigInt(z.passengerRefundMinor)],['delay',BigInt(z.delayPenaltyMinor)]];
          const actual=costs.reduce((n,x)=>n+x[1],0n);
          liquid({type:'close',atSimS:now,reservationId:a.tripId,outcome:'settled',actualMinor:money(actual)});
          for(const [account,n] of costs)post(legs,account,'cash',n);
          flows.operating.out+=actual;
          for(const x of en.consumed){
            const l=touchLot(x.lotId)??fail('consumed lot not purchased in journal');
            l.usedCost+=BigInt(x.costMinor);l.usedQuantity+=BigInt(x.quantity);
            if(l.usedCost>l.cost||l.usedQuantity>l.quantity)fail('inventory consumption exceeds carrying lot');
            energyInventorySum-=BigInt(x.costMinor);
          }
          post(legs,'energy-expense','energy-inventory',BigInt(en.totalCostMinor));
        }
        const exported=c.g?findFeederSettlement(c.g,a.tripId):undefined;
        if(exported){
          if(exported.settledAtSimS!==now||en.outcome!=='consumed')fail('grid export does not match the settled traction event');
          evidence.push(exported);
          cashIn('grid-export-revenue',BigInt(exported.exportCreditMinor),'earned-revenue');
        }
      }
    }else if(a.type==='buy-energy'){
      use('energy-lot',a.lotId);
      const l=(lotIndex?lotIndex.get(a.lotId):findEnergyLotView(c.e,a.lotId))??fail('unknown energy lot');
      evidence.push({id:l.lot.id,unit:l.lot.energy.unit,quantity:l.originalQuantity,cost:l.originalCostMinor,source:l.source});
      const n=BigInt(l.originalCostMinor);
      cashOut('energy-inventory',n);lots.set(a.lotId,{cost:n,quantity:BigInt(l.originalQuantity),usedCost:0n,usedQuantity:0n});
      energyInventorySum+=n;
    }else if(a.type==='route-licence'){
      use('route-licence',a.eventId);const fee=c.routes?.fees.find(x=>x.eventId===a.eventId)??fail('missing route licence source');
      const event=c.rb?.events.find(x=>x.eventId===a.eventId);if(!event||event.type!=='put'||fee.atSimS!==now||event.quote.expectedAccountingRevision!==idx)return fail('route licence recognition basis mismatch');
      const prefixTxs=allPrefixTxs(s,commands.toMap(),idx);
      if(event.quote.accountingSha256!==await digest({...s,schemaVersion:1,revision:idx,transactions:prefixTxs}))fail('route licence opening digest mismatch');
      evidence.push(c.rb!.policy,event,fee);cashOut('route-licence',BigInt(fee.feeMinor));
    }else if(a.type==='market-fee'){
      use('market-fee',a.kind,a.feeId);
      const fee=c.market?.procurement?.fees.find(x=>x.kind===a.kind&&x.id===a.feeId)??fail('missing market fee source');
      at(fee.atSimS);evidence.push(fee);
      cashOut(a.kind==='capacity'?'capacity-expense':'consultant-expense',BigInt(fee.costMinor));
    }else if(a.type==='write-off-energy'){
      if(!a.reservationId.startsWith('r31:stock:')||findDemandTrip(c.d,a.reservationId)||findRevenueRecord(c.r,a.reservationId))fail('invalid nontrip writeoff identity');
      use('energy-writeoff',a.reservationId);
      const e=(energyIndex?energyIndex.get(a.reservationId):findEnergyReservation(c.e,a.reservationId))??fail('missing writeoff reservation');
      const n=e.closed??fail('writeoff reservation not closed');
      if(n.outcome!=='consumed'||!n.consumed.length||e.allocations.length!==n.consumed.length)fail('invalid writeoff consumption');
      for(let k2=0;k2<e.allocations.length;k2++){
        const al=e.allocations[k2],x=n.consumed[k2];
        if(al.lotId!==x.lotId||al.unit!==x.unit||al.quantity!==x.quantity)fail('writeoff must consume full reservation');
        const l=touchLot(x.lotId)??fail('writeoff lot not purchased');
        l.usedCost+=BigInt(x.costMinor);l.usedQuantity+=BigInt(x.quantity);
        if(l.usedCost>l.cost||l.usedQuantity>l.quantity)fail('writeoff exceeds carrying lot');
        energyInventorySum-=BigInt(x.costMinor);
      }
      evidence.push(e);
      post(legs,'energy-expense','energy-inventory',BigInt(n.totalCostMinor));
    }else if(a.type==='acquire-asset'){
      touchedAssetIds.add(a.trainId);
      use('asset',a.trainId);
      const opening=(ownedIndex?ownedIndex.get(a.trainId):findOperatingOpening(c.catalog,c.o,a.trainId))??fail('unknown train');
      const conf=configurationIndex?configurationIndex.get(a.trainId):findOperatingConfigEvent(c.catalog,c.o,a.trainId);
      if(!conf||conf.type!=='configure-maintenance')return fail('missing asset acquisition terms');
      at(conf.atSimS);evidence.push(opening,conf);
      const n=BigInt(conf.asset.purchaseMinor);
      cashOut('train-assets',n,'investing');assets.set(a.trainId,{basis:n,accumulated:0n,disposed:false});
      activeBasisSum+=n;
    }else if(a.type==='overhead'||a.type==='accrue-payroll-arrears'){
      use('overhead',a.periodIndex);
      const r=findOperatingOverheadReceipt(c.catalog,c.o,a.periodIndex);
      const e=allOperatingEvents(c.o).find(x=>x.type==='overhead'&&x.period.periodIndex===a.periodIndex);
      if(!r||r.type!=='overhead'||!e||e.type!=='overhead')return fail('missing staff overhead');
      at(e.period.settledAtSimS);evidence.push(r,e);
      const cost=BigInt(r.totalCostMinor);
      if(a.type==='overhead') cashOut('staff',cost);
      else {
        if(now!==e.period.settledAtSimS||cost<=BigInt(liquidity.summary().availableCashMinor))fail('payroll arrears require a scheduled, underfunded payroll period');
        post(legs,'staff','payroll-payable',cost);
      }
    }else if(a.type==='pay-payroll-arrears'){
      const amount=BigInt(a.amountMinor);
      if(amount<=0n||amount>-balance('payroll-payable'))fail('payroll payment exceeds arrears or is nonpositive');
      cashOut('payroll-payable',amount);
    }else if(a.type==='fit-wear-liner'){
      use('fit-wear-liner',a.installId);
      const item=findTrainWearLiner(c.catalog,c.o,a.trainId)??fail('missing approved refit');
      if(item.installId!==a.installId)fail('refit command mismatch');
      at(item.atSimS);evidence.push(item);cashOut('maintenance',BigInt(item.expenseMinor));
    }else if(a.type==='maintenance'){
      use('maintenance',a.jobId);
      const r=findOperatingServiceStartReceipt(c.catalog,c.o,a.jobId);
      if(!r||r.type!=='service-start')return fail('missing service receipt');
      const tr=assets.get(r.job.trainId);if(!tr||tr.disposed)fail('train asset not registered or disposed');
      at(r.job.startS);evidence.push(r);cashOut('maintenance',BigInt(r.totalCostMinor));
    }else if(a.type==='depreciation'||a.type==='disposal'){
      touchedAssetIds.add(a.trainId);
      const tr=touchAsset(a.trainId)??fail('asset not registered');
      if(tr.disposed)fail('asset already disposed');
      const r=a.type==='depreciation'?(depreciationIndex?depreciationIndex.get(key(a.trainId,a.throughSimS)):findOperatingDepreciationReceipt(c.catalog,c.o,a.trainId,a.throughSimS)):(disposalIndex?disposalIndex.get(a.trainId):findOperatingDisposalReceipt(c.catalog,c.o,a.trainId));
      if(!r||(r.type!=='depreciation'&&r.type!=='disposal'))return fail('missing asset receipt');
      const through=r.type==='depreciation'?r.throughSimS:r.disposedAtSimS;
      use(r.type,a.trainId,through);at(through);evidence.push(r);
      const n=BigInt(r.noncashExpenseMinor);tr.accumulated+=n;activeAccumulatedSum+=n;
      if(tr.basis!==BigInt(r.purchaseMinor)||tr.accumulated!==BigInt(r.accumulatedDepreciationMinor)||tr.basis-tr.accumulated!==BigInt(r.bookValueMinor))fail('asset depreciation reconciliation mismatch');
      post(legs,'depreciation','accumulated-depreciation',n);
      if(r.type==='disposal'){
        const proceeds=BigInt(r.resaleProceedsMinor),bv=tr.basis-tr.accumulated;
        cashIn('train-assets',proceeds,'resale','investing');
        post(legs,'accumulated-depreciation','train-assets',tr.accumulated);
        if(proceeds>bv)post(legs,'train-assets','disposal-gain',proceeds-bv);
        else post(legs,'disposal-loss','train-assets',bv-proceeds);
        if(BigInt(r.disposalGainLossMinor)!==proceeds-bv)fail('disposal gain mismatch');
        activeBasisSum-=tr.basis;activeAccumulatedSum-=tr.accumulated;
        tr.disposed=true;
      }
    }else if(a.type==='subsidy'||a.type==='fine'){
      use(a.type,a.tripId);
      if(!claims.has(key('trip',a.tripId)))fail('trip must be settled first');
      const incEvents=allIncentiveEvents(c.i);
      if(a.type==='subsidy'){
        const r=c.incentives.receipts.find(x=>x.type==='subsidy'&&x.tripId===a.tripId),e=incEvents.find(x=>x.type==='subsidy'&&x.tripId===a.tripId);
        if(!r||r.type!=='subsidy'||!e)return fail('missing subsidy receipt');
        at(e.atSimS);evidence.push(r,e);cashIn('subsidy-revenue',BigInt(r.subsidyRevenueMinor),'subsidy');
      }else{
        const r=c.incentives.receipts.find(x=>x.type==='inspection'&&x.tripId===a.tripId),e=incEvents.find(x=>x.type==='inspection'&&x.tripId===a.tripId);
        if(!r||r.type!=='inspection'||!e)return fail('missing fine receipt');
        at(e.atSimS);evidence.push(r,e);cashIn('fine-revenue',BigInt(r.fineRevenueMinor),'fine');
      }
    }else if(a.type==='campaign'){
      use('campaign',a.campaignId);
      const r=c.incentives.receipts.find(x=>x.type==='campaign'&&x.campaignId===a.campaignId),e=allIncentiveEvents(c.i).find(x=>x.type==='campaign'&&x.campaign.id===a.campaignId);
      if(!r||r.type!=='campaign'||!e)return fail('missing campaign receipt');
      at(e.atSimS);evidence.push(r,e);cashOut('marketing',BigInt(r.cashExpenseMinor));
    }else if(a.type==='reclassify'){
      const n=BigInt(a.amountMinor);
      if(a.from===a.to||n===0n||n>balance(a.from))fail('invalid expense reclassification');
      use('correction',a.reasonId);post(legs,a.to,a.from,n);
      reversible.set(row.commandId,{from:a.from,to:a.to,amount:n,reversed:false});
    }else if(a.type==='yard-upgrade'||a.type==='yard-acquisition'){
      use(a.type,a.eventId);cashOut('capacity-expense',BigInt(a.costMinor));
    }else if(a.type==='reverse'){
      const r=reversible.get(a.targetCommandId)??fail('source-backed transaction requires compensating source event');
      if(r.reversed||r.amount>balance(r.to))fail('reversal already applied or insufficient classification balance');
      use('correction',a.reasonId);post(legs,r.from,r.to,r.amount);r.reversed=true;
    }else return fail('unsupported action');
    const tx:Transaction={commandId:row.commandId,action:a,payloadSha256:row.payloadSha256??sha256('0'.repeat(64))};
    commands.set(row.commandId,tx);
    newTransactions.push(tx);
    const entry=legs.length?decodeJournalEntry({eventId:'r29-'+idx,commandId:row.commandId,simTimeS:now,postings:legs,payloadSha256:tx.payloadSha256}):null;
    if(entry)newJournalEntries.push(entry);
    const checked=digest({commandId:row.commandId,action:a,evidence,postings:legs}).then(value=>{
      if(row.payloadSha256!==null&&row.payloadSha256!==value)fail('historical transaction evidence changed');
      tx.payloadSha256=value;if(entry){entry.payloadSha256=value;freezeView(entry);}
    });
    void checked.catch(()=>{});authentication.push(checked);
    if(before){newTimelinePoints.push(freezeView({revision:idx+1,commandId:row.commandId,type:a.type,before,after:snapshot(liquidity.summary()),repaymentClosed:a.type==='repay'?liquidity.inspect().loans.find(x=>x.loan.id===a.loanId)?.status==='repaid':null}) as FinancialPoint);}
    const l=liquidity.totals();
    if(balance('cash')!==BigInt(l.cashMinor)||-balance('loan-principal')!==BigInt(l.principalOutstandingMinor)||-balance('interest-payable')!==BigInt(l.interestOutstandingMinor))fail('liquidity and journal mismatch');
    if(balance('energy-inventory')!==energyInventorySum)fail('energy carrying value mismatch');
    if(balance('train-assets')!==activeBasisSum||-balance('accumulated-depreciation')!==activeAccumulatedSum)fail('asset carrying value mismatch');
    let balSum=0n;
    for(const b of balances.values()){signed(b);balSum+=b;}
    if(balSum!==0n)fail('unbalanced journal');
    if(authentication.length>=128)await authenticate();
  }
  await authenticate();
  if(newJournalEntries.length){journalChunks.push(newJournalEntries);if(journalChunks.length>=64)journalChunks.splice(0,journalChunks.length,flattenChunks(journalChunks));}
  if(newTimelinePoints.length){timelineChunks.push(newTimelinePoints);if(timelineChunks.length>=64)timelineChunks.splice(0,timelineChunks.length,flattenChunks(timelineChunks));}
  const revenues=revenueAccounts.reduce((n,x)=>n-balance(x),0n);
  const operatingCosts=expenseAccounts.reduce((n,x)=>n+balance(x),0n);
  const margin=revenues-operatingCosts,operating=margin-balance('depreciation'),profit=operating-balance('interest')-balance('disposal-gain')-balance('disposal-loss');
  const equity=balance('cash')+balance('energy-inventory')+balance('train-assets')+balance('accumulated-depreciation')+balance('loan-principal')+balance('interest-payable')+balance('payroll-payable');
  if(equity!==BigInt(s.openingCashMinor)+profit-balance('issued-equity')-balance('dividends-paid'))fail('equity reconciliation mismatch');
  const assetTotal=balance('cash')+balance('energy-inventory')+balance('train-assets')+balance('accumulated-depreciation'),liabilityTotal=-balance('loan-principal')-balance('interest-payable')-balance('payroll-payable');
  if(assetTotal!==liabilityTotal+equity)fail('balance sheet mismatch');

  let frozenOut:AccountingBook;
  if(newTransactions.length===0&&seed&&trustedAccountingBooks.has(s)){
    frozenOut=s as AccountingBook;
  }else{
    freeze(newTransactions);
    let outTransactions=seed?appendTrustedArray(s.transactions as Transaction[],newTransactions) as Transaction[]:newTransactions;
    let archive=seed?(s.archive as DomainArchive<Transaction>|undefined):undefined;
    if(outTransactions.length>=DOMAIN_COMPACT_TRIGGER){
      const res=compactAppendLog(archive,outTransactions);
      if(res.compacted){archive=res.archive;outTransactions=res.tail;}
    }
    const finalRevision=(archive?.totalArchivedCount??0)+outTransactions.length;
    const out:Book=archive
      ?{schemaVersion:2,revision:finalRevision,openingCashMinor:s.openingCashMinor,startSimS:s.startSimS,policy:s.policy as Book['policy'],transactions:freezeTrustedArray(outTransactions) as Transaction[],archive}
      :{schemaVersion:1,revision:finalRevision,openingCashMinor:s.openingCashMinor,startSimS:s.startSimS,policy:s.policy as Book['policy'],transactions:freezeTrustedArray(outTransactions) as Transaction[]};
    frozenOut=freeze(out) as AccountingBook;
    trustedAccountingBooks.add(frozenOut);
  }

  if(claims.depth>=63)claims=claims.flatten();
  if(commands.depth>=63)commands=commands.flatten();
  if(assets.depth>=63)assets=assets.flatten(v=>({...v}));
  if(lots.depth>=63)lots=lots.flatten(v=>({...v}));
  if(reserveDeps.depth>=63)reserveDeps=reserveDeps.flatten();
  bookCommandIndex.set(frozenOut,commands);
  bookAssetIndex.set(frozenOut,assets);

  let nextPendingMeta:PendingViewMeta|undefined=seed?.pendingMeta
    ?{...seed.pendingMeta,unsyncedClaims:[...seed.pendingMeta.unsyncedClaims,...newClaims],unsyncedAssetIds:[...seed.pendingMeta.unsyncedAssetIds,...touchedAssetIds]}
    :undefined;
  let viewObj=null as null|{
    revision:number;sourceVersions:SourceVersions;journal:JournalEntry[];liquidity:ReturnType<typeof liquidity.snapshot>;liquidityView:ReturnType<typeof inspectLiquidityBook>;
    balances:{accountId:Account;debitBalanceMinor:string}[];revenueMinor:string;operatingCostsMinor:string;operatingMarginMinor:string;operatingProfitMinor:string;accountingProfitMinor:string;equityMinor:string;
    balanceSheet:Record<string,string>;cashFlow:{category:Flow;cashInMinor:string;cashOutMinor:string;netMinor:string}[];pending:{energyLots:string[];energyReservations:string[];trips:string[];operations:number;incentives:number;assets:number;marketFees?:{kind:'capacity'|'consultant';id:string}[];equityIssues?:string[];dividends?:string[];routeFees?:string[]};
  };

  if(needView){
    const endNeedView=beginRailwayProfile('accounting.replay.needView');
    const l=freezeView(liquidity.inspect()) as ReturnType<typeof inspectLiquidityBook>;
    const cashFlow=(['operating','investing','financing'] as const).map(category=>({category,cashInMinor:money(flows[category].in),cashOutMinor:money(flows[category].out),netMinor:signed(flows[category].in-flows[category].out)}));
    const cashDelta=Object.values(flows).reduce((n,x)=>n+x.in-x.out,0n);
    if(BigInt(s.openingCashMinor)+cashDelta!==BigInt(l.cashMinor))fail('cash flow mismatch');
    const enSum=c.energySummary??inspectEnergySummary(c.e);
    const pendingEnergyLots=enSum.lots.filter(x=>!lots.has(x.lot.id)).map(x=>x.lot.id);

    const prevPm=nextPendingMeta;
    const allNewClaims=prevPm?prevPm.unsyncedClaims:newClaims;
    const prevAssetsDelta=prevPm?prevPm.unsyncedAssetIds:[];
    let pendingTripIds:Set<string>;
    let pendingEnResIds:Set<string>;
    let pendingOpKeys:Map<string,string>;
    let pendingIncKeys:Set<string>;
    let verifiedOpBook:OperatingBook|null=prevPm?.verifiedOpBook??null;

    const rDiff=prevPm?(prevPm.revBook===c.r?new Set<string>():diffRevenueSince(prevPm.revBook,c.r)):null;
    if(prevPm&&rDiff!==null){
      pendingTripIds=new Set(prevPm.pendingTripIds);
      for(const k2 of allNewClaims){
        if(k2.startsWith('["trip",')){const tid=JSON.parse(k2)[1] as string;pendingTripIds.delete(tid);}
      }
      for(const tid of rDiff){
        const rec=findRevenueRecord(c.r,tid);
        if(rec?.closed&&!claims.has(key('trip',tid)))pendingTripIds.add(tid);
      }
    }else{
      pendingTripIds=new Set();
      for(const x of allRevenueRecords(c.r))if(x.closed&&!claims.has(key('trip',x.terms.tripId)))pendingTripIds.add(x.terms.tripId);
    }

    const eDiff=prevPm?(prevPm.enBook===c.e?[]:diffEnergySince(prevPm.enBook,c.e)):null;
    if(prevPm&&eDiff!==null){
      pendingEnResIds=new Set(prevPm.pendingEnResIds);
      for(const k2 of allNewClaims){
        if(k2.startsWith('["trip",')||k2.startsWith('["energy-writeoff",')){
          const eid=JSON.parse(k2)[1] as string;pendingEnResIds.delete(eid);
        }
      }
      for(const ev of eDiff){
        if(ev.type==='close'&&!claims.has(key('trip',ev.reservationId))&&!claims.has(key('energy-writeoff',ev.reservationId)))pendingEnResIds.add(ev.reservationId);
      }
    }else{
      pendingEnResIds=new Set();
      for(const x of (c.energy??inspectEnergyBook(c.e)).reservations)if(x.closed&&!claims.has(key('trip',x.id))&&!claims.has(key('energy-writeoff',x.id)))pendingEnResIds.add(x.id);
    }

    const opKeyFor=(x:ReturnType<typeof allOperatingReceipts>[number]):string|null=>{
      switch(x.type){case 'trip':return key('trip',x.tripId);case 'overhead':return key('overhead',x.periodIndex);case 'service-start':return key('maintenance',x.job.id);case 'fit-wear-liner':return key('fit-wear-liner',x.installId);case 'depreciation':return key('depreciation',x.trainId,x.throughSimS);case 'disposal':return key('disposal',x.trainId,x.disposedAtSimS);default:return null;}
    };
    let nextOpReceiptLen:number;
    if(prevPm){
      pendingOpKeys=new Map(prevPm.pendingOpKeys);
      for(const k2 of allNewClaims)pendingOpKeys.delete(k2);
      if(prevPm.opBook===c.o){
        nextOpReceiptLen=prevPm.opReceiptLen;
      }else{
        const sliced=sliceOperatingReceipts(c.catalog,c.o,prevPm.opReceiptLen);
        nextOpReceiptLen=sliced.total;
        if(sliced.total>=prevPm.opReceiptLen){
          for(const rec of sliced.receipts){
            const k2=opKeyFor(rec);
            if(k2!==null&&!claims.has(k2))pendingOpKeys.set(k2,k2);
          }
        }else{
          pendingOpKeys=new Map();
          for(const x of (c.operations?.receipts??allOperatingReceipts(c.catalog,c.o))){const k2=opKeyFor(x);if(k2!==null&&!claims.has(k2))pendingOpKeys.set(k2,k2);}
        }
      }
    }else{
      pendingOpKeys=new Map();
      const allOpsReceipts=c.operations?.receipts??allOperatingReceipts(c.catalog,c.o);
      nextOpReceiptLen=allOpsReceipts.length;
      for(const x of allOpsReceipts){const k2=opKeyFor(x);if(k2!==null&&!claims.has(k2))pendingOpKeys.set(k2,k2);}
    }

    if(prevPm&&prevPm.incBook===c.i){
      pendingIncKeys=new Set(prevPm.pendingIncKeys);
      for(const k2 of allNewClaims)pendingIncKeys.delete(k2);
    }else{
      pendingIncKeys=new Set();
      for(const x of c.incentives.receipts){
        const k2=x.type==='subsidy'?key('subsidy',x.tripId):x.type==='inspection'?key('fine',x.tripId):key('campaign',x.campaignId);
        if(!claims.has(k2))pendingIncKeys.add(k2);
      }
    }

    const pendingEnergyReservations=[...pendingEnResIds];
    const pendingTrips=[...pendingTripIds];
    const pendingOperations=pendingOpKeys.size;
    const pendingIncentives=pendingIncKeys.size;
    const pendingAssets=operatingConfiguredAssetCount(c.catalog,c.o)-assets.size;
    const pendingMarketFees=c.market?.procurement?.fees.filter(x=>!claims.has(key('market-fee',x.kind,x.id))).map(x=>({kind:x.kind,id:x.id}))??[];
    if(pendingEnergyLots.length===0&&pendingEnergyReservations.length===0){
      const sourceCost=enSum.lots.reduce((n,x)=>n+BigInt(x.lot.costMinor),0n);
      if(sourceCost!==balance('energy-inventory'))fail('source energy carrying balance mismatch');
      for(const x of enSum.lots){const lv=lots.get(x.lot.id)!;if(lv.usedCost!==BigInt(x.consumedCostMinor)||lv.usedQuantity!==BigInt(x.consumedQuantity))fail('source energy lot consumption mismatch');}
    }
    if(pendingAssets===0&&pendingOperations===0){
      const vDiff=verifiedOpBook===null?null:(verifiedOpBook===c.o?[]:diffOperatingSince(c.catalog,verifiedOpBook,c.o));
      if(vDiff!==null){
        const checkTrains=new Set<string>(prevAssetsDelta);
        for(const tid of touchedAssetIds)checkTrains.add(tid);
        for(const ev of vDiff){
          if(ev.type==='configure-maintenance'||ev.type==='depreciate'||ev.type==='dispose')checkTrains.add(ev.trainId);
        }
        for(const tid of checkTrains){
          const x=findOperatingMaintenance(c.catalog,c.o,tid);
          if(!x?.asset)continue;
          const lv=assets.get(x.trainId)??fail('missing asset');
          if(lv.disposed!==(x.asset.disposedAtSimS!==null)||lv.basis!==BigInt(x.asset.purchaseMinor)||lv.accumulated!==BigInt(x.asset.accumulatedDepreciationMinor))fail('source asset balance mismatch');
        }
      }else{
        for(const x of (c.operations??inspectOperatingBook(c.catalog,c.o)).maintenance){if(!x.asset)continue;const lv=assets.get(x.trainId)??fail('missing asset');if(lv.disposed!==(x.asset.disposedAtSimS!==null)||lv.basis!==BigInt(x.asset.purchaseMinor)||lv.accumulated!==BigInt(x.asset.accumulatedDepreciationMinor))fail('source asset balance mismatch');}
      }
      verifiedOpBook=c.o;
    }else{
      verifiedOpBook=null;
    }
    nextPendingMeta={
      revBook:c.r,pendingTripIds,
      enBook:c.e,pendingEnResIds,
      opBook:c.o,opReceiptLen:nextOpReceiptLen,pendingOpKeys,
      incBook:c.i,incReceiptLen:c.incentives.receipts.length,pendingIncKeys,
      verifiedOpBook,
      unsyncedClaims:[],
      unsyncedAssetIds:[],
    };
    const pendingRouteFees=c.routes?.fees.filter(x=>!claims.has(key('route-licence',x.eventId))).map(x=>x.eventId)??[];
    const pendingEquityIssues=c.equity?.receipts.filter(x=>x.type==='issue'&&!claims.has(key('equity-issue',x.eventId))).map(x=>x.eventId)??[];
    const pendingDividends=c.equity?.dividends?.filter(x=>!claims.has(key('equity-distribution',x.eventId))).map(x=>x.eventId);
    if(c.equity?.totalDividendsMinor&&pendingDividends?.length===0&&balance('dividends-paid')!==BigInt(c.equity.totalDividendsMinor))fail('dividend cash reconciliation mismatch');
    if(c.equity&&pendingEquityIssues.length===0&&-balance('issued-equity')!==BigInt(c.equity.companyContributionsMinor))fail('equity capital reconciliation mismatch');
    const balanceSheet={cashMinor:money(balance('cash')),energyInventoryMinor:money(balance('energy-inventory')),trainCostMinor:money(balance('train-assets')),accumulatedDepreciationMinor:money(-balance('accumulated-depreciation')),netTrainAssetsMinor:money(balance('train-assets')+balance('accumulated-depreciation')),totalAssetsMinor:money(assetTotal),loanPrincipalMinor:money(-balance('loan-principal')),interestPayableMinor:money(-balance('interest-payable')),...(balance('payroll-payable')?{payrollPayableMinor:money(-balance('payroll-payable'))}:{}),totalLiabilitiesMinor:money(liabilityTotal),equityMinor:signed(equity),totalLiabilitiesAndEquityMinor:money(liabilityTotal+equity)};
    const journal=lazyFrozenFlatten(journalChunks);
    const liquiditySnap=liquidity.snapshot();frozenViews.add(liquiditySnap);
    viewObj={revision:frozenOut.revision,sourceVersions:c.versions,get journal(){return journal();},liquidity:liquiditySnap,liquidityView:l,balances:accounts.filter(accountId=>(accountId!=='payroll-payable'&&accountId!=='dividends-paid'&&accountId!=='grid-export-revenue')||balance(accountId)!==0n).map(accountId=>({accountId,debitBalanceMinor:signed(balance(accountId))})),revenueMinor:money(revenues),operatingCostsMinor:money(operatingCosts),operatingMarginMinor:signed(margin),operatingProfitMinor:signed(operating),accountingProfitMinor:signed(profit),equityMinor:signed(equity),balanceSheet,cashFlow,pending:{energyLots:pendingEnergyLots,energyReservations:pendingEnergyReservations,trips:pendingTrips,operations:pendingOperations,incentives:pendingIncentives,assets:pendingAssets,...(c.market?{marketFees:pendingMarketFees}:{}),...(c.equity?{equityIssues:pendingEquityIssues}:{}),...(pendingDividends?{dividends:pendingDividends}:{}),...(c.routes?{routeFees:pendingRouteFees}:{})}};
    Object.freeze(viewObj);
    for(const [k,v] of Object.entries(Object.getOwnPropertyDescriptors(viewObj)))if(k!=='journal'&&'value' in v)freezeView(v.value);
    frozenViews.add(viewObj);
    endNeedView();
  }
  const nextSeed:ReplaySeed={
    catalog:c.catalog,liquidity,balances,journalChunks,claims,commands,reversible,assets,lots,
    energyInventorySum,activeBasisSum,activeAccumulatedSum,
    flows,now,initial,timelineChunks,depTrackedAll,reserveDeps,
    sources:{d:c.d,r:c.r,e:c.e,o:c.o,i:c.i,m:c.m,eq:c.eq,rb:c.rb,g:c.g},
    pendingMeta:nextPendingMeta,
  };
  if(depTrackedAll)trustedReplayByBook.set(frozenOut,nextSeed);
  if(captureTimeline&&!direct){
    const outBookHash=(newTransactions.length===0&&bookEvidence)?bookEvidence:await merkleHash(frozenOut);
    const seedEvidence=append?outBookHash+':'+sourcesEvidence:continuationEvidence;
    let cache=replayContinuations.get(c.catalog);if(!cache){cache=new Map();replayContinuations.set(c.catalog,cache);}
    cache.set(seedEvidence,nextSeed);while(cache.size>4)cache.delete(cache.keys().next().value!);
    const footprint=depTrackedAll?'__INCREMENTAL__':await dependencyFootprint(frozenOut as unknown as Book,c);
    if(footprint!==null){
      let dependencies=dependencyContinuations.get(c.catalog);if(!dependencies){dependencies=new Map();dependencyContinuations.set(c.catalog,dependencies);}
      dependencies.set(outBookHash,{footprint,seed:nextSeed});while(dependencies.size>4)dependencies.delete(dependencies.keys().next().value!);
    }
  }
  return {book:frozenOut,initial,timelineChunks,view:viewObj!};
  } finally { finishProfile(); }
}
function lazyFrozenFlatten<T>(chunks:readonly (readonly T[])[]){
  let result:T[]|undefined;
  return ()=>result??=Object.freeze(flattenChunks(chunks)) as T[];
}
function indexFrozenChunks<T>(chunks:readonly (readonly T[])[]){
  let length=0;
  const ends=chunks.map(chunk=>length+=chunk.length);
  return Object.freeze({length,at(index:number):T|undefined{
    if(index<0)index+=length;
    if(!Number.isSafeInteger(index)||index<0||index>=length)return undefined;
    let lo=0,hi=ends.length-1;
    while(lo<hi){const mid=(lo+hi)>>>1;if(index<ends[mid])hi=mid;else lo=mid+1;}
    return chunks[lo][index-(lo?ends[lo-1]:0)];
  }});
}
function flattenChunks<T>(chunks:readonly (readonly T[])[]):T[]{
  if(chunks.length===0)return [];
  if(chunks.length===1)return [...chunks[0]];
  const out:T[]=[];
  for(const ch of chunks)for(const x of ch)out.push(x);
  return out;
}
function allPrefixTxs(s:Book,commands:Map<string,Transaction>,idx:number):Transaction[]{
  if(!s.archive)return [...commands.values()];
  const out:Transaction[]=[];
  for(const t of commands.values()){if(out.length>=idx)break;out.push(t);}
  return out;
}
function allEnergyEventsSnapshot(e:EnergyBook){
  if(!e.archive||!e.archive.segments.length)return e.events;
  const out:EnergyBook['events'][number][]=[];
  for(const seg of e.archive.segments)for(const ev of seg.entries)out.push(ev);
  for(const ev of e.events)out.push(ev);
  return out;
}

export async function createAccountingBook(openingCashMinor:unknown,startSimS:unknown,policy:unknown,c:AccountingSources):Promise<AccountingBook>{
  return decodeAccountingBook({schemaVersion:1,revision:0,openingCashMinor,startSimS,policy,transactions:[]},c);
}
const cachedReplay=immutableReplayCache<ReadonlyTree<Awaited<ReturnType<typeof replay>>>>();
// Exact structural Merkle hashes bind every source and book; zero 4MB cutoff.
const canonicalReplays=new WeakMap<RollingStockCatalog,Map<string,Promise<ReadonlyTree<Awaited<ReturnType<typeof replay>>>>>>();
async function canonicalValidatedReplay(input:unknown,c:AccountingSources){
  const isTrusted=typeof input==='object'&&input!==null&&trustedAccountingBooks.has(input);
  const decodedInput=isTrusted?(input as Book):book(input),decodedSources=sources(c,true);
  // A module-issued book and its exact already validated source identities can
  // reconstruct the same read projection directly. Imported copies and changed
  // sources still go through full canonical evidence and dependency validation.
  const seed=isTrusted?trustedReplayByBook.get(decodedInput):undefined;
  if(seed?.catalog===c.catalog&&replaySourcesMatch(seed.sources,decodedSources)){
    const end=beginRailwayProfile('accounting.exactTrustedProjection');
    try{return freezeView(await replay(decodedInput,decodedSources,undefined,true,true,
      {bookEvidence:'',sourcesEvidence:'',directSeed:seed}));}
    finally{end();}
  }
  const finish=beginRailwayProfile('accounting.canonicalEvidence');let bookEvidence:string,sourcesEvidence:string,evidence:string;
  try{
    bookEvidence=await merkleHash(decodedInput);
    const {d,r,e,o,i,m,eq,rb,g}=decodedSources;
    sourcesEvidence=await merkleHash([d,r,e,o,i,m,eq,rb,...(g?[g]:[])]);
    evidence=bookEvidence+':'+sourcesEvidence;
  }finally{finish();}
  let cache=canonicalReplays.get(c.catalog);if(!cache){cache=new Map();canonicalReplays.set(c.catalog,cache);}
  const old=cache.get(evidence);
  if(old){const end=beginRailwayProfile('accounting.validatedEvidenceReuse');end();return old;}
  const result=(async()=>freezeView(await replay(decodedInput,decodedSources,undefined,true,true,{bookEvidence,sourcesEvidence})))();
  cache.set(evidence,result);while(cache.size>2)cache.delete(cache.keys().next().value!);
  try{return await result;}catch(error){if(cache.get(evidence)===result)cache.delete(evidence);throw error;}
}
function validatedReplay(input:unknown,c:AccountingSources){
  return cachedReplay(c.catalog,[input,c.demand,c.revenue,c.energy,c.operations,c.incentives,c.market,c.equity,c.routes,c.feeder?.policy,c.feeder?.book],
    ()=>canonicalValidatedReplay(input,c));
}
export async function decodeAccountingBook(input:unknown,c:AccountingSources):Promise<AccountingBook>{return (await validatedReplay(input,c)).book;}
export async function inspectAccountingBook(input:unknown,c:AccountingSources){return (await validatedReplay(input,c)).view;}
/** R31 opt-in timeline, generated only from validated R29 replay.
 * Before = after the automatic R28 clock advance but before the action.
 * After = committed candidate effect. Never trusts externally supplied metrics. */
export async function inspectAccountingTimeline(input:unknown,c:AccountingSources){
  const x=await validatedReplay(input,c);
  return freezeView({book:x.book,initial:x.initial??fail('missing initial snapshot'),timeline:flattenChunks(x.timelineChunks),view:x.view});
}
/** Exact replay projection for governance. Index spans the original immutable
 * chunks without formatting the entire public timeline for every transition. */
export async function inspectAccountingTimelineIndex(input:unknown,c:AccountingSources){
  const x=await validatedReplay(input,c);
  return Object.freeze({book:x.book,initial:x.initial??fail('missing initial snapshot'),timeline:indexFrozenChunks(x.timelineChunks),view:x.view});
}
export async function applyAccountingCommand(input:unknown,c:AccountingSources,cmd:unknown):Promise<AccountingBook>{
  const isTrusted=typeof input==='object'&&input!==null&&trustedAccountingBooks.has(input);
  const q=command(cmd),s=isTrusted?(input as Book):book(input),ctx=sources(c,false);
  const old=trustedAccountingBooks.has(s)?findAccountingTransaction(s as AccountingBook,q.commandId):(s.transactions.find(x=>x.commandId===q.commandId)??(s.archive?findArchivedTx(s.archive,q.commandId):undefined));
  if(old){if(!same(old.action,q.action))fail('command ID conflict');return decodeAccountingBook(s,c);}
  if(s.revision!==q.expectedRevision||!same(q.expectedSources,ctx.versions))fail('STALE_ACCOUNTING_OR_SOURCE_REVISION');
  const trustedPrev=isTrusted?trustedReplayByBook.get(s):undefined;
  const directSeed=trustedPrev&&matchesIncrementalSources(trustedPrev,ctx)?trustedPrev:undefined;
  return (await replay(s,ctx,{commandId:q.commandId,action:q.action},true,false,directSeed?{bookEvidence:'',sourcesEvidence:'',directSeed}:undefined)).book;
}
function findArchivedTx(archive:DomainArchive<Transaction>,commandId:string):Transaction|undefined{
  for(const seg of archive.segments){
    const hit=seg.entries.find(x=>x.commandId===commandId);
    if(hit)return hit;
  }
  return undefined;
}

/** Half-open simulation-time reporting: [start,end), independent of calendar
 * or modulo boundaries. Opening equity is not income. Same-time events all
 * belong to the same interval. R32 must schedule actual period/tax events;
 * this function does not invent a tax rule or reuse legacy CEO tax code. */
export async function reportAccountingPeriod(input:unknown,c:AccountingSources,range:unknown){
  const q=object({startSimS:seconds,endSimS:seconds})(range),s=book(input),x=await inspectAccountingBook(s,c);
  if(q.startSimS<s.startSimS||q.endSimS<=q.startSimS)fail('invalid reporting interval');
  let opening=BigInt(s.openingCashMinor),net=0n,revenue=0n,cost=0n,depreciation=0n,interest=0n,gainLoss=0n;
  for(const j of x.journal){
    if(j.eventId==='r29-opening')continue;
    if(j.simTimeS>=q.endSimS)continue;
    for(const p of j.postings){
      const n=BigInt(p.debitMinor)-BigInt(p.creditMinor);
      if(j.simTimeS<q.startSimS){if(p.accountId==='cash')opening+=n;continue;}
      if(p.accountId==='cash')net+=n;
      else if(revenueAccountSet.has(p.accountId))revenue-=n;
      else if(operatingAccountSet.has(p.accountId))cost+=n;
      else if(p.accountId==='depreciation')depreciation+=n;
      else if(p.accountId==='interest')interest+=n;
      else if(p.accountId==='disposal-gain'||p.accountId==='disposal-loss')gainLoss-=n;
    }
  }
  return freeze({...q,asOfSimS:x.liquidityView.simTimeS,complete:q.endSimS<=x.liquidityView.simTimeS,openingCashMinor:money(opening),closingCashMinor:money(opening+net),cashFlowNetMinor:signed(net),revenueMinor:signed(revenue),operatingCostsMinor:signed(cost),depreciationMinor:signed(depreciation),interestMinor:signed(interest),disposalGainLossMinor:signed(gainLoss),accountingProfitMinor:signed(revenue-cost-depreciation-interest+gainLoss)});
}

/** Prepare ordinary debt using the current R29 projection, then use its
 * existing source-revision and balanced-posting authority. Pure candidate;
 * caller still owns governance approval and atomic persistent CAS. */
const ordinaryBorrowCommand=object({expectedRevision:integer,expectedSources:versions,commandId:id,offerId:id,loanId:id,atSimS:seconds,principalMinor:minor});
export async function prepareAccountingBorrow(input:unknown,c:AccountingSources,cmd:unknown){
 const q=ordinaryBorrowCommand(cmd),s=await decodeAccountingBook(input,c),ctx=sources(c,true);
 if(s.revision!==q.expectedRevision||!same(q.expectedSources,ctx.versions))fail('STALE_ACCOUNTING_OR_SOURCE_REVISION');
 const v=await inspectAccountingBook(s,c),preview=prepareOrdinaryBorrow(v.liquidity,{offerId:q.offerId,loanId:q.loanId,atSimS:q.atSimS,principalMinor:q.principalMinor});
 const next=await applyAccountingCommand(s,c,{expectedRevision:q.expectedRevision,expectedSources:q.expectedSources,commandId:q.commandId,action:preview.action});
 return freeze({accounting:next,action:preview.action,expectedRevision:s.revision,loan:preview.loan});
}

const batchRow=object({commandId:id,action});
const batchCommand=object({expectedRevision:integer,expectedSources:versions,openingSha256:sha256,actions:list(batchRow,1,128)});
export const accountingSnapshotHash=async(input:unknown,c:AccountingSources)=>digest(await decodeAccountingBook(input,c));
/** All-or-nothing pure candidate on one validated source snapshot. The caller
 * persists all sources plus journal atomically, not the intermediate books.
 * Prior source claims and cash locks are enforced by existing R29 replay. */
export async function prepareAccountingBatch(input:unknown,c:AccountingSources,cmd:unknown){
 const q=batchCommand(cmd),s=await decodeAccountingBook(input,c),ctx=sources(c,true);
 if(s.revision!==q.expectedRevision||!same(q.expectedSources,ctx.versions)||await digest(s)!==q.openingSha256)fail('STALE_ACCOUNTING_OR_SOURCE_REVISION');
 const ids=new Set(allAccountingTransactions(s).map(x=>x.commandId));let next=s;
 for(const row of q.actions){
  if(ids.has(row.commandId))fail('duplicate batch command');
  ids.add(row.commandId);
  next=await applyAccountingCommand(next,c,{expectedRevision:next.revision,expectedSources:q.expectedSources,commandId:row.commandId,action:row.action});
 }
 const v=await inspectAccountingBook(next,c),sourceSha256=await digest({demand:ctx.d,revenue:ctx.r,energy:ctx.e,operations:ctx.o,incentives:ctx.i,market:ctx.m,...(ctx.eq?{equity:ctx.eq}:{}),...(ctx.rb?{routes:ctx.rb}:{})});
 const result={schemaVersion:1 as const,openingSha256:q.openingSha256,sourceSha256,expectedSources:q.expectedSources,accounting:next,balanceSheet:v.balanceSheet,pending:v.pending,availableCashMinor:v.liquidityView.availableCashMinor};
 return freeze({...result,sha256:await digest(result)});
}
