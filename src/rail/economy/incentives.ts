// R27 E17–E19: explicit fictional scenario policy, no real grant or evasion rates.
import { decodeSubsidyProgram, decodeCampaign } from '../../domain/models';
import { integer, minor, seconds, basisPoints, MAX_INTEGER } from '../../domain/units';
import { object, list, distinct, id, enumeration, refine, record, version1, sha256, type Decoded } from '../../domain/validation';
import { decodeDemandBook, estimateDemand, replenishDemand, deliveredDemandQuantity, findDemandTrip } from './demand';
import { digest } from '../routing';
import { decodeRevenueBook, findRevenueRecord } from './revenue';
import type { ReadonlyTree } from '../graph';
import { trustAndFreeze } from '../authenticated-state';
import {
  compactAppendLog,
  DOMAIN_COMPACT_TRIGGER,
  DOMAIN_MAX_LIST_SIZE,
  verifyDomainArchive,
  type DomainArchive,
} from '../domain-checkpoint';

const fail=(s:string):never=>{throw new TypeError('Incentives: '+s);};
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const key=(...v:string[])=>JSON.stringify(v);
const min=(a:bigint,b:bigint)=>a<b?a:b;
const money=(n:bigint)=>minor(String(n));
const positiveMoney=refine(minor,n=>n!=='0','positive money required');
const kind=enumeration(['passenger','freight']);
const program=object({program:decodeSubsidyProgram,serviceId:id,stopIds:list(id,2,32),unit:enumeration(['trip','passenger','kg']),rateMinor:minor});
const inspectionPolicy=object({serviceId:id,classId:id,evasionBps:basisPoints,deterrenceBps:basisPoints,detectionBps:basisPoints,fineMinor:minor,fineCapMinor:minor});
const marketingPolicy=object({budgetMinor:minor,halfSaturationMinor:positiveMoney,maxLiftBps:basisPoints});
const scope=object({kind,origin:id,destination:id,populationCap:integer});
const extendedRules=object({allowPartialUnitGrants:enumeration(['yes','no']),grantCapPerTripMinor:minor,fineCapPerTripMinor:minor,campaignOverlap:enumeration(['exclusive']),maxCampaignDurationS:refine(seconds,n=>n>0,'positive campaign duration'),populationCaps:distinct(list(scope,1,10000),x=>key(x.kind,x.origin,x.destination))});
const configShape={seed:(v:unknown,p?:string)=>integer(v,p,1,4294967295),programs:distinct(list(program,0,10000),x=>x.program.id),inspectionPolicies:distinct(list(inspectionPolicy,0,10000),x=>key(x.serviceId,x.classId)),marketing:marketingPolicy};
const legacyConfig=object(configShape),extendedConfig=object({...configShape,settlementRules:extendedRules});
type ConfigRow=Decoded<typeof legacyConfig>&{settlementRules?:Decoded<typeof extendedRules>};
const config=(v:unknown,p='config'):ConfigRow=>Object.hasOwn(record(v,p),'settlementRules')?extendedConfig(v,p):legacyConfig(v,p);
const claim=object({type:enumeration(['subsidy']),tripId:id,programId:id,atSimS:seconds});
const inspectionRow=object({bucketId:id,classId:id,checked:integer,collected:integer});
const inspection=object({type:enumeration(['inspection']),tripId:id,atSimS:seconds,classes:distinct(list(inspectionRow,0,1024),x=>key(x.bucketId,x.classId))});
const campaign=object({type:enumeration(['campaign']),atSimS:seconds,campaign:decodeCampaign,kind,origin:id,destination:id,availableCashMinor:minor});
function event(input:unknown,path='event'){
  const r=record(input,path);
  if(r.type==='subsidy')return claim(input,path);
  if(r.type==='inspection')return inspection(input,path);
  if(r.type==='campaign')return campaign(input,path);
  return fail('unknown event');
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
const bookV1=object({schemaVersion:version1,revision:integer,config,events:list(event,0,DOMAIN_MAX_LIST_SIZE)});
const bookV2=object({schemaVersion:version2,revision:integer,config,events:list(event,0,DOMAIN_MAX_LIST_SIZE),archive:archiveShape});
type Book=(Decoded<typeof bookV1>|Decoded<typeof bookV2>)&{archive?:DomainArchive<Event>};
type Event=Decoded<typeof event>;
const book=(input:unknown,path='incentive book'):Book=>{
  const r=record(input,path);
  return r.schemaVersion===2?bookV2(input,path):bookV1(input,path);
};
const command=object({expectedRevision:integer,expectedDemandRevision:integer,expectedRevenueRevision:integer,event});
type Config=Decoded<typeof config>;
type Policy=Decoded<typeof inspectionPolicy>;
type Campaign=Decoded<typeof campaign>;
export type IncentiveBook=ReadonlyTree<Book>;
type Demand=ReturnType<typeof decodeDemandBook>;
type Revenue=ReturnType<typeof decodeRevenueBook>;
function freeze<T>(v:T):ReadonlyTree<T>{return trustAndFreeze(v) as ReadonlyTree<T>;}
function canonical(s:Book){
  s.config.programs.sort((a,b)=>order(a.program.id,b.program.id));
  s.config.settlementRules?.populationCaps.sort((a,b)=>order(key(a.kind,a.origin,a.destination),key(b.kind,b.origin,b.destination)));
  s.config.inspectionPolicies.sort((a,b)=>order(key(a.serviceId,a.classId),key(b.serviceId,b.classId)));
  if(s.archive)for(const seg of s.archive.segments)for(const e of seg.entries)if(e.type==='inspection')e.classes.sort((a,b)=>order(key(a.bucketId,a.classId),key(b.bucketId,b.classId)));
  for(const e of s.events)if(e.type==='inspection')e.classes.sort((a,b)=>order(key(a.bucketId,a.classId),key(b.bucketId,b.classId)));
  return s;
}
function tripRecord(d:Demand,r:Revenue,tripId:string){
  const t=findDemandTrip(d,tripId)??fail('unknown demand trip');
  const v=findRevenueRecord(r,tripId)??fail('missing locked revenue terms');
  return {t,v};
}
function completed(d:Demand,r:Revenue,tripId:string,at:number,allowPartial=false){
  const {t,v}=tripRecord(d,r,tripId);
  const closed=v.closed??fail('trip revenue not settled');
  const arrival=closed.evidence.arrivalSimS;
  if((t.status!=='served'&&!(allowPartial&&t.status==='partial'))||arrival===null)throw new TypeError('Incentives: trip not served');
  if(at<arrival)fail('claim before arrival');
  return {t,v,closed,arrival};
}
// Stable per-trip/class stream: UTF-16 hash then xorshift32. ID decoder is ASCII.
// No reroll from book revision, event time, row order or caller-supplied seed.
function stream(seed:number,identity:string){
  let state=seed>>>0;
  for(let i=0;i<identity.length;i++)state=Math.imul(state^identity.charCodeAt(i),16777619)>>>0;
  if(state===0)state=1;
  return ()=>{state^=state<<13;state^=state>>>17;state^=state<<5;state>>>=0;return Number(BigInt(state)*10000n/4294967296n);};
}
function model(seed:number,tripId:string,bucketId:string,classId:string,quantity:number,checked:number,p:Policy){
  if(checked>quantity)fail('inspection exceeds passengers');
  if(quantity>100000)fail('inspection passenger work limit');
  const coverage=quantity===0?0:Number(BigInt(checked)*10000n/BigInt(quantity));
  const evasion=Math.max(0,p.evasionBps-Number(BigInt(p.deterrenceBps)*BigInt(coverage)/10000n));
  const rng=stream(seed,key(tripId,bucketId,classId));let unpaid=0,detected=0;
  for(let i=0;i<quantity;i++){
    const evades=rng()<evasion,detect=rng()<p.detectionBps;
    if(evades){unpaid++;if(i<checked&&detect)detected++;}
  }
  return {bucketId,classId,quantity,checked,evasionBps:evasion,paid:quantity-unpaid,unpaid,detected};
}
const checkShape={bucketId:id,classId:id,checked:integer};
const baseCheck=object(checkShape),partialCheck=object({...checkShape,delivered:integer});
type CheckRow=Decoded<typeof baseCheck>&{delivered?:number};
const checkRow=(v:unknown,p='check'):CheckRow=>Object.hasOwn(record(v,p),'delivered')?partialCheck(v,p):baseCheck(v,p);
const checkPlan=distinct(list(checkRow,0,1024),x=>key(x.bucketId,x.classId));
function inspectionProjection(c:Config,d:Demand,r:Revenue,tripId:string,plan:unknown){
  const {t,v}=tripRecord(d,r,tripId),rows=checkPlan(plan);
  if(t.status==='released'||t.serviceId.startsWith('r36:relocation:'))fail('released or relocation trip cannot inspect');
  if(rows.length!==v.terms.passengers.length)fail('inspection plan must cover every passenger class');
  if(v.terms.passengers.reduce((n,x)=>n+BigInt(x.quantity),0n)>100000n)fail('inspection passenger work limit');
  const byKey=new Map(rows.map(x=>[key(x.bucketId,x.classId),x]));
  const policies=new Map(c.inspectionPolicies.map(x=>[key(x.serviceId,x.classId),x]));
  const quantities=new Map<string,bigint>();
  const projected=v.terms.passengers.map(x=>{
    const row=byKey.get(key(x.bucketId,x.classId))??fail('missing inspection class');
    const p=policies.get(key(t.serviceId,x.classId))??fail('missing inspection policy');
    const settled=v.closed?.evidence.passengers.find(z=>z.bucketId===x.bucketId&&z.classId===x.classId);
    const actual=t.status==='partial'?(row.delivered??(settled?settled.paid+settled.unpaid:fail('partial inspection requires delivered class quantity'))):x.quantity;
    if(actual>x.quantity||(t.status!=='partial'&&row.delivered!==undefined&&row.delivered!==actual)||(settled&&actual!==settled.paid+settled.unpaid))fail('inspection delivered quantity mismatch');
    quantities.set(x.bucketId,(quantities.get(x.bucketId)??0n)+BigInt(actual));
    return {...model(c.seed,tripId,x.bucketId,x.classId,actual,row.checked,p),finePerDetectionMinor:money(min(BigInt(p.fineMinor),BigInt(p.fineCapMinor)))};
  });
  if(t.status==='partial')for(const [bucketId,n] of quantities)if(n!==BigInt(deliveredDemandQuantity(t,bucketId)))fail('partial inspection demand mismatch');
  return projected;
}
/** E18 deterministic projection from actual checked counts supplied by trusted
 * inspection events. Paid/unpaid counts must be used in R22 settlement.
 * Aggregate cohort, not individual real people. No missed fare as expense. */
export function projectInspection(input:unknown,demand:unknown,revenue:unknown,tripId:unknown,plan:unknown){
  const d=decodeDemandBook(demand),r=decodeRevenueBook(revenue,d),s=canonical(book(input)),tid=id(tripId);
  // Validate existing history, not just its configuration.
  replay(s,d,r);
  if(s.events.some(e=>e.type==='inspection'&&e.tripId===tid))fail('inspection already settled');
  return freeze(inspectionProjection(s.config,d,r,tid,plan));
}
function replay(input:unknown,d:Demand,r:Revenue){
  const s=canonical(book(input)),c=s.config;
  const archivedCount=s.schemaVersion===2?(verifyDomainArchive(s.archive),s.archive!.totalArchivedCount):0;
  if(s.revision!==archivedCount+s.events.length)fail('revision does not match event history');
  const programs=new Map(c.programs.map(x=>[x.program.id,{terms:x,remaining:BigInt(x.program.remainingMinor)}]));
  for(const p of programs.values())if(p.remaining!==BigInt(p.terms.program.budgetMinor))fail('opening subsidy budget must be unused');
  const grants=new Set<string>(),inspections=new Set<string>(),campaigns=new Map<string,Campaign>();
  let remainingMarketing=BigInt(c.marketing.budgetMinor),last=-1;
  const receipts:({type:'campaign';campaignId:string;cashExpenseMinor:ReturnType<typeof money>}|{type:'subsidy';tripId:string;programId:string;unit:'trip'|'passenger'|'kg';serviceUnits:string;subsidyRevenueMinor:ReturnType<typeof money>}|{type:'inspection';tripId:string;classes:(ReturnType<typeof inspectionProjection>[number]&{collected:number;fineRevenueMinor:ReturnType<typeof money>})[];fineRevenueMinor:ReturnType<typeof money>;unpaidFaceValueMinor:ReturnType<typeof money>})[]=[];
  const step=(e:Event)=>{
    if(e.atSimS<last)fail('event time reversed');last=e.atSimS;
    if(e.type==='campaign'){
      const p=e.campaign;
      if(campaigns.has(p.id))fail('duplicate campaign');
      const policy=c.settlementRules;
      if(e.origin===e.destination||(policy?p.startS<=e.atSimS:p.startS!==e.atSimS)||p.budgetMinor==='0')fail('invalid campaign target or start');
      if(policy){
        if(p.endS-p.startS>policy.maxCampaignDurationS||!policy.populationCaps.some(x=>x.kind===e.kind&&x.origin===e.origin&&x.destination===e.destination))fail('campaign exceeds scope or duration policy');
        if([...campaigns.values()].some(x=>x.kind===e.kind&&x.origin===e.origin&&x.destination===e.destination&&x.campaign.startS<p.endS&&p.startS<x.campaign.endS))fail('overlapping campaign');
      }
      const cost=BigInt(p.budgetMinor);
      if(cost>remainingMarketing||cost>BigInt(e.availableCashMinor))fail('insufficient marketing budget or cash');
      remainingMarketing-=cost;campaigns.set(p.id,e);
      receipts.push({type:'campaign' as const,campaignId:p.id,cashExpenseMinor:p.budgetMinor});
    }else if(e.type==='subsidy'){
      if(grants.has(e.tripId))fail('trip subsidy already claimed');
      const p=programs.get(e.programId)??fail('unknown subsidy program'),q=p.terms;
      const {t,v,closed,arrival}=completed(d,r,e.tripId,e.atSimS,c.settlementRules?.allowPartialUnitGrants==='yes'&&q.unit!=='trip');
      if(t.serviceId.startsWith('r36:relocation:')||t.serviceId!==q.serviceId||JSON.stringify(t.stopIds)!==JSON.stringify(q.stopIds))fail('ineligible route');
      if(t.dispatchSimS<q.program.startS||arrival>=q.program.endS||e.atSimS>=q.program.endS)fail('outside subsidy window');
      // Only the final leg of a linked freight consignment earns kg grants.
      const intermediate=new Set((r.transferPlans??[]).flatMap(x=>x.legs.slice(0,-1).filter(l=>l.tripId===e.tripId).map(l=>l.consignmentId)));
      const units=q.unit==='trip'?1n:q.unit==='passenger'?closed.evidence.passengers.reduce((n,x)=>n+BigInt(x.paid)+BigInt(x.unpaid),0n):closed.evidence.cargo.reduce((n,x)=>n+(intermediate.has(x.consignmentId)?0n:BigInt(x.deliveredKg)),0n);
      const amount=units*BigInt(q.rateMinor);
      const grant=min(p.remaining,c.settlementRules?min(amount,BigInt(c.settlementRules.grantCapPerTripMinor)):amount);
      p.remaining-=grant;grants.add(e.tripId);
      receipts.push({type:'subsidy' as const,tripId:e.tripId,programId:e.programId,unit:q.unit,serviceUnits:units.toString(),subsidyRevenueMinor:money(grant)});
    }else{
      if(inspections.has(e.tripId))fail('inspection already settled');
      const {closed}=completed(d,r,e.tripId,e.atSimS,Boolean(c.settlementRules));
      const rows=inspectionProjection(c,d,r,e.tripId,e.classes.map(x=>({bucketId:x.bucketId,classId:x.classId,checked:x.checked})));
      const evidence=new Map(closed.evidence.passengers.map(x=>[key(x.bucketId,x.classId),x]));
      const reported=new Map(e.classes.map(x=>[key(x.bucketId,x.classId),x]));
      let fine=0n;
      const classes=rows.map(x=>{
        const v=evidence.get(key(x.bucketId,x.classId))??fail('missing passenger receipt');
        const q=reported.get(key(x.bucketId,x.classId))!;
        if(v.paid!==x.paid||v.unpaid!==x.unpaid)fail('inspection counts disagree with R22 settlement');
        if(q.collected>x.detected)fail('fine collection exceeds detections');
        const raw=BigInt(q.collected)*BigInt(x.finePerDetectionMinor);
        const amount=c.settlementRules?min(raw,BigInt(c.settlementRules.fineCapPerTripMinor)-fine):raw;fine+=amount;
        return {...x,collected:q.collected,fineRevenueMinor:money(amount)};
      });
      inspections.add(e.tripId);
      receipts.push({type:'inspection' as const,tripId:e.tripId,classes,fineRevenueMinor:money(fine),unpaidFaceValueMinor:closed.totals.unpaidFaceValueMinor});
    }
  };
  if(s.archive)for(const seg of s.archive.segments)for(const e of seg.entries)step(e);
  for(const e of s.events)step(e);
  return {book:s,last,campaigns,view:{revision:s.revision,programs:[...programs.values()].map(p=>decodeSubsidyProgram({...p.terms.program,remainingMinor:money(p.remaining)})),remainingMarketingMinor:money(remainingMarketing),receipts}};
}
export function allIncentiveEvents(input:IncentiveBook):IncentiveBook['events'][number][]{
  if(!input.archive||input.archive.segments.length===0)return [...input.events];
  const out:IncentiveBook['events'][number][]=[];
  for(const seg of input.archive.segments)for(const e of seg.entries)out.push(e);
  for(const e of input.events)out.push(e);
  return out;
}
const incentiveCache=new WeakMap<object,WeakMap<object,WeakMap<object,{book:IncentiveBook;view:ReadonlyTree<ReturnType<typeof replay>['view']>}>>>();
const emptyIncentiveCache=new WeakMap<object,{book:IncentiveBook;view:ReadonlyTree<ReturnType<typeof replay>['view']>}>();
const trustedIncentiveBooks=new WeakSet<object>();
function cachedIncentive(input:unknown,demand:unknown,revenue:unknown){
  const d=decodeDemandBook(demand),r=decodeRevenueBook(revenue,d);
  if(typeof input==='object'&&input!==null){
    const emptyHit=emptyIncentiveCache.get(input);
    if(emptyHit)return emptyHit;
    const hit=incentiveCache.get(input)?.get(d)?.get(r);
    if(hit)return hit;
  }
  const rep=replay(input,d,r);
  const alreadyTrusted=typeof input==='object'&&input!==null&&trustedIncentiveBooks.has(input);
  const canonicalBook=alreadyTrusted?(input as IncentiveBook):freeze(rep.book);
  trustedIncentiveBooks.add(canonicalBook);
  const entry={book:canonicalBook,view:freeze(rep.view)};
  if(canonicalBook.events.length===0&&(!canonicalBook.archive||canonicalBook.archive.totalArchivedCount===0)){
    emptyIncentiveCache.set(entry.book,entry);
    if(typeof input==='object'&&input!==null&&input!==entry.book)emptyIncentiveCache.set(input,entry);
  }
  let m1=incentiveCache.get(entry.book);if(!m1){m1=new WeakMap();incentiveCache.set(entry.book,m1);}
  let m2=m1.get(d);if(!m2){m2=new WeakMap();m1.set(d,m2);}
  m2.set(r,entry);
  if(typeof input==='object'&&input!==null&&input!==entry.book){
    let n1=incentiveCache.get(input);if(!n1){n1=new WeakMap();incentiveCache.set(input,n1);}
    let n2=n1.get(d);if(!n2){n2=new WeakMap();n1.set(d,n2);}
    n2.set(r,entry);
  }
  return entry;
}
export function createIncentiveBook(config:unknown,demand:unknown,revenue:unknown):IncentiveBook{
  return decodeIncentiveBook({schemaVersion:1,revision:0,config,events:[]},demand,revenue);
}
export function decodeIncentiveBook(input:unknown,demand:unknown,revenue:unknown):IncentiveBook{
  return cachedIncentive(input,demand,revenue).book;
}
export function inspectIncentiveBook(input:unknown,demand:unknown,revenue:unknown){
  return cachedIncentive(input,demand,revenue).view;
}
let nextIncentiveLineageId=1;
const incentiveLineageIds=new WeakMap<object,number>();
function incentiveLineageId(book:object):number{
  let id2=incentiveLineageIds.get(book);
  if(id2===undefined){id2=nextIncentiveLineageId++;incentiveLineageIds.set(book,id2);}
  return id2;
}
const incentiveLineage=new WeakMap<object,readonly {prevId:number;ev:IncentiveBook['events'][number]}[]>();
export function diffIncentiveSince(older:IncentiveBook,newer:IncentiveBook):readonly IncentiveBook['events'][number][]|null{
  if(older===newer)return [];
  const trail=incentiveLineage.get(newer);
  if(!trail)return null;
  const olderId=incentiveLineageIds.get(older);
  if(olderId===undefined)return null;
  const out:IncentiveBook['events'][number][]=[];
  for(const step of trail){
    out.push(step.ev);
    if(step.prevId===olderId)return out;
  }
  return null;
}
export function applyIncentiveEvent(input:unknown,demand:unknown,revenue:unknown,cmd:unknown):IncentiveBook{
  const prevBook=decodeIncentiveBook(input,demand,revenue);
  const q=command(cmd),d=decodeDemandBook(demand),r=decodeRevenueBook(revenue,d),s=replay(input,d,r).book;
  if(q.expectedRevision!==s.revision||q.expectedDemandRevision!==d.revision||q.expectedRevenueRevision!==r.revision)fail('STALE_INCENTIVE_OR_ECONOMY_REVISION');
  if(s.config.settlementRules&&q.event.type==='campaign')fail('scheduled campaign requires trusted purchase candidate');
  s.events.push(q.event);s.revision++;
  if(s.events.length>=DOMAIN_COMPACT_TRIGGER){
    const res=compactAppendLog(s.archive,s.events);
    if(res.compacted){s.schemaVersion=2;s.archive=res.archive;s.events=res.tail;}
  }
  const out=decodeIncentiveBook(s,d,r);
  incentiveLineageId(out);
  const prevTrail=incentiveLineage.get(prevBook);
  incentiveLineage.set(out,[{prevId:incentiveLineageId(prevBook),ev:q.event},...(prevTrail?prevTrail.slice(0,31):[])]);
  return out;
}
const bucketInput=object({bucketId:id,kind,origin:id,destination:id,intervalStartS:seconds,intervalEndS:seconds,asOfSimS:seconds,populationCap:integer,expectedRevision:integer,expectedDemandRevision:integer,expectedRevenueRevision:integer,demandModel:(v:unknown)=>estimateDemand(v)});
/** E19 generate a NEW R21 bucket only. Saturating lift = maxLift*spend/(half+spend).
 * Match directed OD and kind; only campaigns covering the entire new interval.
 * Existing total/reserved/served cannot be rewritten. CAS all revisions in R34/R39.
 * No campaign-specific service allocation, population is explicit scenario ceiling. */
export function createMarketedDemand(input:unknown,demand:unknown,revenue:unknown,cmd:unknown){
  const q=bucketInput(cmd),d=decodeDemandBook(demand),r=decodeRevenueBook(revenue,d),s=replay(input,d,r);
  if(q.expectedRevision!==s.book.revision||q.expectedDemandRevision!==d.revision||q.expectedRevenueRevision!==r.revision)fail('STALE_INCENTIVE_OR_ECONOMY_REVISION');
  if(q.asOfSimS<s.last||q.intervalStartS<q.asOfSimS||q.intervalEndS<=q.intervalStartS||q.origin===q.destination)fail('invalid future demand window');
  if(d.revision===MAX_INTEGER)fail('demand revision overflow');
  if(d.buckets.some(x=>x.bucket.id===q.bucketId))fail('demand bucket already exists');
  if(s.book.config.settlementRules)fail('opt-in campaigns require recurring demand authority');
  const effect=campaignEffect(s,q,q.demandModel,q.populationCap,q.asOfSimS);
  const {total}=effect;
  const next=decodeDemandBook({...d,revision:d.revision+1,buckets:[...d.buckets,{kind:q.kind,bucket:{id:q.bucketId,origin:q.origin,destination:q.destination,intervalStartS:q.intervalStartS,intervalEndS:q.intervalEndS,total,available:total,reserved:0,served:0}}]});
  return freeze({demand:next,...effect});
}

type CampaignWindow={kind:'passenger'|'freight';origin:string;destination:string;intervalStartS:number;intervalEndS:number};
function campaignEffect(s:ReturnType<typeof replay>,q:CampaignWindow,baseDemand:number,populationCap:number,asOfSimS:number){
 const eligible=[...s.campaigns.values()].filter(x=>x.atSimS<=asOfSimS&&x.kind===q.kind&&x.origin===q.origin&&x.destination===q.destination&&x.campaign.startS<=q.intervalStartS&&x.campaign.endS>=q.intervalEndS);
 const spend=eligible.reduce((n,x)=>n+BigInt(x.campaign.budgetMinor),0n),p=s.book.config.marketing;
 const lift=BigInt(p.maxLiftBps)*spend/(BigInt(p.halfSaturationMinor)+spend),base=min(BigInt(baseDemand),BigInt(populationCap));
 const total=Number(min(BigInt(populationCap),base+base*lift/10000n));
 return {baseDemand:Number(base),liftBps:Number(lift),total,campaignIds:eligible.map(x=>x.campaign.id).sort(order)};
}
const purchaseCommand=object({expectedRevision:integer,expectedDemandRevision:integer,expectedRevenueRevision:integer,expectedIncentiveSha256:sha256});
const cashContext=object({ledgerRevision:integer,availableCashMinor:minor});
export const incentiveSnapshotHash=async(input:unknown,demand:unknown,revenue:unknown)=>digest(decodeIncentiveBook(input,demand,revenue));
/** Candidate from trusted current cash and authoritative clock. New campaigns
 * must be bought strictly before their start, cannot target any already-created
 * covered interval, and cannot stack in an opt-in OD. Caller commits ledger
 * expense and incentive history together; this is not a wallet. */
export async function prepareCampaignPurchase(input:unknown,demand:unknown,revenue:unknown,trustedCash:unknown,cmd:unknown,trustedCampaign:unknown){
 const d=decodeDemandBook(demand),r=decodeRevenueBook(revenue,d),s=replay(input,d,r),q=purchaseCommand(cmd),cash=cashContext(trustedCash),e=campaign(trustedCampaign);
 if(!s.book.config.settlementRules)fail('explicit campaign policy required');
 if(q.expectedRevision!==s.book.revision||q.expectedDemandRevision!==d.revision||q.expectedRevenueRevision!==r.revision||await digest(s.book)!==q.expectedIncentiveSha256)fail('STALE_INCENTIVE_OR_ECONOMY_REVISION');
 if(e.availableCashMinor!==cash.availableCashMinor)fail('campaign cash basis mismatch');
 if(d.buckets.some(x=>x.kind===e.kind&&x.bucket.origin===e.origin&&x.bucket.destination===e.destination&&e.campaign.startS<=x.bucket.intervalStartS&&e.campaign.endS>=x.bucket.intervalEndS))fail('campaign would modify existing demand');
 s.book.events.push(e);s.book.revision++;
 if(s.book.events.length>=DOMAIN_COMPACT_TRIGGER){
   const res=compactAppendLog(s.book.archive,s.book.events);
   if(res.compacted){s.book.schemaVersion=2;s.book.archive=res.archive;s.book.events=res.tail;}
 }
 const next=decodeIncentiveBook(s.book,d,r),cost=BigInt(e.campaign.budgetMinor);
 const result={schemaVersion:1 as const,openingSha256:q.expectedIncentiveSha256,expectedLedgerRevision:cash.ledgerRevision,costMinor:money(cost),remainingCashMinor:money(BigInt(cash.availableCashMinor)-cost),incentives:next};
 return freeze({...result,sha256:await digest(result)});
}
const recurringCommand=object({expectedRevision:integer,expectedDemandRevision:integer,expectedRevenueRevision:integer,expectedIncentiveSha256:sha256,policySha256:sha256,throughSimS:seconds,maxNewBuckets:(v,p)=>integer(v,p,1,1000)});
/** R21 owns all generated windows and reservation conservation. R27 supplies
 * only the deterministic historical campaign effect evaluated at each window
 * start, not at catch-up time. Same policy and history reproduce old totals.
 * New purchases cannot retroactively change existing intervals. */
export async function replenishMarketedDemand(input:unknown,demand:unknown,revenue:unknown,trustedPolicy:unknown,cmd:unknown){
 const d=decodeDemandBook(demand),r=decodeRevenueBook(revenue,d),s=replay(input,d,r),q=recurringCommand(cmd),policy=s.book.config.settlementRules??fail('explicit campaign policy required');
 if(q.expectedRevision!==s.book.revision||q.expectedDemandRevision!==d.revision||q.expectedRevenueRevision!==r.revision||await digest(s.book)!==q.expectedIncentiveSha256)fail('STALE_INCENTIVE_OR_ECONOMY_REVISION');
 if(q.throughSimS<s.last)fail('recurring clock before incentive history');
 const caps=new Map(policy.populationCaps.map(x=>[key(x.kind,x.origin,x.destination),x.populationCap]));
 return replenishDemand(d,trustedPolicy,{expectedRevision:d.revision,policySha256:q.policySha256,throughSimS:q.throughSimS,maxNewBuckets:q.maxNewBuckets},w=>{
  const cap=caps.get(key(w.kind,w.origin,w.destination))??fail('missing recurring OD population cap');
  return campaignEffect(s,w,w.baseDemand,cap,w.intervalStartS).total;
 });
}
