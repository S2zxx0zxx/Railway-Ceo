import {beginRailwayProfile} from '../profiling';
import { integer, checkedAdd } from '../../domain/units';
import { id, object, list, distinct, version1, sha256, record, enumeration, type Decoder, type Registry } from '../../domain/validation';
import type { SimEvent } from '../../domain/models';
import { RailGraph } from '../graph';
import { RollingStockCatalog } from '../catalog';
import { RailCompatibility, type Traversal } from '../compatibility';
import { canonicalRequest, profileHash, digest, freezeResult } from '../routing';
import { validateRouteSnapshot } from '../quotes';
import { createScheduler, type EventRequest, type EventTransition, type SchedulerSnapshot } from '../scheduler';
import { editTrustedArray,isTrustedFrozen, trustAndFreeze } from '../authenticated-state';
import { physicsSpeedEnvelope } from './physics-envelope';
import { sampleContinuousEdge, type ContinuousEdge } from './continuous-envelope';
import { continuousRunningTimeline } from './continuous-timeline';
import { decodeTimetablePattern, findTimetableDeparture } from './timetable';
import { continuousWheelWorkForVerifiedProfile } from './continuous-work';

const fail=(s:string):never=>{throw new Error('R33: '+s);};
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const positive=(v:unknown,p='positive')=>integer(v,p,1);
const bounded=(v:unknown,p='limit')=>integer(v,p,1,100000);
const add=checkedAdd;
const ceil=(a:bigint,b:bigint)=>(a+b-1n)/b;
const safe=(n:bigint)=>integer(Number(n));
const copy=(x:unknown)=>JSON.stringify(x);
const freeze=freezeResult;

const resource=object({id,capacity:bounded});
const edgeBinding=object({edgeId:id,resourceId:id});
const nodeBinding=object({nodeId:id,resourceId:id});
const infrastructure=object({schemaVersion:version1,resources:distinct(list(resource,1,100000),x=>x.id),edges:distinct(list(edgeBinding,1,1000000),x=>x.edgeId),nodes:distinct(list(nodeBinding,0,1000000),x=>x.nodeId)});
const legacyDynamicsFields={accelerationS:positive,brakingS:positive,dwellS:list(integer,0,30)};
const legacyDynamics=object(legacyDynamicsFields);
const physicsEdgeFields={
  edgeId:id,mode:enumeration(['diesel','electric','steam']),sourceSha256:sha256,
  adhesionBps:integer,poweredMassKg:positive,brakedMassKg:positive,consistMassKg:positive,powerW:positive,
  maximumTractiveEffortN:positive,maximumServiceBrakeN:positive,
  davisA_N:integer,davisB_NPerMps:integer,davisC_NPerMpsSquared:integer,curveResistanceN:integer,
  gradientPermille:(v:unknown,p?:string)=>integer(v,p,-1000,1000),
};
const legacyPhysicsEdge=object(physicsEdgeFields);
const brakeResponseFields={reactionMs:(v:unknown,p?:string)=>integer(v,p,0,60000),buildUpMs:(v:unknown,p?:string)=>integer(v,p,0,60000)};
const brakeResponseHold=object(brakeResponseFields);
const brakeResponseProgressive=object({...brakeResponseFields,mode:enumeration(['linear-force-v1'])});
const brakeResponse=(v:unknown,p='brake response'):ReturnType<typeof brakeResponseHold>&{mode?:'linear-force-v1'}=>
  Object.hasOwn(record(v,p),'mode')?brakeResponseProgressive(v,p):brakeResponseHold(v,p);
const configuredPhysicsEdge=object({...physicsEdgeFields,brakeResponse});
const physicsEdge=(v:unknown,p='physics edge'):ReturnType<typeof legacyPhysicsEdge>&{brakeResponse?:ReturnType<typeof brakeResponse>}=>
  Object.hasOwn(record(v,p),'brakeResponse')?configuredPhysicsEdge(v,p):legacyPhysicsEdge(v,p);
const physicsEdgeKey=(e:{edgeId:string;mode:string})=>e.edgeId+'\0'+e.mode;
const physicsBindingFields={
  schemaVersion:version1,
  // Provenance is supplied by the trusted scenario; this digest alone does not certify the data.
  classification:enumeration(['CALIBRATED_GAME','REVIEWED_INPUT']),
  edges:distinct(list(physicsEdge,1,100000),physicsEdgeKey),
};
const physicsBinding=object(physicsBindingFields);
const continuousBinding=object({...physicsBindingFields,solver:enumeration(['continuous-v1','continuous-v2'])});
const physicsDynamics=object({...legacyDynamicsFields,physics:(v:unknown,p='physics')=>
  Object.hasOwn(record(v,p),'solver')?continuousBinding(v,p):physicsBinding(v,p),
});
const loadedFields={...legacyDynamicsFields,physics:continuousBinding,payloadCapacityKg:positive};
const loadedDynamics=object(loadedFields);
const segmentDynamics=object({...loadedFields,segmentPayload:enumeration(['explicit-station-load-v1'])});
type Dynamics=ReturnType<typeof legacyDynamics> & Partial<Pick<ReturnType<typeof segmentDynamics>,'payloadCapacityKg'|'segmentPayload'>> & Partial<Pick<ReturnType<typeof physicsDynamics>,'physics'>>;
const dynamics:Decoder<Dynamics>=(v,p='dynamics')=>Object.hasOwn(record(v,p),'segmentPayload')?segmentDynamics(v,p):Object.hasOwn(record(v,p),'payloadCapacityKg')?loadedDynamics(v,p):
  Object.hasOwn(record(v,p),'physics')?physicsDynamics(v,p):legacyDynamics(v,p);

const planInput=object({id,catalogReference:(v:unknown)=>v,request:(v:unknown)=>v,route:(v:unknown)=>v,dynamics});
const rosterEntry=object({trainId:id,catalogReference:(v:unknown)=>v,nodeId:id});
const technical=object({maxTrips:bounded,maxPending:bounded});
const reservePayload=object({tripId:id,trainId:id,planId:id,departureSimS:integer});
const timetableRequest=object({tripId:id,trainId:id,planId:id,pattern:decodeTimetablePattern});
const stepPayload=object({tripId:id,phaseIndex:integer});
const tripDecoder=object({tripId:id,trainId:id,planId:id,departureSimS:integer,phaseIndex:(v,p)=>integer(v,p,-1),lanes:list(integer)});
const bookDecoder=object({schemaVersion:version1,trips:distinct(list(tripDecoder),t=>t.tripId)});
type Trip=ReturnType<typeof tripDecoder>;
export type MovementBook=ReturnType<typeof bookDecoder>;
type ContinuousPassage=ReturnType<typeof continuousRunningTimeline>['crossings'][number];
type Phase={runningUs?:number;continuous?:ContinuousPassage;occupyStartS?:number;kind:'MOVE'|'TURN'|'DWELL';from:string;to:string;edgeId:string|null;stationId:string|null;resourceId:string;startS:number;endS:number;distanceM:number;speedLimitKmh:number;accelerationS:number;brakingS:number;distanceBeforeM:number};
type Plan={id:string;modelId:string;catalogSha256:string;profileSha256:string;routeId:string;routeSha256:string;policySha256:string;origin:string;destination:string;distanceM:number;durationS:number;phases:Phase[];physicsSha256?:string;payloadCapacityKg?:number;payloadMassKg?:number;payloadSegmentCount?:number;payloadSlotsKg?:readonly number[]};
type Window={resourceId:string;lane:number;start:number;end:number};
const overlap=(a:Window,b:Window)=>a.resourceId===b.resourceId&&a.lane===b.lane&&a.start<b.end&&b.start<a.end;

class CowMap<V>{
  private constructor(
    private readonly parent:CowMap<V>|null,
    private readonly base:Map<string,V>|null,
    private readonly key:string|undefined,
    private readonly val:V|undefined,
    private readonly depth:number
  ){}
  static fromMap<V>(m:Map<string,V>){return new CowMap<V>(null,m,undefined,undefined,0);}
  get(k:string):V|undefined{
    let cur:CowMap<V>|null=this;
    while(cur){if(cur.base)return cur.base.get(k);if(cur.key===k)return cur.val;cur=cur.parent;}
    return undefined;
  }
  has(k:string):boolean{return this.get(k)!==undefined;}
  set(k:string,v:V):CowMap<V>{
    if(this.depth>=63){const m=this.toMap();m.set(k,v);return new CowMap<V>(null,m,undefined,undefined,0);}
    return new CowMap<V>(this,null,k,v,this.depth+1);
  }
  delete(k:string):CowMap<V>{
    if(!this.has(k))return this;
    if(this.depth>=63){const m=this.toMap();m.delete(k);return new CowMap<V>(null,m,undefined,undefined,0);}
    return new CowMap<V>(this,null,k,undefined,this.depth+1);
  }
  toMap():Map<string,V>{
    const chain:CowMap<V>[]=[];let cur:CowMap<V>|null=this;
    while(cur&&!cur.base){chain.push(cur);cur=cur.parent;}
    const m=new Map<string,V>(cur?.base??[]);
    for(let i=chain.length-1;i>=0;i--){
      const node=chain[i];
      if(node.val===undefined)m.delete(node.key!);
      else m.set(node.key!,node.val);
    }
    return m;
  }
}

const LANE_BLOCK=64;
type ResourceOcc={laneWindows:readonly (readonly Window[])[];laneLastEnd:readonly number[];blockMinEnd:readonly number[]};
function addToResourceOcc(occ:ResourceOcc|undefined,lane:number,w:Window):ResourceOcc{
  const prevWin=occ?occ.laneWindows:[];
  const prevEnd=occ?occ.laneLastEnd:[];
  const nextLen=Math.max(prevWin.length,lane+1);
  const laneWindows=new Array<readonly Window[]>(nextLen);
  const laneLastEnd=new Array<number>(nextLen);
  for(let i=0;i<prevWin.length;i++){laneWindows[i]=prevWin[i];laneLastEnd[i]=prevEnd[i];}
  for(let i=prevWin.length;i<nextLen;i++){laneWindows[i]=[];laneLastEnd[i]=-Infinity;}
  const curList=laneWindows[lane];
  let updatedList:Window[];
  if(!curList.length||curList[curList.length-1].end<=w.start){
    updatedList=[...curList,w];
  }else{
    updatedList=[...curList,w].sort((a,b)=>a.start-b.start||a.end-b.end);
    for(let i=1;i<updatedList.length;i++)if(updatedList[i-1].end>updatedList[i].start)fail('track or node capacity conflict');
  }
  laneWindows[lane]=updatedList;
  laneLastEnd[lane]=updatedList[updatedList.length-1].end;
  const blockCount=Math.ceil(nextLen/LANE_BLOCK);
  const blockMinEnd=occ?occ.blockMinEnd.slice():[];
  while(blockMinEnd.length<blockCount)blockMinEnd.push(-Infinity);
  const blk=Math.floor(lane/LANE_BLOCK),start=blk*LANE_BLOCK,end=Math.min(nextLen,start+LANE_BLOCK);
  let minE=Infinity;
  for(let i=start;i<end;i++){if(laneLastEnd[i]<minE)minE=laneLastEnd[i];}
  blockMinEnd[blk]=minE;
  return {laneWindows,laneLastEnd,blockMinEnd};
}
function removeFromResourceOcc(occ:ResourceOcc|undefined,lane:number,start:number,end:number):ResourceOcc|undefined{
  if(!occ||lane<0||lane>=occ.laneWindows.length)return occ;
  const curList=occ.laneWindows[lane];
  let lo=0,hi=curList.length-1,idx=-1;
  while(lo<=hi){
    const mid=(lo+hi)>>>1,cur=curList[mid];
    if(cur.start<start)lo=mid+1;
    else if(cur.start>start)hi=mid-1;
    else if(cur.end<end)lo=mid+1;
    else if(cur.end>end)hi=mid-1;
    else {idx=mid;break;}
  }
  if(idx<0)return occ;
  const updatedList=curList.slice(0,idx).concat(curList.slice(idx+1));
  const laneWindows=occ.laneWindows.slice();
  const laneLastEnd=occ.laneLastEnd.slice();
  laneWindows[lane]=updatedList;
  laneLastEnd[lane]=updatedList.length?updatedList[updatedList.length-1].end:-Infinity;
  const blockMinEnd=occ.blockMinEnd.slice();
  const blk=Math.floor(lane/LANE_BLOCK),blkStart=blk*LANE_BLOCK,blkEnd=Math.min(laneWindows.length,blkStart+LANE_BLOCK);
  let minE=Infinity;
  for(let i=blkStart;i<blkEnd;i++){if(laneLastEnd[i]<minE)minE=laneLastEnd[i];}
  blockMinEnd[blk]=minE;
  return {laneWindows,laneLastEnd,blockMinEnd};
}
function hasWindowConflict(sorted:readonly Window[],w:Window):boolean{
  // First check fast tail/empty case; fallback to binary search on sorted non-overlapping intervals
  const len=sorted.length;
  if(!len||sorted[len-1].end<=w.start||w.end<=sorted[0].start)return false;
  let lo=0,hi=len-1;
  while(lo<=hi){
    const mid=(lo+hi)>>>1,cur=sorted[mid];
    if(cur.end<=w.start)lo=mid+1;
    else if(w.end<=cur.start)hi=mid-1;
    else return true;
  }
  return false;
}
function findFreeLane(occ:ResourceOcc|undefined,cap:number,w:Window):number|undefined{
  if(!occ)return 0;
  const used=occ.laneLastEnd.length;
  for(let b=0;b<occ.blockMinEnd.length;b++){
    if(occ.blockMinEnd[b]<=w.start){
      const start=b*LANE_BLOCK,end=Math.min(used,cap,start+LANE_BLOCK);
      for(let l=start;l<end;l++){if(occ.laneLastEnd[l]<=w.start)return l;}
    }
  }
  // Check if an earlier slot before existing intervals is free on any used lane
  for(let l=0;l<used&&l<cap;l++){
    if(!hasWindowConflict(occ.laneWindows[l],w))return l;
  }
  if(used<cap)return used;
  return undefined;
}

// Explicit stop-to-stop approximation per directed edge. Acceleration and braking
// durations are supplied, not fitted defaults. Stretch cruise time to stay below
// the R08 speed ceiling. All authoritative distances and seconds are integers.
export function segmentDuration(distanceInput:unknown,speedInput:unknown,accInput:unknown,brakeInput:unknown):number {
  const d=BigInt(positive(distanceInput)),v=BigInt(positive(speedInput)),a=BigInt(positive(accInput)),b=BigInt(positive(brakeInput));
  const minimum=ceil(18n*d,5n*v)+ceil(a+b,2n);
  const T=minimum>a+b?minimum:a+b;
  // Reject unrepresentable peak velocity at plan time, not during inspection.
  safe(2000n*d/(2n*T-a-b));
  return safe(T);
}
export function segmentPosition(distanceInput:unknown,speedInput:unknown,accInput:unknown,brakeInput:unknown,elapsedInput:unknown){
  const duration=segmentDuration(distanceInput,speedInput,accInput,brakeInput);
  const t=BigInt(integer(elapsedInput,'elapsed',0,duration)),T=BigInt(duration),D=BigInt(positive(distanceInput)),a=BigInt(positive(accInput)),b=BigInt(positive(brakeInput)),den=2n*T-a-b;
  let position:bigint,velocityNumerator:bigint,velocityDenominator:bigint;
  if(t<a){position=D*t*t/(a*den);velocityNumerator=2000n*D*t;velocityDenominator=a*den;}
  else if(t<=T-b){position=D*(2n*t-a)/den;velocityNumerator=2000n*D;velocityDenominator=den;}
  else {const left=T-t;position=(D*b*den-D*left*left)/(b*den);velocityNumerator=2000n*D*left;velocityDenominator=b*den;}
  return {distanceM:safe(position),speedMmPerS:safe(velocityNumerator/velocityDenominator),durationS:duration};
}

/** A trusted scenario supplies graph, catalog, track/node resources, validated
 * route candidates and initial owned train identities. No real-data capacity
 * or physical signalling is inferred. R34/R35 must call this reducer within
 * the authoritative aggregate, not run an independent simulation clock. */
export async function prepareMovement(graph:RailGraph,catalog:RollingStockCatalog,infraInput:unknown,planInputs:unknown,rosterInputs:unknown,limitsInput:unknown){
  const infra=infrastructure(infraInput),limits=technical(limitsInput);
  infra.resources.sort((a,b)=>cmp(a.id,b.id));infra.edges.sort((a,b)=>cmp(a.edgeId,b.edgeId));infra.nodes.sort((a,b)=>cmp(a.nodeId,b.nodeId));
  const capacities=new Map(infra.resources.map(x=>[x.id,x.capacity]));
  const edgeResources=new Map(infra.edges.map(x=>[x.edgeId,x.resourceId]));
  const nodeResources=new Map(infra.nodes.map(x=>[x.nodeId,x.resourceId]));
  const requireResource=(r:string|undefined)=>r!==undefined&&capacities.has(r)?r:fail('missing or unknown infrastructure resource');
  const corridors=new Map<string,string>();
  for(const e of infra.edges){
    const edge=graph.edge(e.edgeId),r=requireResource(e.resourceId);
    // Conservative: opposing and parallel edges with the same endpoints share
    // a declared block. Capacity is abstract independent slots, not a signal model.
    const pair=JSON.stringify([edge.from,edge.to].sort(cmp));
    if(corridors.has(pair)&&corridors.get(pair)!==r)fail('opposing/parallel edges split across resources');
    corridors.set(pair,r);
  }
  for(const n of infra.nodes){graph.node(n.nodeId);requireResource(n.resourceId);}
  const roster=distinct(list(rosterEntry,1,100000),r=>r.trainId)(rosterInputs).map(r=>{
    const profile=catalog.profile(r.catalogReference);graph.node(r.nodeId);
    return {trainId:r.trainId,modelId:profile.id,nodeId:r.nodeId,reference:catalog.reference(profile.id)};
  }).sort((a,b)=>cmp(a.trainId,b.trainId));
  const trains=new Map(roster.map(x=>[x.trainId,x]));
  const rawPlans=distinct(list(planInput,1,100000),x=>x.id)(planInputs);
  const plans:Plan[]=[];
  // Runtime-derived inputs only: no extra save fields or legacy scenario IDs.
  const preciseWorkInputs=new Map<string,readonly ContinuousEdge[]>();
  type RawPlan=typeof rawPlans[number];
  type Request=ReturnType<typeof canonicalRequest>;
  type Profile=ReturnType<RollingStockCatalog['profile']>;
  type Route=Awaited<ReturnType<typeof validateRouteSnapshot>>;
  const compiledSources=new Map<string,{raw:RawPlan;q:Request;profile:Profile;route:Route}>();
  const compile=(raw:RawPlan,q:Request,profile:Profile,route:Route,payloadKg?:number|readonly number[])=>{
    const compat=new RailCompatibility(graph,q.profile,q.policy);
    const binding=raw.dynamics.physics;
    const physicsRows=new Map(binding?.edges.map(e=>[physicsEdgeKey(e),e]));
    const encountered=new Set<string>();
    const continuous=binding!==undefined&&'solver' in binding;
    const precise=continuous&&binding.solver==='continuous-v2';
    const phases:Phase[]=[];let time=0,distance=0,nextStop=1;let previous:Traversal|undefined;
    const append=(x:Omit<Phase,'startS'|'endS'|'distanceBeforeM'>,duration:number)=>{
      const end=add(time,duration);
      phases.push({...x,startS:time,endS:end,distanceBeforeM:distance});
      time=end;distance=add(distance,x.distanceM);
    };
    const wait=(kind:'TURN'|'DWELL',node:string,stationId:string|null,duration:number)=>{
      if(duration===0)return;
      append({kind,from:node,to:node,edgeId:null,stationId,resourceId:requireResource(nodeResources.get(node)),distanceM:0,speedLimitKmh:0,accelerationS:0,brakingS:0},duration);
    };
    let loadingLeg=0;
    const movementSpecs=route.steps.map(s=>{
      const legPayload=typeof payloadKg==='number'?payloadKg:payloadKg?.[loadingLeg];
      if(typeof payloadKg==='object'&&legPayload===undefined)fail('station payload does not cover route edge');
      if(s.to===route.stopAnchors[loadingLeg+1])loadingLeg++;
      const t:Traversal={edgeId:s.edgeId,from:s.from,to:s.to,operating:{...s.operating}};
      const a=previous?compat.evaluateTurn({incoming:previous,outgoing:t}):compat.evaluateEdge(t);
      if(!a.ok)throw new Error('R33: route compatibility lost');
      let cap=a.speedLimitKmh,accelerationS=raw.dynamics.accelerationS,brakingS=raw.dynamics.brakingS;
      let continuousEdge:ContinuousEdge|undefined;
      if(binding){
        const key=physicsEdgeKey({edgeId:s.edgeId,mode:s.operating.mode});
        const row=physicsRows.get(key)??fail('missing physics evidence for route edge and traction mode');
        if(row.consistMassKg<profile.massKg)fail('physics consist mass below catalogue model mass');
        encountered.add(key);
        const {edgeId:_edgeId,mode:_mode,sourceSha256:_sourceSha256,brakeResponse,...inputs}=row;
        if(brakeResponse&&!precise)fail('brake response requires explicit continuous-v2 scenario policy');
        const loadedMass=legPayload===undefined?undefined:add(profile.massKg,legPayload);
        const proportional=(n:number)=>Number(BigInt(n)*BigInt(loadedMass!)/BigInt(inputs.consistMassKg));
        const loaded=loadedMass===undefined?{}:{
          consistMassKg:loadedMass,
          poweredMassKg:Math.min(loadedMass,inputs.poweredMassKg),
          brakedMassKg:Math.min(loadedMass,Math.max(1,proportional(inputs.brakedMassKg))),
          maximumServiceBrakeN:Math.max(1,proportional(inputs.maximumServiceBrakeN)),
          davisA_N:proportional(inputs.davisA_N),
        };
        const physics={...inputs,...loaded,trackSpeedKmh:cap};
        if(continuous)continuousEdge={distanceM:s.distanceM,physics,...(brakeResponse?{brakeResponse}:{})};
        const envelope=physicsSpeedEnvelope(physics);
        cap=Math.min(cap,envelope.speedLimitKmh);
        accelerationS=Math.max(accelerationS,envelope.accelerationS);
        brakingS=Math.max(brakingS,envelope.brakingS);
      }
      previous=t;
      return {s,cap,accelerationS,brakingS,continuousEdge};
    });
    for(let i=0;i<movementSpecs.length;){
      const first=movementSpecs[i].s;
      wait('TURN',first.from,null,first.turnPenaltyS);
      let end=i+1;
      if(continuous){
        while(end<movementSpecs.length&&!movementSpecs[end].s.turnPenaltyS&&
          movementSpecs[end-1].s.to!==route.stopAnchors[nextStop])end++;
      }
      const block=continuous?continuousRunningTimeline(movementSpecs.slice(i,end).map(x=>x.continuousEdge!)):undefined;
      const blockStart=time;
      for(let j=i;j<end;j++){
        const {s,cap,accelerationS,brakingS}=movementSpecs[j], crossing=block?.crossings[j-i];
        const duration=crossing?add(blockStart,crossing.occupyUntilS)-time:segmentDuration(s.distanceM,cap,accelerationS,brakingS);
        // A v2 crossing may share a scheduler tick with its next crossing.
        // Physical time is still positive; round its dedicated energy duration
        // up once to microseconds (less than one extra microsecond per edge).
        // The scheduler, reserve windows and legacy solver keep their time units.
        if(duration<0||(!precise&&duration===0))fail('continuous crossing requires finer event resolution');
        const runningUs=precise&&crossing?positive(Math.ceil(crossing.profile.durationS*1_000_000),'physical running microseconds'):undefined;
        append({kind:'MOVE',from:s.from,to:s.to,edgeId:s.edgeId,stationId:null,resourceId:requireResource(edgeResources.get(s.edgeId)),distanceM:s.distanceM,speedLimitKmh:cap,accelerationS,brakingS,
          ...(crossing?{continuous:crossing,occupyStartS:add(blockStart,crossing.occupyFromS)}:{}),...(runningUs===undefined?{}:{runningUs})},duration);
        if(s.to===route.stopAnchors[nextStop]){
          if(nextStop<route.stopAnchors.length-1)wait('DWELL',s.to,route.route.stopIds[nextStop],raw.dynamics.dwellS[nextStop-1]);
          nextStop++;
        }
      }
      i=end;
    }
    if(typeof payloadKg==='object'&&loadingLeg!==payloadKg.length)fail('station payload does not cover exact itinerary');
    if(nextStop!==route.stopAnchors.length||distance!==route.route.distanceM||time<route.route.expectedDurationS)fail('movement plan continuity or totals mismatch');
    if(binding&&encountered.size!==physicsRows.size)fail('unused physics evidence outside exact route and traction mode');
    return {phases,time,distance,precise:precise?freeze(movementSpecs.map(s=>s.continuousEdge!)):undefined};
  };
  for(const raw of rawPlans){
    const q=canonicalRequest(raw.request),profile=catalog.profile(raw.catalogReference);
    if(await profileHash(profile)!==q.trainProfileSha256)fail('route profile does not match exact catalog model');
    const route=await validateRouteSnapshot(graph,q,raw.route);
    if(raw.dynamics.dwellS.length!==route.route.stopIds.length-2)fail('explicit dwell required for each intermediate stop');
    const binding=raw.dynamics.physics, payloadCapacityKg=raw.dynamics.payloadCapacityKg;
    if(raw.id.includes(':load-')||raw.id.includes(':seg-'))fail('reserved loaded plan identity');
    const payloadSegmentCount=raw.dynamics.segmentPayload===undefined?undefined:route.stopAnchors.length-1;
    if(payloadSegmentCount!==undefined&&(payloadSegmentCount<2||payloadSegmentCount>12))fail('segmented load stop count outside supported bounds');
    if(payloadSegmentCount!==undefined){
      if(payloadCapacityKg===undefined||raw.dynamics.dwellS.some(x=>!x))fail('segmented load requires timed stops');
      id(raw.id+':seg-'+Array(payloadSegmentCount).fill(payloadCapacityKg!.toString(36)).join('.'));
    }
    if(payloadCapacityKg!==undefined){
      if(!binding||!('solver' in binding)||binding.solver!=='continuous-v2'||binding.edges.some(e=>e.consistMassKg!==add(profile.massKg,payloadCapacityKg)))fail('loaded movement requires a bounded continuous-v2 mass authority');
      compiledSources.set(raw.id,{raw,q,profile,route});
    }
    const {phases,time,distance,precise}=compile(raw,q,profile,route);
    if(precise)preciseWorkInputs.set(raw.id,precise);
    const physicsSha256=binding?await digest({...binding,edges:[...binding.edges].sort((a,b)=>cmp(physicsEdgeKey(a),physicsEdgeKey(b)))}):undefined;
    plans.push({id:raw.id,modelId:profile.id,catalogSha256:catalog.sha256,profileSha256:q.trainProfileSha256,routeId:route.route.id,routeSha256:await digest(route),policySha256:q.policySha256,origin:route.stopAnchors[0],destination:route.stopAnchors[route.stopAnchors.length-1],distanceM:distance,durationS:time,phases,
      ...(physicsSha256?{physicsSha256}:{}),...(payloadCapacityKg===undefined?{}:{payloadCapacityKg}),...(payloadSegmentCount===undefined?{}:{payloadSegmentCount})});
  }
  plans.sort((a,b)=>cmp(a.id,b.id));
  freeze(plans);freeze(roster);freeze(infra);
  const planIndex=new Map(plans.map(p=>[p.id,p]));
  // Never persist or trust client-supplied phases. A bounded compilation
  // cache is rebuilt from the authenticated scenario and integral payload ID.
  const loaded=new Map<string,{plan:Plan; inputs:readonly ContinuousEdge[]; occupancy?:ReturnType<typeof buildVisits>}>();
  function loadedEntry(key:string){
    const cached=loaded.get(key);if(cached)return cached;
    const m=key.match(/^(.+):load-(0|[1-9]\d*)$/),d=key.match(/^(.+):seg-([a-z0-9.]+)$/);
    const ref=m?.[1]??d?.[1];
    const base=ref?planIndex.get(ref):undefined, source=ref?compiledSources.get(ref):undefined;
    if(!base||!source||base.payloadCapacityKg===undefined)return fail('unknown movement plan');
    let slots:readonly number[]|undefined;
    if(base.payloadSegmentCount!==undefined&&!d)return fail('station payload itinerary requires station identity');
    if(d){
      if(base.payloadSegmentCount===undefined)return fail('missing station payload authority');
      slots=d[2].split('.').map(x=>integer(Number.parseInt(x,36),'station payload kg',0,base.payloadCapacityKg));
      if(slots.length!==base.payloadSegmentCount||slots.map(n=>n.toString(36)).join('.')!==d[2])return fail('noncanonical station payload identity');
    }
    const mass=slots?Math.max(...slots):integer(Number(m?.[2]),'booking payload kg',0,base.payloadCapacityKg);
    const compiled=compile(source.raw,source.q,source.profile,source.route,slots??mass);
    if(!compiled.precise)return fail('loaded movement lost precise physics');
    const runtimePlan:Plan={...base,id:key,durationS:compiled.time,phases:compiled.phases,payloadMassKg:mass,...(slots?{payloadSlotsKg:slots}:{})};
    freeze(runtimePlan);const entry={plan:runtimePlan,inputs:compiled.precise};
    if(loaded.size>=256)loaded.delete(loaded.keys().next().value!);
    loaded.set(key,entry);
    return entry as {plan:Plan;inputs:readonly ContinuousEdge[];occupancy?:ReturnType<typeof buildVisits>};
  }
  const getPlan=(key:string)=>planIndex.get(key)??loadedEntry(key).plan;
  function payloadPlan(baseId:string,kg:number){
    const base=planIndex.get(baseId)??fail('unknown base movement plan');
    if(base.payloadCapacityKg===undefined)return base;
    return getPlan(id(baseId+':load-'+integer(kg,'booked payload kg',0,base.payloadCapacityKg)));
  }
  function segmentPayloadPlan(baseId:string,slots:readonly number[]){
    const base=planIndex.get(baseId)??fail('unknown station movement plan');
    if(base.payloadSegmentCount===undefined||slots.length!==base.payloadSegmentCount)return fail('incorrect station payload count');
    const text=slots.map(x=>integer(x,'booked station kg',0,base.payloadCapacityKg).toString(36)).join('.');
    return getPlan(id(baseId+':seg-'+text));
  }
  const workCache=new WeakMap<Phase,ReturnType<typeof continuousWheelWorkForVerifiedProfile>>();
  function precisePhaseWork(planId:string,phase:Phase,index:number){
    const p=getPlan(planId), inputs=(p.payloadMassKg===undefined?preciseWorkInputs.get(planId):loadedEntry(planId).inputs)??fail('continuous-v2 motion required for shaft work');
    if(!phase.continuous||phase.runningUs===undefined||!phase.edgeId)return fail('missing verified physical energy phase');
    let work=workCache.get(phase);
    if(!work){work=continuousWheelWorkForVerifiedProfile(inputs[index],phase.continuous.profile);workCache.set(phase,work);}
    return {edgeId:phase.edgeId,runningUs:phase.runningUs,work};
  }
  function preciseWheelWork(planId:string){
    return Object.freeze(getPlan(planId).phases.filter(x=>x.kind==='MOVE').map((phase,i)=>Object.freeze(precisePhaseWork(planId,phase,i))));
  }
  const getTrain=(key:string)=>trains.get(key)??fail('unknown owned train');
  const scenarioSha256=await digest({schemaVersion:1,graphSha256:graph.graphSha256,catalogSha256:catalog.sha256,infrastructure:infra,plans,roster,limits});
  // The clock still advances individual phases. Capacity uses the union of
  // a trip's overlapping outward-rounded windows on the same resource.
  // Leave already representable half-open touching windows unchanged so
  // accepted save lane assignments and legacy replay remain valid.
  type Visit={resourceId:string;startS:number;endS:number;members:number[]};
  function buildVisits(p:Plan){
    const visits:Visit[]=[],lastByResource=new Map<string,Visit>(),byPhase:Visit[]=[];
    for(const [i,phase] of p.phases.entries()){
      const startS=phase.occupyStartS??phase.startS;
      const previous=lastByResource.get(phase.resourceId);
      if(previous&&startS<previous.endS){
        previous.endS=Math.max(previous.endS,phase.endS);
        previous.members.push(i);
        byPhase.push(previous);
      }else{
        const visit={resourceId:phase.resourceId,startS,endS:phase.endS,members:[i]};
        visits.push(visit);
        lastByResource.set(phase.resourceId,visit);
        byPhase.push(visit);
      }
    }
    return {visits,byPhase};
  }
  const visitsByPlan=new Map(plans.map(p=>[p.id,buildVisits(p)]));
  function visitPlan(key:string){const base=visitsByPlan.get(key);if(base)return base;const e=loadedEntry(key);return e.occupancy??=buildVisits(e.plan);}
  const window=(t:Trip,v:Visit,lane:number):Window=>({resourceId:v.resourceId,lane,start:add(t.departureSimS,v.startS),end:add(t.departureSimS,v.endS)});
  const windows=(t:Trip)=>visitPlan(t.planId).visits.map(v=>({...window(t,v,t.lanes[v.members[0]]),phaseIndex:v.members[0]}));
  // Per-resource/lane interval index. Sorting validates all conflicts, including
  // historical records, without quadratic pairwise validation.
  type VerifiedMovement={fleet:boolean;byTrip:CowMap<Trip>;byTrain:CowMap<true>;byRes:CowMap<ResourceOcc>};
  const verifiedBooks=new WeakMap<object,VerifiedMovement>();
  function indexResources(rows:readonly Trip[]){
    const finishProfile=beginRailwayProfile('movement.reservationIndex');
    try {
    const raw=new Map<string,Map<number,Window[]>>();
    for(const t of rows)for(const w of windows(t)){
      let byLane=raw.get(w.resourceId);if(!byLane){byLane=new Map();raw.set(w.resourceId,byLane);}
      let list=byLane.get(w.lane);if(!list){list=[];byLane.set(w.lane,list);}
      list.push(w);
    }
    const resMap=new Map<string,ResourceOcc>();
    for(const [resId,byLane] of raw){
      let maxLane=0;for(const l of byLane.keys())if(l>maxLane)maxLane=l;
      const len=maxLane+1;
      const laneWindows:readonly Window[][] = Array.from({length:len},(_,l)=>{
        const g=byLane.get(l);if(!g)return [];
        g.sort((a,b)=>a.start-b.start||a.end-b.end);
        for(let i=1;i<g.length;i++)if(overlap(g[i-1],g[i]))fail('track or node capacity conflict');
        return g;
      });
      const laneLastEnd=laneWindows.map(g=>g.length?g[g.length-1].end:-Infinity);
      const blockCount=Math.ceil(len/LANE_BLOCK);
      const blockMinEnd:number[]=new Array(blockCount);
      for(let b=0;b<blockCount;b++){
        let minE=Infinity;const start=b*LANE_BLOCK,end=Math.min(len,start+LANE_BLOCK);
        for(let i=start;i<end;i++)if(laneLastEnd[i]<minE)minE=laneLastEnd[i];
        blockMinEnd[b]=minE;
      }
      resMap.set(resId,{laneWindows,laneLastEnd,blockMinEnd});
    }
    return CowMap.fromMap(resMap);
    } finally { finishProfile(); }
  }
  function rememberBook(b:MovementBook,fleet:boolean,v:VerifiedMovement):MovementBook{
    const frozen=trustAndFreeze(b);verifiedBooks.set(frozen,v);return frozen;
  }
  type ExtraTrain=Readonly<{trainId:string;catalogReference:unknown;nodeId:string}>;
  const decodeInternal=(input:unknown,path='movement book',fleet=false,extra?:ReadonlyMap<string,{modelId:string;nodeId:string}>):MovementBook=>{
    if(isTrustedFrozen(input)){const cached=verifiedBooks.get(input);if(cached&&cached.fleet===fleet)return input as MovementBook;}
    const b=bookDecoder(input,path);
    if(b.trips.length>limits.maxTrips)fail('movement history capacity exceeded');
    const byTrainMap=new Map<string,true>();
    for(const t of b.trips){if(byTrainMap.has(t.trainId))fail('train already reserved or awaiting settlement');byTrainMap.set(t.trainId,true);}
    for(const t of b.trips){
      const p=getPlan(t.planId),train=extra?.get(t.trainId)??getTrain(t.trainId);
      if(train.modelId!==p.modelId||(!fleet&&train.nodeId!==p.origin)||t.phaseIndex>p.phases.length||t.lanes.length!==p.phases.length)fail('invalid trip identity, origin or phase');
      add(t.departureSimS,p.durationS);
      for(let i=0;i<t.lanes.length;i++)if(t.lanes[i]>=capacities.get(p.phases[i].resourceId)!)fail('invalid resource lane');
      for(const visit of visitPlan(t.planId).visits){
        if(visit.members.some(i=>t.lanes[i]!==t.lanes[visit.members[0]]))fail('inconsistent shared resource lane');
      }
    }
    b.trips.sort((a,b)=>cmp(a.tripId,b.tripId));
    const byRes=indexResources(b.trips);
    const byTripMap=new Map(b.trips.map(t=>[t.tripId,t]));
    return rememberBook(b,fleet,{fleet,byTrip:CowMap.fromMap(byTripMap),byTrain:CowMap.fromMap(byTrainMap),byRes});
  };
  const decodeBook:Decoder<MovementBook>=(v,p)=>decodeInternal(v,p);
  const decodeFleetBook:Decoder<MovementBook>=(v,p)=>decodeInternal(v,p,true);
  // Validate a cold restore against the staged purchased roster without
  // mutating the runtime while the checkpoint is still being authenticated.
  function decodeFleetBookWithRoster(input:unknown,extra:readonly ExtraTrain[],path?:string){
    const staged=new Map<string,{modelId:string;nodeId:string}>();
    const configured=new Set(roster.map(r=>r.trainId));
    for(const r of extra){
      if(configured.has(r.trainId)||staged.has(r.trainId))fail('duplicate purchased roster identity');
      const profile=catalog.profile(r.catalogReference);graph.node(r.nodeId);
      staged.set(r.trainId,{modelId:profile.id,nodeId:r.nodeId});
    }
    return decodeInternal(input,path,true,staged);
  }

  const events:Registry=Object.freeze({'movement.reserve':reservePayload,'movement.phase':stepPayload});
  const due=(t:Trip):EventRequest|null=>{
    const p=getPlan(t.planId),i=t.phaseIndex+1;
    if(i>p.phases.length)return null;
    return {kind:'movement.phase',simTimeS:add(t.departureSimS,i===p.phases.length?p.durationS:p.phases[i].startS),payload:{tripId:t.tripId,phaseIndex:i}};
  };
  type ReservationConflict=Readonly<{resourceId:string;phaseIndex:number;startSimS:number;endSimS:number}>;
  function reservationCandidate(b:MovementBook,verified:VerifiedMovement,r:ReturnType<typeof reservePayload>,at:number,origin?:string){
    const p=getPlan(r.planId),train=getTrain(r.trainId);
    if(r.departureSimS<at)fail('departure in the past');
    if(b.trips.length>=limits.maxTrips||verified.byTrip.has(r.tripId)||verified.byTrain.has(r.trainId))fail('duplicate trip or train already reserved');
    if(train.modelId!==p.modelId||(verified.fleet?origin:train.nodeId)!==p.origin)fail('train model or origin mismatch');
    add(r.departureSimS,p.durationS);

    // The temporary persistent-map root is discarded on conflict or preview.
    // Allocate once per visit, then preserve the per-phase saved lane format.
    const t:Trip={...r,phaseIndex:-1,lanes:[]};
    let byRes=verified.byRes;
    for(const visit of visitPlan(p.id).visits){
      const cap=capacities.get(visit.resourceId)!,occ=byRes.get(visit.resourceId);
      const w=window(t,visit,0),lane=findFreeLane(occ,cap,w);
      if(lane===undefined){
        const conflict:ReservationConflict={resourceId:w.resourceId,phaseIndex:visit.members[0],startSimS:w.start,endSimS:w.end};
        return {available:false as const,conflict};
      }
      for(const i of visit.members)t.lanes[i]=lane;
      byRes=byRes.set(visit.resourceId,addToResourceOcc(occ,lane,{...w,lane}));
    }
    return {available:true as const,t,byRes};
  }
  function projectReservation(input:unknown,request:unknown,at:number,fleet:boolean,origin?:string){
    const b=decodeInternal(input,'movement book',fleet),v=verifiedBooks.get(b)!;
    const result=reservationCandidate(b,v,reservePayload(request),at,origin);
    return result.available?freeze({available:true as const}):freeze({available:false as const,conflict:result.conflict});
  }
  /** Internal aggregate query: only an authority with verified fleet history supplies origin. */
  function previewAggregateReservation(input:unknown,request:unknown,atInput:unknown,fleet:boolean,origin?:string){
    return projectReservation(input,request,integer(atInput),fleet,origin);
  }
  function transition(input:Readonly<MovementBook>,event:Readonly<SimEvent>,fleet:boolean,origin?:string):EventTransition<MovementBook>{
    const decode=fleet?decodeFleetBook:decodeBook,b=decode(input),at=integer(event.simTimeS);
    const verified=verifiedBooks.get(b)!;
    if(event.kind==='movement.reserve'){
      const result=reservationCandidate(b,verified,reservePayload(event.payload),at,origin);
      if(!result.available)return fail('track or node capacity exhausted');
      const {t,byRes}=result;
      const frozenTrip=trustAndFreeze(t);
      let lo=0,hi=b.trips.length;while(lo<hi){const mid=(lo+hi)>>>1;if(cmp(b.trips[mid].tripId,frozenTrip.tripId)<0)lo=mid+1;else hi=mid;}
      const nextTrips=editTrustedArray(b.trips,lo,0,[frozenTrip]);
      const next=due(frozenTrip)!;
      return {state:rememberBook({schemaVersion:1,trips:nextTrips},fleet,{fleet,byTrip:verified.byTrip.set(frozenTrip.tripId,frozenTrip),byTrain:verified.byTrain.set(frozenTrip.trainId,true),byRes}),schedule:[next]};
    }
    if(event.kind!=='movement.phase')return fail('unknown movement event');
    const r=stepPayload(event.payload),t=verified.byTrip.get(r.tripId)??fail('unknown trip');
    const expected=due(t);
    if(!expected||expected.simTimeS!==at||copy(expected.payload)!==copy(r))fail('stale duplicate or out-of-order movement phase');
    const updated:Trip=trustAndFreeze({...t,phaseIndex:r.phaseIndex});
    const next=due(updated);
    let lo=0,hi=b.trips.length-1,atIndex=-1;
    while(lo<=hi){const mid=(lo+hi)>>>1,c=cmp(b.trips[mid].tripId,r.tripId);if(c===0){atIndex=mid;break;}if(c<0)lo=mid+1;else hi=mid-1;}
    if(atIndex<0)return fail('unindexed movement phase');
    const nextTrips=editTrustedArray(b.trips,atIndex,1,[updated]);
    return {state:rememberBook({schemaVersion:1,trips:nextTrips},fleet,{fleet,byTrip:verified.byTrip.set(r.tripId,updated),byTrain:verified.byTrain,byRes:verified.byRes}),schedule:next?[next]:[]};
  }
  function removeTrip(input:unknown,tripIdInput:string,fleet=false):MovementBook{
    const b=decodeInternal(input,'movement book',fleet);
    const verified=verifiedBooks.get(b)!;
    const t=verified.byTrip.get(tripIdInput);
    if(!t)return b;
    let lo=0,hi=b.trips.length-1,atIndex=-1;
    while(lo<=hi){const mid=(lo+hi)>>>1,c=cmp(b.trips[mid].tripId,tripIdInput);if(c===0){atIndex=mid;break;}if(c<0)lo=mid+1;else hi=mid-1;}
    if(atIndex<0)return fail('unindexed movement removal');
    const nextTrips=editTrustedArray(b.trips,atIndex,1,[]);
    let byRes=verified.byRes;
    for(const w of windows(t)){
      const nextOcc=removeFromResourceOcc(byRes.get(w.resourceId),w.lane,w.start,w.end);
      if(nextOcc)byRes=byRes.set(w.resourceId,nextOcc);
    }
    return rememberBook({schemaVersion:1,trips:nextTrips},fleet,{fleet,byTrip:verified.byTrip.delete(tripIdInput),byTrain:verified.byTrain.delete(t.trainId),byRes});
  }
  function reduce(input:Readonly<MovementBook>,event:Readonly<SimEvent>){return transition(input,event,false);}
  // Only an aggregate that verifies terminal history may supply the current origin.
  function reduceFleet(input:Readonly<MovementBook>,event:Readonly<SimEvent>,origin?:string){return transition(input,event,true,origin);}
  // R32 is the only clock/event queue. The aggregate in R34 can use the
  // exported registry/decoder/reducer directly on its own R32 instance.
  const scheduler=createScheduler<MovementBook>({policySha256:scenarioSha256,graphSha256s:[graph.graphSha256],maxPending:limits.maxPending,decodeState:decodeBook,events,reduce});
  async function restore(input:unknown){
    const s=await scheduler.restore(input),expected=new Map<string,EventRequest>();
    for(const t of s.state.trips){
      const p=getPlan(t.planId);
      if(t.phaseIndex>=0){
        const start=add(t.departureSimS,t.phaseIndex===p.phases.length?p.durationS:p.phases[t.phaseIndex].startS);
        if(start>s.simTimeS)fail('phase is in the future');
      }
      const next=due(t);
      if(next){if(next.simTimeS<s.simTimeS)fail('movement phase overdue');expected.set(t.tripId,next);}
    }
    for(const e of s.pendingEvents){
      if(e.kind!=='movement.phase')fail('unexpected pending movement command');
      const r=stepPayload(e.payload),x=expected.get(r.tripId);
      if(!x||x.simTimeS!==e.simTimeS||copy(x.payload)!==copy(r))fail('missing or duplicate pending phase');
      expected.delete(r.tripId);
    }
    if(expected.size)fail('missing pending movement phase');
    return s;
  }
  async function initialize(startSimS:unknown,seed:unknown){return scheduler.initialize(startSimS,seed,{schemaVersion:1,trips:[]});}
  // Reservation is a same-clock R32 event, not a direct mutation. Any due
  // movement event must be processed first. Failed reservation returns no new
  // snapshot and leaves the caller's state and RNG unchanged.
  function requireReservationBoundary(s:SchedulerSnapshot<MovementBook>){
    if(s.pendingEvents.some(e=>e.simTimeS<=s.simTimeS))fail('process due movement events before reserving');
  }
  /** Advisory on this exact snapshot and requested instant, not a timetable or hold. */
  async function previewReservation(input:unknown,request:unknown){
    const r=reservePayload(request),s=await restore(input);
    requireReservationBoundary(s);
    return projectReservation(s.state,r,s.simTimeS,false);
  }
  async function reserve(input:unknown,request:unknown){
    const r=reservePayload(request),s=await restore(input);
    requireReservationBoundary(s);
    const q=await scheduler.enqueue(s,[{kind:'movement.reserve',simTimeS:s.simTimeS,payload:r}]);
    const out=await scheduler.advance(q,s.simTimeS,1);
    return restore(out.snapshot);
  }
  // This snapshot CAS is local to the movement scheduler. It does not grant
  // a commercial dispatch right, spend money or reserve future crew shifts.
  async function timetableCandidate(input:unknown,request:unknown,expectedInput:unknown){
    const {pattern,...identity}=timetableRequest(request),expected=sha256(expectedInput);
    const s=await restore(input);
    if(s.checksum!==expected)fail('STALE_MOVEMENT_SNAPSHOT');
    requireReservationBoundary(s);
    if(pattern.earliestSimS<s.simTimeS)fail('timetable starts in the past');
    const visits=visitPlan(getPlan(identity.planId).id).visits.length;
    // Bound total allocator work as well as the candidate count. A long route
    // can resume from the next unprobed slot rather than block the runtime.
    const maxProbes=Math.min(pattern.maxProbes,Math.max(1,Math.floor(100000/Math.max(1,visits))));
    const result=await findTimetableDeparture({...pattern,maxProbes},departureSimS=>
      projectReservation(s.state,{...identity,departureSimS},s.simTimeS,false));
    return {s,identity,result};
  }
  async function previewTimetableReservation(input:unknown,request:unknown,expectedChecksum:unknown){
    return (await timetableCandidate(input,request,expectedChecksum)).result;
  }
  async function reserveTimetabled(input:unknown,request:unknown,expectedChecksum:unknown){
    const {s,identity,result}=await timetableCandidate(input,request,expectedChecksum);
    if(result.status!=='FOUND')return Object.freeze({result,snapshot:s});
    const snapshot=await reserve(s,{...identity,departureSimS:result.departureSimS});
    return Object.freeze({result,snapshot});
  }
  async function advance(input:unknown,target:unknown,budget:unknown){
    const s=await restore(input),out=await scheduler.advance(s,target,budget);
    return Object.freeze({...out,snapshot:await restore(out.snapshot)});
  }
  /** Pure observation of the aggregate's already authenticated movement
   * state and authoritative simulation clock. No second scheduler. */
  function samplePhase(phase:Phase,dt:number){
    if(phase.kind!=='MOVE')return {distanceM:0,speedMmPerS:0};
    if(!phase.continuous)return segmentPosition(phase.distanceM,phase.speedLimitKmh,phase.accelerationS,phase.brakingS,dt);
    const cross=phase.continuous;
    if(dt===phase.endS-phase.startS)return {distanceM:phase.distanceM,speedMmPerS:cross.profile.exitMmPerS};
    const local=Math.max(0,Math.min(cross.profile.durationS,dt+(Math.ceil(cross.startS)-cross.startS)));
    const motion=sampleContinuousEdge(cross.profile,local);
    return {distanceM:Math.min(phase.distanceM,Math.floor(motion.distanceM)),speedMmPerS:Math.floor(motion.speedMmPerS)};
  }
  function projectOneTrip(t:Trip,simTimeS:number){
    const p=getPlan(t.planId),elapsed=simTimeS-t.departureSimS;
    if(t.phaseIndex<0)return {tripId:t.tripId,trainId:t.trainId,planId:t.planId,status:'RESERVED',nodeId:p.origin,edgeId:null,stationId:null,distanceM:0,edgeDistanceM:0,speedMmPerS:0,geometry:null,resourceId:null,lane:null,arrivalSimS:null};
    if(t.phaseIndex===p.phases.length)return {tripId:t.tripId,trainId:t.trainId,planId:t.planId,status:'ARRIVED',nodeId:p.destination,edgeId:null,stationId:null,distanceM:p.distanceM,edgeDistanceM:0,speedMmPerS:0,geometry:null,resourceId:null,lane:null,arrivalSimS:add(t.departureSimS,p.durationS)};
    const phase=p.phases[t.phaseIndex],dt=integer(Math.min(elapsed-phase.startS,phase.endS-phase.startS));
    const motion=samplePhase(phase,dt);
    return {tripId:t.tripId,trainId:t.trainId,planId:t.planId,status:phase.kind==='MOVE'?'RUNNING':'DWELL',nodeId:phase.kind==='MOVE'?(dt===phase.endS-phase.startS?phase.to:(dt===0&&(!phase.continuous||Number.isInteger(phase.continuous.startS)))?phase.from:null):phase.from,edgeId:phase.edgeId,stationId:phase.stationId,distanceM:add(phase.distanceBeforeM,motion.distanceM),edgeDistanceM:motion.distanceM,speedMmPerS:motion.speedMmPerS,geometry:phase.edgeId?graph.edge(phase.edgeId).geometry:null,resourceId:phase.resourceId,lane:t.lanes[t.phaseIndex],arrivalSimS:null};
  }
  function checkTripClock(t:Trip,simTimeS:number){
    const p=getPlan(t.planId),elapsed=simTimeS-t.departureSimS;
    if(t.phaseIndex<0){if(elapsed>0)fail('reserved trip overdue');}
    else{
      const start=t.phaseIndex===p.phases.length?p.durationS:p.phases[t.phaseIndex].startS;
      if(elapsed<start)fail('phase is in the future');
      if(t.phaseIndex<p.phases.length&&elapsed>p.phases[t.phaseIndex].endS)fail('movement phase overdue');
    }
  }
  function projectFleet(input:unknown,atInput:unknown){
    const finishProfile=beginRailwayProfile('movement.occupancy');
    try {
    const state=decodeFleetBook(input),simTimeS=integer(atInput);
    for(const t of state.trips)checkTripClock(t,simTimeS);
    const s={state,simTimeS};
    const trips=s.state.trips.map(t=>projectOneTrip(t,simTimeS));
    const reservations=s.state.trips.flatMap(t=>windows(t).map(w=>({...w,tripId:t.tripId}))).filter(w=>w.end>s.simTimeS);
    const byTrip=verifiedBooks.get(state)!.byTrip;
    const occupied=reservations.flatMap(w=>{
      if(w.start>s.simTimeS)return [];
      const t=byTrip.get(w.tripId)!;
      const visit=visitPlan(t.planId).byPhase[t.phaseIndex];
      return visit?.members[0]===w.phaseIndex?[{...w,phaseIndex:t.phaseIndex}]:[];
    });
    return freeze({simTimeS:s.simTimeS,trips,reservations,occupied});
    } finally { finishProfile(); }
  }
  async function inspect(input:unknown){const s=await restore(input);return projectFleet(s.state,s.simTimeS);}
  /** Derive a canonical consumed phase prefix. Distances and running/idle
   * seconds come from the existing R33 dynamics, never a UI position.
   * An unfinished edge remains occupied; this is evidence, NOT permission
   * to cancel on open track or release reservations. */
  async function actualJourney(input:unknown,atInput:unknown,tripIdInput:unknown){
    const b=decodeFleetBook(input),at=integer(atInput),tripId=id(tripIdInput);
    const t=verifiedBooks.get(b)!.byTrip.get(tripId)??fail('unknown observed trip');
    checkTripClock(t,at);
    const current=projectOneTrip(t,at),p=getPlan(t.planId);
    const elapsed=Math.max(0,Math.min(p.durationS,at-t.departureSimS));
    const phases=p.phases.flatMap((phase,phaseIndex)=>{
      if(phaseIndex>t.phaseIndex||elapsed<phase.startS||
        (elapsed===phase.startS&&(!phase.continuous||Number.isInteger(phase.continuous.startS))))return [];
      const durationS=Math.min(elapsed,phase.endS)-phase.startS;
      const motion=samplePhase(phase,durationS);
      const timing=phase.runningUs===undefined?{}:{runningUs:durationS===phase.endS-phase.startS
        ?phase.runningUs:Math.min(phase.runningUs,Math.ceil((durationS+Math.ceil(phase.continuous!.startS)-phase.continuous!.startS)*1_000_000))};
      return [{...timing,phaseIndex,kind:phase.kind,edgeId:phase.edgeId,from:phase.from,to:phase.to,stationId:phase.stationId,resourceId:phase.resourceId,lane:t.lanes[phaseIndex],elapsedS:durationS,distanceM:motion.distanceM,runningS:phase.kind==='MOVE'?durationS:0,idleS:phase.kind==='MOVE'?0:durationS,complete:durationS===phase.endS-phase.startS}];
    });
    const distanceM=phases.reduce((n,x)=>add(n,x.distanceM),0);
    if(distanceM!==current.distanceM||phases.reduce((n,x)=>add(n,x.elapsedS),0)!==elapsed)fail('actual phase prefix mismatch');
    const result={schemaVersion:1 as const,scenarioSha256,routeSha256:p.routeSha256,planId:p.id,tripId,trainId:t.trainId,departureSimS:t.departureSimS,observedAtSimS:at,status:current.status,arrivalSimS:current.arrivalSimS,distanceM,elapsedS:elapsed,nodeId:current.nodeId,phases};
    return freeze({...result,sha256:await digest(result)});
  }
  function findTrip(input:unknown,tripIdInput:string){
    const b=decodeFleetBook(input);
    return verifiedBooks.get(b)!.byTrip.get(tripIdInput);
  }
  function syncRoster(extra:readonly {trainId:string;catalogReference:unknown;nodeId:string}[]){
    for(const r of extra){
      if(trains.has(r.trainId))continue;
      const profile=catalog.profile(r.catalogReference);graph.node(r.nodeId);
      trains.set(r.trainId,{trainId:r.trainId,modelId:profile.id,nodeId:r.nodeId,reference:catalog.reference(profile.id)});
    }
  }
  const workerRecipe=freeze(structuredClone({infrastructure:infra,plans:rawPlans,roster:roster.map(r=>({trainId:r.trainId,nodeId:r.nodeId,catalogReference:r.reference})),limits}));
  return Object.freeze({workerRecipe,scenarioSha256,preciseWheelWork,precisePhaseWork,payloadPlan,segmentPayloadPlan,inspectPlan:getPlan,plans:freeze(plans),roster:freeze(roster),events,decodeBook,decodeFleetBook,decodeFleetBookWithRoster,reduce,reduceFleet,initialize,restore,reserve,previewReservation,previewAggregateReservation,previewTimetableReservation,reserveTimetabled,advance,inspect,projectFleet,actualJourney,findTrip,removeTrip,syncRoster});
}
