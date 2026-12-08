import type {RailGraph,GraphEdge} from '../src/rail/graph';
import type {Coord} from '../src/domain/models';
import {pointAlongEdge,type Management} from '../src/rail/map/projection';

export type JourneyMotion=NonNullable<NonNullable<Management['rows'][number]['trip']>['motion']>;
type Route=Management['trips'][number]['receipt']['quote']['routeSnapshot'];
const radians=Math.PI/180;
const equal=(a:Coord,b:Coord)=>a[0]===b[0]&&a[1]===b[1];
export const projectMapCoord=(p:readonly[number,number])=>[(p[0]-80)*100,(24-p[1])*100] as const;

function segmentLength(a:Coord,b:Coord){
 const y=(b[1]-a[1])*radians,x=(b[0]-a[0])*radians;
 const h=Math.sin(y/2)**2+Math.cos(a[1]*radians)*Math.cos(b[1]*radians)*Math.sin(x/2)**2;
 return 2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}
function clipped(edge:GraphEdge,start:number,end:number){
 const lengths=edge.geometry.slice(1).map((p,i)=>segmentLength(edge.geometry[i],p)),sum=lengths.reduce((a,b)=>a+b,0);
 const result:Coord[]=[pointAlongEdge(edge,start)];
 let cumulative=0;
 for(let i=0;i<lengths.length-1;i++){
  cumulative+=lengths[i];
  const at=cumulative/sum*edge.lengthM;
  if(at>start&&at<end)result.push(edge.geometry[i+1]);
 }
 result.push(pointAlongEdge(edge,end));
 return result;
}
function stepsWithOffsets(graph:RailGraph,route:Route){
 let start=0;
 return route.steps.map(s=>{
  const edge=graph.edge(s.edgeId),result={edge,start,end:start+edge.lengthM};
  start=result.end;return result;
 });
}
/** Interpolate only over the booked rail geometry between verified samples. */
export function verifiedTweenPoints(graph:RailGraph,previous:JourneyMotion|undefined,current:JourneyMotion|undefined,route:Route|undefined){
 if(!previous||!current||current.status!=='RUNNING'||previous.status!=='RUNNING'||!route||previous.tripId!==current.tripId||
  previous.trainId!==current.trainId||!previous.edgeId||!current.edgeId||current.distanceM<=previous.distanceM)return [];
 const steps=stepsWithOffsets(graph,route);
 const locate=(motion:JourneyMotion)=>steps.findIndex(({edge,start})=>edge.id===motion.edgeId&&start+motion.edgeDistanceM===motion.distanceM);
 const from=locate(previous),to=locate(current);
 // After a tab suspension, settle immediately to the verified position instead
 // of replaying a long backlog of crossings in one animation.
 if(from<0||to<from||to-from>12)return [];
 const coordinates:Coord[]=[];
 for(let i=from;i<=to;i++){
  const edge=steps[i].edge;
  const start=i===from?previous.edgeDistanceM:0,end=i===to?current.edgeDistanceM:edge.lengthM;
  if(start<0||end>edge.lengthM||end<start)return [];
  const slice=clipped(edge,start,end);
  if(i>from&&coordinates.length&&!equal(coordinates.at(-1)!,slice[0]))return [];
  for(const p of slice){
   if(!coordinates.length||!equal(coordinates.at(-1)!,p))coordinates.push(p);
   if(coordinates.length>160)return [];
  }
 }
 return coordinates;
}

export type JourneyCall={id:string;name:string;coordinate:Coord;distanceM:number;kind:'origin'|'stop'|'destination';state:'planned'|'passed'|'next'|'at'};
/** Calls come from the booked service, not the basemap's catalogue of pins. */
export function journeyCalls(graph:RailGraph,stations:readonly {id:string;name:string}[],route?:Route,motion?:JourneyMotion|null):JourneyCall[]{
 if(stations.length<2||route&&route.stopAnchors.length!==stations.length)return [];
 const anchors=route?.stopAnchors;
 const offsets:number[]=[0];
 if(route&&anchors){
  let pos=1;
  for(const s of stepsWithOffsets(graph,route)){
   if(pos<anchors.length&&s.edge.to===anchors[pos]){offsets.push(s.end);pos++;}
  }
  if(pos!==anchors.length)return [];
 }
 const isLive=!!motion&&(motion.status==='DWELL'||motion.status==='RUNNING');
 let next=-1,at=-1;
 if(isLive){
  next=offsets.findIndex(d=>d>motion.distanceM);
  at=motion.status==='DWELL'?stations.findIndex((s,i)=>s.id===motion.stationId&&offsets[i]===motion.distanceM):-1;
 }
 return stations.map((s,i)=>({id:s.id,name:s.name,coordinate:anchors?graph.node(anchors[i]).coordinates:graph.station(s.id).coordinates,
  distanceM:offsets[i]??0,kind:i===0?'origin':i===stations.length-1?'destination':'stop',state:!isLive?'planned':i===at?'at':i===next?'next':i<next||next===-1?'passed':'planned'}));
}

/** Pass-through nodes and scheduled commercial calls are separate. The
 * next non-call is useful context, but never becomes a boarding or dwell. */
const namesByGraph=new WeakMap<RailGraph,Map<string,string[]>>();
export function nextJourneyPass(graph:RailGraph,route:Route,motion:JourneyMotion|null|undefined,calls:readonly JourneyCall[]){
 if(!motion||motion.status!=='RUNNING')return;
 const next=calls.find(c=>c.state==='next');
 if(!next)return;
 let offset=0;
 let byNode=namesByGraph.get(graph);
 if(!byNode){
  byNode=new Map<string,string[]>();
  for(const station of graph.snapshot().stations)for(const nodeId of station.nodeIds){
   const list=byNode.get(nodeId)??[];
   list.push(station.name);byNode.set(nodeId,list);
  }
  namesByGraph.set(graph,byNode);
 }
 for(const step of route.steps){
  offset+=step.distanceM;
  if(offset>=next.distanceM)break;
  if(offset<=motion.distanceM)continue;
  const names=byNode.get(step.to);
  if(names?.length===1)return {name:names[0],distanceM:offset-motion.distanceM};
 }
}

export function previewJourneyCalls(graph:RailGraph,stations:readonly {id:string;name:string}[],edges:readonly string[]):JourneyCall[]{
 if(!edges.length||stations.length<2)return [];
 const first=graph.edge(edges[0]);
 const visited=[{id:first.from,distanceM:0}];
 for(const id of edges){
  const edge=graph.edge(id),prev=visited.at(-1)!;
  if(edge.from!==prev.id)return [];
  visited.push({id:edge.to,distanceM:prev.distanceM+edge.lengthM});
 }
 let after=-1;
 const calls:JourneyCall[]=[];
 for(const [i,station] of stations.entries()){
  const nodes=new Set(graph.station(station.id).nodeIds);
  const index=i===stations.length-1?visited.length-1:visited.findIndex((n,j)=>j>after&&nodes.has(n.id));
  const at=visited[index];
  if(!at||!nodes.has(at.id)||index<=after||i===0&&index!==0)return [];
  calls.push({...station,coordinate:graph.node(at.id).coordinates,distanceM:at.distanceM,
    kind:i===0?'origin':i===stations.length-1?'destination':'stop',state:'planned'});
  after=index;
 }
 return calls;
}

export function mapRoutePath(graph:RailGraph,ids:readonly string[]){
 return ids.map(id=>graph.edge(id).geometry.map((p,i)=>{
  const [x,y]=projectMapCoord(p);return (i?'L':'M')+x+' '+y;
 }).join(' ')).join(' ');
}


type Template=Management['templates'][number];
export type SkippedCall={id:string;name:string;distanceM:number};
/** Show an intentional skip only when an actual selectable sibling is a different
 * stopping pattern on exactly this directed path. Unrelated atlas pins and
 * neighbouring alignments are not scheduled calls. */
export function configuredSkippedCalls(graph:RailGraph,selected:Template,options:readonly Template[]):SkippedCall[]{
 const edges=selected.route.edgeIds;
 if(!edges.length||!previewJourneyCalls(graph,selected.stations,edges).length)return [];
 const selectedIds=new Set(selected.stations.map(s=>s.id));
 const seen=new Map<string,SkippedCall>();
 for(const other of options){
  const path=other.route.edgeIds;
  if(other.id===selected.id||other.modelId!==selected.modelId||other.origin!==selected.origin||other.destination!==selected.destination||
    path.length!==edges.length||path.some((edge,i)=>edge!==edges[i]))continue;
  for(const call of previewJourneyCalls(graph,other.stations,path)){
   if(call.kind==='stop'&&!selectedIds.has(call.id))seen.set(call.id+':'+call.distanceM,{id:call.id,name:call.name,distanceM:call.distanceM});
  }
 }
 return [...seen.values()].sort((a,b)=>a.distanceM-b.distanceM||a.id.localeCompare(b.id));
}
