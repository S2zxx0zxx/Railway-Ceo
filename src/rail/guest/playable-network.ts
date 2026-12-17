import data from './playable-network-batch01.json';
import {sha256Sync} from '../domain-checkpoint';
import {buildIndianCorridorGraphPack, PROVISIONAL_IN_REGION_ID} from './private-indian-network';

export const PLAYABLE_NETWORK_V1='howrah-batch01-playable-v1' as const;
export const PLAYABLE_NETWORK_V2='howrah-batch01-playable-v2' as const;
export const PLAYABLE_NETWORK_V3='howrah-batch01-playable-v3' as const;
export const PLAYABLE_NETWORK_REVISION='india-batch01-operations-v4' as const;
export const hasSerNetwork=(value:unknown)=>value===PLAYABLE_NETWORK_V3||value===PLAYABLE_NETWORK_REVISION;
export const hasScopedNetworkLicences=(value:unknown)=>
 value===PLAYABLE_NETWORK_V2||hasSerNetwork(value);
export type PlayableNetworkRevision=typeof PLAYABLE_NETWORK_V1|typeof PLAYABLE_NETWORK_V2|typeof PLAYABLE_NETWORK_V3|typeof PLAYABLE_NETWORK_REVISION;
export const isPlayableNetworkRevision=(value:unknown):value is PlayableNetworkRevision=>
 value===PLAYABLE_NETWORK_V1||hasScopedNetworkLicences(value);
export const DATED_CHAINAGE_NOTICE='2025 published chainage. Track geometry and limits are modelled for gameplay.';
export const SER_CHAINAGE_NOTICE_URL='https://ser.indianrailways.gov.in/documents/press-release/preview/1170';
export const ECOR_SYSTEM_MAP_URL='https://eastcoastrail.indianrailways.gov.in/uploads/files/1626157054655-ECo%20Rail%20Map%20A0_21.pdf';
export const SER_DISTANCE_NOTICE='2026 South Eastern Railway published chainage. Track geometry and limits are modelled for gameplay.';
export const BHADRAK_DISTANCE_NOTICE='South Eastern Railway 2026 and East Coast Railway map chainage. Bhadrak Junction is at km 293.216, beyond the km 287.471 divisional boundary. Geometry and limits are modelled for gameplay.';
export const GAME_DISTANCE_NOTICE='Game-modelled distance and track limits. Not surveyed railway track.';
export type NetworkLine = {
 readonly evidence?:'ser-2026'|'ser-ecor';
 readonly id:string; readonly label:string; readonly distanceKind:'dated-chainage'|'game-distance';
 readonly capKmh:number; readonly electric:boolean; readonly anchors:readonly string[];
 readonly nodes:readonly (readonly [string,number])[];
};
export const PLAYABLE_NETWORK_LINES = data.lines as unknown as readonly NetworkLine[];
export const SER_NETWORK_LINES:readonly NetworkLine[]=[
 {id:'ser-rou-jsg',label:'South Eastern Railway · Rourkela–Jharsuguda',distanceKind:'dated-chainage',evidence:'ser-2026',capKmh:110,electric:true,anchors:[],nodes:[['ROU',412865],['JSG',515117]]},
 {id:'ser-kgp-bhc',label:'South Eastern Railway · Kharagpur–Bhadrak',distanceKind:'dated-chainage',evidence:'ser-ecor',capKmh:110,electric:true,anchors:[],nodes:[['KGP',115365],['BHC',293216]]},
];
const extraStations:Record<string,[string,[number,number],string]>={
 JSG:['Jharsuguda Junction',[84.017427,21.862274],'catalog-point'],
 BHC:['Bhadrak Junction',[86.5162305,21.0917458],'catalog-point'],
};
export const stationForCode=(code:string)=>'s-'+code.toLowerCase();
const nodeForCode=(code:string)=>'n-'+code.toLowerCase();
const passLocal=['rc-dp-01','rc-ep-01'];
const passRegional=['rc-dp-01','rc-dp-02','rc-dp-03','rc-ep-01','rc-ep-02','rc-ep-03'];
const freightModels=['rc-fl-01','rc-fl-02'];

const edgeId=(a:string,b:string,forward:boolean,line:NetworkLine)=>{
 // Same published interval in Main and Chord is a single physical resource, not parallel tracks.
 const pair=[a,b].sort().join('-').toLowerCase();
 return 'batch01-'+(line.distanceKind==='dated-chainage'&&!line.evidence?'ref':line.id)+'-'+pair+(forward?'-fwd':'-rev');
};
function exactPath(line:NetworkLine,lo:number,hi:number,reverse:boolean){
 const ids=line.nodes.slice(lo+1,hi+1).map(([b],i)=>edgeId(line.nodes[lo+i][0],b,!reverse,line));
 return reverse?ids.reverse():ids;
}

export function buildExpandedIndianCorridorGraphPack(withSer=false){
 const base=buildIndianCorridorGraphPack();
 const coordinates=new Map(base.nodes.map(n=>[n.id,n.coordinates]));
 const isoDatestamp='2025-03-31';
 const point=(classification:string)=>({
   sourceUrl:'urn:railway:owner-station-input-batch01',sourceId:'batch01-station-catalog',sourceVersion:data.stationSourceSha256,
   license:'private-owner-playable-only',qualityFlags:['PROVISIONAL_CORRIDOR_TOPOLOGY','DISPLAY_GEOMETRY_ONLY',classification.toUpperCase()],
 });
 const prov=(line:NetworkLine)=>({
   sourceUrl:line.evidence?SER_CHAINAGE_NOTICE_URL:line.distanceKind==='dated-chainage'?'https://er.indianrailways.gov.in/uploads/files/1750763127154-ERSY%202025_HWH.pdf':'urn:railway:batch01-game-designed-connections',
   sourceId:line.evidence??(line.distanceKind==='dated-chainage'?'er-hwh-map-2025':'batch01-game-scenarios'),sourceVersion:line.evidence?'2026-02-05':line.distanceKind==='dated-chainage'?isoDatestamp:'1',
   license:'private-owner-playable-only',
   qualityFlags:['PROVISIONAL_CORRIDOR_TOPOLOGY','GAME_GEOMETRY','GAME_DIRECTION','GAME_SPEED_AND_CAPACITY',line.distanceKind==='dated-chainage'?'DATED_PUBLISHED_CHAINAGE':'GAME_ESTIMATE'],
 });
 for(const [code,[name,position,classification]] of Object.entries(withSer?{...data.stations,...extraStations}:data.stations) as [string,[string,[number,number],string]][]){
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
 for(const line of withSer?[...PLAYABLE_NETWORK_LINES,...SER_NETWORK_LINES]:PLAYABLE_NETWORK_LINES)for(let i=1;i<line.nodes.length;i++){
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
 return {...base,graphSha256:sha256Sync(JSON.stringify({...base,graphSha256:undefined,revision:withSer?PLAYABLE_NETWORK_V3:PLAYABLE_NETWORK_V1}))};
}

export function buildBatch01Services(withServiceChoices=false,withOperations=false){
 const out:Array<{id:string;name:string;color:string;modelIds:readonly string[];stops:readonly string[];exactEdgeIds:readonly string[];distanceKind:NetworkLine['distanceKind'];lineLabel:string;distanceNotice?:string;commercialPattern?:string;operatingCapKmh?:number;freight?:boolean}>=[];
 const seenLocal=new Set<string>();
 const directional=(line:NetworkLine,a:number,b:number,reverse:boolean,kind:'local'|'regional'|'freight')=>{
   const nodes=line.nodes, first=nodes[reverse?b:a][0],last=nodes[reverse?a:b][0], ids=exactPath(line,a,b,reverse);
   if(kind==='local'){
     const key=ids.join('/');
     if(seenLocal.has(key))return;seenLocal.add(key);
   }
   out.push({id:'b01-'+line.id+'-'+kind+'-'+first.toLowerCase()+'-'+last.toLowerCase(),name:line.label,color:kind==='freight'?'#816a56':(line.distanceKind==='dated-chainage'?'#295e99':'#216d46'),
    modelIds:kind==='local'?passLocal:kind==='freight'?freightModels:passRegional,
    stops:[stationForCode(first),stationForCode(last)],exactEdgeIds:ids,distanceKind:line.distanceKind,lineLabel:line.label,
    ...(line.evidence?{distanceNotice:line.evidence==='ser-ecor'?BHADRAK_DISTANCE_NOTICE:SER_DISTANCE_NOTICE}:{}),...(kind==='freight'?{freight:true}:{})});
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
 // A selectable alternative is a full authenticated commercial plan, not a UI edit.
 // Pilot one published corridor with track-identical patterns. Both directions use
 // the same physical track blocks and end-to-end demand. No new track is invented.
 if(withServiceChoices){
   for(const line of SER_NETWORK_LINES){
     directional(line,0,line.nodes.length-1,false,'regional');
     directional(line,0,line.nodes.length-1,true,'regional');
   }
   // Explicit access services use the currently installed game edges; never
   // offer direct destination travel before the train reaches the branch hub.
   for(const [station,path] of [['kgp',['hwh-kgp']],['rou',['hwh-kgp','kgp-tata','tata-rou']]] as const){
     for(const reverse of [false,true]){
       const [first,last]=reverse?[station,'hwh']:['hwh',station];
       const exactEdgeIds=(reverse?[...path].reverse():path).map(id=>id+(reverse?'-rev':'-fwd'));
       out.push({id:'b01-ser-access-'+first+'-'+last,name:'Branch connection',color:'#216d46',
         modelIds:passRegional,stops:[stationForCode(first),stationForCode(last)],exactEdgeIds,
         distanceKind:'game-distance',lineLabel:'Branch connection'});
     }
   }
   const line=PLAYABLE_NETWORK_LINES.find(l=>l.id==='howrah-chord')!;
   const last=line.nodes.length-1, calls=['DKAE','KQU'].map(stationForCode);
   if(!['DKAE','KQU'].every(c=>line.nodes.slice(1,last).some(([code])=>code===c)))throw Error('Missing station for Howrah Chord stopping service');
   for(const reverse of [false,true]){
     const first=stationForCode(line.nodes[reverse?last:0][0]),end=stationForCode(line.nodes[reverse?0:last][0]);
     const exactEdgeIds=exactPath(line,0,last,reverse),id='b01-howrah-chord-regional-'+first.slice(2)+'-'+end.slice(2);
     const direct=out.find(service=>service.id===id)!;
     direct.commercialPattern='Direct · normal limits';
     for(const [stopping,cap] of [[false,80],[true,undefined],[true,80]] as const){
       const pattern=stopping?'Stops at Dankuni and Kamarkundu':'Direct';
       const stops=stopping?[first,...(reverse?[...calls].reverse():calls),end]:[first,end];
       out.push({...direct,id:'b01-chord-'+(stopping?'stops':'direct')+(cap?'-cap80':'')+'-'+first.slice(2)+'-'+end.slice(2),
         stops,exactEdgeIds,commercialPattern:pattern+' · '+(cap?'80 km/h game cap':'normal limits'),...(cap?{operatingCapKmh:cap}:{})});
     }
   }
 }
 // Each subset is a separately licensed plan over the same directed edges.
 // Bound the catalogue to two editable calls per corridor, in both directions.
 if(withOperations){
   const patterns:Record<string,readonly string[]>={
     'howrah-chord':['DKAE','KQU'],'howrah-main':['BDC','BWN'],'bandel-katwa':['NDAE','KWAE'],
     'delhi-agra':['FDB','MTJ'],'mumbai-ghat':['KYN','LNL'],'bengaluru-east':['WFD','MLO'],
     'bengaluru-north':['BAW'],
   };
   for(const railway of PLAYABLE_NETWORK_LINES){
     const codes=patterns[railway.id];
     if(!codes)continue;
     const calls=railway.nodes.slice(1,-1).map(([code])=>code).filter(code=>codes.includes(code));
     if(calls.length!==codes.length||calls.length>2)throw Error('Invalid commercial stop group');
     for(const reverse of [false,true]){
       const ends=[railway.nodes[0][0],railway.nodes.at(-1)![0]];
       if(reverse)ends.reverse();
       const suffix=ends.join('-').toLowerCase();
       const direct=out.find(t=>t.id==='b01-'+railway.id+'-regional-'+suffix);
       if(!direct)throw Error('Missing through service '+railway.id);
       direct.commercialPattern='Direct · normal limits';
       const ordered=reverse?[...calls].reverse():calls;
       for(let mask=0;mask<2**ordered.length;mask++){
         // The v3 Chord pilot already supplies both the direct and all-stop pairs.
         if(railway.id==='howrah-chord'&&(mask===0||mask===3))continue;
         const selected=ordered.filter((_,i)=>mask&(1<<i));
         const names=selected.map(code=>data.stations[code as keyof typeof data.stations][0]);
         for(const capped of [false,true]){
           if(!mask&&!capped)continue;
           out.push({...direct,id:'op-'+railway.id+'-'+suffix+'-'+mask+(capped?'-80':''),
             stops:[direct.stops[0],...selected.map(stationForCode),direct.stops[1]],
             commercialPattern:(mask?'Stops at '+names.join(', '):'Direct')+(capped?' · 80 km/h game cap':' · normal limits'),
             ...(capped?{operatingCapKmh:80}:{})});
         }
       }
     }
   }
 }
 return out;
}
