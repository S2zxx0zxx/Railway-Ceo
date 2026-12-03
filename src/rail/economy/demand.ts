// R21: original deterministic demand contracts. All inputs are scenario data,
// never inferred actual Indian Railway demand. No wall clock, RNG or writable singleton.
import { decodeDemandBucket } from '../../domain/models';
import { integer, minor, seconds, seats, kilograms, checkedAdd, MAX_INTEGER } from '../../domain/units';
import { object, list, distinct, enumeration, id, refine, version1, sha256, text, record, type Decoded } from '../../domain/validation';
import type { ReadonlyTree } from '../graph';
import { editTrustedArray,trustAndFreeze } from '../authenticated-state';
import { digest } from '../routing';
import {
  compactTerminalEntries,
  DOMAIN_COMPACT_TRIGGER,
  DOMAIN_MAX_LIST_SIZE,
  verifyDomainArchive,
  type DomainArchive,
  type SealedDomainSegment,
} from '../domain-checkpoint';

const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
function freeze<T>(v:T):ReadonlyTree<T>{return trustAndFreeze(v) as ReadonlyTree<T>;}
const positive=refine(integer,n=>n>0,'must be positive');
const positiveMinor=refine(minor,n=>n!=='0','positive reference fare required');
const factor=(v:unknown,p?:string)=>integer(v,p,0,100000);
const ratioBound=(v:unknown,p?:string)=>integer(v,p,100,1000000);
const elasticity=(v:unknown,p?:string)=>integer(v,p,-40000,0);
const kind=enumeration(['passenger','freight']);
const demandFields={baseDemand:integer,fareMinor:minor,referenceFareMinor:positiveMinor,generalizedTimeS:positive,referenceTimeS:positive,fareElasticityBps:elasticity,timeElasticityBps:elasticity,serviceQualityBps:factor,minRatioBps:ratioBound,maxRatioBps:ratioBound,maxDemand:integer};
const ratioValid=(x:{minRatioBps:number;maxRatioBps:number})=>x.minRatioBps<=10000&&x.maxRatioBps>=10000;
const demandInput=refine(object({...demandFields,seasonBps:factor}),ratioValid,'ratio bounds must bracket one');
const SCALE=10n**12n;
function sqrt(n:bigint):bigint{
  if(n<2n)return n;
  let x=n,y=(x+1n)/2n;
  while(y<x){x=y;y=(x+n/x)/2n;}
  return x;
}
function ratio(n:bigint,d:bigint,lo:number,hi:number):bigint{
  const x=n*SCALE/d,min=BigInt(lo)*SCALE/10000n,max=BigInt(hi)*SCALE/10000n;
  return x<min?min:x>max?max:x;
}
// Fixed-point negative power: integer exponent plus 32 binary fractional bits.
// All intermediate rounding floors; no Math.pow/platform-specific floating rounding.
function negativePower(r:bigint,elasticityBps:number):bigint{
  const magnitude=-elasticityBps,base=SCALE*SCALE/r;
  let out=SCALE,root=base,rem=magnitude%10000;
  for(let i=0;i<Math.floor(magnitude/10000);i++)out=out*base/SCALE;
  for(let i=0;i<32&&rem!==0;i++){
    root=sqrt(root*SCALE);rem*=2;
    if(rem>=10000){out=out*root/SCALE;rem-=10000;}
  }
  return out;
}
/** E01: bounded D0*(fare/F0)^ef*(time/T0)^et*season*quality.
 * Counts are passengers or kg as chosen by the OD bucket kind.
 * Explicit scenario ratio bounds make free fare finite. Cap and floor once at output.
 * 1e12 fixed-point factors, 32 fractional exponent bits; balance/calibration is external. */
export function estimateDemand(input:unknown):number{
  const q=demandInput(input),f=ratio(BigInt(q.fareMinor),BigInt(q.referenceFareMinor),q.minRatioBps,q.maxRatioBps),t=ratio(BigInt(q.generalizedTimeS),BigInt(q.referenceTimeS),q.minRatioBps,q.maxRatioBps);
  const value=BigInt(q.baseDemand)*negativePower(f,q.fareElasticityBps)*negativePower(t,q.timeElasticityBps)*BigInt(q.seasonBps)*BigInt(q.serviceQualityBps)/(SCALE*SCALE*10000n*10000n);
  return Number(value>BigInt(q.maxDemand)?BigInt(q.maxDemand):value);
}
const weight=object({serviceId:id,weight:integer});
const market=object({available:integer,outsideWeight:positive,services:distinct(list(weight,0,10000),v=>v.serviceId)});
/** E02: exact Hamilton allocation of supplied nonnegative utility weights,
 * including the positive outside option. Equal remainders prefer outside,
 * then ASCII service ID; zero weights never receive a unit. */
export function allocateMarket(input:unknown){
  const q=market(input),rows=[{serviceId:null as string|null,weight:q.outsideWeight},...q.services.sort((a,b)=>order(a.serviceId,b.serviceId))];
  const sum=rows.reduce((a,b)=>a+BigInt(b.weight),0n);
  const shares=rows.map(r=>{const n=BigInt(q.available)*BigInt(r.weight);return {serviceId:r.serviceId,units:Number(n/sum),remainder:n%sum};});
  let left=q.available-shares.reduce((n,r)=>n+r.units,0);
  const ranked=[...shares].sort((a,b)=>a.remainder===b.remainder?order(a.serviceId??'',b.serviceId??''):a.remainder>b.remainder?-1:1);
  for(let i=0;i<left;i++)ranked[i].units++;
  return freeze({available:q.available,outside:shares[0].units,services:shares.slice(1).map(s=>({serviceId:s.serviceId,units:s.units}))});
}
const bucketEntry=object({kind,bucket:decodeDemandBucket});
const claimInput=object({bucketId:id,boardIndex:integer,alightIndex:integer,requested:positive,outsideWeight:positive,services:distinct(list(weight,1,10000),v=>v.serviceId)});
const tripSpec=object({tripId:id,serviceId:id,dispatchSimS:seconds,stopIds:list(id,2,32),capacitySeats:seats,cargoCapacityKg:kilograms,claims:distinct(list(claimInput,0,128),c=>c.bucketId)});
const claimResult=object({...{bucketId:id,boardIndex:integer,alightIndex:integer,requested:positive},allocated:integer,marketQuota:integer,unmet:integer});
const tripShape={tripId:id,serviceId:id,dispatchSimS:seconds,stopIds:list(id,2,32),capacitySeats:seats,cargoCapacityKg:kilograms,status:enumeration(['reserved','served','released','partial']),claims:distinct(list(claimResult,0,128),c=>c.bucketId)};
const delivery=object({stopIndex:integer,quantities:distinct(list(object({bucketId:id,delivered:integer}),1,128),x=>x.bucketId)});
const baseTrip=object(tripShape),partialTrip=object({...tripShape,delivery});
type TripRow=Decoded<typeof baseTrip>&{delivery?:Decoded<typeof delivery>};
const tripRecord=(v:unknown,p='trip'):TripRow=>Object.hasOwn(record(v,p),'delivery')?partialTrip(v,p):baseTrip(v,p);
const segmentShape=object({
  segmentIndex:integer,
  startOffset:integer,
  endOffset:integer,
  count:integer,
  prevSegmentSha256:sha256,
  entriesSha256:sha256,
  stateDigest:sha256,
  checkpointSha256:sha256,
  entries:list(tripRecord,1,DOMAIN_MAX_LIST_SIZE),
});
const archiveShape=object({
  segments:list(segmentShape,0,DOMAIN_MAX_LIST_SIZE),
  totalArchivedCount:integer,
  tailSegmentSha256:sha256,
});
const bookV1=object({schemaVersion:version1,revision:integer,buckets:distinct(list(bucketEntry,0,DOMAIN_MAX_LIST_SIZE),e=>e.bucket.id),trips:distinct(list(tripRecord,0,DOMAIN_MAX_LIST_SIZE),t=>t.tripId)});
const version2=(v:unknown,p='schemaVersion'):2=>v===2?2:(():never=>{throw new TypeError(p+': unsupported schema version');})();
const bookV2=object({schemaVersion:version2,revision:integer,buckets:distinct(list(bucketEntry,0,DOMAIN_MAX_LIST_SIZE),e=>e.bucket.id),trips:distinct(list(tripRecord,0,DOMAIN_MAX_LIST_SIZE),t=>t.tripId),archive:archiveShape});
type BookV1=Decoded<typeof bookV1>;
type BookV2=Decoded<typeof bookV2>;
type Book=(BookV1|BookV2)&{archive?:DomainArchive<TripRow>};
const book=(input:unknown,path='demand book'):Book=>{
  const r=record(input,path);
  return r.schemaVersion===2?bookV2(input,path):bookV1(input,path);
};
type Bucket=Decoded<typeof bucketEntry>;
type Trip=Decoded<typeof tripRecord>;
type Claim=Decoded<typeof claimResult>;
export type DemandBook=ReadonlyTree<Book>;
const fail=(reason:string):never=>{throw new TypeError('Demand: '+reason);};
export const isRelocationService=(serviceId:string)=>serviceId.startsWith('r36:relocation:')&&serviceId.length>'r36:relocation:'.length;
function checkPurpose(t:{serviceId:string;claims:readonly unknown[]}){
  if(isRelocationService(t.serviceId)?t.claims.length!==0:t.claims.length===0)fail('only explicit empty relocation may omit demand claims');
}
function compareClaim(a:{boardIndex:number;alightIndex:number;bucketId:string},b:typeof a){return a.boardIndex-b.boardIndex||a.alightIndex-b.alightIndex||order(a.bucketId,b.bucketId);}
/** Shared half-open admission window for booked demand and live projections.
 * Inputs are authoritative, schema-validated bucket and simulation time. */
export function isDemandWindowOpen(bucket:Readonly<Pick<Bucket['bucket'],'intervalStartS'|'intervalEndS'>>,atSimS:number):boolean{
  return atSimS>=bucket.intervalStartS&&atSimS<bucket.intervalEndS;
}
function checkClaim(c:{boardIndex:number;alightIndex:number},b:Bucket,t:Pick<Trip,'stopIds'|'dispatchSimS'>){
  if(c.boardIndex>=c.alightIndex||c.alightIndex>=t.stopIds.length||t.stopIds[c.boardIndex]!==b.bucket.origin||t.stopIds[c.alightIndex]!==b.bucket.destination)fail('OD does not match ordered stops');
  if(!isDemandWindowOpen(b.bucket,t.dispatchSimS))fail('outside OD interval');
}
function sorted(s:Book):Book{
  s.buckets.sort((a,b)=>order(a.bucket.id,b.bucket.id));s.trips.sort((a,b)=>order(a.tripId,b.tripId));
  for(const t of s.trips){t.claims.sort(compareClaim);t.delivery?.quantities.sort((a,b)=>order(a.bucketId,b.bucketId));}
  if(s.archive){for(const seg of s.archive.segments){for(const t of seg.entries){t.claims.sort(compareClaim);t.delivery?.quantities.sort((a,b)=>order(a.bucketId,b.bucketId));}}}
  return s;
}
function indexes(s:{buckets:readonly Bucket[]}){
  const byId=new Map(s.buckets.map((e,i)=>[e.bucket.id,{entry:e as Bucket,index:i}]));
  const groups=new Map<string,Bucket[]>();
  for(const e of s.buckets){const k=JSON.stringify([e.kind,e.bucket.origin,e.bucket.destination]),a=groups.get(k)??[];a.push(e as Bucket);groups.set(k,a);}
  for(const group of groups.values()){
    group.sort((a,b)=>a.bucket.intervalStartS-b.bucket.intervalStartS||order(a.bucket.id,b.bucket.id));
    for(let i=1;i<group.length;i++)if(group[i-1].bucket.intervalEndS>group[i].bucket.intervalStartS)fail('overlapping OD buckets');
  }
  return byId;
}
function lookup(byId:Map<string,Bucket>|ReadonlyMap<string,{entry:Bucket;index:number}>,key:string):Bucket{
  const v=(byId as Map<string,any>).get(key);
  if(!v)fail('unknown bucket: '+key);
  return 'entry' in v?v.entry:v;
}
function capacities(t:Pick<Trip,'stopIds'|'capacitySeats'|'cargoCapacityKg'>){
  return {passenger:Array<number>(t.stopIds.length-1).fill(t.capacitySeats),freight:Array<number>(t.stopIds.length-1).fill(t.cargoCapacityKg)};
}
function consumeCapacity(left:number[],c:{boardIndex:number;alightIndex:number},n:number){
  for(let i=c.boardIndex;i<c.alightIndex;i++){if(n>left[i])fail('segment capacity exceeded');left[i]-=n;}
}
/** Exact per-claim terminal delivery for partial cancellation; legacy served and
 * released records retain their original serialization and semantics. */
function partialQuantities(t:Trip):Map<string,number>{
 if(t.status!=='partial'){if(t.delivery!==undefined)fail('delivery evidence only for partial trip');return new Map();}
 const e=t.delivery;if(!e||e.stopIndex<1||e.stopIndex>=t.stopIds.length||e.quantities.length!==t.claims.length)fail('invalid partial delivery evidence');
 const q=new Map(e!.quantities.map(x=>[x.bucketId,x.delivered]));let delivered=0n,released=0n;
 for(const c of t.claims){
  const n=q.get(c.bucketId);if(n===undefined||n>c.allocated||(n>0&&c.alightIndex>e!.stopIndex))fail('invalid delivered claim quantity or stop');
  delivered+=BigInt(n!);released+=BigInt(c.allocated-n!);
 }
 if(delivered===0n||released===0n&&e!.stopIndex===t.stopIds.length-1)fail('partial outcome requires delivery and an unfinished route or released quantities');
 return q;
}
export function deliveredDemandQuantity(t:DemandBook['trips'][number],bucketId:string):number{
 const c=t.claims.find(x=>x.bucketId===bucketId);if(!c)fail('unknown delivered claim');
 return t.status==='served'?c!.allocated:t.status==='partial'?(t.delivery?.quantities.find(x=>x.bucketId===bucketId)?.delivered??fail('missing partial quantity')):0;
}
interface DemandLineageStep{
  prevId:number;
  changedTrips:readonly string[];
}
let nextDemandLineageId=1;
const demandLineageIds=new WeakMap<object,number>();
function demandLineageId(book:object):number{
  let id2=demandLineageIds.get(book);
  if(id2===undefined){id2=nextDemandLineageId++;demandLineageIds.set(book,id2);}
  return id2;
}
interface DemandBookIndex{
  book:DemandBook;
  buckets:Map<string,{entry:Bucket;index:number}>;
  trips:Map<string,{trip:Trip;activeIndex:number}>;
  parent?:DemandBookIndex;
  changedBuckets?:Map<string,{entry:Bucket;index:number}>;
  changedTrips?:Map<string,{trip:Trip;activeIndex:number}>;
  depth:number;
  lineageTrail?:readonly DemandLineageStep[];
}
const trustedDemandBooks=new WeakMap<object,DemandBookIndex>();
export function diffDemandSince(older:DemandBook,newer:DemandBook):readonly string[]|null{
  if(older===newer)return [];
  const idx=trustedDemandBooks.get(newer);
  if(!idx?.lineageTrail)return null;
  const olderId=demandLineageIds.get(older);
  if(olderId===undefined)return null;
  const changed:string[]=[];
  for(const step of idx.lineageTrail){
    for(const id of step.changedTrips)changed.push(id);
    if(step.prevId===olderId)return changed;
  }
  return null;
}
function flattenDemandIndex(idx:DemandBookIndex,lineageTrail?:readonly DemandLineageStep[]):DemandBookIndex{
  if(idx.depth===0)return idx;
  const buckets=new Map(idx.book.buckets.map((e,i)=>[e.bucket.id,{entry:e as Bucket,index:i}]));
  const trips=new Map<string,{trip:Trip;activeIndex:number}>();
  const s=idx.book;
  if(s.archive){for(const seg of s.archive.segments)for(const t of seg.entries)trips.set(t.tripId,{trip:t as Trip,activeIndex:-1});}
  for(let i=0;i<s.trips.length;i++)trips.set(s.trips[i].tripId,{trip:s.trips[i] as Trip,activeIndex:i});
  const flat:DemandBookIndex={book:s,buckets,trips,depth:0,lineageTrail};
  trustedDemandBooks.set(s,flat);
  return flat;
}
function lookupBucketIdx(idx:DemandBookIndex,bucketId:string):{entry:Bucket;index:number}{
  let cur:DemandBookIndex|undefined=idx;
  while(cur){
    if(cur.changedBuckets){const hit=cur.changedBuckets.get(bucketId);if(hit)return hit;}
    if(cur.depth===0){const hit=cur.buckets.get(bucketId);if(hit)return hit;break;}
    cur=cur.parent;
  }
  return fail('unknown bucket: '+bucketId);
}
function lookupTripIdx(idx:DemandBookIndex,tripId:string):{trip:Trip;activeIndex:number}|undefined{
  let cur:DemandBookIndex|undefined=idx;
  while(cur){
    if(cur.changedTrips){const hit=cur.changedTrips.get(tripId);if(hit)return hit;}
    if(cur.depth===0)return cur.trips.get(tripId);
    cur=cur.parent;
  }
  return undefined;
}
function getDemandIndex(input:unknown):DemandBookIndex{
  if(typeof input==='object'&&input!==null){const hit=trustedDemandBooks.get(input);if(hit)return hit;}
  const decoded=decodeDemandBook(input);
  return trustedDemandBooks.get(decoded)!;
}
export function findDemandBucket(input:DemandBook,bucketId:string):DemandBook['buckets'][number]|undefined{
  const idx=trustedDemandBooks.get(input);
  if(idx){
    let cur:DemandBookIndex|undefined=idx;
    while(cur){
      if(cur.changedBuckets){const hit=cur.changedBuckets.get(bucketId);if(hit)return hit.entry as DemandBook['buckets'][number];}
      if(cur.depth===0)return cur.buckets.get(bucketId)?.entry as DemandBook['buckets'][number]|undefined;
      cur=cur.parent;
    }
  }
  return input.buckets.find(e=>e.bucket.id===bucketId);
}
export function findDemandTrip(input:DemandBook,tripId:string):DemandBook['trips'][number]|undefined{
  const idx=trustedDemandBooks.get(input);
  if(idx)return lookupTripIdx(idx,tripId)?.trip as DemandBook['trips'][number]|undefined;
  if(input.archive){for(const seg of input.archive.segments){const hit=seg.entries.find(t=>t.tripId===tripId);if(hit)return hit;}}
  return input.trips.find(t=>t.tripId===tripId);
}
export function allDemandTrips(input:DemandBook):DemandBook['trips'][number][]{
  if(!input.archive||input.archive.segments.length===0)return [...input.trips];
  const out:DemandBook['trips'][number][]=[];
  for(const seg of input.archive.segments)for(const t of seg.entries)out.push(t);
  for(const t of input.trips)out.push(t);
  return out;
}
/** Decode any restored book and reconcile all reserved/served balances against trip
 * claims; released claims retain historical identity but do not consume OD stock. */
export function decodeDemandBook(input:unknown):DemandBook{
  if(typeof input==='object'&&input!==null&&trustedDemandBooks.has(input))return input as DemandBook;
  const s=sorted(book(input)),byId=indexes(s),sums=new Map(s.buckets.map(e=>[e.bucket.id,{reserved:0n,served:0n}]));
  const tripsMap=new Map<string,{trip:Trip;activeIndex:number}>();
  const validateTrip=(t:Trip,activeIndex:number)=>{
    if(tripsMap.has(t.tripId))fail('duplicate trip');
    tripsMap.set(t.tripId,{trip:t,activeIndex});
    checkPurpose(t);
    const partial=partialQuantities(t),left=capacities(t);
    for(const c of t.claims){
      const b=lookup(byId,c.bucketId);checkClaim(c,b,t);
      if(c.allocated>c.requested||c.allocated>c.marketQuota||c.unmet!==c.requested-c.allocated||c.marketQuota>b.bucket.total)fail('invalid claim quantities');
      consumeCapacity(left[b.kind],c,c.allocated);
      const sum=sums.get(c.bucketId)!;
      if(t.status==='reserved')sum.reserved+=BigInt(c.allocated);
      else if(t.status==='served')sum.served+=BigInt(c.allocated);
      else if(t.status==='partial')sum.served+=BigInt(partial.get(c.bucketId)!);
    }
  };
  if(s.schemaVersion===2){
    verifyDomainArchive(s.archive);
    for(const seg of s.archive!.segments){
      for(const t of seg.entries){
        if(t.status==='reserved')fail('archived trip must be terminal');
        validateTrip(t,-1);
      }
    }
  }
  for(let i=0;i<s.trips.length;i++)validateTrip(s.trips[i],i);
  for(const e of s.buckets){const sum=sums.get(e.bucket.id)!;if(sum.reserved!==BigInt(e.bucket.reserved)||sum.served!==BigInt(e.bucket.served))fail('OD claim reconciliation mismatch');}
  const out=freeze(s);
  trustedDemandBooks.set(out,{book:out,buckets:byId,trips:tripsMap,depth:0});
  return out;
}
export function createDemandBook(entries:unknown):DemandBook{
  return decodeDemandBook({schemaVersion:1,revision:0,buckets:entries,trips:[]});
}
/** Derive one recurring OD cohort from a trusted opening stock and
 * its unchanged duration. Materialization is a quote candidate until dispatch
 * atomically commits the regular demand book. Historic claims keep their IDs.
 * The caller establishes which authenticated anchors authorize recurrence. */
function anchoredDemandCohort(input:DemandBook,anchor:DemandBook['buckets'][number],atInput:number,expectedKind:'passenger'|'freight'){
  const at=seconds(atInput),base=anchor.bucket,period=base.intervalEndS-base.intervalStartS;
  if(anchor.kind!==expectedKind||period<=0)fail('invalid recurring '+expectedKind+' anchor');
  if(at<base.intervalEndS)return {row:anchor,existing:true} as const;
  const index=Number((BigInt(at)-BigInt(base.intervalStartS))/BigInt(period));
  const start=checkedAdd(base.intervalStartS,seconds(index*period));
  const end=checkedAdd(start,period),bucketId=id((expectedKind==='passenger'?'pax-cohort:':'freight-cohort:')+base.id+':'+index);
  const existing=findDemandBucket(input,bucketId);
  if(existing){
    const b=existing.bucket;
    if(existing.kind!==expectedKind||b.origin!==base.origin||b.destination!==base.destination||
      b.intervalStartS!==start||b.intervalEndS!==end||b.total!==base.total)fail('recurring '+expectedKind+' cohort conflicts with anchor');
    return {row:existing,existing:true} as const;
  }
  return {row:freeze({kind:expectedKind,bucket:{id:bucketId,origin:base.origin,destination:base.destination,intervalStartS:seconds(start),intervalEndS:seconds(end),total:base.total,available:base.total,reserved:0,served:0}}),existing:false} as const;
}

export const recurringPassengerCohort=(book:DemandBook,anchor:DemandBook['buckets'][number],at:number)=>
  anchoredDemandCohort(book,anchor,at,'passenger');
export const recurringFreightCohort=(book:DemandBook,anchor:DemandBook['buckets'][number],at:number)=>
  anchoredDemandCohort(book,anchor,at,'freight');

export function materializeDemandCohorts(input:DemandBook,missing:readonly DemandBook['buckets'][number][]):DemandBook{
  if(!missing.length)return input;
  const byId=new Map<string,DemandBook['buckets'][number]>();
  for(const row of missing){
    const previous=byId.get(row.bucket.id);
    if(previous&&JSON.stringify(previous)!==JSON.stringify(row))fail('conflicting demand cohort candidates');
    byId.set(row.bucket.id,row);
  }
  const unique=[...byId.values()];
  const next=current(input,input.revision);
  if(next.buckets.length+unique.length>DOMAIN_MAX_LIST_SIZE)fail('demand book bucket limit');
  const keys=new Set(next.buckets.map(row=>row.bucket.id));
  for(const row of unique){
    if(keys.has(row.bucket.id))fail('duplicate demand cohort');
    next.buckets.push(bucketEntry(row));
  }
  next.revision=checkedAdd(next.revision,1);
  return decodeDemandBook(next);
}
const reserveCommand=object({expectedRevision:integer,trip:tripSpec});
const closeCommand=object({expectedRevision:integer,tripId:id,outcome:enumeration(['served','released'])});
function current(input:unknown,revision:number):Book{
  const valid=decodeDemandBook(input);
  if(valid.revision!==revision)fail('STALE_DEMAND_REVISION');
  if(revision===MAX_INTEGER)fail('revision overflow');
  return book(structuredClone(valid));
}
function insertSortedTrip(trips:Trip[],trip:Trip):number{
  let lo=0,hi=trips.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(order(trips[mid].tripId,trip.tripId)<0)lo=mid+1;else hi=mid;}
  trips.splice(lo,0,trip);
  return lo;
}
function cloneBucketForEdit(entry:Bucket):Bucket{
  return {kind:entry.kind,bucket:{...entry.bucket}};
}
function finalizeIncrement(
  prevIdx:DemandBookIndex,
  nextBuckets:Bucket[],
  nextTrips:Trip[],
  changedBuckets:Map<string,{entry:Bucket;index:number}>,
  changedTrips:Map<string,{trip:Trip;activeIndex:number}>,
):DemandBook{
  const prev=prevIdx.book;
  let archive=prev.archive as DomainArchive<TripRow>|undefined;
  let finalTrips=nextTrips;
  let forceFlat=false;
  if(finalTrips.length>=DOMAIN_COMPACT_TRIGGER){
    const compacted=compactTerminalEntries(archive,finalTrips,t=>t.status!=='reserved');
    if(compacted.compacted){archive=compacted.archive;finalTrips=compacted.tail;forceFlat=true;}
  }
  const nextBookObj:Book=archive
    ?{schemaVersion:2,revision:prev.revision+1,buckets:nextBuckets,trips:finalTrips,archive}
    :{schemaVersion:1,revision:prev.revision+1,buckets:nextBuckets,trips:finalTrips};
  const out=freeze(nextBookObj);
  demandLineageId(out);
  const changedTripIds=[...changedTrips.keys()];
  const trail:DemandLineageStep[]=[{prevId:demandLineageId(prev),changedTrips:changedTripIds},...(prevIdx.lineageTrail?prevIdx.lineageTrail.slice(0,31):[])];
  if(forceFlat||prevIdx.depth>=63){
    const seed:DemandBookIndex={book:out,buckets:new Map(),trips:new Map(),depth:prevIdx.depth+1,parent:prevIdx,changedBuckets,changedTrips};
    return flattenDemandIndex(seed,trail).book;
  }
  trustedDemandBooks.set(out,{book:out,buckets:prevIdx.buckets,trips:prevIdx.trips,parent:prevIdx,changedBuckets,changedTrips,depth:prevIdx.depth+1,lineageTrail:trail});
  return out;
}
/** E03: pure transaction candidate, no shared mutable book. Compute current
 * market quota for each OD, min(request, quota, available, all segment capacities).
 * Competing callers must commit with R34/R39 atomic CAS against authoritative revision.
 * Dispatch interval is checked at dispatch (not future boarding); no claim is a sale. */
export function reserveDemand(input:unknown,command:unknown):DemandBook{
  const q=reserveCommand(command);
  const idx=getDemandIndex(input),prev=idx.book;
  if(prev.revision!==q.expectedRevision)fail('STALE_DEMAND_REVISION');
  if(prev.revision===MAX_INTEGER)fail('revision overflow');
  const t=q.trip;
  checkPurpose(t);
  if(lookupTripIdx(idx,t.tripId))fail('duplicate trip');
  const nextBuckets=[...(prev.buckets as Bucket[])],nextTrips=[...(prev.trips as Trip[])];
  const changedBuckets=new Map<string,{entry:Bucket;index:number}>(),changedTrips=new Map<string,{trip:Trip;activeIndex:number}>();
  const left=capacities(t),claims:Claim[]=[];
  for(const c of [...t.claims].sort(compareClaim)){
    const found=changedBuckets.get(c.bucketId)??lookupBucketIdx(idx,c.bucketId);
    const b=changedBuckets.has(c.bucketId)?found.entry:cloneBucketForEdit(found.entry);
    if(!changedBuckets.has(c.bucketId)){nextBuckets[found.index]=b;changedBuckets.set(c.bucketId,{entry:b,index:found.index});}
    checkClaim(c,b,t);
    const share=allocateMarket({available:b.bucket.available,outsideWeight:c.outsideWeight,services:c.services}).services.find(x=>x.serviceId===t.serviceId);
    if(!share)throw new TypeError('Demand: service absent from market');
    const capacity=left[b.kind].slice(c.boardIndex,c.alightIndex).reduce((n,v)=>Math.min(n,v),MAX_INTEGER);
    const allocated=Math.min(c.requested,share.units,b.bucket.available,capacity);
    consumeCapacity(left[b.kind],c,allocated);
    b.bucket.available-=allocated;b.bucket.reserved=checkedAdd(b.bucket.reserved,allocated);
    claims.push({bucketId:c.bucketId,boardIndex:c.boardIndex,alightIndex:c.alightIndex,requested:c.requested,allocated,marketQuota:share.units,unmet:c.requested-allocated});
  }
  const newTrip:Trip={tripId:t.tripId,serviceId:t.serviceId,dispatchSimS:t.dispatchSimS,stopIds:t.stopIds,capacitySeats:t.capacitySeats,cargoCapacityKg:t.cargoCapacityKg,status:'reserved',claims};
  const activeIndex=insertSortedTrip(nextTrips,newTrip);
  changedTrips.set(newTrip.tripId,{trip:newTrip,activeIndex});
  return finalizeIncrement(idx,nextBuckets,nextTrips,changedBuckets,changedTrips);
}
type TripInput=Decoded<typeof tripSpec>;
type SharedQuota=(bucketId:string,serviceId:string)=>{remaining:number;consume:(n:number)=>void};
function reserveInto(s:Book,t:TripInput,sharedQuota?:SharedQuota,existingTripIds?:Set<string>){
  checkPurpose(t);
  if(existingTripIds?existingTripIds.has(t.tripId):s.trips.some(x=>x.tripId===t.tripId))fail('duplicate trip');
  existingTripIds?.add(t.tripId);
  const byId=indexes(s),left=capacities(t),claims:Claim[]=[];
  for(const c of [...t.claims].sort(compareClaim)){
    const b=lookup(byId,c.bucketId);checkClaim(c,b,t);
    const shared=sharedQuota?.(c.bucketId,t.serviceId);
    const share=shared?{units:shared.remaining}:allocateMarket({available:b.bucket.available,outsideWeight:c.outsideWeight,services:c.services}).services.find(x=>x.serviceId===t.serviceId);
    if(!share)throw new TypeError('Demand: service absent from market');
    const capacity=left[b.kind].slice(c.boardIndex,c.alightIndex).reduce((n,v)=>Math.min(n,v),MAX_INTEGER);
    const allocated=Math.min(c.requested,share.units,b.bucket.available,capacity);
    consumeCapacity(left[b.kind],c,allocated);shared?.consume(allocated);
    b.bucket.available-=allocated;b.bucket.reserved=checkedAdd(b.bucket.reserved,allocated);
    claims.push({bucketId:c.bucketId,boardIndex:c.boardIndex,alightIndex:c.alightIndex,requested:c.requested,allocated,marketQuota:share.units,unmet:c.requested-allocated});
  }
  s.trips.push({tripId:t.tripId,serviceId:t.serviceId,dispatchSimS:t.dispatchSimS,stopIds:t.stopIds,capacitySeats:t.capacitySeats,cargoCapacityKg:t.cargoCapacityKg,status:'reserved',claims});
}
/** One terminal transition per trip: deliver all reserved units or release all.
 * Partial stop events and atomic finance/energy settlement are R33–R35. */
export function closeDemand(input:unknown,command:unknown):DemandBook{
  const q=closeCommand(command),idx=getDemandIndex(input),prev=idx.book;
  if(prev.revision!==q.expectedRevision)fail('STALE_DEMAND_REVISION');
  if(prev.revision===MAX_INTEGER)fail('revision overflow');
  const foundTrip=lookupTripIdx(idx,q.tripId);
  if(!foundTrip||foundTrip.trip.status!=='reserved'||foundTrip.activeIndex<0)throw new TypeError('Demand: trip not reserved');
  const nextBuckets=[...(prev.buckets as Bucket[])],trips=prev.trips as Trip[];
  const changedBuckets=new Map<string,{entry:Bucket;index:number}>(),changedTrips=new Map<string,{trip:Trip;activeIndex:number}>();
  const prevTrip=foundTrip.trip;
  for(const c of prevTrip.claims){
    const found=changedBuckets.get(c.bucketId)??lookupBucketIdx(idx,c.bucketId);
    const b=changedBuckets.has(c.bucketId)?found.entry:cloneBucketForEdit(found.entry);
    if(!changedBuckets.has(c.bucketId)){nextBuckets[found.index]=b;changedBuckets.set(c.bucketId,{entry:b,index:found.index});}
    b.bucket.reserved-=c.allocated;
    if(q.outcome==='served')b.bucket.served=checkedAdd(b.bucket.served,c.allocated);
    else b.bucket.available=checkedAdd(b.bucket.available,c.allocated);
  }
  const updatedTrip:Trip={...prevTrip,status:q.outcome,claims:prevTrip.claims as Claim[]};
  const actualIdx=trips[foundTrip.activeIndex]?.tripId===q.tripId?foundTrip.activeIndex:trips.findIndex(x=>x.tripId===q.tripId);
  const nextTrips=editTrustedArray(trips,actualIdx,1,[updatedTrip]);
  changedTrips.set(updatedTrip.tripId,{trip:updatedTrip,activeIndex:actualIdx});
  return finalizeIncrement(idx,nextBuckets,nextTrips,changedBuckets,changedTrips);
}

/** C12: explicit recurring OD series. All coefficients and time boundaries are
 * supplied by a trusted scenario caller, not a production default or wall clock.
 * Materialized windows use the existing DemandBook schema and balances. */
const seriesId=text(64,/^[A-Za-z0-9][A-Za-z0-9_.-]*$/);
const series=refine(object({seriesId,kind,origin:id,destination:id,startSimS:seconds,endSimS:seconds,periodS:positive,seasonCycleBps:list(factor,1,366),parameters:refine(object(demandFields),ratioValid,'ratio bounds must bracket one')}),s=>s.origin!==s.destination&&s.endSimS>s.startSimS&&(s.endSimS-s.startSimS)%s.periodS===0,'distinct OD and aligned finite horizon required');
const recurringPolicy=object({schemaVersion:version1,policyId:id,revision:positive,series:distinct(list(series,1,1000),s=>s.seriesId)});
const replenishCommand=object({expectedRevision:integer,policySha256:sha256,throughSimS:seconds,maxNewBuckets:(v,p)=>integer(v,p,1,1000)});
type Series=Decoded<typeof series>;
function canonicalRecurringPolicy(input:unknown){
  const p=recurringPolicy(input);p.series.sort((a,b)=>order(a.seriesId,b.seriesId));
  let windows=0;const groups=new Map<string,Series[]>();
  for(const s of p.series){
    windows=checkedAdd(windows,(s.endSimS-s.startSimS)/s.periodS);
    if(windows>100000)fail('recurring policy exceeds book window bound');
    const k=JSON.stringify([s.kind,s.origin,s.destination]),a=groups.get(k)??[];a.push(s);groups.set(k,a);
  }
  for(const a of groups.values()){
    a.sort((x,y)=>x.startSimS-y.startSimS);
    for(let i=1;i<a.length;i++)if(a[i-1].endSimS>a[i].startSimS)fail('overlapping recurring OD series');
  }
  return p;
}
export const recurringDemandPolicyHash=async(input:unknown)=>digest(canonicalRecurringPolicy(input));
const windowId=(s:Series,index:number)=>'c12:'+s.seriesId+':'+index;
function windowEntry(s:Series,index:number,total:number):Bucket{
  const start=s.startSimS+index*s.periodS;
  return {kind:s.kind,bucket:{id:windowId(s,index),origin:s.origin,destination:s.destination,intervalStartS:seconds(start),intervalEndS:seconds(start+s.periodS),total,available:total,reserved:0,served:0}};
}
/** Advance only the existing OD book. Each scheduled interval is created once;
 * unused demand expires by R21's interval guard (no carry-forward or reset).
 * Every existing generated interval must match the trusted policy and prefix.
 * The caller supplies authoritative sim time and commits the result by R34/R39 CAS.
 * One revision per nonempty batch; bounded catch-up may resume from the same target.
 * Historic reservations remain valid for settlement after the interval ends. */
/** Trusted window transform used by R27's campaign adapter. The same transform
 * must be supplied during catch-up and restoration; existing totals are checked,
 * never overwritten. This is not an untrusted UI command or cash authority. */
export type RecurringWindowTransform=(window:Readonly<{kind:Series['kind'];origin:string;destination:string;intervalStartS:number;intervalEndS:number;baseDemand:number}>)=>number;
export async function replenishDemand(input:unknown,trustedPolicy:unknown,command:unknown,transform?:RecurringWindowTransform){
  const q=replenishCommand(command),p=canonicalRecurringPolicy(trustedPolicy),s=current(input,q.expectedRevision);
  if(await digest(p)!==q.policySha256)fail('STALE_DEMAND_POLICY');
  const byId=new Map(s.buckets.map(e=>[e.bucket.id,e])),known=new Set<string>();
  const pending:{series:Series;index:number;start:number;total:number}[]=[];
  let due=0;
  for(const row of p.series){
    const count=(row.endSimS-row.startSimS)/row.periodS;
    const totals=row.seasonCycleBps.map(seasonBps=>estimateDemand({...row.parameters,seasonBps}));
    let missing=false;
    for(let index=0;index<count;index++){
      const key=windowId(row,index),start=row.startSimS+index*row.periodS,base=totals[index%totals.length],old=byId.get(key);
      const total=transform?integer(transform({kind:row.kind,origin:row.origin,destination:row.destination,intervalStartS:start,intervalEndS:start+row.periodS,baseDemand:base})):base;
      if(old){
        known.add(key);
        if(missing||start>q.throughSimS)fail('noncontiguous or future recurring window');
        const expected=windowEntry(row,index,total),b=old.bucket;
        if(old.kind!==expected.kind||b.origin!==expected.bucket.origin||b.destination!==expected.bucket.destination||b.intervalStartS!==expected.bucket.intervalStartS||b.intervalEndS!==expected.bucket.intervalEndS||b.total!==total)fail('recurring window conflicts with trusted policy');
      }else{
        missing=true;
        if(start<=q.throughSimS){due++;pending.push({series:row,index,start,total});}
      }
    }
  }
  for(const e of s.buckets)if(e.bucket.id.startsWith('c12:')&&!known.has(e.bucket.id))fail('unknown recurring window in restored book');
  pending.sort((a,b)=>a.start-b.start||order(a.series.seriesId,b.series.seriesId)||a.index-b.index);
  const add=pending.slice(0,q.maxNewBuckets);
  if(s.buckets.length+add.length>100000)fail('demand book bucket limit');
  for(const x of add)s.buckets.push(windowEntry(x.series,x.index,x.total));
  if(add.length)s.revision++;
  return freeze({book:decodeDemandBook(s),added: add.map(x=>windowId(x.series,x.index)),complete:due===add.length,remainingDue:due-add.length,policySha256:q.policySha256,throughSimS:q.throughSimS});
}
const trustedMarket=object({bucketId:id,outsideWeight:positive,services:distinct(list(weight,1,10000),v=>v.serviceId)});
const batchCommand=object({expectedRevision:integer,trips:distinct(list(tripSpec,1,1000),t=>t.tripId)});
const sameWeights=(a:readonly Decoded<typeof weight>[],b:readonly Decoded<typeof weight>[])=>JSON.stringify([...a].sort((x,y)=>order(x.serviceId,y.serviceId)))===JSON.stringify([...b].sort((x,y)=>order(x.serviceId,y.serviceId)));
/** A simultaneous dispatch batch shares ONE Hamilton allocation per OD at the
 * initial available stock. Each service's quota is depleted across all its trains.
 * Claims must match the separately supplied trusted market registry. Stable trip
 * ID ordering resolves contention. No separate inventory, no mutation until caller
 * commits one candidate revision via existing authoritative CAS. Across successive
 * batches the remaining stock is authoritative; quota is per simultaneous batch,
 * not a permanent entitlement for an entire window. */
export function reserveDemandBatch(input:unknown,trustedMarkets:unknown,command:unknown):DemandBook{
  const q=batchCommand(command),s=current(input,q.expectedRevision),markets=distinct(list(trustedMarket,0,100000),x=>x.bucketId)(trustedMarkets);
  const marketById=new Map(markets.map(x=>[x.bucketId,x])),byId=indexes(s),touched=new Set<string>();
  const existingTripIds=new Set<string>(s.trips.map(x=>x.tripId));
  if(s.archive){for(const seg of s.archive.segments)for(const x of seg.entries)existingTripIds.add(x.tripId);}
  const dispatch=q.trips[0].dispatchSimS;
  for(const t of q.trips){
    if(t.dispatchSimS!==dispatch)fail('batch must have one dispatch instant');
    for(const claim of t.claims){
      touched.add(claim.bucketId);const m=marketById.get(claim.bucketId);
      if(!m||claim.outsideWeight!==m.outsideWeight||!sameWeights(claim.services,m.services)||!m.services.some(x=>x.serviceId===t.serviceId))fail('claim market does not match trusted registry');
    }
  }
  if(touched.size!==markets.length)fail('exact touched market set required');
  const quota=new Map<string,Map<string,number>>();
  for(const m of markets){const b=lookup(byId,m.bucketId).bucket;const allocation=allocateMarket({available:b.available,outsideWeight:m.outsideWeight,services:m.services});const serviceQuota=new Map<string,number>();for(const x of allocation.services){if(x.serviceId===null)fail('unexpected outside allocation');else serviceQuota.set(x.serviceId,x.units);}quota.set(m.bucketId,serviceQuota);}
  const take:SharedQuota=(bucketId,serviceId)=>{
    const a=quota.get(bucketId),remaining=a?.get(serviceId);if(remaining===undefined||!a)return fail('missing shared market quota');
    return {remaining,consume:n=>{if(n>remaining)fail('shared market quota exceeded');a.set(serviceId,remaining-n);}};
  };
  for(const t of q.trips.sort((a,b)=>order(a.tripId,b.tripId)))reserveInto(s,t,take,existingTripIds);
  if(s.trips.length>=DOMAIN_COMPACT_TRIGGER){
    const compacted=compactTerminalEntries(s.archive,s.trips,t=>t.status!=='reserved');
    if(compacted.compacted){s.schemaVersion=2;s.archive=compacted.archive;s.trips=compacted.tail;}
  }
  s.revision++;return decodeDemandBook(s);
}

const partialClose=object({expectedRevision:integer,tripId:id,delivery});
/** Candidate from trusted completed-stop/actual-delivery evidence. No wall clock,
 * cash posting or dispatch mutation. Retain original allocated claims, release
 * only undelivered units, and reject repeated terminal events by revision/status. */
export function closeDemandPartial(input:unknown,command:unknown):DemandBook{
 const q=partialClose(command),idx=getDemandIndex(input),prev=idx.book;
 if(prev.revision!==q.expectedRevision)fail('STALE_DEMAND_REVISION');
 if(prev.revision===MAX_INTEGER)fail('revision overflow');
 const foundTrip=lookupTripIdx(idx,q.tripId);
 if(!foundTrip||foundTrip.trip.status!=='reserved'||foundTrip.activeIndex<0)return fail('trip not reserved');
 const prevTrip=foundTrip.trip;
 const nextDelivery={stopIndex:q.delivery.stopIndex,quantities:[...q.delivery.quantities].sort((a,b)=>order(a.bucketId,b.bucketId))};
 const updatedTrip:Trip={...prevTrip,status:'partial',delivery:nextDelivery,claims:prevTrip.claims as Claim[]};
 const delivered=partialQuantities(updatedTrip);
 const nextBuckets=[...(prev.buckets as Bucket[])],trips=prev.trips as Trip[];
 const changedBuckets=new Map<string,{entry:Bucket;index:number}>(),changedTrips=new Map<string,{trip:Trip;activeIndex:number}>();
 for(const c of prevTrip.claims){
  const found=changedBuckets.get(c.bucketId)??lookupBucketIdx(idx,c.bucketId);
  const b=changedBuckets.has(c.bucketId)?found.entry:cloneBucketForEdit(found.entry);
  if(!changedBuckets.has(c.bucketId)){nextBuckets[found.index]=b;changedBuckets.set(c.bucketId,{entry:b,index:found.index});}
  const n=delivered.get(c.bucketId)!;b.bucket.reserved-=c.allocated;b.bucket.served=checkedAdd(b.bucket.served,n);b.bucket.available=checkedAdd(b.bucket.available,c.allocated-n);
 }
 const actualIdx=trips[foundTrip.activeIndex]?.tripId===q.tripId?foundTrip.activeIndex:trips.findIndex(x=>x.tripId===q.tripId);
 const nextTrips=editTrustedArray(trips,actualIdx,1,[updatedTrip]);
 changedTrips.set(updatedTrip.tripId,{trip:updatedTrip,activeIndex:actualIdx});
 return finalizeIncrement(idx,nextBuckets,nextTrips,changedBuckets,changedTrips);
}
