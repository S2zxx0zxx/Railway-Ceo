import {useEffect,useMemo,useState} from 'react';
import {MapPin,Search,Waypoints,X} from 'lucide-react';
import {archiveCommonTrainCount,findArchiveStations,matchArchiveGameStation,type ArchiveRow} from './rail-station-archive';
import type {RailGraph,GraphStation} from '../src/rail/graph';
import {
 atlasProject,atlasScaleBar,atlasStroke,decodeAtlasAdmin,decodeAtlasManifest,decodeOverviewTracks,verifyReferenceGraph,findAtlasRoute,indexAtlasLines,
 matchAtlasStations,readPinnedAtlasJson,referenceTrackLines,referenceStationLabels,stationLabelVisible,type AdminUnit,type AtlasBounds,type ReferenceRoute,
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
export function AtlasScale({bounds,zoom}:{bounds:AtlasBounds;zoom:number}){
 const unit=1/zoom,x=bounds.x+14*unit,y=bounds.y+bounds.height-125*unit;
 const bar=atlasScaleBar(y,zoom);
 if(!bar)return null;
 const right=x+bar.px*unit;
 const caption=bar.metres>=1000?bar.metres/1000+' km':bar.metres+' m';
 return <g data-atlas-scale-metres={bar.metres} aria-label={'Approximate map scale: '+caption} pointerEvents="none">
  <rect x={x-6*unit} y={y-23*unit} width={(Math.max(56,bar.px)+12)*unit} height={29*unit} rx={4*unit} fill="#fff" opacity=".94"/>
  <path d={`M${x} ${y-5*unit}V${y}H${right}V${y-5*unit}`} fill="none" stroke="#41515c" strokeWidth={1.4*unit}/>
  <text x={x} y={y-10*unit} fontSize={10*unit}>{caption}</text>
 </g>;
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
export function AtlasSearch({status,gameStations,start,end,route,onClose,onCenter,onPick,onClear,onReviewService}:{
 status:Status;gameStations:readonly GraphStation[];start:string;end:string;route:ReferenceRoute|null;onClose:()=>void;
 onCenter:(at:readonly[number,number])=>void;onPick:(s:GraphStation)=>void;onClear:()=>void;onReviewService?:()=>void;
}){
 const [query,setQuery]=useState('');
 const [mode,setMode]=useState<'all'|'stations'|'places'|'archive'>('all');
 const [archive,setArchive]=useState<readonly ArchiveRow[]|null>(null);
 const [archiveError,setArchiveError]=useState(false);
 const [archiveCode,setArchiveCode]=useState('');
 const [archiveOrigin,setArchiveOrigin]=useState<ArchiveRow|null>(null);
 useEffect(()=>{
   if(mode!=='archive'||archive||archiveError)return;
   let alive=true;
   void import('./rail-station-archive.json').then(({default:data})=>{
    if(!alive)return;
    if(data.schema!==1||data.snapshot!=='2016'||data.license!=='CC0-1.0'){setArchiveError(true);return;}
    setArchive(data.stations as [string,string,number,number,string][]);
   },()=>{if(alive)setArchiveError(true);});
   return()=>{alive=false;};
 },[mode,archive,archiveError]);
 const archived=useMemo(()=>archive&&mode==='archive'?findArchiveStations(archive,query):[],[archive,mode,query]);
 const archiveStation=archiveCode?matchArchiveGameStation(archiveCode,gameStations):undefined;
 const atlas=status.kind==='ready'?status.atlas:null;
 const stations=useMemo(()=>matchAtlasStations(atlas?.graph.snapshot().stations??gameStations,query),[atlas,gameStations,query]);
 const term=query.trim().toLocaleLowerCase('en');
 const activeSeats=useMemo(()=>atlas?atlas.admin.flatMap(u=>u.capitals.map(c=>({id:u.id+'-'+c.name,region:u.name,name:c.name,alias:c.name,at:atlasProject(c.coordinates)}))):fallbackSeats,[atlas]);
 const capitals=useMemo(()=>term?activeSeats.filter(c=>[c.name,c.region,c.alias].some(x=>x.toLocaleLowerCase('en').includes(term))).slice(0,10):[],[activeSeats,term]);
 const places=useMemo(()=>term?referenceCities.filter(c=>c.name.toLocaleLowerCase('en').includes(term)&&!capitals.some(s=>s.alias===c.name)).slice(0,10):[],[term,capitals]);
 useEffect(()=>{
  const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};
  document.addEventListener('keydown',esc);return()=>document.removeEventListener('keydown',esc);
 },[onClose]);
 return <section className="rc-panel rc-atlas-search" aria-label="Find on railway map">
  <header><h2>Find on map</h2><button type="button" aria-label="Close map search" onClick={onClose}><X size={18}/></button></header>
  <label htmlFor="rc-atlas-query"><Search size={15}/> Station, city or state</label>
  <input id="rc-atlas-query" type="search" value={query} onChange={e=>{setQuery(e.target.value);setArchiveCode('');}} placeholder={mode==='archive'?'Search the 2016 archive':'Search on this map'} maxLength={70}/>
  <div className="rc-atlas-filter" aria-label="Result type">
   {(['all','stations','places','archive'] as const).map(m=><button key={m} type="button" aria-pressed={mode===m} onClick={()=>{setMode(m);setArchiveCode('');}}>{m==='all'?'All':m==='stations'?'Stations':m==='places'?'Places':'Archive'}</button>)}
  </div>
  {mode==='archive'?<>
    <p className="rc-atlas-hint">{archive?archive.length.toLocaleString('en-IN')+' station codes from the 2016 timetable. Archive only, not current service or track data.':archiveError?'The station archive is unavailable.':'Loading the station archive.'}</p>
    {archiveOrigin&&<div className="rc-atlas-route-summary"><span>Compare with {archiveOrigin[1]} ({archiveOrigin[0]})</span><button type="button" onClick={()=>setArchiveOrigin(null)}>Clear comparison</button></div>}
    <div className="rc-atlas-results" aria-label="Historical station results">
      {archived.map(row=>{
       const [code,name,count,labels]=row;
       const common=archiveOrigin?archiveCommonTrainCount(archiveOrigin,row):null;
       return <div className="rc-archive-entry" key={code}>
       <button type="button" aria-expanded={archiveCode===code} onClick={()=>setArchiveCode(archiveCode===code?'':code)}><Search size={15}/><span>{name} · {code}<small>{count.toLocaleString('en-IN')} recorded train numbers</small></span></button>
       {archiveCode===code&&<div className="rc-archive-details">
        {labels>1&&<p>{labels} historical name spellings share this code.</p>}
        {common!==null&&<p role="status">{common.toLocaleString('en-IN')} recorded train numbers served both stations. Direction and current service are not verified.</p>}
        <button type="button" onClick={()=>setArchiveOrigin(row)}>Use as comparison station</button>
        {archiveStation?<button type="button" onClick={()=>{onCenter(atlasProject(archiveStation.coordinates));onClose();}}><MapPin size={15}/> Locate configured game station</button>:<p>No verified game station link.</p>}
       </div>}
      </div>;})}
      {archive&&term&&!archived.length&&<p role="status">No matching code or name in the archive.</p>}
    </div>
    <footer><a href="https://github.com/datameet/railways/tree/e0c538a1e41ae5eace454d2818902e1065608e16" target="_blank" rel="noreferrer">DataMeet 2016 timetable · CC0</a></footer>
  </>:<>
  <p className="rc-atlas-hint">{atlas?'Pick a start and destination to trace connected tracks. Previews do not change your company.':status.kind==='loading'?'Loading the reviewed atlas…':'Cities, administrative seats and game stations. The rail overview is historical; reviewed routing and boundary data are not installed.'}</p>
  {atlas&&start&&<div className="rc-atlas-route-summary" aria-live="polite">
   <span>{atlas.graph.station(start).name}{end?' → '+atlas.graph.station(end).name:' · pick a destination'}</span>
   {route?.kind==='route'&&<strong>{route.edges.length?new Intl.NumberFormat('en-IN',{maximumFractionDigits:1}).format(route.distanceM/1000)+' km on mapped tracks':'Both stations share the same graph node.'}</strong>}
   {route?.kind==='disconnected'&&<strong>No verified connection between these stations.</strong>}
   {route?.kind==='budget'&&<strong>Connection check exceeded the map search limit.</strong>}
   {route?.kind==='route'&&route.edges.length>0&&!onReviewService&&<small>Map preview only. No matching service is available for the selected train.</small>}
   <div className="rc-atlas-preview-actions">{onReviewService&&<button type="button" onClick={onReviewService}>Review dispatch</button>}<button type="button" onClick={onClose}>View on map</button><button type="button" onClick={onClear}>Clear route</button></div>
  </div>}
  <div className="rc-atlas-results">
   {mode!=='places'&&stations.map(s=><button key={s.id} type="button" onClick={()=>onPick(s)}><MapPin size={15}/><span>{s.name}<small>{atlas?'Reference railway station':'Configured game station'}</small></span></button>)}
   {mode!=='stations'&&capitals.map(c=><button key={c.id} type="button" onClick={()=>{onCenter(c.at);onClose();}}><MapPin size={15}/><span>{c.name}<small>{c.region} · administrative seat</small></span></button>)}
   {mode!=='stations'&&places.map(c=><button key={c.id} type="button" onClick={()=>{onCenter(c.at);onClose();}}><Search size={15}/><span>{c.name}<small>City · Natural Earth</small></span></button>)}
   {term&&(mode==='places'||!stations.length)&&(mode==='stations'||(!places.length&&!capitals.length))&&<p role="status">No matching places in the installed map.</p>}
  </div>
  {atlas&&<footer><Waypoints size={15}/> Rail snapshot: {atlas.date} · SoI {atlas.edition}</footer>}</>}
 </section>;
}
export {findAtlasRoute};
