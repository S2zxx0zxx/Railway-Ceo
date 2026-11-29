// R21: original deterministic demand contracts. All inputs are scenario data,
// never inferred actual Indian Railway demand. No wall clock, RNG or writable singleton.
import { decodeDemandBucket } from '../../domain/models';
import { integer, minor, seconds, seats, kilograms, checkedAdd, MAX_INTEGER } from '../../domain/units';
import { object, list, distinct, enumeration, id, refine, version1, sha256, text, record, type Decoded } from '../../domain/validation';
import type { ReadonlyTree } from '../graph';
import { digest } from '../routing';

const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
function freeze<T>(v:T):ReadonlyTree<T>{
  if(v!==null&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}
  return v as ReadonlyTree<T>;
}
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
const book=object({schemaVersion:version1,revision:integer,buckets:distinct(list(bucketEntry,0,100000),e=>e.bucket.id),trips:distinct(list(tripRecord,0,10000),t=>t.tripId)});
type Book=Decoded<typeof book>;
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
function checkClaim(c:{boardIndex:number;alightIndex:number},b:Bucket,t:Pick<Trip,'stopIds'|'dispatchSimS'>){
  if(c.boardIndex>=c.alightIndex||c.alightIndex>=t.stopIds.length||t.stopIds[c.boardIndex]!==b.bucket.origin||t.stopIds[c.alightIndex]!==b.bucket.destination)fail('OD does not match ordered stops');
  if(t.dispatchSimS<b.bucket.intervalStartS||t.dispatchSimS>=b.bucket.intervalEndS)fail('outside OD interval');
}
function sorted(s:Book):Book{
  s.buckets.sort((a,b)=>order(a.bucket.id,b.bucket.id));s.trips.sort((a,b)=>order(a.tripId,b.tripId));
  for(const t of s.trips){t.claims.sort(compareClaim);t.delivery?.quantities.sort((a,b)=>order(a.bucketId,b.bucketId));}
  return s;
}
function indexes(s:Book){
  const byId=new Map(s.buckets.map(e=>[e.bucket.id,e]));
  const groups=new Map<string,Bucket[]>();
  for(const e of s.buckets){const k=JSON.stringify([e.kind,e.bucket.origin,e.bucket.destination]),a=groups.get(k)??[];a.push(e);groups.set(k,a);}
  for(const group of groups.values()){
    group.sort((a,b)=>a.bucket.intervalStartS-b.bucket.intervalStartS||order(a.bucket.id,b.bucket.id));
    for(let i=1;i<group.length;i++)if(group[i-1].bucket.intervalEndS>group[i].bucket.intervalStartS)fail('overlapping OD buckets');
  }
  return byId;
}
function lookup(byId:Map<string,Bucket>,key:string):Bucket{return byId.get(key)??fail('unknown bucket: '+key);}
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
/** Decode any restored book and reconcile all reserved/served balances against trip
 * claims; released claims retain historical identity but do not consume OD stock. */
export function decodeDemandBook(input:unknown):DemandBook{
  const s=sorted(book(input)),byId=indexes(s),sums=new Map(s.buckets.map(e=>[e.bucket.id,{reserved:0n,served:0n}]));
  for(const t of s.trips){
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
  }
  for(const e of s.buckets){const sum=sums.get(e.bucket.id)!;if(sum.reserved!==BigInt(e.bucket.reserved)||sum.served!==BigInt(e.bucket.served))fail('OD claim reconciliation mismatch');}
  return freeze(s);
}
export function createDemandBook(entries:unknown):DemandBook{
  return decodeDemandBook({schemaVersion:1,revision:0,buckets:entries,trips:[]});
}
const reserveCommand=object({expectedRevision:integer,trip:tripSpec});
const closeCommand=object({expectedRevision:integer,tripId:id,outcome:enumeration(['served','released'])});
function current(input:unknown,revision:number):Book{
  const valid=decodeDemandBook(input);
  if(valid.revision!==revision)fail('STALE_DEMAND_REVISION');
  if(revision===MAX_INTEGER)fail('revision overflow');
  return book(valid);
}
/** E03: pure transaction candidate, no shared mutable book. Compute current
 * market quota for each OD, min(request, quota, available, all segment capacities).
 * Competing callers must commit with R34/R39 atomic CAS against authoritative revision.
 * Dispatch interval is checked at dispatch (not future boarding); no claim is a sale. */
export function reserveDemand(input:unknown,command:unknown):DemandBook{
  const q=reserveCommand(command),s=current(input,q.expectedRevision);
  reserveInto(s,q.trip);s.revision++;return decodeDemandBook(s);
}
type TripInput=Decoded<typeof tripSpec>;
type SharedQuota=(bucketId:string,serviceId:string)=>{remaining:number;consume:(n:number)=>void};
function reserveInto(s:Book,t:TripInput,sharedQuota?:SharedQuota){
  checkPurpose(t);
  if(s.trips.some(x=>x.tripId===t.tripId))fail('duplicate trip');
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
  const q=closeCommand(command),s=current(input,q.expectedRevision),t=s.trips.find(x=>x.tripId===q.tripId);
  if(!t||t.status!=='reserved')throw new TypeError('Demand: trip not reserved');
  const byId=indexes(s);
  for(const c of t.claims){const b=lookup(byId,c.bucketId).bucket;b.reserved-=c.allocated;
    if(q.outcome==='served')b.served=checkedAdd(b.served,c.allocated);else b.available=checkedAdd(b.available,c.allocated);}
  t.status=q.outcome;s.revision++;
  return decodeDemandBook(s);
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
  for(const t of q.trips.sort((a,b)=>order(a.tripId,b.tripId)))reserveInto(s,t,take);
  s.revision++;return decodeDemandBook(s);
}

const partialClose=object({expectedRevision:integer,tripId:id,delivery});
/** Candidate from trusted completed-stop/actual-delivery evidence. No wall clock,
 * cash posting or dispatch mutation. Retain original allocated claims, release
 * only undelivered units, and reject repeated terminal events by revision/status. */
export function closeDemandPartial(input:unknown,command:unknown):DemandBook{
 const q=partialClose(command),s=current(input,q.expectedRevision),t=s.trips.find(x=>x.tripId===q.tripId);
 if(!t||t.status!=='reserved')return fail('trip not reserved');
 t.status='partial';t.delivery=q.delivery;const delivered=partialQuantities(t),byId=indexes(s);
 for(const c of t.claims){const b=lookup(byId,c.bucketId).bucket,n=delivered.get(c.bucketId)!;b.reserved-=c.allocated;b.served=checkedAdd(b.served,n);b.available=checkedAdd(b.available,c.allocated-n);}
 s.revision++;return decodeDemandBook(s);
}
