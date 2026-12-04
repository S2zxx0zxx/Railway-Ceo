import {useEffect,useMemo,useState} from 'react';
import type {RailGraph} from '../src/rail/graph';
import {
 atlasProject,atlasStroke,decodeAtlasAdmin,decodeAtlasManifest,decodeOverviewTracks,verifyReferenceGraph,indexAtlasLines,
 readPinnedAtlasJson,referenceTrackLines,referenceStationLabels,stationLabelVisible,type AdminUnit,type AtlasBounds,type ReferenceRoute,
} from '../src/rail/map/reference-atlas';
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
const trackStyles={yes:{color:'#14735e',label:'Electrified'},no:{color:'#93572d',label:'Non-electrified'},unknown:{color:'#465767',label:'Power not recorded'}} as const;
const powerTypes=['yes','no','unknown'] as const;
const adminFill=['#d2e4ef','#f2e3c6','#deead5','#e7dff1','#f3dbd5','#d5eae4'];
export function AtlasTrackLegend({graph}:{graph:RailGraph}){
 const available=useMemo(()=>new Set(referenceTrackLines(graph).map(row=>row.power)),[graph]);
 return <span className="rc-atlas-track-legend" aria-label="Reviewed track legend">{powerTypes.filter(p=>available.has(p)).map(p=><span key={p}><i style={{background:trackStyles[p].color}} aria-hidden="true"/>{trackStyles[p].label}</span>)}</span>;
}
type Label={id:string;name:string;at:readonly[number,number];priority:number;kind:'city'|'unit'|'capital'|'station'};
const inBox=([x,y]:readonly[number,number],box:AtlasBounds)=>x>=box.x&&x<=box.x+box.width&&y>=box.y&&y<=box.y+box.height;
function arrangeLabels(items:Label[],bounds:AtlasBounds,zoom:number){
 const chosen:(Label&{dx:number;dy:number;anchor:'start'|'end'})[]=[],blocks:number[][]=[];
 const locations=new Map<string,{x:number;y:number}[]>();
 const w=bounds.width*zoom,h=bounds.height*zoom;
 const slots=[[5,-3],[-5,-3],[5,12],[-5,12]] as const;
 for(const p of items.sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id,'en'))){
  const px=(p.at[0]-bounds.x)*zoom,py=(p.at[1]-bounds.y)*zoom;
  if(px<6||px>w-6||py<h*.17||py>h-58)continue;
  const key=p.name.toLocaleLowerCase('en'), already=locations.get(key)??[];
  if(already.some(v=>Math.hypot(v.x-px,v.y-py)<26))continue;
  const width=Math.min(198,5.9*p.name.length+4);
  for(const [dx,dy] of slots){
   const lx=px+dx-(dx<0?width:0),rx=lx+width,ty=py+dy-11,by=py+dy+3;
   if(lx<7||rx>w-10||ty<h*.17||by>h-58)continue;
   if(blocks.some(b=>lx<b[2]&&rx>b[0]&&ty<b[3]&&by>b[1]))continue;
   blocks.push([lx,ty,rx,by]);chosen.push({...p,dx,dy,anchor:dx<0?'end':'start'});
   already.push({x:px,y:py});locations.set(key,already);break;
  }
  if(chosen.length>=110)break;
 }
 return chosen;
}
export function AtlasBackdrop({atlas,bounds,zoom,showCities,showAdmin,showTracks,route,selected,showPreview,showStationNames}:{
 atlas:Atlas|null;bounds:AtlasBounds;zoom:number;showCities:boolean;showAdmin:boolean;showTracks:boolean;showPreview:boolean;showStationNames:boolean;
 route:ReferenceRoute|null;selected:readonly string[];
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
 const labels=useMemo(()=>{
  const all:Label[]=[];
  if(showCities)for(const c of referenceCities){
   const cutoff=zoom<.16?4:zoom<.5?6:8;
   if(c.rank<=cutoff||zoom>=1)all.push({...c,id:'place-'+c.id,kind:'city',priority:40+c.rank});
  }
  if(showAdmin&&!atlas)for(const c of fallbackSeats)all.push({id:c.id,name:c.name,at:c.at,kind:'capital',priority:zoom<.18?10+3*c.rank:10+Math.min(6,c.rank)});
  if(showAdmin&&atlas)for(const u of atlas.admin){
   if(zoom<.46)all.push({id:'unit-'+u.id,name:u.name,at:atlasProject(u.label),kind:'unit',priority:12});
   for(const c of u.capitals)all.push({id:'capital-'+u.id+'-'+c.name,name:c.name,at:atlasProject(c.coordinates),kind:'capital',priority:zoom<.18?19:8});
  }
  if(showStationNames)for(const label of stationIndex(bounds)){
   if(stationLabelVisible(label,zoom))all.push({...label,id:'station-'+label.id,kind:'station',
    priority:zoom>=.32?5-Math.min(5,label.connections):14-Math.min(5,label.connections)});
  }
  return arrangeLabels(all,bounds,zoom);
 },[atlas,bounds,showAdmin,showCities,showStationNames,stationIndex,zoom]);
 const highlighted=route?.kind==='route'?route.edges.map(e=>atlasStroke(e.geometry.map(atlasProject))).join(''):'';
 const previewStations=showPreview&&atlas?selected.map(id=>atlas.graph.station(id)).filter(s=>inBox(atlasProject(s.coordinates),bounds)):[];
 const unit=1/zoom;
 return <g data-reference-atlas={atlas?'ready':'places-only'}>
  {adminPaths.map(u=><path key={u.id} data-atlas-admin={u.id} d={u.path} fill={u.color} fillOpacity=".57" fillRule="evenodd" stroke="#897f6d" strokeWidth={.65*unit} pointerEvents="none"/>)}
  {overview&&<path data-atlas-overview-tracks="true" d={overview} fill="none" stroke="#697784" strokeWidth={(zoom<.2?.95:1.15)*unit} opacity=".82" strokeLinecap="round" pointerEvents="none"/>}
  {rail.filter(row=>row.path).map(({power,path})=><path key={power} data-atlas-rail={power} d={path} fill="none" stroke={trackStyles[power].color}
    strokeWidth={(zoom<.25?.85:1.4)*unit} opacity=".88" strokeLinecap="round" pointerEvents="none"/>)}
  {highlighted&&<path data-atlas-route="true" d={highlighted} stroke="#2469ac" strokeWidth={3*unit} fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none"/>}
  {previewStations.map(s=>{const [x,y]=atlasProject(s.coordinates);return <text key={s.id} data-atlas-label="station" x={x+4*unit} y={y-4*unit}
    fontSize={11*unit} strokeWidth={2.5*unit}>{s.name}</text>;})}
  {labels.map(l=><text data-atlas-label={l.kind} key={l.id} x={l.at[0]+l.dx*unit} y={l.at[1]+l.dy*unit} textAnchor={l.anchor}
    fontSize={(l.kind==='unit'?10:l.kind==='capital'?11.5:10.5)*unit} strokeWidth={2.5*unit}>{l.name}</text>)}
 </g>;
}
