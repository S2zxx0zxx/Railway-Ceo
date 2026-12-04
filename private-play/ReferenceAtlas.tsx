import {useEffect,useMemo,useState} from 'react';
import {MapPin,Search,Waypoints,X} from 'lucide-react';
import type {RailGraph,GraphStation} from '../src/rail/graph';
import {
 atlasProject,atlasStroke,decodeAtlasAdmin,decodeAtlasManifest,decodeOverviewTracks,verifyReferenceGraph,findAtlasRoute,indexAtlasLines,
 matchAtlasStations,readPinnedAtlasJson,referenceTrackLines,type AdminUnit,type AtlasBounds,type ReferenceRoute,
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
export function AtlasBackdrop({atlas,bounds,zoom,showCities,showAdmin,showTracks,showStationLabels,route,selected,onStation}:{
 atlas:Atlas|null;bounds:AtlasBounds;zoom:number;showCities:boolean;showAdmin:boolean;showTracks:boolean;showStationLabels:boolean;
 route:ReferenceRoute|null;selected:readonly string[];onStation?:(station:GraphStation)=>void;
}){
 const trackIndex=useMemo(()=>atlas?indexAtlasLines(referenceTrackLines(atlas.graph)):null,[atlas]);
 const adminIndex=useMemo(()=>atlas?indexAtlasLines(atlas.admin.flatMap(u=>u.lines.map((p,i)=>({id:u.id+':'+i,points:p.map(atlasProject)})))):null,[atlas]);
 // Paths use surveyed coordinates, never screen-space links. Overview paths are
 // batched into one SVG element per layer; a stable viewport index bounds close zoom.
 const rail=useMemo(()=>showTracks&&trackIndex?trackIndex(bounds).map(l=>atlasStroke(l.points)).join(''):'',[bounds,showTracks,trackIndex]);
 const overview=useMemo(()=>!atlas&&showTracks&&zoom<.65?overviewIndex(bounds).map(l=>atlasStroke(l.points)).join(''):'',[atlas,bounds,showTracks,zoom]);
 const borders=useMemo(()=>showAdmin&&adminIndex?adminIndex(bounds).map(l=>atlasStroke(l.points)).join(''):'',[bounds,showAdmin,adminIndex]);
 const stations=atlas?.graph.snapshot().stations??[];
 const inFrame=useMemo(()=>stations.flatMap(s=>{const at=atlasProject(s.coordinates);return inBox(at,bounds)?[{s,at}]:[];}),[bounds,stations]);
 const markerRows=useMemo(()=>{
  const used=new Set<string>();const rows:typeof inFrame=[];
  const resolution=zoom<.26?17:zoom<.65?12:8;
  for(const x of inFrame){
   const k=Math.floor((x.at[0]-bounds.x)*zoom/resolution)+':'+Math.floor((x.at[1]-bounds.y)*zoom/resolution);
   if(used.has(k)&&!selected.includes(x.s.id))continue;
   used.add(k);rows.push(x);
  }
  return rows;
 },[inFrame,bounds,zoom,selected]);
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
  if(showStationLabels)for(const {s,at} of markerRows){
   if(zoom>=.25||selected.includes(s.id))all.push({id:'station-'+s.id,name:s.name,at,kind:'station',priority:selected.includes(s.id)?0:zoom>=.65?7:22});
  }
  return arrangeLabels(all,bounds,zoom);
 },[atlas,bounds,markerRows,selected,showAdmin,showCities,showStationLabels,zoom]);
 const highlighted=route?.kind==='route'?route.edges.map(e=>atlasStroke(e.geometry.map(atlasProject))).join(''):'';
 const unit=1/zoom;
 return <g data-reference-atlas={atlas?'ready':'places-only'}>
  {overview&&<path data-atlas-overview-tracks="true" d={overview} fill="none" stroke="#76909a" strokeWidth={0.9*unit} opacity=".66" strokeLinecap="round" pointerEvents="none"/>}
  {borders&&<path data-atlas-admin="true" d={borders} fill="none" stroke="#8a8573" strokeWidth={0.8*unit} opacity=".8" pointerEvents="none"/>}
  {rail&&<path data-atlas-rail="true" d={rail} fill="none" stroke="#627d89" strokeWidth={(zoom<.25?.75:1.15)*unit} opacity=".78" strokeLinecap="round" pointerEvents="none"/>}
  {highlighted&&<path data-atlas-route="true" d={highlighted} stroke="#2469ac" strokeWidth={3*unit} fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none"/>}
  {showTracks&&markerRows.map(({s,at:[x,y]})=>{
   const pinned=selected.includes(s.id),interactive=!!onStation&&zoom>=.25;
   return <g key={s.id} role={interactive?'button':undefined} tabIndex={interactive?0:undefined} aria-label={interactive?'Reference station '+s.name:undefined}
    onClick={interactive?()=>onStation(s):undefined} onKeyDown={interactive?e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onStation(s);}}:undefined}>
    {interactive&&<circle cx={x} cy={y} r={13*unit} fill="transparent"/>}
    <circle data-reference-station={s.id} cx={x} cy={y} r={(pinned?4:zoom<.25?1.6:2.8)*unit} fill={pinned?'#2469ac':'#fff'}
      stroke="#44646f" strokeWidth={unit} pointerEvents="none"/>
   </g>;
  })}
  {labels.filter(l=>l.kind==='capital').map(l=><rect key={l.id+'-pin'} x={l.at[0]-2*unit} y={l.at[1]-2*unit}
    width={4*unit} height={4*unit} fill="#795f75" stroke="#fff" strokeWidth={.75*unit} pointerEvents="none"/>)}
  {labels.map(l=><text data-atlas-label={l.kind} key={l.id} x={l.at[0]+l.dx*unit} y={l.at[1]+l.dy*unit} textAnchor={l.anchor}
    fontSize={(l.kind==='unit'?10:l.kind==='capital'?11.5:10.5)*unit} strokeWidth={2.5*unit}>{l.name}</text>)}
 </g>;
}
export function AtlasSearch({status,gameStations,start,end,route,onClose,onCenter,onPick,onClear}:{
 status:Status;gameStations:readonly GraphStation[];start:string;end:string;route:ReferenceRoute|null;onClose:()=>void;
 onCenter:(at:readonly[number,number])=>void;onPick:(s:GraphStation)=>void;onClear:()=>void;
}){
 const [query,setQuery]=useState('');
 const [mode,setMode]=useState<'all'|'stations'|'places'>('all');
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
  <input id="rc-atlas-query" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search on this map" maxLength={70}/>
  <div className="rc-atlas-filter" aria-label="Result type">
   {(['all','stations','places'] as const).map(m=><button key={m} type="button" aria-pressed={mode===m} onClick={()=>setMode(m)}>{m==='all'?'All':m==='stations'?'Stations':'Places'}</button>)}
  </div>
  <p className="rc-atlas-hint">{atlas?'Pick a start and destination to trace connected tracks. Previews do not change your company.':status.kind==='loading'?'Loading the reviewed atlas…':'Cities, administrative seats and game stations. The rail overview is historical; reviewed routing and boundary data are not installed.'}</p>
  {atlas&&start&&<div className="rc-atlas-route-summary" aria-live="polite">
   <span>{atlas.graph.station(start).name}{end?' → '+atlas.graph.station(end).name:' · pick a destination'}</span>
   {route?.kind==='route'&&<strong>{route.edges.length?new Intl.NumberFormat('en-IN',{maximumFractionDigits:1}).format(route.distanceM/1000)+' km on mapped tracks':'Both stations share the same graph node.'}</strong>}
   {route?.kind==='disconnected'&&<strong>No verified connection between these stations.</strong>}
   {route?.kind==='budget'&&<strong>Connection check exceeded the map search limit.</strong>}
   <button type="button" onClick={onClear}>Clear route</button>
  </div>}
  <div className="rc-atlas-results">
   {mode!=='places'&&stations.map(s=><button key={s.id} type="button" onClick={()=>onPick(s)}><MapPin size={15}/><span>{s.name}<small>{atlas?'Reference railway station':'Configured game station'}</small></span></button>)}
   {mode!=='stations'&&capitals.map(c=><button key={c.id} type="button" onClick={()=>{onCenter(c.at);onClose();}}><MapPin size={15}/><span>{c.name}<small>{c.region} · administrative seat</small></span></button>)}
   {mode!=='stations'&&places.map(c=><button key={c.id} type="button" onClick={()=>{onCenter(c.at);onClose();}}><Search size={15}/><span>{c.name}<small>City · Natural Earth</small></span></button>)}
   {term&&(mode==='places'||!stations.length)&&(mode==='stations'||(!places.length&&!capitals.length))&&<p role="status">No matching places in the installed map.</p>}
  </div>
  {atlas&&<footer><Waypoints size={15}/> Rail snapshot: {atlas.date} · SoI {atlas.edition}</footer>}
 </section>;
}
export {findAtlasRoute};
