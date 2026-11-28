import { decodeTrainProfile, type RouteError } from '../../domain/models';
import { gaugeMm, volts, hertz, integer, checkedAdd, secondsForDistance, speedKmh } from '../../domain/units';
import { object, id, sha256, enumeration, nullable, refine, list, type Decoded } from '../../domain/validation';
import { RailGraph, getRailGraphFastIndex, type GraphEdge, type RailGraphFastIndex, type ReadonlyTree } from '../graph';
import {
  RailCompatibility,
  createFastCompatibilityEvaluator,
  decodeCompatibilityPolicy,
  type FastTurnMutableResult,
  type OperatingMode,
  type InferenceNotice,
} from '../compatibility';

export const decodeOperating = refine(object({mode:enumeration(['diesel','electric','steam']),gaugeMm,voltageV:nullable(volts),frequencyHz:nullable(hertz)}),o=>o.mode==='electric'?o.voltageV!==null&&o.frequencyHz!==null:o.voltageV===null&&o.frequencyHz===null,'invalid operating mode');
export const decodeRouteRequest = object({routeId:id,graphSha256:sha256,trainProfileSha256:sha256,policySha256:sha256,profile:decodeTrainProfile,policy:decodeCompatibilityPolicy,stopIds:refine(list(id,2,32),s=>s.every((x,i)=>i===0||s[i-1]!==x),'duplicate consecutive stops'),objective:enumeration(['distance','time']),initialOperating:decodeOperating,maxLabels:(v,p)=>integer(v,p,1,100000),maxWork:(v,p)=>integer(v,p,1,1000000)});
export type RouteRequest = Decoded<typeof decodeRouteRequest>;
export type RoutingError = RouteError|'STALE_PROFILE'|'STALE_POLICY'|'SEARCH_LIMIT'|'CANCELLED'|'WORKER_UNAVAILABLE';
export type RoutingFailure = Readonly<{ok:false;code:RoutingError;reason:string}>;
export type RouteStep = Readonly<{edgeId:string;from:string;to:string;geometry:GraphEdge['geometry'];operating:Readonly<OperatingMode>;distanceM:number;travelS:number;turnPenaltyS:number;reversal:boolean;modeChanged:boolean}>;
export type RouteSuccess = ReadonlyTree<{ok:true;route:{id:string;stopIds:string[];edgeIds:string[];distanceM:number;expectedDurationS:number;graphSha256:string;trainProfileSha256:string};policySha256:string;stopAnchors:string[];steps:RouteStep[];inferences:InferenceNotice[]}>;
export type RoutingResult = RouteSuccess|RoutingFailure;
export const failure=(code:RoutingError,reason:string):RoutingFailure=>Object.freeze({ok:false,code,reason});
export function freezeResult<T>(v:T):ReadonlyTree<T>{
  if(v!==null&&typeof v==='object'){
    if(Array.isArray(v)){for(let i=0;i<v.length;i++)freezeResult(v[i]);}
    else{const rec=v as Record<string,unknown>;for(const k of Object.keys(rec))freezeResult(rec[k]);}
    Object.freeze(v);
  }
  return v as ReadonlyTree<T>;
}
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const num=(a:number,b:number)=>a<b?-1:a>b?1:0;
const modeKey=(o:OperatingMode)=>`${o.mode}|${o.gaugeMm}|${o.voltageV??'n'}|${o.frequencyHz??'n'}`;
/** Hashes identify decoded canonical contract bytes, not a caller's unchecked label. */
export function canonicalProfile(value:unknown){const p=decodeTrainProfile(value);p.gaugesMm.sort(num);p.voltagesV.sort(num);p.frequenciesHz.sort(num);return p;}
export function canonicalPolicy(value:unknown){const p=decodeCompatibilityPolicy(value);p.inferences.sort((a,b)=>cmp(a.edgeId,b.edgeId));p.modeChanges.sort((a,b)=>cmp(a.nodeId,b.nodeId));return p;}
export async function digest(value:unknown):Promise<string>{const bytes=new TextEncoder().encode(JSON.stringify(value));const hash=await globalThis.crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');}
export const profileHash=(value:unknown)=>digest(canonicalProfile(value));
export const policyHash=(value:unknown)=>digest(canonicalPolicy(value));
export function canonicalRequest(value:unknown):RouteRequest{const q=decodeRouteRequest(value);q.profile=canonicalProfile(q.profile);q.policy=canonicalPolicy(q.policy);return q;}
const EMPTY_NOTICES:readonly InferenceNotice[]=Object.freeze([]);
interface Label {
  excludedPrefix:number;
  nodeIdx:number;
  inEdgeIdx:number;
  modeIdx:number;
  nextStop:number;
  operating:OperatingMode;
  distance:number;
  time:number;
  serial:number;
  previous?:Label;
  edge?:GraphEdge;
  travelS:number;
  turnPenaltyS:number;
  reversal:boolean;
  modeChanged:boolean;
  notices:readonly InferenceNotice[];
  anchor?:string;
  dead:boolean;
}
class Heap {
  private a:Label[]=[];
  constructor(private readonly less:(a:Label,b:Label)=>boolean){}
  get size(){return this.a.length;}
  push(x:Label){const a=this.a;let i=a.length;a.push(x);while(i>0){const p=(i-1)>>1;if(!this.less(x,a[p]))break;a[i]=a[p];i=p;}a[i]=x;}
  pop():Label{const a=this.a,top=a[0],last=a.pop()!;if(a.length){let i=0;while(i*2+1<a.length){let j=i*2+1;if(j+1<a.length&&this.less(a[j+1],a[j]))j++;if(!this.less(a[j],last))break;a[i]=a[j];i=j;}a[i]=last;}return top;}
}
function modes(q:RouteRequest):OperatingMode[]{const p=q.profile,g=q.initialOperating.gaugeMm,out:OperatingMode[]=[];if(p.traction==='diesel'||p.traction==='dual')out.push({mode:'diesel',gaugeMm:g,voltageV:null,frequencyHz:null});if(p.traction==='steam')out.push({mode:'steam',gaugeMm:g,voltageV:null,frequencyHz:null});if((p.traction==='electric'||p.traction==='dual')&&(p.voltagesV.length===1||p.frequenciesHz.length===1))for(const v of p.voltagesV)for(const f of p.frequenciesHz)out.push({mode:'electric',gaugeMm:g,voltageV:v,frequencyHz:f});return out.sort((a,b)=>cmp(modeKey(a),modeKey(b)));}
function success(q:RouteRequest,end:Label):RouteSuccess{
  const steps:RouteStep[]=[],anchors:string[]=[],notices=new Map<string,InferenceNotice>();
  for(let p:Label|undefined=end;p;p=p.previous){
    if(p.edge){
      const e=p.edge;
      steps.push({edgeId:e.id,from:e.from,to:e.to,geometry:e.geometry,operating:p.operating,distanceM:e.lengthM,travelS:p.travelS,turnPenaltyS:p.turnPenaltyS,reversal:p.reversal,modeChanged:p.modeChanged});
    }
    if(p.anchor!==undefined)anchors.push(p.anchor);
    if(p.notices.length>0)for(let i=0;i<p.notices.length;i++){const n=p.notices[i];notices.set(n.edgeId+'\0'+n.field,n);}
  }
  steps.reverse();anchors.reverse();
  const edgeIds:string[]=new Array(steps.length);for(let i=0;i<steps.length;i++)edgeIds[i]=steps[i].edgeId;
  return freezeResult({ok:true as const,route:{id:q.routeId,stopIds:q.stopIds,edgeIds,distanceM:end.distance,expectedDurationS:end.time,graphSha256:q.graphSha256,trainProfileSha256:q.trainProfileSha256},policySha256:q.policySha256,stopAnchors:anchors,steps,inferences:[...notices.values()].sort((a,b)=>cmp(a.edgeId,b.edgeId)||cmp(a.field,b.field))});
}
/** Dijkstra on previous-edge, operating mode and ordered-stop state. Keep nondominated
 * time/distance labels: a faster but longer prefix must not prune a shorter feasible one. */
export async function findRoute(graph:RailGraph,input:unknown,cancel:()=>boolean=()=>false):Promise<RoutingResult>{
  return searchRoute(graph,input,cancel,[]);
}
interface Prefix { next:Map<string,number>; terminal:boolean }
/** Distinct complete edge sequences, not merely distinct traction choices. */
function exclusionTrie(paths:readonly (readonly string[])[]):Prefix[]{
  const trie:Prefix[]=[{next:new Map(),terminal:false}];
  for(const path of paths){let p=0;for(const edge of path){let next=trie[p].next.get(edge);if(next===undefined){next=trie.length;trie[p].next.set(edge,next);trie.push({next:new Map(),terminal:false});}p=next;}trie[p].terminal=true;}
  return trie;
}
function runSearch(
  fastGraph:RailGraphFastIndex,
  compat:RailCompatibility,
  q:RouteRequest,
  cancel:()=>boolean,
  excluded:readonly (readonly string[])[],
  stopIdxSets:readonly Set<number>[],
  startNodes:readonly { id:string; idx:number }[],
  choices:readonly OperatingMode[],
):RoutingResult{
  const initialModeKey=modeKey(q.initialOperating);
  const allModes:OperatingMode[]=[...choices];
  const choiceModeIdx:number[]=new Array(choices.length);
  let initialModeIdx=-1;
  for(let i=0;i<choices.length;i++){choiceModeIdx[i]=i;if(modeKey(choices[i])===initialModeKey)initialModeIdx=i;}
  if(initialModeIdx<0){initialModeIdx=allModes.length;allModes.push(q.initialOperating);}

  const fastCompat=createFastCompatibilityEvaluator(compat,allModes);
  const trie=excluded.length?exclusionTrie(excluded):null;
  const maxWork=q.maxWork,maxLabels=q.maxLabels,rangeM=q.profile.rangeM;
  const objTime=q.objective==='time';
  const stopLen=stopIdxSets.length;
  const nodeCount=fastGraph.nodeCount;
  const edgeCount=fastGraph.edgeCount;
  const useNumericFronts=!trie&&stopLen<=32&&allModes.length<=64&&(nodeCount+edgeCount)<4_000_000;

  let serial=0,work=0,missing=false,incompatible=false,overflow=false;
  const less=objTime
    ?(a:Label,b:Label)=>(a.time!==b.time?a.time<b.time:a.distance!==b.distance?a.distance<b.distance:a.serial<b.serial)
    :(a:Label,b:Label)=>(a.distance!==b.distance?a.distance<b.distance:a.time!==b.time?a.time<b.time:a.serial<b.serial);
  const heap=new Heap(less);
  const numFronts=useNumericFronts?new Map<number,Label[]>():null;
  const strFronts=useNumericFronts?null:new Map<string,Label[]>();

  function add(
    excludedPrefix:number,
    nodeIdx:number,
    inEdgeIdx:number,
    modeIdx:number,
    nextStop:number,
    operating:OperatingMode,
    distance:number,
    time:number,
    previous:Label|undefined,
    edge:GraphEdge|undefined,
    travelS:number,
    turnPenaltyS:number,
    reversal:boolean,
    modeChanged:boolean,
    notices:readonly InferenceNotice[],
    anchor:string|undefined,
  ):boolean{
    let f:Label[]|undefined;
    let numKey=0;
    let strKey='';
    if(numFronts!==null){
      const slot=inEdgeIdx<0?nodeIdx:nodeCount+inEdgeIdx;
      numKey=(slot*33+nextStop)*64+modeIdx;
      f=numFronts.get(numKey);
    }else{
      strKey=`${nodeIdx}|${nextStop}|${inEdgeIdx}|${modeIdx}|${excludedPrefix}`;
      f=strFronts!.get(strKey);
    }
    if(f!==undefined){
      for(let i=0;i<f.length;i++){
        const y=f[i];
        if(!y.dead&&y.distance<=distance&&y.time<=time)return true;
      }
    }
    if(serial>=maxLabels)return false;
    const label:Label={excludedPrefix,nodeIdx,inEdgeIdx,modeIdx,nextStop,operating,distance,time,serial:serial++,previous,edge,travelS,turnPenaltyS,reversal,modeChanged,notices,anchor,dead:false};
    if(f===undefined){
      const arr=[label];
      if(numFronts!==null)numFronts.set(numKey,arr);
      else strFronts!.set(strKey,arr);
    }else{
      let w=0;
      for(let i=0;i<f.length;i++){
        const y=f[i];
        if(y.dead)continue;
        if(distance<=y.distance&&time<=y.time){y.dead=true;continue;}
        f[w++]=y;
      }
      f.length=w;
      f.push(label);
    }
    heap.push(label);
    return true;
  }

  const startPrefix=trie?0:-1;
  for(let i=0;i<startNodes.length;i++){
    const sNode=startNodes[i];
    if(!add(startPrefix,sNode.idx,-1,initialModeIdx,1,q.initialOperating,0,0,undefined,undefined,0,0,false,false,EMPTY_NOTICES,sNode.id))return failure('SEARCH_LIMIT','LABEL_LIMIT');
  }
  const rejected=(code:string,reason:string)=>{if(code==='DATA_MISSING')missing=true;else if(code==='INCOMPATIBLE_PROFILE')incompatible=true;else if(reason==='TURN_PENALTY_OVERFLOW')overflow=true;};
  const turnRes:FastTurnMutableResult={ok:true,code:'INCOMPATIBLE_PROFILE',reason:'',penaltyS:0,reversal:false,modeChanged:false,speedLimitKmh:1,notices:EMPTY_NOTICES};
  const outEdgesByNode=fastGraph.outEdgesByNodeIdx;
  const outIdxByNode=fastGraph.outEdgeIndicesByNodeIdx;
  const edgeToIdx=fastGraph.edgeToIdx;
  const singleInitMode=[initialModeIdx];
  const singleInitOp=[q.initialOperating];

  while(heap.size){
    if(cancel())return failure('CANCELLED','CANCELLED');
    if(++work>maxWork)return failure('SEARCH_LIMIT','WORK_LIMIT');
    const cur=heap.pop();
    if(cur.dead)continue;
    if(cur.nextStop===stopLen&&cur.inEdgeIdx>=0){
      if(trie&&cur.excludedPrefix>=0&&trie[cur.excludedPrefix].terminal)continue;
      return success(q,cur);
    }
    const outEdges=outEdgesByNode[cur.nodeIdx];
    const outEdgeIndices=outIdxByNode[cur.nodeIdx];
    const modeIndices=cur.inEdgeIdx>=0?choiceModeIdx:singleInitMode;
    const modeOps=cur.inEdgeIdx>=0?choices:singleInitOp;
    const stopSet=stopIdxSets[cur.nextStop];
    const prefixNode=trie&&cur.excludedPrefix>=0?trie[cur.excludedPrefix]:null;

    for(let ei=0;ei<outEdges.length;ei++){
      const edge=outEdges[ei];
      const eIdx=outEdgeIndices[ei];
      const toIdx=edgeToIdx[eIdx];
      for(let mi=0;mi<modeIndices.length;mi++){
        if(cancel())return failure('CANCELLED','CANCELLED');
        if(++work>maxWork)return failure('SEARCH_LIMIT','WORK_LIMIT');
        const mIdx=modeIndices[mi];
        const o=modeOps[mi];
        let penalty=0,speedLimit=1,reversal=false,modeChanged=false,notices:readonly InferenceNotice[]=EMPTY_NOTICES;
        if(cur.inEdgeIdx>=0){
          fastCompat.evalTurnInto(cur.inEdgeIdx,cur.operating,eIdx,mIdx,o,turnRes);
          if(!turnRes.ok){rejected(turnRes.code,turnRes.reason);continue;}
          penalty=turnRes.penaltyS;
          speedLimit=turnRes.speedLimitKmh;
          reversal=turnRes.reversal;
          modeChanged=turnRes.modeChanged;
          notices=turnRes.notices;
        }else{
          const a=fastCompat.evalEdgeIdx(eIdx,mIdx,o);
          if(!a.ok){rejected(a.code,a.reason);continue;}
          speedLimit=a.speedLimitKmh;
          notices=a.notices;
        }
        if(edge.lengthM>rangeM-cur.distance){incompatible=true;continue;}
        let travel:number,time:number,distance:number;
        try{
          travel=secondsForDistance(edge.lengthM,speedKmh(speedLimit),'ceil');
          time=checkedAdd(cur.time,checkedAdd(travel,penalty));
          distance=checkedAdd(cur.distance,edge.lengthM);
        }catch{overflow=true;continue;}
        const hit=stopSet?stopSet.has(toIdx):false;
        const prefix=prefixNode?(prefixNode.next.get(edge.id)??-1):-1;
        if(!add(prefix,toIdx,eIdx,mIdx,cur.nextStop+(hit?1:0),o,distance,time,cur,edge,travel,penalty,reversal,modeChanged,notices,hit?edge.to:undefined))return failure('SEARCH_LIMIT','LABEL_LIMIT');
      }
    }
  }
  return overflow?failure('INVALID_INPUT','ROUTE_TIME_OVERFLOW'):missing?failure('DATA_MISSING','CRITICAL_DATA_MISSING_ON_EXPLORED_PATH'):incompatible?failure('INCOMPATIBLE_PROFILE','NO_COMPATIBLE_PATH'):failure('NO_ROUTE','NO_CONNECTED_PATH');
}

async function prepareAndValidateSearch(graph:RailGraph,q:RouteRequest,cancel:()=>boolean):Promise<
  | { ok:true; fastGraph:RailGraphFastIndex; compat:RailCompatibility; stopIdxSets:Set<number>[]; startNodes:{id:string;idx:number}[]; choices:OperatingMode[] }
  | { ok:false; error:RoutingFailure }
>{
  if(q.graphSha256!==graph.graphSha256)return {ok:false,error:failure('STALE_GRAPH','GRAPH_IDENTITY_MISMATCH')};
  if(cancel())return {ok:false,error:failure('CANCELLED','CANCELLED')};
  try{
    const [pHash,polHash]=await Promise.all([digest(q.profile),digest(q.policy)]);
    if(pHash!==q.trainProfileSha256)return {ok:false,error:failure('STALE_PROFILE','PROFILE_HASH_MISMATCH')};
    if(polHash!==q.policySha256)return {ok:false,error:failure('STALE_POLICY','POLICY_HASH_MISMATCH')};
  }catch{return {ok:false,error:failure('INVALID_INPUT','HASH_UNAVAILABLE')};}
  if(cancel())return {ok:false,error:failure('CANCELLED','CANCELLED')};
  let compat:RailCompatibility,fastGraph:RailGraphFastIndex,stopIdxSets:Set<number>[],startNodes:{id:string;idx:number}[];
  try{
    compat=new RailCompatibility(graph,q.profile,q.policy);
    fastGraph=getRailGraphFastIndex(graph);
    stopIdxSets=q.stopIds.map(s=>{
      const ids=graph.station(s).nodeIds;
      const set=new Set<number>();
      for(let i=0;i<ids.length;i++)set.add(fastGraph.nodeIndexById.get(ids[i])!);
      return set;
    });
    const firstIds=[...graph.station(q.stopIds[0]).nodeIds].sort(cmp);
    startNodes=firstIds.map(nid=>({id:nid,idx:fastGraph.nodeIndexById.get(nid)!}));
  }catch{return {ok:false,error:failure('INVALID_INPUT','INVALID_STATION_OR_POLICY')};}
  const choices=modes(q);
  if(!q.profile.gaugesMm.includes(q.initialOperating.gaugeMm)||!choices.some(m=>modeKey(m)===modeKey(q.initialOperating)))return {ok:false,error:failure(q.initialOperating.mode==='electric'&&q.profile.voltagesV.length>1&&q.profile.frequenciesHz.length>1?'DATA_MISSING':'INCOMPATIBLE_PROFILE','INITIAL_MODE_NOT_SUPPORTED')};
  return {ok:true,fastGraph,compat,stopIdxSets,startNodes,choices};
}

async function searchRoute(graph:RailGraph,input:unknown,cancel:()=>boolean,excluded:readonly (readonly string[])[]):Promise<RoutingResult>{
  let q:RouteRequest;try{q=canonicalRequest(input);}catch{return failure('INVALID_INPUT','INVALID_REQUEST');}
  const prep=await prepareAndValidateSearch(graph,q,cancel);
  if(!prep.ok)return prep.error;
  return runSearch(prep.fastGraph,prep.compat,q,cancel,excluded,prep.stopIdxSets,prep.startNodes,prep.choices);
}

export type AlternativeResult = ReadonlyTree<{routes:RouteSuccess[];complete:boolean;stop:RoutingFailure|null}>;
/** At most five bounded searches; each excludes all earlier complete edge sequences.
 * Same graph, compatibility and Dijkstra; rankings are distance/time only. */
export async function findRouteAlternatives(graph:RailGraph,input:unknown,count:unknown,cancel:()=>boolean=()=>false):Promise<AlternativeResult>{
  const routes:RouteSuccess[]=[];let q:RouteRequest,k:number;
  try{q=canonicalRequest(input);k=integer(count,'alternative count',1,5);}catch{return freezeResult({routes,complete:false,stop:failure('INVALID_INPUT','INVALID_ALTERNATIVE_REQUEST')});}
  if(cancel())return freezeResult({routes,complete:false,stop:failure('CANCELLED','CANCELLED')});
  const prep=await prepareAndValidateSearch(graph,q,cancel);
  if(!prep.ok)return freezeResult({routes,complete:prep.error.code==='NO_ROUTE',stop:prep.error});
  for(let i=0;i<k;i++){
    if(cancel())return freezeResult({routes,complete:false,stop:failure('CANCELLED','CANCELLED')});
    const result=runSearch(prep.fastGraph,prep.compat,q,cancel,routes.map(r=>r.route.edgeIds),prep.stopIdxSets,prep.startNodes,prep.choices);
    if(!result.ok)return freezeResult({routes,complete:result.code==='NO_ROUTE',stop:result});
    routes.push(result);
  }
  return freezeResult({routes,complete:true,stop:null});
}
