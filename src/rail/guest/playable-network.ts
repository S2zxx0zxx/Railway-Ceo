import data from './playable-network-batch01.json';
import {sha256Sync} from '../domain-checkpoint';
import {buildIndianCorridorGraphPack, PROVISIONAL_IN_REGION_ID} from './private-indian-network';

export const PLAYABLE_NETWORK_V1='howrah-batch01-playable-v1' as const;
export const PLAYABLE_NETWORK_REVISION='howrah-batch01-playable-v2' as const;
export type PlayableNetworkRevision=typeof PLAYABLE_NETWORK_V1|typeof PLAYABLE_NETWORK_REVISION;
export const isPlayableNetworkRevision=(value:unknown):value is PlayableNetworkRevision=>
 value===PLAYABLE_NETWORK_V1||value===PLAYABLE_NETWORK_REVISION;
export const DATED_CHAINAGE_NOTICE='2025 published chainage. Track geometry and limits are modelled for gameplay.';
export const GAME_DISTANCE_NOTICE='Game-modelled distance and track limits. Not surveyed railway track.';
export type NetworkLine = {
 readonly id:string; readonly label:string; readonly distanceKind:'dated-chainage'|'game-distance';
 readonly capKmh:number; readonly electric:boolean; readonly anchors:readonly string[];
 readonly nodes:readonly (readonly [string,number])[];
};
export const PLAYABLE_NETWORK_LINES = data.lines as unknown as readonly NetworkLine[];
export const stationForCode=(code:string)=>'s-'+code.toLowerCase();
const nodeForCode=(code:string)=>'n-'+code.toLowerCase();
const passLocal=['rc-dp-01','rc-ep-01'];
const passRegional=['rc-dp-01','rc-dp-02','rc-dp-03','rc-ep-01','rc-ep-02','rc-ep-03'];
const freightModels=['rc-fl-01','rc-fl-02'];

const edgeId=(a:string,b:string,forward:boolean,line:NetworkLine)=>{
 // Same published interval in Main and Chord is a single physical resource, not parallel tracks.
 const pair=[a,b].sort().join('-').toLowerCase();
 return 'batch01-'+(line.distanceKind==='dated-chainage'?'ref':line.id)+'-'+pair+(forward?'-fwd':'-rev');
};
function exactPath(line:NetworkLine,lo:number,hi:number,reverse:boolean){
 const ids=line.nodes.slice(lo+1,hi+1).map(([b],i)=>edgeId(line.nodes[lo+i][0],b,!reverse,line));
 return reverse?ids.reverse():ids;
}

export function buildExpandedIndianCorridorGraphPack(){
 const base=buildIndianCorridorGraphPack();
 const coordinates=new Map(base.nodes.map(n=>[n.id,n.coordinates]));
 const isoDatestamp='2025-03-31';
 const point=(classification:string)=>({
   sourceUrl:'urn:railway:owner-station-input-batch01',sourceId:'batch01-station-catalog',sourceVersion:data.stationSourceSha256,
   license:'private-owner-playable-only',qualityFlags:['PROVISIONAL_CORRIDOR_TOPOLOGY','DISPLAY_GEOMETRY_ONLY',classification.toUpperCase()],
 });
 const prov=(line:NetworkLine)=>({
   sourceUrl:line.distanceKind==='dated-chainage'?'https://er.indianrailways.gov.in/uploads/files/1750763127154-ERSY%202025_HWH.pdf':'urn:railway:batch01-game-designed-connections',
   sourceId:line.distanceKind==='dated-chainage'?'er-hwh-map-2025':'batch01-game-scenarios',sourceVersion:line.distanceKind==='dated-chainage'?isoDatestamp:'1',
   license:'private-owner-playable-only',
   qualityFlags:['PROVISIONAL_CORRIDOR_TOPOLOGY','GAME_GEOMETRY','GAME_DIRECTION','GAME_SPEED_AND_CAPACITY',line.distanceKind==='dated-chainage'?'DATED_PUBLISHED_CHAINAGE':'GAME_ESTIMATE'],
 });
 for(const [code,[name,position,classification]] of Object.entries(data.stations) as [string,[string,[number,number],string]][]){
   const nodeId=nodeForCode(code);
   if(coordinates.has(nodeId))continue;
   coordinates.set(nodeId,position);
   const provenance=point(classification);
   base.nodes.push({id:nodeId,coordinates:position,regionId:PROVISIONAL_IN_REGION_ID,provenance});
   base.stations.push({id:stationForCode(code),name,coordinates:position,nodeIds:[nodeId],regionId:PROVISIONAL_IN_REGION_ID,provenance});
 }
 const added=new Map<string,{id:string;from:string;to:string;lengthM:number;maxSpeedKmh:number}>();
 function each(line:NetworkLine,a:string,b:string,lengthM:number,fwd:boolean){
   const id=edgeId(fwd?a:b,fwd?b:a,fwd,line),from=nodeForCode(a),to=nodeForCode(b),duplicate=added.get(id);
   if(duplicate){
     if(duplicate.from!==from||duplicate.to!==to||duplicate.lengthM!==lengthM||duplicate.maxSpeedKmh!==line.capKmh)throw Error('Inconsistent shared Batch 01 interval: '+id);
     return;
   }
   added.set(id,{id,from,to,lengthM,maxSpeedKmh:line.capKmh});
   base.edges.push({id,from,to,lengthM,maxSpeedKmh:line.capKmh,geometry:[coordinates.get(from)!,coordinates.get(to)!],
    gaugeMm:[1676],electrification:line.electric?'yes':'no',voltageV:line.electric?[25000]:null,frequencyHz:line.electric?[50]:null,
    active:true,access:'allowed',provenance:prov(line)});
 }
 for(const line of PLAYABLE_NETWORK_LINES)for(let i=1;i<line.nodes.length;i++){
   const [a,at]=line.nodes[i-1]!,[b,bt]=line.nodes[i]!;
   each(line,a,b,bt-at,true);each(line,b,a,bt-at,false);
 }
 const incoming=new Map<string,typeof added extends Map<string,infer T>?T[]:never>();
 const outgoing=new Map<string,typeof added extends Map<string,infer T>?T[]:never>();
 for(const e of added.values()){
   incoming.set(e.to,[...incoming.get(e.to)??[],e]);
   outgoing.set(e.from,[...outgoing.get(e.from)??[],e]);
 }
 // New and original services have explicitly bounded paths. Do not invent a
 // physical turnout from a map point shared with an old provisional edge.
 for(const [nodeId,arrivals] of incoming)for(const a of arrivals)for(const b of outgoing.get(nodeId)??[]){
   if(a.from===b.to)continue;
   base.turnRules.push({incoming:a.id,outgoing:b.id,permitted:true,penaltyS:0,reversal:false});
 }
 return {...base,graphSha256:sha256Sync(JSON.stringify({...base,graphSha256:undefined,revision:PLAYABLE_NETWORK_V1}))};
}

export function buildBatch01Services(){
 const out:Array<{id:string;name:string;color:string;modelIds:readonly string[];stops:readonly string[];exactEdgeIds:readonly string[];distanceKind:NetworkLine['distanceKind'];lineLabel:string;freight?:boolean}>=[];
 const seenLocal=new Set<string>();
 const directional=(line:NetworkLine,a:number,b:number,reverse:boolean,kind:'local'|'regional'|'freight')=>{
   const nodes=line.nodes, first=nodes[reverse?b:a][0],last=nodes[reverse?a:b][0], ids=exactPath(line,a,b,reverse);
   if(kind==='local'){
     const key=ids.join('/');
     if(seenLocal.has(key))return;seenLocal.add(key);
   }
   out.push({id:'b01-'+line.id+'-'+kind+'-'+first.toLowerCase()+'-'+last.toLowerCase(),name:line.label,color:kind==='freight'?'#816a56':(line.distanceKind==='dated-chainage'?'#295e99':'#216d46'),
    modelIds:kind==='local'?passLocal:kind==='freight'?freightModels:passRegional,
    stops:[stationForCode(first),stationForCode(last)],exactEdgeIds:ids,distanceKind:line.distanceKind,lineLabel:line.label,...(kind==='freight'?{freight:true}:{})});
 };
 for(const line of PLAYABLE_NETWORK_LINES){
   for(let i=1;i<line.nodes.length;i++){
     directional(line,i-1,i,false,'local');directional(line,i-1,i,true,'local');
   }
   // Short, regional and long choices radiating from the published/original hub.
   for(const dest of [...line.anchors,line.nodes.at(-1)![0]]){
     const to=line.nodes.findIndex(x=>x[0]===dest);
     if(to<=1)continue;
     directional(line,0,to,false,'regional');directional(line,0,to,true,'regional');
   }
   if(line.distanceKind==='dated-chainage'||line.id==='mumbai-ghat'){
     const end=line.nodes.length-1;
     directional(line,0,end,false,'freight');directional(line,0,end,true,'freight');
   }
 }
 return out;
}
