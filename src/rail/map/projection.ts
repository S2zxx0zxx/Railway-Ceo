import {RailGraph,type GraphEdge} from '../graph';
import type {Coord} from '../../domain/models';
import type {GuestSession} from '../guest';
export type Management=Awaited<ReturnType<GuestSession['store']['management']>>['management'];
const fail=(s:string):never=>{throw Error('C32: '+s);};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const rad=Math.PI/180;
function segmentWeight(a:Coord,b:Coord){
 if(Math.abs(a[0]-b[0])>180)fail('antimeridian not supported by bounded QA renderer');
 const dlat=(b[1]-a[1])*rad,dlon=(b[0]-a[0])*rad;
 const h=Math.sin(dlat/2)**2+Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin(dlon/2)**2;
 return 2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}
/** Render-only coordinate projection of canonical R33 integer distance.
 * No change to simulation clock, movement, settlement or track topology. */
export function pointAlongEdge(edge:GraphEdge,distanceM:number):Coord{
 if(!Number.isSafeInteger(distanceM)||distanceM<0||distanceM>edge.lengthM)fail('invalid edge distance');
 if(distanceM===0)return edge.geometry[0];
 if(distanceM===edge.lengthM)return edge.geometry[edge.geometry.length-1];
 const weights=edge.geometry.slice(1).map((p,i)=>segmentWeight(edge.geometry[i],p)),total=weights.reduce((a,b)=>a+b,0);
 if(!(total>0))fail('degenerate geometry');
 let left=total*distanceM/edge.lengthM;
 for(let i=0;i<weights.length;i++){
  const w=weights[i];if(w>0&&left<=w){const a=edge.geometry[i],b=edge.geometry[i+1],f=left/w;return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];}
  left-=w;
 }
 return edge.geometry[edge.geometry.length-1];
}
export function projectMapTrain(graph:RailGraph,row:Management['rows'][number]){
 const m=row.trip?.motion;
 let coordinates:Coord;
 if(m){
  if(m.trainId!==row.trainId||m.tripId!==row.tripId)fail('movement identity mismatch');
  if(m.edgeId!==null){
   const e=graph.edge(m.edgeId);if(!same(m.geometry,e.geometry))fail('movement geometry mismatch');
   coordinates=pointAlongEdge(e,m.edgeDistanceM);
   if(m.nodeId!==null&&!same(coordinates,graph.node(m.nodeId).coordinates))fail('movement endpoint mismatch');
  }else{coordinates=graph.node(m.nodeId??fail('missing authoritative node')).coordinates;}
 }else{coordinates=graph.node(row.nodeId??fail('missing fleet node')).coordinates;}
 return {trainId:row.trainId,state:row.state,coordinates,edgeId:m?.edgeId??null,speedMmPerS:m?.speedMmPerS??0};
}
export function boundedResearchGraph(graph:RailGraph,expectedHash:string,allowProvisionalCorridors=false){
 if(graph.graphSha256!==expectedHash)fail('graph identity mismatch');
 const p=graph.snapshot();
 if(p.edges.length>2000||p.stations.length>500||p.nodes.length>4000)fail('QA renderer feature bound');
 const isSynthetic=p.regionId.startsWith('synthetic-')&&[p.nodes,p.stations,p.edges].every(rows=>rows.every(x=>x.provenance.qualityFlags.includes('SYNTHETIC_NOT_REAL_DATA')));
 const isProvisional=allowProvisionalCorridors&&p.regionId==='in-corridors-provisional'&&[p.nodes,p.stations,p.edges].every(rows=>rows.every(x=>x.provenance.qualityFlags.includes('PROVISIONAL_CORRIDOR_TOPOLOGY')));
 if(!isSynthetic&&!isProvisional)fail('only explicitly synthetic QA or provisional corridor graph permitted');
 let vertices=0;for(const e of p.edges){vertices+=e.geometry.length;if(vertices>40000)fail('QA renderer vertex bound');for(let i=1;i<e.geometry.length;i++)segmentWeight(e.geometry[i-1],e.geometry[i]);}
 return p;
}
