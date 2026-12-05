import {useEffect,useMemo,useState} from 'react';
import type {RailGraph} from '../src/rail/graph';
import {
 atlasProject,atlasStroke,decodeAtlasAdmin,decodeAtlasManifest,decodeOverviewTracks,verifyReferenceGraph,indexAtlasLines,
 readPinnedAtlasJson,referenceTrackLines,referenceStationLabels,stationLabelVisible,type AdminUnit,type AtlasBounds,type ReferenceRoute,
} from '../src/rail/map/reference-atlas';
import {indexStationArchive,showArchiveStations} from '../src/rail/map/station-archive';
import cities from './india-atlas-places.json';
import {seats} from './india-atlas-seats';
import overviewRails from './india-atlas-overview-rails.json';
import './reference-atlas.css';

declare const __RAILWAY_ATLAS_SHA256__:string|null;
const digest=typeof __RAILWAY_ATLAS_SHA256__==='string'?__RAILWAY_ATLAS_SHA256__:null;
type Atlas={graph:RailGraph;admin:readonly AdminUnit[];date:string;edition:string};
type Status={kind:'missing'|'loading'|'unavailable'}|{kind:'ready';atlas:Atlas};
let loaded:Promise<Atlas>|undefined;
const point=(x:number,y:number)=>[x,y] as const;
const referenceCities=cities.map(([id,name,lon,lat,rank])=>({id:String(id),name:String(name),at:atlasProject(point(Number(lon),Number(lat))),rank:Number(rank)}));
const fallbackSeats=seats.map(([region,alias,display])=>{
  const c=referenceCities.find(p=>p.name===alias);
  if(!c)throw Error('Missing Natural Earth administrative seat: '+alias);
  return {id:'seat-'+region+'-'+alias,region,name:display??alias,alias,at:c.at,rank:c.rank};
});
const overviewIndex=indexAtlasLines(decodeOverviewTracks(overviewRails).map((line,i)=>({id:'overview-'+i,points:line.map(atlasProject)})));
function openAtlas(){
  if(!digest)return Promise.reject(Error('Reviewed atlas not installed'));
  const asset=(name:string)=>new URL('reference-atlas/'+name,document.baseURI);
  if(!loaded){
    loaded=(async()=>{
      const m=decodeAtlasManifest(await readPinnedAtlasJson(asset('manifest.json'),{sha256:digest},8192));
      const [rail,admin]=await Promise.all([
        readPinnedAtlasJson(asset('rail.json'),m.rail,52_428_800),
        readPinnedAtlasJson(asset('admin.json'),m.admin,18_000_000),
      ]);
      return {graph:await verifyReferenceGraph(rail),admin:decodeAtlasAdmin(admin),date:m.rail.date,edition:m.admin.edition};
    })().catch(e=>{loaded=undefined;throw e;});
  }
  return loaded;
}
export function useReferenceAtlas(){
 const [status,setStatus]=useState<Status>({kind:digest?'loading':'missing'});
 useEffect(()=>{
   if(!digest)return;
   let active=true;
   void openAtlas().then(atlas=>{if(active)setStatus({kind:'ready',atlas});},()=>{if(active)setStatus({kind:'unavailable'});});
   return ()=>{active=false;};
 },[]);
 return status;
}
let stationArchive:Promise<ReturnType<typeof indexStationArchive>>|undefined;
function useStationArchive(active:boolean){
 const [index,setIndex]=useState<ReturnType<typeof indexStationArchive>>();
 useEffect(()=>{
  if(!active||index)return;
  let alive=true;
  stationArchive??=import('./station-archive-data.json').then(data=>indexStationArchive(data.default)).catch(e=>{stationArchive=undefined;throw e;});
  void stationArchive.then(value=>{if(alive)setIndex(()=>value);},()=>{/* The map can still play offline without reference labels. */});
  return ()=>{alive=false;};
 },[active,index]);
 return active?index:undefined;
}
const trackStyles={yes:{color:'#14735e',label:'Electrified'},no:{color:'#93572d',label:'Non-electrified'},unknown:{color:'#465767',label:'Power not recorded'}} as const;
const powerTypes=['yes','no','unknown'] as const;
const adminFill=['#d2e4ef','#f2e3c6','#deead5','#e7dff1','#f3dbd5','#d5eae4'];
export function AtlasTrackLegend({graph}:{graph:RailGraph}){
 const available=useMemo(()=>new Set(referenceTrackLines(graph).map(row=>row.power)),[graph]);
 return <span className="rc-atlas-track-legend" aria-label="Reviewed track legend">{powerTypes.filter(p=>available.has(p)).map(p=><span key={p}><i style={{background:trackStyles[p].color}} aria-hidden="true"/>{trackStyles[p].label}</span>)}</span>;
}
type Label={id:string;name:string;at:readonly[number,number];priority:number;kind:'city'|'unit'|'capital'|'station';archiveCode?:string};
type LabelTier='national'|'regional'|'local';
type Rect=readonly[number,number,number,number];
const openingCities=new Set(['New Delhi','Mumbai','Kolkata','Bengaluru','Chennai','Hyderabad','Ahmedabad']);
function labelTier(bounds:AtlasBounds,zoom:number):LabelTier{
 // Use the shorter usable map span so density is consistent across phone sizes.
 const span=Math.min(bounds.width,bounds.height*.9);
 return span>=3200||zoom<.16?'national':span>=1250?'regional':'local';
}
const inBox=([x,y]:readonly[number,number],box:AtlasBounds)=>x>=box.x&&x<=box.x+box.width&&y>=box.y&&y<=box.y+box.height;
function arrangeLabels(items:Label[],bounds:AtlasBounds,zoom:number,tier:LabelTier,markers:readonly (readonly[number,number])[]){
 const chosen:(Label&{dy:number;font:number;halo:number})[]=[],blocks:Rect[]=[];
 const locations=new Map<string,{x:number;y:number}[]>();
 const w=bounds.width*zoom,h=bounds.height*zoom;
 const top=Math.min(113,h*.26),bottom=h-Math.min(71,h*.19);
 const pointOnScreen=([x,y]:readonly[number,number])=>[(x-bounds.x)*zoom,(y-bounds.y)*zoom] as const;
 const intersects=([l,t,r,b]:Rect,[ll,tt,rr,bb]:Rect)=>l<rr&&r>ll&&t<bb&&b>tt;
 for(const at of markers){
  const [x,y]=pointOnScreen(at);
  if(x>=-20&&x<=w+20&&y>=-20&&y<=h+20)blocks.push([x-15,y-15,x+15,y+15]);
 }
 // Keep base labels out from under the existing side buttons and attribution.
 const navWidth=Math.max(56,Math.min(116,w*.17));
 if(w>h&&h<=500)blocks.push([w-121,h-225,w,h]);
 else blocks.push([w-navWidth-8,h*.39,w,h]);
 const cap=tier==='national'?7:tier==='regional'?25:42;
 for(const p of items.sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id,'en'))){
  const [px,py]=pointOnScreen(p.at);
  if(px<6||px>w-6||py<top||py>bottom)continue;
  const key=p.name.toLocaleLowerCase('en'), already=locations.get(key)??[];
  if(already.some(v=>Math.hypot(v.x-px,v.y-py)<34))continue;
  const font=p.kind==='unit'?10:p.kind==='station'?10:tier==='national'?12:tier==='regional'?11:10.5;
  const halo=tier==='national'?1.7:1.5;
  const halfWidth=p.name.length*font*.32+4;
  // Keep each label on the city's x-coordinate, allowing only small vertical
  // offsets. Never displace it sideways to squeeze in another location.
  for(const dy of [5,-6,15,-20,30]){
   const rect=[px-halfWidth,py+dy-font-2,px+halfWidth,py+dy+4] as const;
   if(rect[0]<7||rect[2]>w-7||rect[1]<top||rect[3]>bottom)continue;
   if(blocks.some(b=>intersects(rect,b)))continue;
   blocks.push(rect);chosen.push({...p,dy,font,halo});
   already.push({x:px,y:py});locations.set(key,already);break;
  }
  if(chosen.length>=cap)break;
 }
 return chosen;
}
export function AtlasBackdrop({atlas,bounds,zoom,showCities,showAdmin,showTracks,route,selected,showPreview,showStationNames,markerPoints}:{
 atlas:Atlas|null;bounds:AtlasBounds;zoom:number;showCities:boolean;showAdmin:boolean;showTracks:boolean;showPreview:boolean;showStationNames:boolean;
 route:ReferenceRoute|null;selected:readonly string[];markerPoints:readonly (readonly[number,number])[];
}){
 const trackIndexes=useMemo(()=>{
  const rows=atlas?referenceTrackLines(atlas.graph):[];
  return powerTypes.map(power=>({power,query:indexAtlasLines(rows.filter(row=>row.power===power))}));
 },[atlas]);
 const adminIndex=useMemo(()=>{
  const polygons=atlas?.admin.map((u,i)=>{
   let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
   const path=u.lines.map(ring=>atlasStroke(ring.map(p=>{
    const [x,y]=atlasProject(p);minX=Math.min(x,minX);minY=Math.min(y,minY);maxX=Math.max(x,maxX);maxY=Math.max(y,maxY);
    return [x,y] as const;
   }))+'Z').join('');
   return {id:u.id,color:adminFill[i%adminFill.length],path,minX,minY,maxX,maxY};
  })??[];
  return (b:AtlasBounds)=>polygons.filter(p=>p.minX<=b.x+b.width&&p.maxX>=b.x&&p.minY<=b.y+b.height&&p.maxY>=b.y);
 },[atlas]);
 const adminPaths=useMemo(()=>showAdmin?adminIndex(bounds):[],[bounds,adminIndex,showAdmin]);
 const stationIndex=useMemo(()=>{
  const rows=atlas?referenceStationLabels(atlas.graph):[];
  const byId=new Map(rows.map(s=>[s.id,s]));
  const query=indexAtlasLines(rows.map(s=>({id:s.id,points:[s.at]})));
  return (bounds:AtlasBounds)=>query(bounds).map(s=>byId.get(s.id)!);
 },[atlas]);
 const rail=useMemo(()=>showTracks&&atlas?trackIndexes.map(({power,query})=>({
  power,path:query(bounds).map(l=>atlasStroke(l.points)).join(''),
 })):[],[atlas,bounds,showTracks,trackIndexes]);
 const overview=useMemo(()=>!atlas&&showTracks&&zoom<.65?overviewIndex(bounds).map(l=>atlasStroke(l.points)).join(''):'',[atlas,bounds,showTracks,zoom]);
 const tier=labelTier(bounds,zoom);
 const archive=useStationArchive(tier==='local'&&showArchiveStations(zoom,showStationNames,!!atlas));
 const labels=useMemo(()=>{
  const all:Label[]=[];
  if(showCities)for(const c of referenceCities){
   // Natural Earth contains both Delhi and New Delhi in the same metro.
   if(c.name==='Delhi'||!inBox(c.at,bounds))continue;
   const visible=tier==='national'?openingCities.has(c.name):tier==='regional'?c.rank<=4:true;
   if(visible)all.push({...c,id:'place-'+c.id,kind:'city',priority:openingCities.has(c.name)?c.rank:16+c.rank});
  }
  if(showAdmin&&tier!=='national'){
   if(!atlas){
    for(const c of fallbackSeats){
     if(!inBox(c.at,bounds))continue;
     // Don't paint a smaller administrative label over the main city label.
     if(showCities&&c.name===c.alias&&(tier==='local'||c.rank<=4))continue;
     if(tier==='local'||c.rank<=6)all.push({...c,kind:'capital',priority:30+c.rank});
    }
   }else for(const u of atlas.admin){
    const at=atlasProject(u.label);
    if(zoom<.8&&inBox(at,bounds))all.push({id:'unit-'+u.id,name:u.name,at,kind:'unit',priority:38});
    for(const c of u.capitals){
     const at=atlasProject(c.coordinates);
     if(!inBox(at,bounds))continue;
     if(showCities&&all.some(p=>p.kind==='city'&&p.name===c.name))continue;
     all.push({id:'capital-'+u.id+'-'+c.name,name:c.name,at,kind:'capital',priority:28});
    }
   }
  }
  if(showStationNames&&tier==='local')for(const label of stationIndex(bounds)){
   if(stationLabelVisible(label,zoom))all.push({...label,id:'station-'+label.id,kind:'station',priority:9-Math.min(5,label.connections)});
  }
  if(archive){
   const centreX=bounds.x+bounds.width/2,centreY=bounds.y+bounds.height/2;
   const distance=(p:readonly [number,number])=>Math.hypot(p[0]-centreX,p[1]-centreY);
   for(const row of archive(bounds))all.push({
    id:'archive-'+row.id,name:row.name,at:row.at,kind:'station',archiveCode:row.id,
    priority:11+Math.min(4,4*distance(row.at)/Math.max(bounds.width,bounds.height)),
   });
  }
  return arrangeLabels(all,bounds,zoom,tier,markerPoints);
 },[archive,atlas,bounds,markerPoints,showAdmin,showCities,showStationNames,stationIndex,tier,zoom]);
 const highlighted=route?.kind==='route'?route.edges.map(e=>atlasStroke(e.geometry.map(atlasProject))).join(''):'';
 const previewStations=showPreview&&atlas?selected.map(id=>atlas.graph.station(id)).filter(s=>inBox(atlasProject(s.coordinates),bounds)):[];
 const unit=1/zoom;
 return <g data-reference-atlas={atlas?'ready':'places-only'} data-atlas-label-tier={tier}>
  {adminPaths.map(u=><path key={u.id} data-atlas-admin={u.id} d={u.path} fill={u.color} fillOpacity=".57" fillRule="evenodd" stroke="#897f6d" strokeWidth={.65*unit} pointerEvents="none"/>)}
  {overview&&<path data-atlas-overview-tracks="true" d={overview} fill="none" stroke="#697784" strokeWidth={(zoom<.2?.95:1.15)*unit} opacity=".82" strokeLinecap="round" pointerEvents="none"/>}
  {rail.filter(row=>row.path).map(({power,path})=><path key={power} data-atlas-rail={power} d={path} fill="none" stroke={trackStyles[power].color}
    strokeWidth={(zoom<.25?.85:1.4)*unit} opacity=".88" strokeLinecap="round" pointerEvents="none"/>)}
  {highlighted&&<path data-atlas-route="true" d={highlighted} stroke="#2469ac" strokeWidth={3*unit} fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none"/>}
  {previewStations.map(s=>{const [x,y]=atlasProject(s.coordinates);return <text key={s.id} data-atlas-label="station" x={x+4*unit} y={y-4*unit}
    fontSize={11*unit} strokeWidth={2.5*unit}>{s.name}</text>;})}
  {labels.map(l=><text data-atlas-label={l.kind} data-archive-station={l.archiveCode} key={l.id} x={l.at[0]} y={l.at[1]+l.dy*unit} textAnchor="middle"
    fontSize={l.font*unit} strokeWidth={l.halo*unit}>{l.name}</text>)}
 </g>;
}
