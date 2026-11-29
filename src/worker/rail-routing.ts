import { RailGraph, type GraphSnapshot } from '../rail/graph';
import { canonicalRequest, findRoute, findRouteAlternatives, failure, freezeResult, type RouteRequest, type RoutingResult, type AlternativeResult } from '../rail/routing';
import { integer } from '../domain/units';
import { record } from '../domain/validation';
export type RoutingWork = {type:'route'|'route-alternatives';epoch:number;sequence:number;graph:GraphSnapshot;request:RouteRequest;alternativeCount?:number};
export type RoutingReply = {type:'result';epoch:number;sequence:number;result:RoutingResult};
export type AlternativeReply={type:'alternatives';epoch:number;sequence:number;result:AlternativeResult};
export async function executeRoutingMessage(value:unknown):Promise<RoutingReply|AlternativeReply>{
 const raw=record(value,'routing work');
 if(raw.type!=='route-alternatives')return executeRoutingWork(value);
 if(Object.keys(raw).length!==6||!Object.hasOwn(raw,'graph')||!Object.hasOwn(raw,'request')||!Object.hasOwn(raw,'alternativeCount'))throw new TypeError('Invalid alternative work');
 const epoch=integer(raw.epoch,'epoch',1),sequence=integer(raw.sequence,'sequence',1),count=integer(raw.alternativeCount,'alternative count',1,5);
 let result:AlternativeResult;
 try{result=await findRouteAlternatives(new RailGraph(raw.graph),raw.request,count);}
 catch{result=freezeResult({routes:[],complete:false,stop:failure('INVALID_INPUT','INVALID_GRAPH_OR_REQUEST')});}
 return {type:'alternatives',epoch,sequence,result};
}
export interface RoutingPort {
  onmessage:((event:MessageEvent<unknown>)=>void)|null;
  onerror:((event:ErrorEvent)=>void)|null;
  onmessageerror:((event:MessageEvent<unknown>)=>void)|null;
  postMessage(value:RoutingWork):void;
  terminate():void;
}
export type RoutingFactory=()=>RoutingPort;
/** Worker receives a read-only projection of the authoritative pack. No saves or simulation writes. */
export async function executeRoutingWork(value:unknown):Promise<RoutingReply>{
  const raw=record(value,'routing work');
  if(Object.keys(raw).length!==5||raw.type!=='route'||!Object.hasOwn(raw,'graph')||!Object.hasOwn(raw,'request'))throw new TypeError('Invalid routing work');
  const epoch=integer(raw.epoch,'epoch',1),sequence=integer(raw.sequence,'sequence',1);
  let result:RoutingResult;try{result=await findRoute(new RailGraph(raw.graph),raw.request);}catch{result=failure('INVALID_INPUT','INVALID_GRAPH_OR_REQUEST');}
  return {type:'result',epoch,sequence,result};
}
interface Pending {port:RoutingPort;epoch:number;sequence:number;timer:ReturnType<typeof setTimeout>;resolve:(v:RoutingResult|AlternativeResult)=>void}
/** One query at a time. Supersession hard-terminates the old worker, including synchronous graph
 * decoding/search. A cached result is scoped to the active immutable graph and exact canonical query. */
export class RoutingClient {
  #graph:RailGraph|null=null;#epoch=0;#sequence=0;#pending:Pending|null=null;
  #cache=new Map<string,{value:RoutingResult;bytes:number}>();#cacheBytes=0;
  constructor(private readonly factory:RoutingFactory,private readonly timeoutMs=30000){integer(timeoutMs,'timeoutMs',1,120000);}
  activate(graph:RailGraph){if(!(graph instanceof RailGraph))throw new TypeError('Expected validated graph');this.cancel();this.#epoch=integer(this.#epoch+1);this.#graph=graph;this.#cache.clear();this.#cacheBytes=0;}
  cancel(){const p=this.#pending;if(p)this.#finish(p,failure('CANCELLED','SUPERSEDED_OR_CANCELLED'));}
  dispose(){this.cancel();this.#graph=null;this.#cache.clear();this.#cacheBytes=0;}
  #finish(p:Pending,result:RoutingResult|AlternativeResult){if(this.#pending!==p)return;this.#pending=null;clearTimeout(p.timer);p.port.onmessage=null;p.port.onerror=null;p.port.onmessageerror=null;try{p.port.terminate();}finally{p.resolve(result);}}
  #remember(key:string,result:RoutingResult){if(!result.ok)return;const bytes=new TextEncoder().encode(key+JSON.stringify(result)).length;if(bytes>4000000)return;while(this.#cache.size>=16||this.#cacheBytes+bytes>4000000){const first=this.#cache.keys().next().value;if(first===undefined)break;this.#cacheBytes-=this.#cache.get(first)!.bytes;this.#cache.delete(first);}this.#cache.set(key,{value:result,bytes});this.#cacheBytes+=bytes;}
  route(input:unknown):Promise<RoutingResult>{
    this.cancel();const graph=this.#graph;if(!graph)return Promise.resolve(failure('STALE_GRAPH','NO_ACTIVE_GRAPH'));
    let q:RouteRequest;try{q=canonicalRequest(input);}catch{return Promise.resolve(failure('INVALID_INPUT','INVALID_REQUEST'));}
    if(q.graphSha256!==graph.graphSha256)return Promise.resolve(failure('STALE_GRAPH','GRAPH_IDENTITY_MISMATCH'));
    const key=JSON.stringify(q),cached=this.#cache.get(key);if(cached)return Promise.resolve(cached.value);
    let port:RoutingPort;try{port=this.factory();}catch{return Promise.resolve(failure('WORKER_UNAVAILABLE','WORKER_CREATION_FAILED'));}
    const epoch=this.#epoch,sequence=this.#sequence=integer(this.#sequence+1);
    return new Promise(resolve=>{
      const p:Pending={port,epoch,sequence,resolve:v=>resolve('ok' in v?v:failure('WORKER_UNAVAILABLE','INVALID_WORKER_REPLY')),timer:setTimeout(()=>this.#finish(p,failure('WORKER_UNAVAILABLE','WORKER_TIMEOUT')),this.timeoutMs)};this.#pending=p;
      port.onmessage=event=>{
        if(this.#pending!==p||this.#epoch!==epoch)return;
        try{const reply=record(event.data,'reply');if(reply.type!=='result'||reply.epoch!==epoch||reply.sequence!==sequence)return;
          const result=reply.result as RoutingResult;
          if(!result||typeof result!=='object'||typeof result.ok!=='boolean')throw new TypeError('Malformed result');
          if(result.ok&&(result.route.graphSha256!==q.graphSha256||result.route.trainProfileSha256!==q.trainProfileSha256||result.policySha256!==q.policySha256||result.route.id!==q.routeId||JSON.stringify(result.route.stopIds)!==JSON.stringify(q.stopIds)))throw new TypeError('Mismatched result identity');
          const frozen=freezeResult(result);this.#remember(key,frozen);this.#finish(p,frozen);
        }catch{this.#finish(p,failure('WORKER_UNAVAILABLE','INVALID_WORKER_REPLY'));}
      };
      port.onerror=()=>this.#finish(p,failure('WORKER_UNAVAILABLE','WORKER_ERROR'));
      port.onmessageerror=()=>this.#finish(p,failure('WORKER_UNAVAILABLE','WORKER_MESSAGE_ERROR'));
      try{port.postMessage({type:'route',epoch,sequence,graph:graph.snapshot(),request:q});}catch{this.#finish(p,failure('WORKER_UNAVAILABLE','WORKER_POST_FAILED'));}
    });
  }
  alternatives(input:unknown,countInput:unknown):Promise<AlternativeResult>{
    this.cancel();const graph=this.#graph;
    const denied=(code:Parameters<typeof failure>[0],reason:string):AlternativeResult=>freezeResult({routes:[],complete:false,stop:failure(code,reason)});
    if(!graph)return Promise.resolve(denied('STALE_GRAPH','NO_ACTIVE_GRAPH'));
    let q:RouteRequest,count:number;try{q=canonicalRequest(input);count=integer(countInput,'alternative count',1,5);}catch{return Promise.resolve(denied('INVALID_INPUT','INVALID_ALTERNATIVE_REQUEST'));}
    if(q.graphSha256!==graph.graphSha256)return Promise.resolve(denied('STALE_GRAPH','GRAPH_IDENTITY_MISMATCH'));
    let port:RoutingPort;try{port=this.factory();}catch{return Promise.resolve(denied('WORKER_UNAVAILABLE','WORKER_CREATION_FAILED'));}
    const epoch=this.#epoch,sequence=this.#sequence=integer(this.#sequence+1);
    return new Promise(resolve=>{
      const p:Pending={port,epoch,sequence,resolve:v=>resolve('ok' in v?freezeResult({routes:[],complete:false,stop:v.ok?failure('WORKER_UNAVAILABLE','INVALID_WORKER_REPLY'):v}):v),timer:setTimeout(()=>this.#finish(p,failure('WORKER_UNAVAILABLE','WORKER_TIMEOUT')),this.timeoutMs)};this.#pending=p;
      port.onmessage=event=>{
        if(this.#pending!==p||this.#epoch!==epoch)return;
        try{const reply=record(event.data,'reply');if(reply.type!=='alternatives'||reply.epoch!==epoch||reply.sequence!==sequence)return;
          const result=record(reply.result,'alternative result');
          if(Object.keys(result).length!==3||!Array.isArray(result.routes)||result.routes.length>count||typeof result.complete!=='boolean'||!Object.hasOwn(result,'stop'))throw new TypeError('Malformed alternatives');
          const stop=result.stop;
          if(stop===null){if(!result.complete||result.routes.length!==count)throw new TypeError('Incomplete result');}
          else{const e=record(stop,'failure');if(Object.keys(e).length!==3||e.ok!==false||typeof e.reason!=='string'||!['NO_ROUTE','DATA_MISSING','INCOMPATIBLE_PROFILE','INVALID_INPUT','STALE_GRAPH','STALE_PROFILE','STALE_POLICY','SEARCH_LIMIT','CANCELLED','WORKER_UNAVAILABLE'].includes(String(e.code))||result.complete!==(e.code==='NO_ROUTE')||result.routes.length>=count)throw new TypeError('Invalid terminal status');}
          for(const x of result.routes){if(!x||x.ok!==true||x.route.graphSha256!==q.graphSha256||x.route.trainProfileSha256!==q.trainProfileSha256||x.policySha256!==q.policySha256||x.route.id!==q.routeId||JSON.stringify(x.route.stopIds)!==JSON.stringify(q.stopIds))throw new TypeError('Mismatched alternative identity');}
          this.#finish(p,freezeResult(result as unknown as AlternativeResult));
        }catch{this.#finish(p,failure('WORKER_UNAVAILABLE','INVALID_WORKER_REPLY'));}
      };
      port.onerror=()=>this.#finish(p,failure('WORKER_UNAVAILABLE','WORKER_ERROR'));
      port.onmessageerror=()=>this.#finish(p,failure('WORKER_UNAVAILABLE','WORKER_MESSAGE_ERROR'));
      try{port.postMessage({type:'route-alternatives',epoch,sequence,graph:graph.snapshot(),request:q,alternativeCount:count});}catch{this.#finish(p,failure('WORKER_UNAVAILABLE','WORKER_POST_FAILED'));}
    });
  }
}
