// C24: immutable licensed-route source history. No wallet or dispatch engine.
import {integer,minor,checkedAdd,basisPoints,MAX_INTEGER} from '../../domain/units';
import {object,list,distinct,id,text,sha256,version1,enumeration,refine,record,type Decoded} from '../../domain/validation';
import {canonicalRequest,digest,profileHash,freezeResult} from '../routing';
import {validateRouteSnapshot} from '../quotes';
import type {RailGraph,ReadonlyTree} from '../graph';
import type {RollingStockCatalog} from '../catalog';
const fail=(s:string):never=>{throw new Error('C24 route: '+s);};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const positive=(v:unknown,p?:string)=>integer(v,p,1);
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const policyFields={id,companyId:id,graphSha256:sha256,catalogSha256:sha256,compatibilitySha256:sha256,createBaseMinor:minor,editBaseMinor:minor,rateMinorPerKm:minor,quoteTtlS:positive,minDepartureGapS:integer,maxRoutes:(v:unknown,p?:string)=>integer(v,p,1,1000),maxHistory:(v:unknown,p?:string)=>integer(v,p,1,10000),maxRepeatCount:(v:unknown,p?:string)=>integer(v,p,1,1000)};
const standardPolicy=object(policyFields);
const plannedPolicy=object({...policyFields,routeCompatibility:distinct(list(object({routeId:id,compatibilitySha256:sha256}),1,1000),x=>x.routeId)});
type Policy=Decoded<typeof standardPolicy>&{routeCompatibility?:Decoded<typeof plannedPolicy>['routeCompatibility']};
const policy=(value:unknown,path='route policy'):Policy=>
 Object.hasOwn(record(value,path),'routeCompatibility')?plannedPolicy(value,path):standardPolicy(value,path);
export const expectedRoutePolicy=(p:ReadonlyTree<Policy>,routeId:string)=>
 p.routeCompatibility?.find(x=>x.routeId===routeId)?.compatibilitySha256??p.compatibilitySha256;
const reference=object({catalogId:id,catalogRevision:positive,catalogSha256:sha256,modelId:id,modelRevision:positive});
const fare=object({baseMinor:minor,rateMinorPerKm:minor,discountBps:basisPoints,capMinor:minor});
export const routeSettings=object({name:text(80),color:text(7,/^#[0-9a-f]{6}$/),serviceId:id,fares:distinct(list(object({classId:id,policy:fare}),0,128),x=>x.classId),inspection:object({mode:enumeration(['none','configured']),checkedBps:basisPoints,collectedBps:basisPoints})});
const settings=(v:unknown,p='settings')=>{const s=routeSettings(v,p);s.fares.sort((a,b)=>order(a.classId,b.classId));if(s.inspection.mode==='none'&&(s.inspection.checkedBps||s.inspection.collectedBps))fail('disabled inspection must have zero coverage');return s;};
function stable(v:unknown):unknown{if(Array.isArray(v))return v.map(stable);if(v!==null&&typeof v==='object'){const r=record(v,'route JSON');return Object.fromEntries(Object.keys(r).sort(order).map(k=>[k,stable(r[k])]));}return v;}
const descriptor=object({routeId:id,version:positive,settings,catalogReference:reference,request:canonicalRequest,route:(v,p='route')=>stable(record(v,p)) as Record<string,unknown>,routeSha256:sha256,requestSha256:sha256,distanceM:positive,expectedDurationS:positive});
const quoteBody={schemaVersion:version1,quoteId:id,operation:enumeration(['create','edit']),expectedRouteRevision:integer,expectedAccountingRevision:integer,accountingSha256:sha256,policySha256:sha256,issuedAtSimS:integer,expiresAtSimS:integer,feeMinor:minor,descriptor};
export const routeQuote=object({...quoteBody,quoteSha256:sha256});
const put=object({type:enumeration(['put']),eventId:id,atSimS:integer,quote:routeQuote});
const remove=object({type:enumeration(['delete']),eventId:id,atSimS:integer,routeId:id,routeVersion:positive});
const assign=object({type:enumeration(['assign','unassign']),eventId:id,atSimS:integer,routeId:id,routeVersion:positive,trainId:id});
function event(v:unknown,p='event'){switch(record(v,p).type){case 'put':return put(v,p);case 'delete':return remove(v,p);case 'assign':case 'unassign':return assign(v,p);default:return fail('unknown route event');}}
const book=object({schemaVersion:version1,revision:integer,policy,events:distinct(list(event,0,10000),e=>e.eventId)});
type Book=Decoded<typeof book>;
export type LicensedRouteBook=ReadonlyTree<Book>;
type Descriptor=Decoded<typeof descriptor>;
export function routeFee(p:Decoded<typeof policy>|ReadonlyTree<Decoded<typeof policy>>,operation:'create'|'edit',distanceM:number){
 return minor(String(BigInt(operation==='create'?p.createBaseMinor:p.editBaseMinor)+(BigInt(p.rateMinorPerKm)*BigInt(positive(distanceM))+999n)/1000n));
}
function replay(v:unknown){
 const b=book(v),p=b.policy,live=new Map<string,Descriptor>(),seen=new Set<string>(),quotes=new Set<string>(),assigned=new Map<string,string>();
 const fees:{eventId:string;routeId:string;version:number;atSimS:number;feeMinor:string;quoteId:string}[]=[];
 if(b.revision!==b.events.length||b.events.length>p.maxHistory)fail('route history revision or limit');
 let now=0;
 for(let i=0;i<b.events.length;i++){
  const e=b.events[i];if(e.atSimS<now)fail('route time reversed');now=e.atSimS;
  if(e.type==='put'){
   const q=e.quote,d=q.descriptor,old=live.get(d.routeId);
   if(quotes.has(q.quoteId)||q.expectedRouteRevision!==i||q.issuedAtSimS>e.atSimS||e.atSimS>=q.expiresAtSimS||q.expiresAtSimS!==checkedAdd(q.issuedAtSimS,p.quoteTtlS)||q.feeMinor!==routeFee(p,q.operation,d.distanceM))fail('expired, duplicate or invalid route quote');
   if(d.request.routeId!==d.routeId||d.request.graphSha256!==p.graphSha256||d.request.policySha256!==expectedRoutePolicy(p,d.routeId)||d.catalogReference.catalogSha256!==p.catalogSha256)fail('route identity mismatch');
   if(q.operation==='create'){if(seen.has(d.routeId)||d.version!==1||live.size>=p.maxRoutes)fail('duplicate route or capacity limit');}
   else if(!old||d.version!==old.version+1||[...assigned.values()].includes(d.routeId))fail('edit requires current unassigned route');
   if([...live.values()].some(x=>x.routeId!==d.routeId&&x.settings.serviceId===d.settings.serviceId))fail('duplicate route service ID');
   quotes.add(q.quoteId);seen.add(d.routeId);live.set(d.routeId,d);fees.push({eventId:e.eventId,routeId:d.routeId,version:d.version,atSimS:e.atSimS,feeMinor:q.feeMinor,quoteId:q.quoteId});
  }else{
   const d=live.get(e.routeId)??fail('unknown live route');if(d.version!==e.routeVersion)fail('stale route version');
   if(e.type==='delete'){if([...assigned.values()].includes(e.routeId))fail('unassign trains before deletion');live.delete(e.routeId);}
   else if(e.type==='assign'){if(assigned.has(e.trainId))fail('train already assigned');assigned.set(e.trainId,e.routeId);}
   else{if(assigned.get(e.trainId)!==e.routeId)fail('missing assignment');assigned.delete(e.trainId);}
  }
 }
 return {book:b,view:{revision:b.revision,simTimeS:now,routes:[...live.values()].sort((a,b)=>order(a.routeId,b.routeId)),assignments:[...assigned].sort((a,b)=>order(a[0],b[0])).map(([trainId,routeId])=>({trainId,routeId})),fees}};
}
export function createLicensedRouteBook(policy:unknown):LicensedRouteBook{return decodeLicensedRouteBook({schemaVersion:1,revision:0,policy,events:[]});}
export function decodeLicensedRouteBook(v:unknown):LicensedRouteBook{return freezeResult(replay(v).book);}
export function inspectLicensedRoutes(v:unknown){return freezeResult(replay(v).view);}
export function appendLicensedRouteEvent(v:unknown,expectedRevision:unknown,input:unknown):LicensedRouteBook{
 const s=replay(v).book;if(s.revision!==integer(expectedRevision))fail('STALE_ROUTE_REVISION');s.events.push(event(input));s.revision++;return decodeLicensedRouteBook(s);
}
export async function validateLicensedDescriptor(graph:RailGraph,catalog:RollingStockCatalog,input:unknown){
 const d=descriptor(input),q=canonicalRequest(d.request),profile=catalog.profile(d.catalogReference),route=await validateRouteSnapshot(graph,q,d.route);
 if(await profileHash(profile)!==q.trainProfileSha256||q.routeId!==d.routeId||route.route.distanceM!==d.distanceM||route.route.expectedDurationS!==d.expectedDurationS||await digest(q)!==d.requestSha256||await digest(route)!==d.routeSha256)fail('route geometry or catalogue mismatch');
 return freezeResult({...d,request:q,route});
}
export async function verifyLicensedRoutes(graph:RailGraph,catalog:RollingStockCatalog,input:unknown){
 const b=decodeLicensedRouteBook(input),p=b.policy,ph=await digest(p);
 if(p.graphSha256!==graph.graphSha256||p.catalogSha256!==catalog.sha256)fail('stale route graph or catalogue');
 for(const e of b.events)if(e.type==='put'){const {quoteSha256,...q}=e.quote;if(q.policySha256!==ph||await digest(q)!==quoteSha256)fail('route quote digest mismatch');await validateLicensedDescriptor(graph,catalog,q.descriptor);}
 return b;
}
const repeat=object({routeId:id,routeVersion:positive,trainId:id,firstDepartureSimS:integer,periodS:positive,count:positive,atSimS:integer,minimumCycleS:positive});
/** Calendar candidates only. Caller must supply actual round-trip cycle bound;
 * no event is scheduled here, no teleportation or automatic dispatch. */
export function planRouteDepartures(input:unknown,request:unknown){
 const b=decodeLicensedRouteBook(input),v=inspectLicensedRoutes(b),q=repeat(request),d=v.routes.find(r=>r.routeId===q.routeId)??fail('unknown route');
 if(q.routeVersion!==d.version||!v.assignments.some(a=>a.trainId===q.trainId&&a.routeId===d.routeId)||q.atSimS<v.simTimeS||q.firstDepartureSimS<q.atSimS||q.count>b.policy.maxRepeatCount||q.minimumCycleS<d.expectedDurationS||q.periodS<checkedAdd(q.minimumCycleS,b.policy.minDepartureGapS))fail('invalid repeat schedule');
 const times=Array.from({length:q.count},(_,i)=>{const t=BigInt(q.firstDepartureSimS)+BigInt(i)*BigInt(q.periodS);if(t>BigInt(MAX_INTEGER))fail('repeat schedule overflow');return Number(t);});
 return freezeResult({routeId:d.routeId,routeVersion:d.version,trainId:q.trainId,departureTimes:times,requiresFreshDispatchQuote:true});
}
