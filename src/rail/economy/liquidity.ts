// R28 E20/E21: fictional game financing and cash liquidity, not bank products.
// The single replay projection is a pure transaction candidate for R29/R34/R39.
import { decodeLoan } from '../../domain/models';
import { integer, minor, seconds, basisPoints, MAX_INTEGER } from '../../domain/units';
import { object, list, distinct, id, enumeration, refine, record, version1, sha256, type Decoded } from '../../domain/validation';
import type { ReadonlyTree } from '../graph';
import { trustAndFreeze } from '../authenticated-state';
import {
  compactAppendLog,
  DOMAIN_COMPACT_TRIGGER,
  DOMAIN_MAX_LIST_SIZE,
  verifyDomainArchive,
  type DomainArchive,
} from '../domain-checkpoint';

const fail=(s:string):never=>{throw new TypeError('Liquidity: '+s);};
const money=(n:bigint)=>minor(String(n));
const min=(a:bigint,b:bigint)=>a<b?a:b;
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const positive=refine(minor,n=>n!=='0','positive amount required');
const period=refine(seconds,n=>n>0,'positive period required');
function freeze<T>(v:T):ReadonlyTree<T>{return trustAndFreeze(v) as ReadonlyTree<T>;}
class LiqCowIdx{
  readonly base?:Map<string,number>;
  readonly parent?:LiqCowIdx;
  readonly local:Map<string,number>;
  readonly depth:number;
  constructor(parent?:LiqCowIdx,initial?:Map<string,number>){
    if(parent){this.parent=parent;this.depth=parent.depth+1;this.local=new Map();}
    else{this.base=initial??new Map();this.depth=0;this.local=this.base;}
  }
  get(k:string):number|undefined{
    let cur:LiqCowIdx|undefined=this;
    while(cur){if(cur.local.has(k))return cur.local.get(k);cur=cur.parent;}
    return undefined;
  }
  set(k:string,v:number){this.local.set(k,v);}
  flatten():LiqCowIdx{
    if(this.depth===0)return this;
    const layers:Map<string,number>[]=[];
    let cur:LiqCowIdx|undefined=this;
    while(cur){layers.push(cur.local);cur=cur.parent;}
    const out=new Map<string,number>();
    for(let i=layers.length-1;i>=0;i--)for(const [k,v] of layers[i])out.set(k,v);
    return new LiqCowIdx(undefined,out);
  }
}
const lenderOffer=refine(object({offerId:id,lenderId:id,validFromSimS:seconds,expiresAtSimS:seconds,minPrincipalMinor:positive,maxPrincipalMinor:positive,interestBps:basisPoints,termS:period,installmentPeriodS:period,earlyRepayment:enumeration(['allowed','due-only']),minAvailableCashMinor:minor}),x=>x.validFromSimS<x.expiresAtSimS&&BigInt(x.minPrincipalMinor)<=BigInt(x.maxPrincipalMinor)&&x.termS%x.installmentPeriodS===0&&x.termS/x.installmentPeriodS<=1000,'invalid lender offer bounds');
const ordinaryPolicy=object({offers:distinct(list(lenderOffer,1,1000),x=>x.offerId),maxActiveLoans:(v,p)=>integer(v,p,1,1000),maxReservationOverrunMinor:minor});
const policyShape={creditLimitMinor:minor,maxInterestBps:basisPoints,interestPeriodS:period,maxTermS:period};
const legacyPolicy=object(policyShape),extendedPolicy=object({...policyShape,ordinary:ordinaryPolicy});
type PolicyRow=Decoded<typeof legacyPolicy>&{ordinary?:Decoded<typeof ordinaryPolicy>};
export const decodeFinancingPolicy=(v:unknown,p='policy'):PolicyRow=>Object.hasOwn(record(v,p),'ordinary')?extendedPolicy(v,p):legacyPolicy(v,p);
const policy=decodeFinancingPolicy;
type Offer=Decoded<typeof lenderOffer>;
const clock=object({type:enumeration(['advance']),atSimS:seconds});
const borrowShape={type:enumeration(['borrow']),atSimS:seconds,loanId:id,principalMinor:positive,maturityS:seconds,interestBps:basisPoints};
const legacyBorrow=object(borrowShape),offerBorrow=object({...borrowShape,offerId:id});
type Borrow=Decoded<typeof legacyBorrow>&{offerId?:string};
export const decodeBorrowEvent=(v:unknown,p='borrow'):Borrow=>Object.hasOwn(record(v,p),'offerId')?offerBorrow(v,p):legacyBorrow(v,p);
const borrow=decodeBorrowEvent;
const repay=object({type:enumeration(['repay']),atSimS:seconds,loanId:id,amountMinor:positive});
const reserve=object({type:enumeration(['reserve']),atSimS:seconds,reservationId:id,amountMinor:minor});
const close=refine(object({type:enumeration(['close']),atSimS:seconds,reservationId:id,outcome:enumeration(['settled','released']),actualMinor:minor}),e=>e.outcome!=='released'||e.actualMinor==='0','release must not charge expense');
const receipt=object({type:enumeration(['receipt']),atSimS:seconds,sourceId:id,category:enumeration(['earned-revenue','subsidy','fine','resale','equity']),amountMinor:positive});
const expense=object({type:enumeration(['expense']),atSimS:seconds,sourceId:id,amountMinor:positive});
function event(input:unknown,path='event'){
  const r=record(input,path);
  if(r.type==='advance')return clock(input,path);
  if(r.type==='borrow')return borrow(input,path);
  if(r.type==='repay')return repay(input,path);
  if(r.type==='reserve')return reserve(input,path);
  if(r.type==='close')return close(input,path);
  if(r.type==='receipt')return receipt(input,path);
  if(r.type==='expense')return expense(input,path);
  return fail('unknown event');
}
const entry=object({commandId:id,event});
type Entry=Decoded<typeof entry>;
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
  entries:list(entry,1,DOMAIN_MAX_LIST_SIZE),
});
const archiveShape=object({
  segments:list(archiveSegmentShape,0,DOMAIN_MAX_LIST_SIZE),
  totalArchivedCount:integer,
  tailSegmentSha256:sha256,
});
const bookV1=object({schemaVersion:version1,revision:integer,openingCashMinor:minor,startSimS:seconds,policy,entries:list(entry,0,DOMAIN_MAX_LIST_SIZE)});
const bookV2=object({schemaVersion:version2,revision:integer,openingCashMinor:minor,startSimS:seconds,policy,entries:list(entry,0,DOMAIN_MAX_LIST_SIZE),archive:archiveShape});
type Book=(Decoded<typeof bookV1>|Decoded<typeof bookV2>)&{archive?:DomainArchive<Entry>};
const book=(input:unknown,path='liquidity book'):Book=>{
  const r=record(input,path);
  return r.schemaVersion===2?bookV2(input,path):bookV1(input,path);
};
const cmd=object({expectedRevision:integer,commandId:id,event});
type LoanTerms=Decoded<typeof decodeLoan>;
type RuntimeLoan={terms:LoanTerms;principal:bigint;interest:bigint;interestRecognized:bigint;interestPaid:bigint;principalPaid:bigint;cursor:number;lastBoundary:number;pendingNumerator:bigint;closedAtSimS:number|null;offer:Offer|null};
type Reservation={id:string;amountMinor:string;closed:null|{outcome:'settled'|'released';actualMinor:string;releasedMinor:string;additionalMinor:string}};
export type LiquidityBook=ReadonlyTree<Book>;
// Explicit discriminated type includes accruals pushed by nested recognize().
export type LiquidityReceipt=
  | {type:'interest';commandId:string;loanId:string;throughSimS:number;interestExpenseMinor:string;cashExpenseMinor:string}
  | {type:'borrow';commandId:string;loanId:string;principalReceivedMinor:string}
  | {type:'repay';commandId:string;loanId:string;principalPaidMinor:string;interestPaidMinor:string;cashOutMinor:string}
  | {type:'reservation-close';commandId:string;reservationId:string;outcome:'settled'|'released';actualMinor:string;releasedMinor:string;additionalMinor:string;cashExpenseMinor:string}
  | {type:'receipt';commandId:string;sourceId:string;category:Decoded<typeof receipt>['category'];cashInMinor:string}
  | {type:'expense';commandId:string;sourceId:string;cashExpenseMinor:string};
/** E20 simple noncompounding interest per explicit scenario period, accrued on
 * outstanding principal-time, not on accrued interest. Accrual stops at maturity
 * (no invented default penalty). Carry fractional paise until the next recognition.
 * A repayment crystallizes the partial period through its timestamp. */
type LiqCore={
  cash:bigint;
  locked:bigint;
  now:number;
  activeReservations:number;
  principalSum:bigint;
  interestSum:bigint;
  activeLoans:number;
  loans:Map<string,RuntimeLoan>;
  reservations:Map<string,Reservation>;
  commands:Map<string,Entry['event']>;
  sources:Set<string>;
  usedOffers:Set<string>;
  receiptChunks:(readonly LiquidityReceipt[])[];
};
type LiqDelta={
  parent:LiqNode;
  cash:bigint;
  locked:bigint;
  now:number;
  activeReservations:number;
  principalSum:bigint;
  interestSum:bigint;
  activeLoans:number;
  loans?:Map<string,RuntimeLoan>;
  reservations?:Map<string,Reservation>;
  command?:[string,Entry['event']];
  source?:string;
  usedOffer?:string;
  receipts:LiquidityReceipt[];
};
type LiqNode={core?:LiqCore;delta?:LiqDelta;depth:number};
function lookupLiqMap<V>(node:LiqNode,pickD:(d:LiqDelta)=>Map<string,V>|undefined,pickC:(c:LiqCore)=>Map<string,V>,k:string):V|undefined{
  let cur:LiqNode|undefined=node;
  while(cur){
    if(cur.core)return pickC(cur.core).get(k);
    const m=cur.delta?pickD(cur.delta):undefined;
    if(m&&m.has(k))return m.get(k);
    cur=cur.delta?.parent;
  }
  return undefined;
}
function lookupLiqCmd(node:LiqNode,id:string):Entry['event']|undefined{
  let cur:LiqNode|undefined=node;
  while(cur){
    if(cur.core)return cur.core.commands.get(id);
    if(cur.delta?.command&&cur.delta.command[0]===id)return cur.delta.command[1];
    cur=cur.delta?.parent;
  }
  return undefined;
}
function hasLiqSet(node:LiqNode,kind:'sources'|'usedOffers',k:string):boolean{
  let cur:LiqNode|undefined=node;
  while(cur){
    if(cur.core)return (kind==='sources'?cur.core.sources:cur.core.usedOffers).has(k);
    const v=kind==='sources'?cur.delta?.source:cur.delta?.usedOffer;
    if(v===k)return true;
    cur=cur.delta?.parent;
  }
  return false;
}
function collectLoans(node:LiqNode):Map<string,RuntimeLoan>{
  const layers:Map<string,RuntimeLoan>[]=[];
  let cur:LiqNode|undefined=node;
  while(cur){
    if(cur.core){
      if(!layers.length)return cur.core.loans;
      const out=new Map(cur.core.loans);
      for(let i=layers.length-1;i>=0;i--)for(const [k,v] of layers[i])out.set(k,v);
      return out;
    }
    if(cur.delta?.loans)layers.push(cur.delta.loans);
    cur=cur.delta?.parent;
  }
  return new Map();
}
function materializeLiqNode(node:LiqNode):LiqCore{
  if(node.core)return node.core;
  const deltas:LiqDelta[]=[];
  let cur:LiqNode|undefined=node;
  while(cur&&!cur.core){deltas.push(cur.delta!);cur=cur.delta!.parent;}
  const base=cur!.core!;
  const core:LiqCore={
    cash:node.delta!.cash,
    locked:node.delta!.locked,
    now:node.delta!.now,
    activeReservations:node.delta!.activeReservations,
    principalSum:node.delta!.principalSum,
    interestSum:node.delta!.interestSum,
    activeLoans:node.delta!.activeLoans,
    loans:new Map(base.loans),
    reservations:new Map(base.reservations),
    commands:new Map(base.commands),
    sources:new Set(base.sources),
    usedOffers:new Set(base.usedOffers),
    receiptChunks:[...base.receiptChunks],
  };
  for(let i=deltas.length-1;i>=0;i--){
    const d=deltas[i];
    if(d.loans)for(const [k,v] of d.loans)core.loans.set(k,v);
    if(d.reservations)for(const [k,v] of d.reservations)core.reservations.set(k,v);
    if(d.command)core.commands.set(d.command[0],d.command[1]);
    if(d.source)core.sources.add(d.source);
    if(d.usedOffer)core.usedOffers.add(d.usedOffer);
    if(d.receipts.length)core.receiptChunks.push(d.receipts);
  }
  return core;
}
function initPolicyContext(s:Pick<Book,'openingCashMinor'|'startSimS'|'policy'|'revision'|'entries'|'archive'>){
  const p=s.policy;
  const archivedCount=s.archive?s.archive.totalArchivedCount:0;
  if(s.revision!==archivedCount+s.entries.length)fail('revision does not match history');
  p.ordinary?.offers.sort((a,b)=>order(a.offerId,b.offerId));
  const offers=new Map(p.ordinary?.offers.map(x=>[x.offerId,x])??[]);
  for(const o of offers.values())if(o.interestBps>p.maxInterestBps||o.termS>p.maxTermS||BigInt(o.maxPrincipalMinor)>BigInt(p.creditLimitMinor))fail('lender offer exceeds financing policy');
  return {p,offers,den:BigInt(p.interestPeriodS)*10000n};
}
type PolicyContext=ReturnType<typeof initPolicyContext>;
function principalDue(l:RuntimeLoan,at:number){
  if(!l.offer)return 0n;
  const elapsed=Math.max(0,Math.min(at,l.terms.maturityS)-l.terms.openedS);
  const count=BigInt(Math.floor(elapsed/l.offer.installmentPeriodS));
  return BigInt(l.terms.principalMinor)*count/BigInt(l.offer.termS/l.offer.installmentPeriodS);
}
function overdueAt(l:RuntimeLoan,now:number){
  return l.closedAtSimS===null&&(now>=l.terms.maturityS||principalDue(l,now)>l.principalPaid);
}
function stepLiqEvent(
  ctx:PolicyContext,
  node:LiqNode,
  x:Entry,
):{nextNode:LiqNode;deltaReceipts:LiquidityReceipt[];deltaRes:Map<string,Reservation>}{
  const e=x.event,{p,offers,den}=ctx;
  if(lookupLiqCmd(node,x.commandId))fail('duplicate command');
  const prevState=node.core??node.delta!;
  let {cash,locked,now,activeReservations,principalSum,interestSum,activeLoans}=prevState;
  const deltaLoans=new Map<string,RuntimeLoan>(),deltaRes=new Map<string,Reservation>(),deltaReceipts:LiquidityReceipt[]=[];
  const d:LiqDelta={parent:node,cash,locked,now,activeReservations,principalSum,interestSum,activeLoans,command:[x.commandId,e],receipts:deltaReceipts};
  const free=()=>cash-locked;
  const pay=(n:bigint)=>{if(n>free())fail('insufficient available cash');cash-=n;};
  const getLoan=(id:string)=>deltaLoans.get(id)??lookupLiqMap(node,x=>x.loans,c=>c.loans,id);
  const cloneLoan=(id:string)=>{let l=deltaLoans.get(id);if(l)return l;const orig=lookupLiqMap(node,x=>x.loans,c=>c.loans,id);if(!orig)return undefined;l={...orig};deltaLoans.set(id,l);return l;};
  function recognize(l:RuntimeLoan,to:number,commandId:string){
    if(to<l.cursor)fail('loan accrual time reversed');
    l.pendingNumerator+=l.principal*BigInt(l.terms.interestBps)*BigInt(to-l.cursor);
    l.cursor=to;
    const n=l.pendingNumerator/den;l.pendingNumerator%=den;
    l.interest+=n;l.interestRecognized+=n;interestSum+=n;
    money(l.interest);money(l.interestRecognized);
    if(n>0n)deltaReceipts.push({type:'interest' as const,commandId,loanId:l.terms.id,throughSimS:to,interestExpenseMinor:money(n),cashExpenseMinor:money(0n)});
  }
  function advance(at:number,commandId:string){
    if(at<now)fail('simulation time reversed');
    if(activeLoans>0){
      const allLoans=collectLoans(node);
      for(const [lid,baseL] of allLoans){
        if(baseL.closedAtSimS!==null)continue;
        const end=Math.min(at,baseL.terms.maturityS);
        const periods=(BigInt(end)-BigInt(baseL.terms.openedS))/BigInt(p.interestPeriodS);
        const boundary=end===baseL.terms.maturityS?end:Number(BigInt(baseL.terms.openedS)+periods*BigInt(p.interestPeriodS));
        if(boundary>baseL.lastBoundary){
          const l=cloneLoan(lid)!;
          if(boundary>l.cursor)recognize(l,boundary,commandId);
          l.lastBoundary=boundary;
        }
      }
    }
    now=at;
  }
  advance(e.atSimS,x.commandId);
  if(e.type==='borrow'){
    if(getLoan(e.loanId))fail('duplicate loan');
    if(e.interestBps>p.maxInterestBps||e.maturityS<=now||e.maturityS-now>p.maxTermS)fail('loan terms exceed policy');
    if(activeLoans>0){for(const l of collectLoans(node).values())if(overdueAt(l,now))fail('overdue debt blocks borrowing');}
    const n=BigInt(e.principalMinor);
    let offer:Offer|null=null;
    if(p.ordinary){
      offer=offers.get(e.offerId??'')??fail('authorized lender offer required');
      if(hasLiqSet(node,'usedOffers',offer.offerId))fail('lender offer already used');
      if(now<offer.validFromSimS||now>=offer.expiresAtSimS||BigInt(e.maturityS)!==BigInt(now)+BigInt(offer.termS)||e.interestBps!==offer.interestBps||n<BigInt(offer.minPrincipalMinor)||n>BigInt(offer.maxPrincipalMinor))fail('loan terms mismatch or expired offer');
      if(free()<BigInt(offer.minAvailableCashMinor)||activeLoans>=p.ordinary.maxActiveLoans)fail('borrower eligibility not met');
      d.usedOffer=offer.offerId;
    }else if(e.offerId!==undefined)fail('ordinary lending policy unavailable');
    if(principalSum+n>BigInt(p.creditLimitMinor))fail('credit limit exceeded');
    const terms=decodeLoan({id:e.loanId,principalMinor:e.principalMinor,remainingMinor:e.principalMinor,openedS:now,maturityS:e.maturityS,interestBps:e.interestBps});
    cash+=n;money(cash);principalSum+=n;activeLoans++;
    deltaLoans.set(e.loanId,{terms,principal:n,interest:0n,interestRecognized:0n,interestPaid:0n,principalPaid:0n,cursor:now,lastBoundary:now,pendingNumerator:0n,closedAtSimS:null,offer});
    deltaReceipts.push({type:'borrow' as const,commandId:x.commandId,loanId:e.loanId,principalReceivedMinor:e.principalMinor});
  }else if(e.type==='repay'){
    const l=cloneLoan(e.loanId)??fail('unknown loan');
    if(l.closedAtSimS!==null)fail('loan already repaid');
    recognize(l,Math.min(now,l.terms.maturityS),x.commandId);
    const n=BigInt(e.amountMinor);
    if(n>l.principal+l.interest)fail('repayment exceeds debt');
    pay(n);
    const interest=min(n,l.interest),principal=n-interest;
    if(l.offer?.earlyRepayment==='due-only'&&now<l.terms.maturityS&&principal>principalDue(l,now)-min(principalDue(l,now),l.principalPaid))fail('early principal repayment not authorized');
    l.interest-=interest;l.principal-=principal;l.interestPaid+=interest;l.principalPaid+=principal;
    interestSum-=interest;principalSum-=principal;
    if(l.principal===0n&&l.interest===0n){l.closedAtSimS=now;l.pendingNumerator=0n;activeLoans--;}
    deltaReceipts.push({type:'repay' as const,commandId:x.commandId,loanId:e.loanId,principalPaidMinor:money(principal),interestPaidMinor:money(interest),cashOutMinor:e.amountMinor});
  }else if(e.type==='reserve'){
    if(lookupLiqMap(node,d2=>d2.reservations,c=>c.reservations,e.reservationId))fail('duplicate reservation');
    const n=BigInt(e.amountMinor);
    if(n>free())fail('insufficient available cash');
    locked+=n;
    deltaRes.set(e.reservationId,freeze({id:e.reservationId,amountMinor:e.amountMinor,closed:null}) as Reservation);
    activeReservations++;
  }else if(e.type==='close'){
    const baseR=lookupLiqMap(node,d2=>d2.reservations,c=>c.reservations,e.reservationId)??fail('unknown reservation');
    if(baseR.closed)fail('reservation already closed');
    const n=BigInt(e.actualMinor),reserved=BigInt(baseR.amountMinor);
    if(p.ordinary&&n>reserved+BigInt(p.ordinary.maxReservationOverrunMinor))fail('reservation overrun exceeds policy');
    locked-=reserved;pay(n);
    const released=reserved>n?reserved-n:0n,additional=n>reserved?n-reserved:0n;
    const closedObj=freeze({outcome:e.outcome,actualMinor:e.actualMinor,releasedMinor:money(released),additionalMinor:money(additional)});
    deltaRes.set(e.reservationId,freeze({id:baseR.id,amountMinor:baseR.amountMinor,closed:closedObj}) as Reservation);
    activeReservations--;
    deltaReceipts.push({type:'reservation-close' as const,commandId:x.commandId,reservationId:baseR.id,...closedObj,cashExpenseMinor:e.actualMinor});
  }else if(e.type==='receipt'||e.type==='expense'){
    if(hasLiqSet(node,'sources',e.sourceId))fail('duplicate cash source');
    d.source=e.sourceId;
    if(e.type==='receipt'){
      cash+=BigInt(e.amountMinor);money(cash);
      deltaReceipts.push({type:'receipt' as const,commandId:x.commandId,sourceId:e.sourceId,category:e.category,cashInMinor:e.amountMinor});
    }else{
      pay(BigInt(e.amountMinor));
      deltaReceipts.push({type:'expense' as const,commandId:x.commandId,sourceId:e.sourceId,cashExpenseMinor:e.amountMinor});
    }
  }
  money(cash);money(locked);money(free());
  d.cash=cash;d.locked=locked;d.now=now;d.activeReservations=activeReservations;
  d.principalSum=principalSum;d.interestSum=interestSum;d.activeLoans=activeLoans;
  if(deltaLoans.size)d.loans=deltaLoans;
  if(deltaRes.size)d.reservations=deltaRes;
  const nextNode:LiqNode={delta:d,depth:node.depth+1};
  if(nextNode.depth>=256){nextNode.core=materializeLiqNode(nextNode);nextNode.delta=undefined;nextNode.depth=0;}
  return {nextNode,deltaReceipts,deltaRes};
}
function createProjectionEngine(s:Pick<Book,'openingCashMinor'|'startSimS'|'policy'|'revision'|'entries'|'archive'>){
  const ctx=initPolicyContext(s);
  const core:LiqCore={
    cash:BigInt(s.openingCashMinor),
    locked:0n,
    now:Number(s.startSimS),
    activeReservations:0,
    principalSum:0n,
    interestSum:0n,
    activeLoans:0,
    loans:new Map(),
    reservations:new Map(),
    commands:new Map(),
    sources:new Set(),
    usedOffers:new Set(),
    receiptChunks:[],
  };
  const applyCoreDirect=(x:Entry)=>{
    const tmpNode:LiqNode={core,depth:0};
    const {nextNode}=stepLiqEvent(ctx,tmpNode,x);
    if(nextNode.delta){
      const d=nextNode.delta;
      core.cash=d.cash;core.locked=d.locked;core.now=d.now;core.activeReservations=d.activeReservations;
      core.principalSum=d.principalSum;core.interestSum=d.interestSum;core.activeLoans=d.activeLoans;
      if(d.loans)for(const [k,v] of d.loans)core.loans.set(k,v);
      if(d.reservations)for(const [k,v] of d.reservations)core.reservations.set(k,v);
      if(d.command)core.commands.set(d.command[0],d.command[1]);
      if(d.source)core.sources.add(d.source);
      if(d.usedOffer)core.usedOffers.add(d.usedOffer);
      if(d.receipts.length)core.receiptChunks.push(d.receipts);
    }else{
      const mat=nextNode.core!;
      core.cash=mat.cash;core.locked=mat.locked;core.now=mat.now;core.activeReservations=mat.activeReservations;
      core.principalSum=mat.principalSum;core.interestSum=mat.interestSum;core.activeLoans=mat.activeLoans;
      core.loans=mat.loans;core.reservations=mat.reservations;core.commands=mat.commands;core.sources=mat.sources;core.usedOffers=mat.usedOffers;core.receiptChunks=mat.receiptChunks;
    }
  };
  return {ctx,node:{core,depth:0} as LiqNode,applyCoreDirect};
}
function stubInterest(l:RuntimeLoan,now:number,den:bigint){const end=Math.min(now,l.terms.maturityS);return l.closedAtSimS===null?(l.pendingNumerator+l.principal*BigInt(l.terms.interestBps)*BigInt(end-l.cursor))/den:0n;}
function nodeSummary(node:LiqNode,ctx:PolicyContext){
  const st=node.core??node.delta!;
  let debt=0n,payoff=0n,overdueLoans=0;
  if(st.activeLoans>0||st.principalSum>0n||st.interestSum>0n){
    for(const l of collectLoans(node).values()){
      debt+=l.principal+l.interest;
      payoff+=l.principal+l.interest+stubInterest(l,st.now,ctx.den);
      if(overdueAt(l,st.now))overdueLoans++;
    }
  }
  return {simTimeS:st.now,availableCashMinor:money(st.cash-st.locked),reservedCashMinor:money(st.locked),activeReservations:st.activeReservations,totalDebtMinor:money(debt),totalPayoffMinor:money(payoff),overdueLoans};
}
function nodeView(node:LiqNode,ctx:PolicyContext,revision:number){
  const core=materializeLiqNode(node),now=core.now,p=ctx.p;
  const loanRows=[...core.loans.values()].sort((a,b)=>order(a.terms.id,b.terms.id)).map(l=>{
    const stub=stubInterest(l,now,ctx.den);
    return {loan:decodeLoan({...l.terms,remainingMinor:money(l.principal)}),status:l.closedAtSimS!==null?'repaid':now>=l.terms.maturityS?'matured-unpaid':'active',interestOutstandingMinor:money(l.interest),interestRecognizedMinor:money(l.interestRecognized),interestPaidMinor:money(l.interestPaid),principalPaidMinor:money(l.principalPaid),unrecognizedInterestMinor:money(stub),payoffMinor:money(l.principal+l.interest+stub),closedAtSimS:l.closedAtSimS,...(l.offer?{schedule:{offerId:l.offer.offerId,lenderId:l.offer.lenderId,installmentPeriodS:l.offer.installmentPeriodS,earlyRepayment:l.offer.earlyRepayment,principalDueMinor:money(principalDue(l,now)),overduePrincipalMinor:money(principalDue(l,now)-min(principalDue(l,now),l.principalPaid)),nextDueSimS:l.closedAtSimS!==null||now>=l.terms.maturityS?null:Number(BigInt(l.terms.openedS)+(BigInt(now-l.terms.openedS)/BigInt(l.offer.installmentPeriodS)+1n)*BigInt(l.offer.installmentPeriodS)),overdue:overdueAt(l,now)}}:{})};
  });
  const principal=core.principalSum,interest=core.interestSum;
  const payoff=loanRows.reduce((n,l)=>n+BigInt(l.payoffMinor),0n);
  const receipts:LiquidityReceipt[]=[];
  for(const ch of core.receiptChunks)for(const r of ch)receipts.push(r);
  return {revision,simTimeS:now,cashMinor:money(core.cash),reservedCashMinor:money(core.locked),availableCashMinor:money(core.cash-core.locked),principalOutstandingMinor:money(principal),interestOutstandingMinor:money(interest),totalDebtMinor:money(principal+interest),totalPayoffMinor:money(payoff),remainingCreditMinor:money(BigInt(p.creditLimitMinor)-principal),loans:loanRows,reservations:[...core.reservations.values()],receipts};
}
type LiqView=ReturnType<typeof nodeView>;
type LiqCacheEntry={book:LiquidityBook;ctx:PolicyContext;node:LiqNode;view?:ReadonlyTree<LiqView>};
const trustedLiquidityNodes=new WeakMap<object,LiqCacheEntry>();
function getLiqCached(input:unknown):LiqCacheEntry{
  if(typeof input==='object'&&input!==null){
    const hit=trustedLiquidityNodes.get(input);
    if(hit)return hit;
  }
  const s=book(input);
  if(s.schemaVersion===2)verifyDomainArchive(s.archive);
  const engine=createProjectionEngine(s);
  if(s.archive)for(const seg of s.archive.segments)for(const x of seg.entries)engine.applyCoreDirect(x);
  for(const x of s.entries)engine.applyCoreDirect(x);
  const frozen=freeze(s);
  const rec:LiqCacheEntry={book:frozen,ctx:engine.ctx,node:engine.node};
  trustedLiquidityNodes.set(frozen,rec);
  return rec;
}
/** Single-use in-memory replay session for R29. It starts from validated opening terms,
 * never accepts imported projections, never persists cash or bypasses the R29 source checks.
 * A failed transition poisons the session: partially applied candidate state cannot escape. */
export function createLiquidityReplay(openingCashMinor:unknown,startSimS:unknown,policyInput:unknown){
 const s=book({schemaVersion:1,revision:0,openingCashMinor,startSimS,policy:policyInput,entries:[]});
 const ctx=initPolicyContext(s);
 const node:LiqNode={core:{cash:BigInt(s.openingCashMinor),locked:0n,now:Number(s.startSimS),activeReservations:0,principalSum:0n,interestSum:0n,activeLoans:0,loans:new Map(),reservations:new Map(),commands:new Map(),sources:new Set(),usedOffers:new Set(),receiptChunks:[]},depth:0};
 return liquiditySession({openingCashMinor:s.openingCashMinor,startSimS:s.startSimS,policy:ctx.p},ctx,node,0,s.archive,[]);
}
type LiquiditySession={append(command:unknown):ReadonlyTree<LiquidityReceipt[]>;revision():number;totals():{cashMinor:string;principalOutstandingMinor:string;interestOutstandingMinor:string};summary():ReadonlyTree<ReturnType<typeof nodeSummary>>;inspect():ReadonlyTree<ReturnType<typeof nodeView>>;snapshot():LiquidityBook;fork():LiquiditySession};
type PendingViewDelta={res?:Map<string,Reservation>;receipts:readonly LiquidityReceipt[];loansTouched:boolean};
type SessionViewState={revision:number;now:number;resArr:readonly Reservation[];resIndex:LiqCowIdx;receiptArr:readonly LiquidityReceipt[];view:ReadonlyTree<LiqView>};
function buildLoanRows(node:LiqNode,ctx:PolicyContext,now:number){
  const st=node.core??node.delta!;
  if(st.activeLoans===0&&st.principalSum===0n&&st.interestSum===0n&&collectLoans(node).size===0)return {loanRows:Object.freeze([] as unknown as ReturnType<typeof nodeView>['loans']) as ReturnType<typeof nodeView>['loans'],payoff:0n};
  const loanRows=freeze([...collectLoans(node).values()].sort((a,b)=>order(a.terms.id,b.terms.id)).map(l=>{
    const stub=stubInterest(l,now,ctx.den);
    return {loan:decodeLoan({...l.terms,remainingMinor:money(l.principal)}),status:l.closedAtSimS!==null?'repaid':now>=l.terms.maturityS?'matured-unpaid':'active',interestOutstandingMinor:money(l.interest),interestRecognizedMinor:money(l.interestRecognized),interestPaidMinor:money(l.interestPaid),principalPaidMinor:money(l.principalPaid),unrecognizedInterestMinor:money(stub),payoffMinor:money(l.principal+l.interest+stub),closedAtSimS:l.closedAtSimS,...(l.offer?{schedule:{offerId:l.offer.offerId,lenderId:l.offer.lenderId,installmentPeriodS:l.offer.installmentPeriodS,earlyRepayment:l.offer.earlyRepayment,principalDueMinor:money(principalDue(l,now)),overduePrincipalMinor:money(principalDue(l,now)-min(principalDue(l,now),l.principalPaid)),nextDueSimS:l.closedAtSimS!==null||now>=l.terms.maturityS?null:Number(BigInt(l.terms.openedS)+(BigInt(now-l.terms.openedS)/BigInt(l.offer.installmentPeriodS)+1n)*BigInt(l.offer.installmentPeriodS)),overdue:overdueAt(l,now)}}:{})};
  }));
  const payoff=loanRows.reduce((n,l)=>n+BigInt(l.payoffMinor),0n);
  return {loanRows,payoff};
}
function liquiditySession(
  header:{openingCashMinor:Book['openingCashMinor'];startSimS:Book['startSimS'];policy:Book['policy']},
  ctx:PolicyContext,
  initialNode:LiqNode,
  initialRevision:number,
  initialArchive:DomainArchive<Entry>|undefined,
  initialChunks:(readonly Entry[])[],
  initialViewState?:SessionViewState,
  initialViewDeltas?:PendingViewDelta[],
  initialViewOverflow?:boolean,
  initialSnapshot?:LiquidityBook,
):LiquiditySession{
 let failed=false;
 let curNode=initialNode;
 let revision=initialRevision;
 let archive=initialArchive;
 let entryChunks:(readonly Entry[])[]=initialChunks.slice();
 let activeCount=0;for(const ch of entryChunks)activeCount+=ch.length;
 let viewState=initialViewState;
 let viewOverflow=initialViewOverflow??!initialViewState;
 let viewDeltas:PendingViewDelta[]=viewOverflow||!initialViewDeltas?[]:[...initialViewDeltas];
 let lastSnapshot:LiquidityBook|undefined=initialSnapshot;
 const guard=()=>{if(failed)fail('replay session invalidated');};
 const buildEntries=()=>{
   if(entryChunks.length===0)return [];
   if(entryChunks.length===1)return [...entryChunks[0]];
   const out:Entry[]=[];
   for(const ch of entryChunks)for(const e of ch)out.push(e);
   entryChunks=[out];
   return [...out];
 };
 const computeView=():ReadonlyTree<LiqView>=>{
   if(viewState&&viewState.revision===revision)return viewState.view;
   const st=curNode.core??curNode.delta!;
   if(!viewState||viewOverflow||viewDeltas.length>128){
     const v=freeze(nodeView(curNode,ctx,revision));
     const idxMap=new Map<string,number>();
     for(let i=0;i<v.reservations.length;i++)idxMap.set(v.reservations[i].id,i);
     viewState={revision,now:st.now,resArr:v.reservations as Reservation[],resIndex:new LiqCowIdx(undefined,idxMap),receiptArr:v.receipts as LiquidityReceipt[],view:v};
     viewDeltas=[];
     viewOverflow=false;
     return v;
   }
   let resArr=viewState.resArr,resIndex=viewState.resIndex,resDirty=false;
   for(const vd of viewDeltas){
     if(vd.res&&vd.res.size>0){
       if(!resDirty){resArr=resArr.slice();resIndex=new LiqCowIdx(resIndex);resDirty=true;}
       const mut=resArr as Reservation[];
       for(const [rid,val] of vd.res){
         const pos=resIndex.get(rid);
         if(pos!==undefined)mut[pos]=val;
         else{resIndex.set(rid,mut.length);mut.push(val);}
       }
     }
   }
   if(resDirty){Object.freeze(resArr);if(resIndex.depth>=63)resIndex=resIndex.flatten();}
   let hasNewRec=false;
   for(const vd of viewDeltas)if(vd.receipts.length>0){hasNewRec=true;break;}
   let receiptArr=viewState.receiptArr;
   if(hasNewRec){
     const appended=receiptArr.slice();
     for(const vd of viewDeltas)for(const r of vd.receipts)appended.push(r);
     Object.freeze(appended);
     receiptArr=appended;
   }
   const anyLoans=viewDeltas.some(vd=>vd.loansTouched)||st.activeLoans>0||st.principalSum>0n||st.interestSum>0n||viewState.view.loans.length>0;
   const {loanRows,payoff}=anyLoans?buildLoanRows(curNode,ctx,st.now):{loanRows:viewState.view.loans,payoff:0n};
   const principal=st.principalSum,interest=st.interestSum;
   const viewObj=Object.freeze({
     revision,simTimeS:st.now,cashMinor:money(st.cash),reservedCashMinor:money(st.locked),
     availableCashMinor:money(st.cash-st.locked),principalOutstandingMinor:money(principal),
     interestOutstandingMinor:money(interest),totalDebtMinor:money(principal+interest),
     totalPayoffMinor:money(payoff),remainingCreditMinor:money(BigInt(ctx.p.creditLimitMinor)-principal),
     loans:loanRows,reservations:resArr,receipts:receiptArr,
   }) as ReadonlyTree<LiqView>;
   viewState={revision,now:st.now,resArr,resIndex,receiptArr,view:viewObj};
   viewDeltas=[];
   viewOverflow=false;
   return viewObj;
 };
 return Object.freeze({
   fork(){
     guard();
     if(entryChunks.length>=64){const out:Entry[]=[];for(const ch of entryChunks)for(const e of ch)out.push(e);entryChunks=[out];}
     return liquiditySession(header,ctx,curNode,revision,archive,entryChunks,viewState,viewDeltas,viewOverflow,lastSnapshot);
   },
   append(command:unknown){
     guard();
     try{
       const q=cmd(command);
       if(q.expectedRevision!==revision)fail('STALE_LIQUIDITY_REVISION');
       const row=freeze({commandId:q.commandId,event:q.event}) as Entry;
       const {nextNode,deltaReceipts,deltaRes}=stepLiqEvent(ctx,curNode,row);
       const frozenDelta=freeze(deltaReceipts);
       if(!viewOverflow){
         if(viewDeltas.length>=128){viewDeltas=[];viewOverflow=true;}
         else viewDeltas.push({res:deltaRes.size?deltaRes:undefined,receipts:frozenDelta,loansTouched:q.event.type==='borrow'||q.event.type==='repay'});
       }
       curNode=nextNode;
       revision++;
       activeCount++;
       entryChunks.push([row]);
       if(activeCount>=DOMAIN_COMPACT_TRIGGER){
         const res=compactAppendLog(archive,buildEntries());
         if(res.compacted){archive=res.archive;entryChunks=res.tail.length?[res.tail]:[];activeCount=res.tail.length;}
       }
       return frozenDelta;
     }catch(e){failed=true;throw e;}
   },
   revision:()=>{guard();return revision;},
   totals:()=>{guard();const st=curNode.core??curNode.delta!;return {cashMinor:money(st.cash),principalOutstandingMinor:money(st.principalSum),interestOutstandingMinor:money(st.interestSum)};},
   summary:()=>{guard();return freeze(nodeSummary(curNode,ctx));},
   inspect:()=>{guard();return computeView();},
   snapshot:()=>{
     guard();
     if(lastSnapshot&&lastSnapshot.revision===revision)return lastSnapshot;
     const flat=buildEntries();
     Object.freeze(flat);
     const out:Book=archive
       ?{schemaVersion:2,revision,openingCashMinor:header.openingCashMinor,startSimS:header.startSimS,policy:header.policy,entries:flat,archive}
       :{schemaVersion:1,revision,openingCashMinor:header.openingCashMinor,startSimS:header.startSimS,policy:header.policy,entries:flat};
     const frozen=Object.freeze(out) as LiquidityBook;
     lastSnapshot=frozen;
     trustedLiquidityNodes.set(frozen,{book:frozen,ctx,node:curNode,view:viewState?.revision===revision?viewState.view:undefined});
     return frozen;
   },
 });
}
export function allLiquidityEntries(input:LiquidityBook):LiquidityBook['entries'][number][]{
  if(!input.archive||input.archive.segments.length===0)return [...input.entries];
  const out:LiquidityBook['entries'][number][]=[];
  for(const seg of input.archive.segments)for(const e of seg.entries)out.push(e);
  for(const e of input.entries)out.push(e);
  return out;
}
export function createLiquidityBook(openingCashMinor:unknown,startSimS:unknown,policyInput:unknown):LiquidityBook{
  return decodeLiquidityBook({schemaVersion:1,revision:0,openingCashMinor,startSimS,policy:policyInput,entries:[]});
}
export function decodeLiquidityBook(input:unknown):LiquidityBook{return getLiqCached(input).book;}
export function inspectLiquidityBook(input:unknown):ReadonlyTree<LiqView>{
  const rec=getLiqCached(input);
  if(!rec.view)rec.view=freeze(nodeView(rec.node,rec.ctx,rec.book.revision));
  return rec.view;
}
/** Identical retry returns the prior immutable book even if revision is stale;
 * conflicting command ID rejects. An unseen command requires current revision.
 * This is pure replay, not actual persistent CAS or journal authorization. */
export function applyLiquidityEvent(input:unknown,command:unknown):LiquidityBook{
  const q=cmd(command),rec=getLiqCached(input),s=rec.book;
  const priorEvent=lookupLiqCmd(rec.node,q.commandId);
  if(priorEvent!==undefined){
    if(JSON.stringify(priorEvent)!==JSON.stringify(q.event))fail('command ID conflict');
    return s;
  }
  if(q.expectedRevision!==s.revision)fail('STALE_LIQUIDITY_REVISION');
  const row:Entry={commandId:q.commandId,event:q.event};
  const {nextNode}=stepLiqEvent(rec.ctx,rec.node,row);
  let archive=s.archive as DomainArchive<Entry>|undefined;
  let finalEntries=[...(s.entries as Entry[]),row];
  if(finalEntries.length>=DOMAIN_COMPACT_TRIGGER){
    const res=compactAppendLog(archive,finalEntries);
    if(res.compacted){archive=res.archive;finalEntries=res.tail;}
  }
  const nextBookObj:Book=archive
    ?{schemaVersion:2,revision:s.revision+1,openingCashMinor:s.openingCashMinor,startSimS:s.startSimS,policy:s.policy as Book['policy'],entries:finalEntries,archive}
    :{schemaVersion:1,revision:s.revision+1,openingCashMinor:s.openingCashMinor,startSimS:s.startSimS,policy:s.policy as Book['policy'],entries:finalEntries};
  const frozen=freeze(nextBookObj);
  trustedLiquidityNodes.set(frozen,{book:frozen,ctx:rec.ctx,node:nextNode});
  return frozen;
}
export function findLiquidityReservation(input:unknown,reservationId:string){
  return lookupLiqMap(getLiqCached(input).node,x=>x.reservations,c=>c.reservations,reservationId);
}
export function countActiveLiquidityReservations(input:unknown):number{
  const node=getLiqCached(input).node;
  return (node.core??node.delta!).activeReservations;
}

/** Ordinary lender offers are immutable scenario terms, not real-world banking.
 * Preview only; R28 replay independently enforces offer validity and eligibility.
 * R29 must post the returned borrow action atomically with the authoritative
 * aggregate revision. No independent cash or journal is created. */
const offerRequest=object({offerId:id,loanId:id,atSimS:seconds,principalMinor:positive});
export function prepareOrdinaryBorrow(input:unknown,request:unknown){
 const q=offerRequest(request),rec=getLiqCached(input),s=rec.book,o=s.policy.ordinary?.offers.find(x=>x.offerId===q.offerId)??fail('authorized lender offer required');
 const maturity=BigInt(q.atSimS)+BigInt(o.termS);
 if(maturity>BigInt(MAX_INTEGER))fail('loan maturity overflow');
 const action={type:'borrow' as const,atSimS:q.atSimS,loanId:q.loanId,principalMinor:q.principalMinor,maturityS:Number(maturity),interestBps:o.interestBps,offerId:o.offerId};
 // A preview must not reuse a command ID; check with a distinct bounded ID.
 let n=0,commandId='c19-preview-0';while(lookupLiqCmd(rec.node,commandId)!==undefined)commandId='c19-preview-'+(++n);
 const candidate=applyLiquidityEvent(s,{expectedRevision:s.revision,commandId,event:action});
 return freeze({action,expectedLiquidityRevision:s.revision,loan:inspectLiquidityBook(candidate).loans.find(x=>x.loan.id===q.loanId)??fail('missing preview loan')});
}

function unpostedPayoff(l:RuntimeLoan,now:number,den:bigint){
 return l.principal+l.interest+stubInterest(l,now,den);
}

/** Canonical simulation-time payoff projection without posting or moving the
 * accounting clock. Uses the same accrual numerator, cap and integer floor as
 * repayment; no new scheduled event or historical journal format is needed. */
export function inspectLoanPayoffsAt(input:unknown,targetSimS:unknown){
 const {ctx,node}=getLiqCached(input);
 const asOfSimS=integer(targetSimS,'loan payoff time',(node.core??node.delta!).now);
 let total=0n;
 const loans=[...collectLoans(node).values()].filter(l=>l.closedAtSimS===null)
   .sort((a,b)=>order(a.terms.id,b.terms.id)).map(l=>{
     const payoff=unpostedPayoff(l,asOfSimS,ctx.den);
     total+=payoff;
     return {loanId:l.terms.id,unpostedInterestMinor:money(payoff-l.principal-l.interest),payoffMinor:money(payoff)};
   });
 return freeze({asOfSimS,totalPayoffMinor:money(total),loans});
}

/** Project the exact amount required today, with interest paid first as in the reducer. */
export function inspectLoanServicingAt(input:unknown,targetSimS:unknown){
 const {ctx,node}=getLiqCached(input);
 const asOfSimS=integer(targetSimS,'loan servicing time',(node.core??node.delta!).now);
 const loans=[...collectLoans(node).values()].filter(l=>l.closedAtSimS===null)
   .sort((a,b)=>order(a.terms.id,b.terms.id)).map(l=>{
     const matured=asOfSimS>=l.terms.maturityS;
     const principal=matured?l.principal:maxDuePrincipal(l,asOfSimS);
     const interest=l.interest+stubInterest(l,asOfSimS,ctx.den);
     const next=l.offer?min(BigInt(l.terms.maturityS),BigInt(l.terms.openedS)+(BigInt(asOfSimS-l.terms.openedS)/BigInt(l.offer.installmentPeriodS)+1n)*BigInt(l.offer.installmentPeriodS)):BigInt(l.terms.maturityS);
     return {loanId:l.terms.id,matured,nextDueSimS:matured?null:Number(next),principalDueMinor:money(principal),
       interestToClearMinor:money(interest),paymentDueMinor:money(matured||principal>0n?principal+interest:0n)};
   });
 return freeze({asOfSimS,loans});
}
function maxDuePrincipal(l:RuntimeLoan,at:number){
 const scheduled=principalDue(l,at);
 return min(l.principal,scheduled-min(scheduled,l.principalPaid));
}

/** Look ahead within the current replay node without posting or moving its
 * clock. A due installment or maturity is visible at the authoritative
 * scheduler second, even before the next accounting reporting boundary. */
export function inspectLoanDefaultsAt(input:unknown,targetSimS:unknown){
 const {ctx,node}=getLiqCached(input);
 const now=integer(targetSimS,'loan default assessment time',(node.core??node.delta!).now);
 let maturedUnpaidLoans=0,overdueInstallments=0,defaultedLoans=0,totalPayoff=0n;
 for(const loan of collectLoans(node).values()){
  if(loan.closedAtSimS!==null)continue;
  const mature=now>=loan.terms.maturityS,overdue=principalDue(loan,now)>loan.principalPaid;
  if(mature)maturedUnpaidLoans++;
  if(overdue)overdueInstallments++;
  if(overdueAt(loan,now))defaultedLoans++;
  totalPayoff+=unpostedPayoff(loan,now,ctx.den);
 }
 return {maturedUnpaidLoans,overdueInstallments,defaultedLoans,totalPayoffMinor:money(totalPayoff)};
}
