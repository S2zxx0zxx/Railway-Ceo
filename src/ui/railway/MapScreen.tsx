import {useEffect,useMemo,useRef,useState} from 'react';
import type {GuestSession} from '../../rail/guest';
import {boundedResearchGraph,projectMapTrain,type Management} from '../../rail/map/projection';
import {RoutingPreviewAdapter} from '../../rail/routing/preview-adapter';
import {canonicalRequest} from '../../rail/routing';
import {createRoutingClient} from '../../worker/rail-routing-bridge';
import './map.css';
type Preview=Awaited<ReturnType<RoutingPreviewAdapter['preview']>>;
type Camera={x:number;y:number;zoom:number};
const initial={x:500,y:300,zoom:1};
const clamp=(c:Camera):Camera=>({x:Math.max(0,Math.min(1000,c.x)),y:Math.max(0,Math.min(600,c.y)),zoom:Math.max(1,Math.min(12,c.zoom))});
const err=(e:unknown)=>e instanceof Error?e.message:String(e);
const formatMoney=(v:string)=>{const n=BigInt(v);return (n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');};
type Props={session:GuestSession;revision:number;pending:boolean;onExit:()=>void};
export function RailwayMapScreen({session,revision,pending,onExit}:Props){
 const source=session.mapSource;
 const [data,setData]=useState<Management>(),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const [selected,setSelected]=useState(''),[follow,setFollow]=useState(false),[camera,setCamera]=useState<Camera>(initial);
 const [tracks,setTracks]=useState(true),[stations,setStations]=useState(true),[trains,setTrains]=useState(true);
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[template,setTemplate]=useState(''),[objective,setObjective]=useState<'time'|'distance'>('time');
 const [preview,setPreview]=useState<Preview>(),[choice,setChoice]=useState(0),[working,setWorking]=useState(false),[routeError,setRouteError]=useState('');
 const worker=useRef<RoutingPreviewAdapter|null>(null),generation=useRef(0);
 const pointers=useRef(new Map<number,{x:number;y:number}>());
 const map=useMemo(()=>{try{
  if(!source)throw Error('No approved region');
  const p=boundedResearchGraph(source.graph,source.graph.graphSha256);
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const e of p.edges)for(const [x,y] of e.geometry){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
  for(const s of p.stations){const [x,y]=s.coordinates;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
  if(maxX-minX>180)throw Error('Antimeridian viewport unsupported');
  const scale=480/Math.max(maxX-minX,maxY-minY,0.000001),cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  const point=(p:readonly [number,number])=>[500+(p[0]-cx)*scale,300-(p[1]-cy)*scale] as const;
  const line=(g:readonly (readonly [number,number])[])=>g.map((p,i)=>{const [x,y]=point(p);return (i?'L':'M')+x+' '+y;}).join(' ');
  return {p,point,line,error:''};
 }catch(e){return {error:err(e)};}},[source]);
 useEffect(()=>{let live=true;setError('');void session.store.management().then(x=>{if(live){if(x.view.recoveryRequired){setData(undefined);setError('Save recovery required');}else setData(x.management);}},e=>{if(live){setData(undefined);setError(err(e));}});return()=>{live=false;};},[session,revision,reload]);
 const positions=useMemo(()=>{try{return {rows:source&&data?data.rows.map(r=>projectMapTrain(source.graph,r)):[],error:''};}catch(e){return {rows:[],error:err(e)};}},[source,data]);
 const active=positions.rows.find(r=>r.trainId===selected);
 const focus=()=>{if(active&&map.point){const [x,y]=map.point(active.coordinates);setCamera(c=>clamp({...c,x,y,zoom:Math.max(c.zoom,2)}));}};
 useEffect(()=>{if(follow&&active&&map.point){const [x,y]=map.point(active.coordinates);setCamera(c=>clamp({...c,x,y}));}},[follow,active,map]);
 const invalidate=()=>{generation.current++;worker.current?.dispose();worker.current=null;setPreview(undefined);setChoice(0);setWorking(false);setRouteError('');};
 useEffect(()=>()=>{generation.current++;worker.current?.dispose();},[]);
 const chooseTrain=(id:string)=>{invalidate();setSelected(id);setTemplate('');setFollow(false);};
 const row=data?.rows.find(r=>r.trainId===selected);
 const compatible=data?.templates.filter(t=>t.modelId===row?.model.model.id)??[];
 async function find(){
  invalidate();const gen=generation.current;
  if(!source||!row||!from||!to||from===to||!template)return;
  setWorking(true);
  try{
   const trusted=source.templates.find(t=>t.id===template);if(!trusted||!compatible.some(t=>t.id===template))throw Error('Configured compatible template required');
   const q=canonicalRequest(trusted.request),adapter=new RoutingPreviewAdapter(createRoutingClient());worker.current=adapter;
   adapter.activate(source.graph,source.catalog,q.policy);
   const result=await adapter.preview({routeId:'c32-preview',graphSha256:source.graph.graphSha256,catalog:source.catalog.reference(row.model.model.id),stopIds:[from,to],objective,initialOperating:q.initialOperating,maxLabels:q.maxLabels,maxWork:q.maxWork,alternativeCount:3});
   if(generation.current!==gen)return;
   setPreview(result);if(!result.routes.length)setRouteError(result.stop?.reason??'No feasible route');
  }catch(e){if(generation.current===gen)setRouteError(err(e));}finally{if(generation.current===gen)setWorking(false);}
 }
 const zoom=(factor:number)=>setCamera(c=>clamp({...c,zoom:c.zoom*factor}));
 const move=(dx:number,dy:number)=>{setFollow(false);setCamera(c=>clamp({...c,x:c.x+dx/c.zoom,y:c.y+dy/c.zoom}));};
 const route=preview?.routes[choice];
 const viewBox=[camera.x-500/camera.zoom,camera.y-300/camera.zoom,1000/camera.zoom,600/camera.zoom].join(' ');
 return <main className="rf c32-map" aria-label="Railway map gameplay">
 <header className="rf-top"><div><small>SYNTHETIC QA — NOT REAL GEOGRAPHY</small><h1>Railway map</h1></div><button onClick={onExit}>Back</button></header>
 <section className="c32-hud" aria-label="Map HUD"><span>Company {session.companyId}</span><span>Sim time {data?.simTimeS??'—'} s</span><span>{pending?'Catch-up pending':'Read-only map'}</span><span>{data?'Cash ₹'+formatMoney(data.liquidity.cashMinor):'Cash unavailable'}</span></section>
 {error||map.error||positions.error?<section className="rf-card"><p role="alert">{error||map.error||positions.error}</p><button onClick={()=>setReload(n=>n+1)}>Retry map data</button></section>:!data?<p role="status">Loading authenticated map state…</p>:null}
 {map.p&&map.point&&map.line&&<section className="c32-viewport" aria-label="Engineering map viewport">
 <svg aria-label="Synthetic railway diagram" role="img" viewBox={viewBox} onPointerDown={e=>{if(e.button!==0&&e.pointerType==='mouse')return;pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});e.currentTarget.setPointerCapture(e.pointerId);setFollow(false);}} onPointerMove={e=>{const old=pointers.current.get(e.pointerId);if(!old)return;const other=[...pointers.current].find(([id])=>id!==e.pointerId)?.[1];pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});if(other){const before=Math.hypot(old.x-other.x,old.y-other.y),after=Math.hypot(e.clientX-other.x,e.clientY-other.y);if(before>1&&after>1)zoom(after/before);}else{const scale=Math.min(e.currentTarget.clientWidth/1000,e.currentTarget.clientHeight/600);if(scale>0)move((old.x-e.clientX)/scale,(old.y-e.clientY)/scale);}}} onPointerUp={e=>pointers.current.delete(e.pointerId)} onPointerCancel={e=>pointers.current.delete(e.pointerId)} onLostPointerCapture={e=>pointers.current.delete(e.pointerId)}>
 {tracks&&map.p.edges.map(e=><path key={e.id} d={map.line!(e.geometry)} stroke="#8795a3" strokeWidth={2/camera.zoom} fill="none"/>)}
 {route&&route.steps.map((s,i)=><path key={i} data-testid="c32-route-edge" d={map.line!(s.geometry)} stroke="#f2c44c" strokeWidth={6/camera.zoom} fill="none"/>)}
 {stations&&map.p.stations.map(s=>{const [x,y]=map.point!(s.coordinates);return <g key={s.id}><circle cx={x} cy={y} r={5/camera.zoom} fill="#f4f1e8"/><text x={x+8/camera.zoom} y={y-8/camera.zoom} fontSize={13/camera.zoom} fill="#f4f1e8">{s.name}</text></g>;})}
 {trains&&positions.rows.map((t,i)=>{const [x,y]=map.point!(t.coordinates);return <g key={t.trainId} data-testid={'c32-train-'+t.trainId} data-x={x} data-y={y}><circle cx={x} cy={y} r={(selected===t.trainId?9:6)/camera.zoom} fill={selected===t.trainId?'#f2c44c':'#4bc4a4'} stroke="#18263a" strokeWidth={2/camera.zoom}/><text x={x+9/camera.zoom} y={y+(16+i*14)/camera.zoom} fontSize={13/camera.zoom} fill="#fff">{t.trainId}</text></g>;})}
 </svg><div className="c32-controls"><button onClick={()=>zoom(1.5)} aria-label="Zoom in">+</button><button onClick={()=>zoom(1/1.5)} aria-label="Zoom out">−</button><button onClick={()=>{setFollow(false);setCamera(initial);}}>Reset</button><button onClick={()=>move(-80,0)} aria-label="Pan left">←</button><button onClick={()=>move(80,0)} aria-label="Pan right">→</button></div></section>}
 <section className="rf-card"><h2>Map layers</h2><div className="c32-controls"><label><input type="checkbox" checked={tracks} onChange={e=>setTracks(e.target.checked)}/> Tracks</label><label><input type="checkbox" checked={stations} onChange={e=>setStations(e.target.checked)}/> Stations</label><label><input type="checkbox" checked={trains} onChange={e=>setTrains(e.target.checked)}/> Trains</label></div><p>Terrain and political boundaries unavailable — approved region assets required.</p></section>
 <section className="rf-card"><h2>Owned trains</h2><label>Train<select aria-label="Train" value={selected} onChange={e=>chooseTrain(e.target.value)}><option value="">Choose train</option>{data?.rows.map(r=><option key={r.trainId} value={r.trainId}>{r.trainId} · {r.model.name}</option>)}</select></label><div className="c32-controls"><button disabled={!active} onClick={focus}>Locate train</button><button disabled={!active} aria-pressed={follow} onClick={()=>{if(!follow)focus();setFollow(!follow);}}>{follow?'Stop following':'Follow train'}</button></div>{active&&<p>{active.trainId} · {active.state} · {(active.speedMmPerS*0.0036).toFixed(1)} km/h</p>}</section>
 <section className="rf-card"><h2>Route alternatives</h2><p>Read-only compatible route preview; no purchase, quote or dispatch.</p>
 <label>Configured template<select aria-label="Configured template" value={template} onChange={e=>{invalidate();setTemplate(e.target.value);}}><option value="">Choose template</option>{compatible.map(t=><option key={t.id} value={t.id}>{t.id}</option>)}</select></label>
 <label>Origin station<select aria-label="Origin station" value={from} onChange={e=>{invalidate();setFrom(e.target.value);}}><option value="">Choose origin</option>{map.p?.stations.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <label>Destination station<select aria-label="Destination station" value={to} onChange={e=>{invalidate();setTo(e.target.value);}}><option value="">Choose destination</option>{map.p?.stations.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <label>Rank by<select aria-label="Rank by" value={objective} onChange={e=>{invalidate();setObjective(e.target.value==='distance'?'distance':'time');}}><option value="time">Time</option><option value="distance">Distance</option></select></label>
 <div className="c32-controls"><button disabled={!row||!template||!from||!to||from===to||working||!map.p} onClick={()=>void find()}>Preview routes</button><button disabled={!working&&!preview} onClick={invalidate}>Cancel preview</button></div>{working&&<p role="status">Searching route alternatives…</p>}{routeError&&<p role="alert">{routeError}</p>}
 {preview&&<div aria-label="Route alternatives results"><p>{preview.complete?'Search complete':'Search incomplete'} · {preview.routes.length} feasible paths</p>{preview.routes.map((r,i)=><button key={i} aria-pressed={choice===i} onClick={()=>setChoice(i)}>Path {i+1} · {r.route.distanceM} m · {r.route.expectedDurationS} s</button>)}</div>}</section>
 <section className="rf-card"><h2>Offline regions</h2><p>{source?'Synthetic QA graph in memory; no real region installed.':'No approved graph installed.'}</p><button disabled>Install region</button><button disabled>Remove region</button><p>Region package, rights, Survey of India approval and runtime C05 storage adoption are pending. No external tiles requested.</p></section>
 </main>;
}
