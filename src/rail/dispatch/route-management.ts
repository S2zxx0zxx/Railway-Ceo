// C24 candidate bridge. All source and journal changes returned together.
import {integer,checkedAdd} from '../../domain/units';
import {object,id,sha256,enumeration,record} from '../../domain/validation';
import {canonicalRequest,digest,freezeResult,profileHash} from '../routing';
import {validateRouteSnapshot} from '../quotes';
import type {RailGraph} from '../graph';
import {inspectAccountingBook,accountingSnapshotHash,type AccountingSources} from '../economy/accounting';
import {evaluateSolvency,applyGovernedAccountingCommand} from '../economy/governance';
import {decodeDemandBook} from '../economy/demand';
import {decodeOperatingBook,inspectMaintenanceAvailability} from '../economy/operations';
import {verifyLicensedRoutes,inspectLicensedRoutes,appendLicensedRouteEvent,routeFee,routeQuote,routeSettings,validateLicensedDescriptor,expectedRoutePolicy} from './route-book';
const fail=(s:string):never=>{throw new Error('C24 route: '+s);};
const quoteRequest=object({quoteId:id,operation:enumeration(['create','edit']),expectedRouteRevision:integer,expectedAccountingRevision:integer,settings:routeSettings,catalogReference:(v:unknown)=>v,request:(v:unknown)=>v,route:(v:unknown)=>v});
export async function prepareRouteLicenceQuote(graph:RailGraph,input:unknown,c:AccountingSources,cmd:unknown){
 const q=quoteRequest(cmd),b=await verifyLicensedRoutes(graph,c.catalog,c.routes),p=b.policy,v=await inspectAccountingBook(input,c),at=v.liquidityView.simTimeS,req=canonicalRequest(q.request),route=await validateRouteSnapshot(graph,req,q.route),profile=c.catalog.profile(q.catalogReference);
 if(q.expectedRouteRevision!==b.revision||q.expectedAccountingRevision!==v.revision)fail('STALE_ROUTE_OR_ACCOUNTING_REVISION');
 if(req.graphSha256!==p.graphSha256||req.policySha256!==expectedRoutePolicy(p,req.routeId)||await profileHash(profile)!==req.trainProfileSha256)fail('route policy or train profile mismatch');
 const old=inspectLicensedRoutes(b).routes.find(x=>x.routeId===req.routeId);
 if(q.operation==='create'?!!old:!old)fail('invalid create/edit route identity');
 const d={routeId:req.routeId,version:old?checkedAdd(old.version,1):1,settings:q.settings,catalogReference:c.catalog.reference(profile.id),request:req,route,routeSha256:await digest(route),requestSha256:await digest(req),distanceM:route.route.distanceM,expectedDurationS:route.route.expectedDurationS};
 const body={schemaVersion:1 as const,quoteId:q.quoteId,operation:q.operation,expectedRouteRevision:b.revision,expectedAccountingRevision:v.revision,accountingSha256:await accountingSnapshotHash(input,c),policySha256:await digest(p),issuedAtSimS:at,expiresAtSimS:checkedAdd(at,p.quoteTtlS),feeMinor:routeFee(p,q.operation,d.distanceM),descriptor:d};
 // Canonical decoder orders all fields; digest precisely that representation.
 const {quoteSha256:_,...canonical}=routeQuote({...body,quoteSha256:'0'.repeat(64)});
 return freezeResult({...canonical,quoteSha256:await digest(canonical)});
}
const purchase=object({eventId:id,expectedQuoteSha256:sha256,quote:routeQuote});
function noActive(c:AccountingSources){if(decodeDemandBook(c.demand).trips.some(x=>x.status==='reserved'))fail('finish active trips before route mutation');}
export async function prepareRouteLicencePurchase(graph:RailGraph,input:unknown,c:AccountingSources,governance:unknown,cmd:unknown){
 const q=purchase(cmd),b=await verifyLicensedRoutes(graph,c.catalog,c.routes),v=await inspectAccountingBook(input,c),at=v.liquidityView.simTimeS,{quoteSha256,...body}=q.quote;
 if(q.expectedQuoteSha256!==quoteSha256||await digest(body)!==quoteSha256||body.policySha256!==await digest(b.policy)||body.expectedRouteRevision!==b.revision||body.expectedAccountingRevision!==v.revision||body.accountingSha256!==await accountingSnapshotHash(input,c))fail('STALE_ROUTE_QUOTE');
 if(body.issuedAtSimS>at||at>=body.expiresAtSimS)fail('expired route quote');
 await validateLicensedDescriptor(graph,c.catalog,body.descriptor);
 noActive(c);if((await evaluateSolvency(input,c,governance)).stage!=='HEALTHY')fail('route mutation requires healthy company');
 const routes=appendLicensedRouteEvent(b,b.revision,{type:'put',eventId:q.eventId,atSimS:at,quote:q.quote});
 const next={...c,routes},r=await applyGovernedAccountingCommand(input,next,governance,{expectedRevision:v.revision,expectedSources:{...v.sourceVersions,routes:routes.revision},commandId:q.eventId,action:{type:'route-licence',atSimS:at,eventId:q.eventId}});
 return freezeResult({routes,accounting:r.accounting,governance:r.governance,feeMinor:body.feeMinor});
}
const commandShape={eventId:id,expectedRouteRevision:integer,expectedAccountingRevision:integer,expectedAccountingSha256:sha256,routeId:id,routeVersion:integer};
const remove=object({...commandShape,type:enumeration(['delete'])}),assignment=object({...commandShape,type:enumeration(['assign','unassign']),trainId:id});
export async function prepareRouteMutation(graph:RailGraph,input:unknown,c:AccountingSources,governance:unknown,cmd:unknown,verifiedStationaryTrainId?:string){
 const q=record(cmd,'command').type==='delete'?remove(cmd):assignment(cmd),b=await verifyLicensedRoutes(graph,c.catalog,c.routes),v=await inspectAccountingBook(input,c),at=v.liquidityView.simTimeS;
 if(q.expectedRouteRevision!==b.revision||q.expectedAccountingRevision!==v.revision||q.expectedAccountingSha256!==await accountingSnapshotHash(input,c))fail('STALE_ROUTE_OR_ACCOUNTING_REVISION');
 // The dispatch authority may certify that only this stationary train's
 // assignment changes. Licence purchases and deletes keep the global guard.
 if(!('trainId' in q)||q.trainId!==verifiedStationaryTrainId)noActive(c);
 if((await evaluateSolvency(input,c,governance)).stage!=='HEALTHY')fail('route mutation requires healthy company');
 if(q.type==='assign'){
  const op=decodeOperatingBook(c.catalog,c.operations),train=op.opening.find(x=>x.train.id===q.trainId)??fail('unknown owned train'),route=inspectLicensedRoutes(b).routes.find(x=>x.routeId===q.routeId)??fail('unknown route');
  if(train.catalogReference.modelId!==route.catalogReference.modelId||train.catalogReference.modelRevision!==route.catalogReference.modelRevision||inspectMaintenanceAvailability(c.catalog,op,q.trainId,at)!=='AVAILABLE')fail('incompatible or unavailable train');
 }
 const e={type:q.type,eventId:q.eventId,routeId:q.routeId,routeVersion:q.routeVersion,atSimS:at,...('trainId'in q?{trainId:q.trainId}:{})};
 const routes=appendLicensedRouteEvent(b,b.revision,e);
 return freezeResult({routes,accounting:input});
}
