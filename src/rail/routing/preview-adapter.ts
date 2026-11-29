import {object,id,sha256,list,enumeration,refine} from '../../domain/validation';
import {integer} from '../../domain/units';
import {RailGraph} from '../graph';
import {RollingStockCatalog} from '../catalog';
import type {RoutingClient} from '../../worker/rail-routing';
import {canonicalPolicy,canonicalRequest,decodeOperating,digest,freezeResult,policyHash,profileHash,type RouteSuccess} from './index';
import {createTripQuote,validateRouteSnapshot,validateTripQuote,QuoteContractError} from '../quotes';
const catalogRef=object({catalogId:id,catalogRevision:(v,p)=>integer(v,p,1),catalogSha256:sha256,modelId:id,modelRevision:(v,p)=>integer(v,p,1)});
const draft=object({routeId:id,graphSha256:sha256,catalog:catalogRef,stopIds:refine(list(id,2,32),s=>s.every((v,i)=>i===0||v!==s[i-1]),'duplicate consecutive stops'),objective:enumeration(['distance','time']),initialOperating:decodeOperating,maxLabels:(v,p)=>integer(v,p,1,100000),maxWork:(v,p)=>integer(v,p,1,1000000),alternativeCount:(v,p)=>integer(v,p,1,5)});
const choice=object({previewSha256:sha256,index:(v,p)=>integer(v,p,0,4)});
function fail(code:string,reason:string):never{throw new QuoteContractError(code,reason);}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
type Active={graph:RailGraph;catalog:RollingStockCatalog;policy:ReturnType<typeof canonicalPolicy>};
type Selected={generation:number;active:Active;request:ReturnType<typeof canonicalRequest>;previewSha256:string;routes:readonly RouteSuccess[]};
function rank(a:RouteSuccess,b:RouteSuccess,objective:'distance'|'time'){
 const x=a.route,y=b.route;
 return objective==='distance'?(x.distanceM-y.distanceM||x.expectedDurationS-y.expectedDurationS):(x.expectedDurationS-y.expectedDurationS||x.distanceM-y.distanceM);
}
/** Read-only preview authority. The caller must provide the trusted active graph,
 * catalogue and compatibility policy. No data rights approval, balance defaults,
 * route purchase, dispatch, save mutation or production deployment is implied. */
export class RoutingPreviewAdapter{
 #active:Active|null=null;#generation=0;#selected:Selected|null=null;
 constructor(private readonly worker:Pick<RoutingClient,'activate'|'alternatives'|'cancel'|'dispose'>){}
 activate(graph:RailGraph,catalog:RollingStockCatalog,policy:unknown){
  if(!(graph instanceof RailGraph)||!(catalog instanceof RollingStockCatalog))fail('INVALID_INPUT','Validated graph and catalogue required');
  const p=canonicalPolicy(policy);this.cancel();this.worker.activate(graph);this.#active={graph,catalog,policy:p};
 }
 cancel(){this.#generation=integer(this.#generation+1);this.#selected=null;this.worker.cancel();}
 dispose(){this.cancel();this.#active=null;this.worker.dispose();}
 #guard(generation:number,active:Active){if(this.#generation!==generation||this.#active!==active)fail('CANCELLED','Preview superseded or cancelled');}
 async preview(input:unknown){
  this.cancel();const generation=this.#generation,active=this.#active;
  if(!active)return fail('STALE_GRAPH','No active graph');
  const d=draft(input);if(d.graphSha256!==active.graph.graphSha256)fail('STALE_GRAPH','Graph mismatch');
  const profile=active.catalog.profile(d.catalog);
  const request=canonicalRequest({routeId:d.routeId,graphSha256:d.graphSha256,trainProfileSha256:await profileHash(profile),policySha256:await policyHash(active.policy),profile,policy:active.policy,stopIds:d.stopIds,objective:d.objective,initialOperating:d.initialOperating,maxLabels:d.maxLabels,maxWork:d.maxWork});
  this.#guard(generation,active);
  const result=await this.worker.alternatives(request,d.alternativeCount);this.#guard(generation,active);
  const routes:RouteSuccess[]=[],seen=new Set<string>();
  for(const r of result.routes){
   const validated=await validateRouteSnapshot(active.graph,request,r);this.#guard(generation,active);
   const key=JSON.stringify(validated.route.edgeIds);
   if(seen.has(key)||routes.length&&rank(routes[routes.length-1],validated,d.objective)>0)fail('INVALID_ROUTE','Duplicate or out-of-order alternative');
   seen.add(key);routes.push(validated);
  }
  const payload={schemaVersion:1 as const,scope:'candidate-preview' as const,productionAccepted:false as const,catalog:d.catalog,request,routes,complete:result.complete,stop:result.stop};
  const previewSha256=await digest(payload);this.#guard(generation,active);
  // Freeze the caller-facing object and retain exact internal validated route selection.
  const frozen=freezeResult({...payload,previewSha256});
  this.#selected={generation,active,request,previewSha256,routes:frozen.routes};
  return frozen;
 }
 #selection(input:unknown){const c=choice(input),s=this.#selected;if(!s||s.previewSha256!==c.previewSha256||!s.routes[c.index])return fail('STALE_PREVIEW','Unknown or stale preview selection');this.#guard(s.generation,s.active);return {s,route:s.routes[c.index]};}
 /** Issuance terms must come from the trusted economy caller. C24/R34 retain debit,
  * reservation and durable route/dispatch authority; this adapter only previews. */
 async issue(selection:unknown,issuance:unknown){
  const {s,route}=this.#selection(selection);const quote=await createTripQuote(s.active.graph,s.request,route,issuance);this.#guard(s.generation,s.active);return quote;
 }
 async validate(selection:unknown,quote:unknown,current:unknown){
  const {s,route}=this.#selection(selection);
  const result=await validateTripQuote(s.active.graph,s.request,quote,current);
  this.#guard(s.generation,s.active);
  if(!same(result.routeSnapshot,route))fail('INVALID_QUOTE','Quote does not bind selected alternative');
  return result;
 }
}
