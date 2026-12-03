// R22 E04–E07. Pure revenue candidates, not cash postings or live railway prices.
import { integer, minor, signedMinor, basisPoints, metres, kilograms, seconds, MAX_INTEGER, type MinorUnits } from '../../domain/units';
import { object, list, distinct, id, sha256, refine, nullable, version1, record as plainRecord, type Decoded } from '../../domain/validation';
import { decodeDemandBook, deliveredDemandQuantity, diffDemandSince, findDemandTrip, type DemandBook } from './demand';
import type { ReadonlyTree } from '../graph';
import { editTrustedArray,trustAndFreeze } from '../authenticated-state';
import {
  compactTerminalEntries,
  DOMAIN_COMPACT_TRIGGER,
  DOMAIN_MAX_LIST_SIZE,
  verifyDomainArchive,
  type DomainArchive,
} from '../domain-checkpoint';

const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const positive=refine(integer,n=>n>0,'must be positive');
const positiveM=refine(metres,n=>n>0,'positive distance required');
const positiveS=refine(seconds,n=>n>0,'positive duration required');
const positiveKg=refine(kilograms,n=>n>0,'positive mass required');
const fail=(s:string):never=>{throw new TypeError('Revenue: '+s);};
const money=(n:bigint):MinorUnits=>minor(String(n));
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function freeze<T>(v:T):ReadonlyTree<T>{return trustAndFreeze(v) as ReadonlyTree<T>;}
const farePolicy=object({baseMinor:minor,rateMinorPerKm:minor,discountBps:basisPoints,capMinor:minor});
const fareInput=object({distanceM:metres,policy:farePolicy});
/** E04: floor once in paise, discount then cap. Zero cap means free fare. */
export function calculateFare(input:unknown):MinorUnits{
  const q=fareInput(input),p=q.policy;
  const n=(BigInt(p.baseMinor)*1000n+BigInt(q.distanceM)*BigInt(p.rateMinorPerKm))*(10000n-BigInt(p.discountBps))/10000000n;
  return money(n>BigInt(p.capMinor)?BigInt(p.capMinor):n);
}
const cargoInput=object({deliveredKg:kilograms,paidDistanceM:metres,rateMinorPerTonneKm:minor,serviceFactorBps:basisPoints});
/** E06: kg * metres / 1e6 = tonne-km; exact rational with one final floor. */
export function calculateCargoRevenue(input:unknown):MinorUnits{
  const q=cargoInput(input);
  return money(BigInt(q.deliveredKg)*BigInt(q.paidDistanceM)*BigInt(q.rateMinorPerTonneKm)*BigInt(q.serviceFactorBps)/10000000000n);
}
const penaltyInput=object({actualDurationS:seconds,promisedDurationS:positiveS,rateMinorPerSecond:minor,capMinor:minor});
/** E07: never negative; explicit contractual cap applied before money decoding. */
export function calculateDelayPenalty(input:unknown):MinorUnits{
  const q=penaltyInput(input),n=BigInt(Math.max(0,q.actualDurationS-q.promisedDurationS))*BigInt(q.rateMinorPerSecond);
  return money(n>BigInt(q.capMinor)?BigInt(q.capMinor):n);
}
const refundPolicy=object({refundBps:basisPoints,capMinor:minor});
const refundInput=object({paidGrossMinor:minor,policy:refundPolicy});
/** Explicit per-class paid-gross refund limit, floor then absolute cap. No prepayment
 * or cash authority: uncollected/cancelled journeys cannot mint refunds. */
export function calculateTicketRefund(input:unknown):MinorUnits{
 const q=refundInput(input),n=BigInt(q.paidGrossMinor)*BigInt(q.policy.refundBps)/10000n;
 return money(n>BigInt(q.policy.capMinor)?BigInt(q.policy.capMinor):n);
}
const passengerShape={bucketId:id,classId:id,quantity:positive,policy:farePolicy};
const basePassenger=object(passengerShape),refundPassenger=object({...passengerShape,refundPolicy});
type PassengerTerm=Decoded<typeof basePassenger>&{refundPolicy?:Decoded<typeof refundPolicy>};
const passengerTerm=(v:unknown,p='passenger term'):PassengerTerm=>Object.hasOwn(plainRecord(v,p),'refundPolicy')?refundPassenger(v,p):basePassenger(v,p);
const cargoTerm=object({bucketId:id,consignmentId:id,massKg:positiveKg,rateMinorPerTonneKm:minor,paidDistanceM:positiveM,serviceFactorBps:basisPoints});
const passengerKey=(x:{bucketId:string;classId:string})=>JSON.stringify([x.bucketId,x.classId]);
const terms=object({tripId:id,policySha256:sha256,segmentDistancesM:list(positiveM,1,31),promisedDurationS:positiveS,delayRateMinorPerSecond:minor,delayCapMinor:minor,passengers:distinct(list(passengerTerm,0,1024),passengerKey),cargo:distinct(list(cargoTerm,0,4096),x=>x.consignmentId)});
const binding=object({serviceId:id,dispatchSimS:seconds,stopIds:list(id,2,32),claims:distinct(list(object({bucketId:id,boardIndex:integer,alightIndex:integer,allocated:integer}),0,128),x=>x.bucketId)});
const passengerReceipt=object({bucketId:id,classId:id,paid:integer,unpaid:integer,refundMinor:minor});
const cargoReceipt=object({consignmentId:id,deliveredKg:kilograms,finalDestinationId:id});
const settlement=object({arrivalSimS:nullable(seconds),passengers:distinct(list(passengerReceipt,0,1024),passengerKey),cargo:distinct(list(cargoReceipt,0,4096),x=>x.consignmentId)});
const totals=object({passengerGrossMinor:minor,passengerRefundMinor:minor,unpaidFaceValueMinor:minor,cargoGrossMinor:minor,delayPenaltyMinor:minor,netRevenueMinor:signedMinor});
const closed=object({evidence:settlement,totals});
const record=object({terms,binding,closed:nullable(closed)});
const transferLeg=object({tripId:id,consignmentId:id});
const transferPlan=object({consignmentId:id,rateMinorPerTonneKm:minor,serviceFactorBps:basisPoints,legs:distinct(list(transferLeg,2,32),x=>x.tripId)});
type TransferPlan=Decoded<typeof transferPlan>;
const version2=(v:unknown,p='schemaVersion'):2=>v===2?2:(():never=>{throw new TypeError(p+': unsupported schema version');})();
const segmentShape=object({
  segmentIndex:integer,
  startOffset:integer,
  endOffset:integer,
  count:integer,
  prevSegmentSha256:sha256,
  entriesSha256:sha256,
  stateDigest:sha256,
  checkpointSha256:sha256,
  entries:list(record,1,DOMAIN_MAX_LIST_SIZE),
});
const archiveShape=object({
  segments:list(segmentShape,0,DOMAIN_MAX_LIST_SIZE),
  totalArchivedCount:integer,
  tailSegmentSha256:sha256,
});
const bookShapeV1={schemaVersion:version1,revision:integer,records:distinct(list(record,0,DOMAIN_MAX_LIST_SIZE),r=>r.terms.tripId)};
const bookShapeV2={schemaVersion:version2,revision:integer,records:distinct(list(record,0,DOMAIN_MAX_LIST_SIZE),r=>r.terms.tripId),archive:archiveShape};
const baseBookV1=object(bookShapeV1),transferBookV1=object({...bookShapeV1,transferPlans:distinct(list(transferPlan,1,DOMAIN_MAX_LIST_SIZE),x=>x.consignmentId)});
const baseBookV2=object(bookShapeV2),transferBookV2=object({...bookShapeV2,transferPlans:distinct(list(transferPlan,1,DOMAIN_MAX_LIST_SIZE),x=>x.consignmentId)});
type BookRow=(Decoded<typeof baseBookV1>|Decoded<typeof baseBookV2>)&{transferPlans?:TransferPlan[];archive?:DomainArchive<RecordRow>};
const book=(v:unknown,p='revenue book'):BookRow=>{
  const r=plainRecord(v,p);
  const hasTransfer=Object.hasOwn(r,'transferPlans');
  if(r.schemaVersion===2)return hasTransfer?transferBookV2(v,p):baseBookV2(v,p);
  return hasTransfer?transferBookV1(v,p):baseBookV1(v,p);
};
type Terms=Decoded<typeof terms>;type Binding=Decoded<typeof binding>;type Settlement=Decoded<typeof settlement>;type RecordRow=Decoded<typeof record>;type Book=Decoded<typeof book>;
export type RevenueBook=ReadonlyTree<Book>;
type DemandTrip=DemandBook['trips'][number];
const demandMetaCache=new WeakMap<object,{kinds:Map<string,string>;buckets:Map<string,DemandBook['buckets'][number]['bucket']>}>();
function getDemandMeta(d:DemandBook){
  let meta=demandMetaCache.get(d);
  if(!meta){
    const kinds=new Map<string,string>(),buckets=new Map<string,DemandBook['buckets'][number]['bucket']>();
    for(const x of d.buckets){kinds.set(x.bucket.id,x.kind);buckets.set(x.bucket.id,x.bucket);}
    meta={kinds,buckets};
    demandMetaCache.set(d,meta);
  }
  return meta;
}
function canonicalTerms(q:Terms):Terms{
  q.passengers.sort((a,b)=>order(a.bucketId,b.bucketId)||order(a.classId,b.classId));
  q.cargo.sort((a,b)=>order(a.consignmentId,b.consignmentId));return q;
}
function canonicalSettlement(q:Settlement):Settlement{
  q.passengers.sort((a,b)=>order(a.bucketId,b.bucketId)||order(a.classId,b.classId));
  q.cargo.sort((a,b)=>order(a.consignmentId,b.consignmentId));return q;
}
function tripBinding(t:DemandTrip):Binding{
  return {serviceId:t.serviceId,dispatchSimS:t.dispatchSimS,stopIds:[...t.stopIds],claims:t.claims.map(c=>({bucketId:c.bucketId,boardIndex:c.boardIndex,alightIndex:c.alightIndex,allocated:c.allocated}))};
}
function getTrip(d:DemandBook,tripId:string):DemandTrip{return findDemandTrip(d,tripId)??fail('unknown demand trip');}
function distance(q:Terms,b:Binding,bucketId:string):number{
  const c=b.claims.find(x=>x.bucketId===bucketId)??fail('unknown claim');
  const sum=q.segmentDistancesM.slice(c.boardIndex,c.alightIndex).reduce((a,v)=>a+BigInt(v),0n);
  if(sum>BigInt(MAX_INTEGER))fail('distance overflow');return Number(sum);
}
function validateTerms(q:Terms,b:Binding,d:DemandBook,t:DemandTrip){
  if(!same(b,tripBinding(t)))fail('locked allocation or stop identity mismatch');
  if(q.segmentDistancesM.length!==b.stopIds.length-1)fail('segment distance count mismatch');
  if(q.segmentDistancesM.reduce((a,v)=>a+BigInt(v),0n)>BigInt(MAX_INTEGER))fail('distance overflow');
  const {kinds}=getDemandMeta(d);
  const sums=new Map(b.claims.map(c=>[c.bucketId,0n]));
  for(const x of q.passengers){
    if(!sums.has(x.bucketId)||kinds.get(x.bucketId)!=='passenger')fail('passenger term does not match OD kind');
    sums.set(x.bucketId,sums.get(x.bucketId)!+BigInt(x.quantity));
    calculateFare({distanceM:distance(q,b,x.bucketId),policy:x.policy});
  }
  for(const x of q.cargo){
    if(!sums.has(x.bucketId)||kinds.get(x.bucketId)!=='freight')fail('cargo term does not match OD kind');
    if(x.paidDistanceM>distance(q,b,x.bucketId))fail('paid cargo distance exceeds locked OD path');
    sums.set(x.bucketId,sums.get(x.bucketId)!+BigInt(x.massKg));
    calculateCargoRevenue({deliveredKg:x.massKg,paidDistanceM:x.paidDistanceM,rateMinorPerTonneKm:x.rateMinorPerTonneKm,serviceFactorBps:x.serviceFactorBps});
  }
  for(const c of b.claims)if(sums.get(c.bucketId)!==BigInt(c.allocated))fail('terms do not reconcile allocated demand');
}
type TransferBinding={plan:ReadonlyTree<TransferPlan>|TransferPlan;index:number;paidDistanceM:number};
type TransferState={bindings:Map<string,TransferBinding>;rows:Map<string,RecordRow>};
const EMPTY_TRANSFERS:TransferState={bindings:new Map(),rows:new Map()};
function legKey(t:string,c:string){return JSON.stringify([t,c]);}
/** Link zero-rate leg terms already bound to distinct R21 reservations. The
 * ordinary R22 record of the last leg is the only source of transfer revenue. */
function transferBindings(s:ReadonlyTree<Pick<Book,'records'|'transferPlans'|'archive'>>|Pick<Book,'records'|'transferPlans'|'archive'>,d:DemandBook):TransferState{
 if(!s.transferPlans||s.transferPlans.length===0)return EMPTY_TRANSFERS;
 const out=new Map<string,TransferBinding>(),rows=new Map<string,RecordRow>();
 if(s.archive){for(const seg of s.archive.segments)for(const r of seg.entries)rows.set(r.terms.tripId,r as RecordRow);}
 for(const r of s.records)rows.set(r.terms.tripId,r as RecordRow);
 const termCounts=new Map<string,number>();
 for(const r of rows.values())for(const x of r.terms.cargo)termCounts.set(x.consignmentId,(termCounts.get(x.consignmentId)??0)+1);
 const {kinds,buckets}=getDemandMeta(d);
 for(const plan of s.transferPlans){
  if(termCounts.has(plan.consignmentId))fail('transfer identity collides with leg or standalone consignment');
  let priorDestination:string|undefined,priorDispatch=-1,mass:number|undefined,total=0n;
  for(const leg of plan.legs){
   const row=rows.get(leg.tripId)??fail('unknown transfer trip');
   const cargo=row.terms.cargo.find(x=>x.consignmentId===leg.consignmentId)??fail('unknown transfer leg');
   const bucket=buckets.get(cargo.bucketId);if(!bucket||kinds.get(cargo.bucketId)!=='freight')return fail('invalid transfer freight OD');
   if(termCounts.get(leg.consignmentId)!==1||out.has(legKey(leg.tripId,leg.consignmentId))||cargo.rateMinorPerTonneKm!=='0')fail('transfer leg must be unique and zero-rate');
   if(priorDestination!==undefined&&(priorDestination!==bucket.origin||row.binding.dispatchSimS<=priorDispatch||cargo.massKg!==mass))fail('discontinuous transfer or inconsistent reserved mass/time');
   priorDestination=bucket.destination;priorDispatch=row.binding.dispatchSimS;mass=cargo.massKg;total+=BigInt(cargo.paidDistanceM);
   out.set(legKey(leg.tripId,leg.consignmentId),{plan,index:plan.legs.indexOf(leg),paidDistanceM:0});
  }
  if(total>BigInt(MAX_INTEGER))fail('transfer paid distance overflow');
  for(const leg of plan.legs)out.get(legKey(leg.tripId,leg.consignmentId))!.paidDistanceM=Number(total);
 }
 return {bindings:out,rows};
}
function compute(r:RecordRow,e:Settlement,d:DemandBook,transfers:ReturnType<typeof transferBindings>){
  const q=r.terms,b=r.binding,t=getTrip(d,q.tripId);
  let passenger=0n,refund=0n,unpaid=0n,cargo=0n,penalty=0n;
  if(t.status==='released'){
    // No prepayments collected by this module: cancelled trips have no realized revenue.
    if(e.arrivalSimS!==null||e.passengers.length||e.cargo.length)fail('released trip cannot recognize revenue');
  }else{
    if((t.status!=='served'&&t.status!=='partial')||e.arrivalSimS===null||e.arrivalSimS<b.dispatchSimS)throw new TypeError('Revenue: trip has not completed delivery');
    if(e.passengers.length!==q.passengers.length||e.cargo.length!==q.cargo.length)fail('incomplete settlement evidence');
    const delivered=new Map(b.claims.map(c=>[c.bucketId,0n]));
    const pmap=new Map(e.passengers.map(x=>[passengerKey(x),x]));
    for(const x of q.passengers){
      const p=pmap.get(passengerKey(x))??fail('missing ticket class evidence');
      const count=BigInt(p.paid)+BigInt(p.unpaid);
      if(count>BigInt(x.quantity)||(t.status==='served'&&count!==BigInt(x.quantity)))fail('ticket counts do not reconcile');
      delivered.set(x.bucketId,delivered.get(x.bucketId)!+count);
      const fare=BigInt(calculateFare({distanceM:distance(q,b,x.bucketId),policy:x.policy}));
      const gross=BigInt(p.paid)*fare;
      if(BigInt(p.refundMinor)>gross)fail('refund exceeds paid revenue');
      if(x.refundPolicy&&BigInt(p.refundMinor)>BigInt(calculateTicketRefund({paidGrossMinor:money(gross),policy:x.refundPolicy})))fail('refund exceeds locked policy');
      if(t.status==='partial'&&p.refundMinor!=='0'&&!x.refundPolicy)fail('partial refund requires locked policy');
      passenger+=gross;refund+=BigInt(p.refundMinor);unpaid+=BigInt(p.unpaid)*fare;
    }
    const cmap=new Map(e.cargo.map(x=>[x.consignmentId,x])),bmap=getDemandMeta(d).buckets;
    for(const x of q.cargo){
      const c=cmap.get(x.consignmentId)??fail('missing final consignment receipt');
      if(c.deliveredKg>x.massKg||(t.status==='served'&&c.deliveredKg!==x.massKg)||c.finalDestinationId!==bmap.get(x.bucketId)!.destination)fail('not valid final delivery');
      delivered.set(x.bucketId,delivered.get(x.bucketId)!+BigInt(c.deliveredKg));
      const transfer=transfers.bindings.get(legKey(q.tripId,x.consignmentId));
      if(transfer){
       if(c.deliveredKg>0&&transfer.index>0){
        const prior=transfer.plan.legs[transfer.index-1],closed=transfers.rows.get(prior.tripId)?.closed;
        const receipt=closed?.evidence.cargo.find(v=>v.consignmentId===prior.consignmentId);
        if(!closed||!receipt||closed.evidence.arrivalSimS===null||closed.evidence.arrivalSimS>b.dispatchSimS||receipt.deliveredKg<c.deliveredKg)fail('transfer exceeds prior delivered mass or arrives before handoff');
       }
       if(transfer.index===transfer.plan.legs.length-1)cargo+=BigInt(calculateCargoRevenue({deliveredKg:c.deliveredKg,paidDistanceM:transfer.paidDistanceM,rateMinorPerTonneKm:transfer.plan.rateMinorPerTonneKm,serviceFactorBps:transfer.plan.serviceFactorBps}));
      }else cargo+=BigInt(calculateCargoRevenue({deliveredKg:c.deliveredKg,paidDistanceM:x.paidDistanceM,rateMinorPerTonneKm:x.rateMinorPerTonneKm,serviceFactorBps:x.serviceFactorBps}));
    }
    for(const c of b.claims)if(delivered.get(c.bucketId)!==BigInt(deliveredDemandQuantity(t,c.bucketId)))fail('delivery quantities do not reconcile demand');
    penalty=BigInt(calculateDelayPenalty({actualDurationS:e.arrivalSimS-b.dispatchSimS,promisedDurationS:q.promisedDurationS,rateMinorPerSecond:q.delayRateMinorPerSecond,capMinor:q.delayCapMinor}));
  }
  // Unpaid face value is a diagnostic, never deducted again as a cash expense.
  return totals({passengerGrossMinor:money(passenger),passengerRefundMinor:money(refund),unpaidFaceValueMinor:money(unpaid),cargoGrossMinor:money(cargo),delayPenaltyMinor:money(penalty),netRevenueMinor:signedMinor(String(passenger+cargo-refund-penalty))});
}
interface RevenueLineageStep{
  prevId:number;
  changedTrips:readonly string[];
}
let nextRevenueLineageId=1;
const revenueLineageIds=new WeakMap<object,number>();
function revenueLineageId(book:object):number{
  let id2=revenueLineageIds.get(book);
  if(id2===undefined){id2=nextRevenueLineageId++;revenueLineageIds.set(book,id2);}
  return id2;
}
interface RevenueIndex{
  book:RevenueBook;
  demand:DemandBook;
  records:Map<string,{row:RecordRow;activeIndex:number}>;
  activeCargo:Map<string,boolean>;
  parent?:RevenueIndex;
  changedRecords?:Map<string,{row:RecordRow;activeIndex:number}>;
  changedCargo?:Map<string,boolean>;
  depth:number;
  lineageTrail?:readonly RevenueLineageStep[];
}
const trustedRevenueBooks=new WeakMap<object,RevenueIndex>();
export function diffRevenueSince(older:RevenueBook,newer:RevenueBook):readonly string[]|null{
  if(older===newer)return [];
  const idx=trustedRevenueBooks.get(newer);
  if(!idx?.lineageTrail)return null;
  const olderId=revenueLineageIds.get(older);
  if(olderId===undefined)return null;
  const changed:string[]=[];
  for(const step of idx.lineageTrail){
    for(const id of step.changedTrips)changed.push(id);
    if(step.prevId===olderId)return changed;
  }
  return null;
}
function flattenRevenueIndex(idx:RevenueIndex,d:DemandBook,lineageTrail?:readonly RevenueLineageStep[]):RevenueIndex{
  const s=idx.book;
  const records=new Map<string,{row:RecordRow;activeIndex:number}>();
  const activeCargo=new Map<string,boolean>();
  const add=(r:RecordRow,activeIndex:number)=>{
    records.set(r.terms.tripId,{row:r,activeIndex});
    const t=getTrip(d,r.terms.tripId);
    if(!(t.status==='released'&&r.closed))for(const c of r.terms.cargo)activeCargo.set(c.consignmentId,true);
  };
  if(s.archive){for(const seg of s.archive.segments)for(const r of seg.entries)add(r as RecordRow,-1);}
  for(let i=0;i<s.records.length;i++)add(s.records[i] as RecordRow,i);
  const flat:RevenueIndex={book:s,demand:d,records,activeCargo,depth:0,lineageTrail};
  trustedRevenueBooks.set(s,flat);
  return flat;
}
function lookupRevRecord(idx:RevenueIndex,tripId:string):{row:RecordRow;activeIndex:number}|undefined{
  let cur:RevenueIndex|undefined=idx;
  while(cur){
    if(cur.changedRecords){const hit=cur.changedRecords.get(tripId);if(hit)return hit;}
    if(cur.depth===0)return cur.records.get(tripId);
    cur=cur.parent;
  }
  return undefined;
}
function isCargoActive(idx:RevenueIndex,consignmentId:string):boolean{
  let cur:RevenueIndex|undefined=idx;
  while(cur){
    if(cur.changedCargo){const hit=cur.changedCargo.get(consignmentId);if(hit!==undefined)return hit;}
    if(cur.depth===0)return cur.activeCargo.get(consignmentId)===true;
    cur=cur.parent;
  }
  return false;
}
export function findRevenueRecord(input:RevenueBook,tripId:string):RevenueBook['records'][number]|undefined{
  const idx=trustedRevenueBooks.get(input);
  if(idx)return lookupRevRecord(idx,tripId)?.row as RevenueBook['records'][number]|undefined;
  if(input.archive){for(const seg of input.archive.segments){const hit=seg.entries.find(r=>r.terms.tripId===tripId);if(hit)return hit;}}
  return input.records.find(r=>r.terms.tripId===tripId);
}
export function allRevenueRecords(input:RevenueBook):RevenueBook['records'][number][]{
  if(!input.archive||input.archive.segments.length===0)return [...input.records];
  const out:RevenueBook['records'][number][]=[];
  for(const seg of input.archive.segments)for(const r of seg.entries)out.push(r);
  for(const r of input.records)out.push(r);
  return out;
}
function insertSortedRecord(records:RecordRow[],row:RecordRow):number{
  let lo=0,hi=records.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(order(records[mid].terms.tripId,row.terms.tripId)<0)lo=mid+1;else hi=mid;}
  records.splice(lo,0,row);
  return lo;
}
function getRevenueIndex(input:unknown,d:DemandBook):RevenueIndex{
  if(typeof input==='object'&&input!==null){
    const hit=trustedRevenueBooks.get(input);
    if(hit){
      if(hit.demand===d)return hit;
      if(!(hit.book.transferPlans?.length)){
        const delta=diffDemandSince(hit.demand,d);
        if(delta!==null){
          let needFull=false;
          for(const tripId of delta){
            const rec=lookupRevRecord(hit,tripId);
            if(rec){
              const t=getTrip(d,tripId);
              if(rec.row.closed&&t.status==='released'){needFull=true;break;}
              if(!rec.row.closed&&t.status!=='reserved'){
                // Open revenue terms awaiting settlement remain valid as long as binding still matches.
                if(!same(rec.row.binding,tripBinding(t)))fail('locked allocation or stop identity mismatch');
              }
            }
          }
          if(!needFull){
            const refreshed:RevenueIndex={...hit,demand:d};
            trustedRevenueBooks.set(hit.book,refreshed);
            return refreshed;
          }
        }
      }
    }
  }
  const decoded=decodeRevenueBook(input,d);
  return trustedRevenueBooks.get(decoded)!;
}
/** Reconcile immutable book with authoritative R21 snapshot; rejects inconsistent
 * restored receipts. This is consistency validation, not authentication of saves. */
export function decodeRevenueBook(input:unknown,demand:unknown):RevenueBook{
  const d=decodeDemandBook(demand);
  let priorHit:RevenueIndex|undefined;
  if(typeof input==='object'&&input!==null){
    priorHit=trustedRevenueBooks.get(input);
    if(priorHit&&priorHit.demand===d)return priorHit.book;
  }
  const s=priorHit?(priorHit.book as unknown as Book):book(input),activeCargo=new Map<string,boolean>(),recordsMap=new Map<string,{row:RecordRow;activeIndex:number}>();
  if(!priorHit){s.records.sort((a,b)=>order(a.terms.tripId,b.terms.tripId));s.transferPlans?.sort((a,b)=>order(a.consignmentId,b.consignmentId));}
  const checkRow=(r:RecordRow,activeIndex:number)=>{
    if(recordsMap.has(r.terms.tripId))fail('duplicate trip terms');
    recordsMap.set(r.terms.tripId,{row:r,activeIndex});
    const t=getTrip(d,r.terms.tripId);if(!priorHit)canonicalTerms(r.terms);validateTerms(r.terms,r.binding,d,t);
    if(r.closed&&!priorHit)canonicalSettlement(r.closed.evidence);
    // A released and closed reservation may be rebooked; delivered/active IDs cannot.
    if(!(t.status==='released'&&r.closed))for(const c of r.terms.cargo){
      if(activeCargo.get(c.consignmentId))fail('duplicate active or delivered consignment');activeCargo.set(c.consignmentId,true);
    }
  };
  if(!priorHit&&s.schemaVersion===2){
    verifyDomainArchive(s.archive);
    for(const seg of s.archive!.segments){
      for(const r of seg.entries){
        if(!r.closed)fail('archived revenue record must be closed');
        checkRow(r,-1);
      }
    }
  }else if(s.schemaVersion===2&&s.archive){
    for(const seg of s.archive.segments)for(const r of seg.entries)checkRow(r as RecordRow,-1);
  }
  for(let i=0;i<s.records.length;i++)checkRow(s.records[i] as RecordRow,i);
  const transfers=transferBindings(s as RevenueBook,d);
  if(s.archive){
    for(const seg of s.archive.segments)for(const r of seg.entries)if(r.closed&&!same(compute(r,r.closed.evidence,d,transfers),r.closed.totals))fail('stored revenue totals mismatch');
  }
  for(const r of s.records)if(r.closed&&!same(compute(r,r.closed.evidence,d,transfers),r.closed.totals))fail('stored revenue totals mismatch');
  const out=priorHit?priorHit.book:freeze(s);
  trustedRevenueBooks.set(out,{book:out,demand:d,records:recordsMap,activeCargo,depth:0,lineageTrail:priorHit?.lineageTrail});
  return out;
}
export function createRevenueBook():RevenueBook{return decodeRevenueBook({schemaVersion:1,revision:0,records:[]},{schemaVersion:1,revision:0,buckets:[],trips:[]});}
const issueCommand=object({expectedRevision:integer,expectedDemandRevision:integer,terms});
const settleCommand=object({expectedRevision:integer,expectedDemandRevision:integer,tripId:id,evidence:settlement});
function current(input:unknown,demand:unknown,revision:number,demandRevision:number){
  const d=decodeDemandBook(demand),s=decodeRevenueBook(input,d);
  if(s.revision!==revision||d.revision!==demandRevision)fail('STALE_REVENUE_OR_DEMAND_REVISION');
  if(revision===MAX_INTEGER)fail('revision overflow');
  return {d,s:book(structuredClone(s))};
}
function finalizeRevenueIncrement(
  prevIdx:RevenueIndex,
  d:DemandBook,
  nextRecords:RecordRow[],
  changedRecords:Map<string,{row:RecordRow;activeIndex:number}>,
  changedCargo:Map<string,boolean>,
):RevenueBook{
  const prev=prevIdx.book;
  let archive=prev.archive as DomainArchive<RecordRow>|undefined;
  let finalRecords=nextRecords;
  let forceFlat=false;
  if(finalRecords.length>=DOMAIN_COMPACT_TRIGGER&&!(prev.transferPlans?.length)){
    const compacted=compactTerminalEntries(archive,finalRecords,r=>r.closed!==null);
    if(compacted.compacted){archive=compacted.archive;finalRecords=compacted.tail;forceFlat=true;}
  }
  const baseObj=archive
    ?{schemaVersion:2 as const,revision:prev.revision+1,records:finalRecords,archive,...(prev.transferPlans?{transferPlans:[...prev.transferPlans]}:{})}
    :{schemaVersion:1 as const,revision:prev.revision+1,records:finalRecords,...(prev.transferPlans?{transferPlans:[...prev.transferPlans]}:{})};
  const out=freeze(baseObj) as RevenueBook;
  revenueLineageId(out);
  const changedTripIds=[...changedRecords.keys()];
  const trail:RevenueLineageStep[]=[{prevId:revenueLineageId(prev),changedTrips:changedTripIds},...(prevIdx.lineageTrail?prevIdx.lineageTrail.slice(0,31):[])];
  if(forceFlat||prevIdx.depth>=63){
    return flattenRevenueIndex({book:out,demand:d,records:new Map(),activeCargo:new Map(),depth:prevIdx.depth+1},d,trail).book;
  }
  trustedRevenueBooks.set(out,{book:out,demand:d,records:prevIdx.records,activeCargo:prevIdx.activeCargo,parent:prevIdx,changedRecords,changedCargo,depth:prevIdx.depth+1,lineageTrail:trail});
  return out;
}
/** Lock fare policies, paid distances and final-consignment IDs against the R21
 * reservation. Segment distances and policy hash come from trusted R10/R34 caller. */
export function issueRevenueTerms(input:unknown,demand:unknown,command:unknown):RevenueBook{
  const q=issueCommand(command),d=decodeDemandBook(demand),idx=getRevenueIndex(input,d),prev=idx.book;
  if(prev.revision!==q.expectedRevision||d.revision!==q.expectedDemandRevision)fail('STALE_REVENUE_OR_DEMAND_REVISION');
  if(prev.revision===MAX_INTEGER)fail('revision overflow');
  const t=getTrip(d,q.terms.tripId);
  if(t.status!=='reserved')fail('terms require reserved trip');
  if(lookupRevRecord(idx,t.tripId))fail('duplicate trip terms');
  const cleanTerms=canonicalTerms(q.terms),bindingRow=tripBinding(t);
  validateTerms(cleanTerms,bindingRow,d,t);
  const changedCargo=new Map<string,boolean>();
  for(const c of cleanTerms.cargo){
    if(isCargoActive(idx,c.consignmentId))fail('duplicate active or delivered consignment');
    changedCargo.set(c.consignmentId,true);
  }
  const newRow:RecordRow={terms:cleanTerms,binding:bindingRow,closed:null};
  const nextRecords=[...(prev.records as RecordRow[])];
  const activeIndex=insertSortedRecord(nextRecords,newRow);
  const changedRecords=new Map([[newRow.terms.tripId,{row:newRow,activeIndex}]]);
  return finalizeRevenueIncrement(idx,d,nextRecords,changedRecords,changedCargo);
}
/** Recognize a completed trip once. Final delivery evidence must come from
 * authoritative arrival/consignment events; no intermediate transfer payout.
 * R34/R35/R39 commit together with demand and journal via actual atomic CAS. */
export function settleRevenue(input:unknown,demand:unknown,command:unknown):RevenueBook{
  const q=settleCommand(command),d=decodeDemandBook(demand),idx=getRevenueIndex(input,d),prev=idx.book;
  if(prev.revision!==q.expectedRevision||d.revision!==q.expectedDemandRevision)fail('STALE_REVENUE_OR_DEMAND_REVISION');
  if(prev.revision===MAX_INTEGER)fail('revision overflow');
  const found=lookupRevRecord(idx,q.tripId);
  if(!found||found.activeIndex<0)return fail('missing locked terms');
  const prevRow=found.row;
  if(prevRow.closed)fail('trip revenue already settled');
  const t=getTrip(d,q.tripId);
  const transfers=prev.transferPlans?.length?transferBindings(prev,d):EMPTY_TRANSFERS;
  const e=canonicalSettlement(q.evidence);
  const nextRow:RecordRow={terms:prevRow.terms,binding:prevRow.binding,closed:{evidence:e,totals:compute(prevRow,e,d,transfers)}};
  const records=prev.records as RecordRow[];
  const actualIdx=records[found.activeIndex]?.terms.tripId===q.tripId?found.activeIndex:records.findIndex(x=>x.terms.tripId===q.tripId);
  const nextRecords=editTrustedArray(records,actualIdx,1,[nextRow]);
  const changedRecords=new Map([[nextRow.terms.tripId,{row:nextRow,activeIndex:actualIdx}]]);
  const changedCargo=new Map<string,boolean>();
  if(t.status==='released')for(const c of nextRow.terms.cargo)changedCargo.set(c.consignmentId,false);
  return finalizeRevenueIncrement(idx,d,nextRecords,changedRecords,changedCargo);
}

const registerTransfer=object({expectedRevision:integer,expectedDemandRevision:integer,plan:transferPlan});
/** Register an immutable linked consignment before any leg is terminal. All legs
 * are existing reserved R21/R22 records. No independent cargo inventory or payout
 * journal is introduced. The R35/C25 caller must commit candidates atomically. */
export function registerFreightTransfer(input:unknown,demand:unknown,command:unknown):RevenueBook{
 const q=registerTransfer(command),{d,s}=current(input,demand,q.expectedRevision,q.expectedDemandRevision);
 for(const leg of q.plan.legs){
  const row=s.records.find(r=>r.terms.tripId===leg.tripId);
  if(!row||row.closed||getTrip(d,leg.tripId).status!=='reserved')fail('transfer registration requires open reserved legs');
 }
 s.transferPlans=[...(s.transferPlans??[]),q.plan];s.revision++;
 return decodeRevenueBook(s,d);
}
