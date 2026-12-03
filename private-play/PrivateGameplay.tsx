import {useEffect,useMemo,useRef,useState,type ComponentType} from 'react';
import {TrainFront, Fuel, Zap, Mail, Settings, Building2, ListChecks, Award, Warehouse, Landmark, Wrench, Layers, ZoomIn, ZoomOut, Globe, Lightbulb, List, ChevronLeft, X, Clock, ArrowRight, MapPin, CircleDot, Shuffle} from 'lucide-react';
import type {GuestSession} from '../src/rail/guest';
import {bindRailwayLifecycle} from '../src/rail/offline/lifecycle';
import {boundedResearchGraph,projectMapTrain,type Management} from '../src/rail/map/projection';
import {RailwayFleetScreen} from '../src/ui/railway/FleetScreen';
import {RailwayFinanceScreen} from '../src/ui/railway/FinanceScreen';
import {RailwayProgressionScreen} from '../src/ui/railway/ProgressionScreen';
import {trainBucket,passengerDestinations,percentStock,tutorialStep,type TrainBucket} from './gameplay-model.mjs';
import './gameplay.css';

type Data=Awaited<ReturnType<GuestSession['store']['management']>>;
type View=Data['view'];type Template=Management['templates'][number];
type Receipt=Management['trips'][number];
type Sub='checklist'|'shop'|'company'|'yard'|'energy'|'finance'|'service';
type Command={requestId:string;kind:string;input:unknown};
type Prepared={command:Command;cursor:{revision:number;tag:string};fee:string};
const cursor=(v:View)=>({revision:v.revision,tag:v.tag});
const key=()=> 'ui05:'+crypto.randomUUID();
const cash=(v:string)=>{const n=BigInt(v),abs=n<0n?-n:n;return (n<0n?'-':'')+'₹'+(abs/100n).toLocaleString('en-IN')+'.'+String(abs%100n).padStart(2,'0');};
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
const TABS=[['enroute','ENROUTE',ArrowRight],['station','STATION',CircleDot],['yarded','YARDED',Warehouse],['pending','PENDING',Clock]] as const;
const NAV=[['checklist','CHECKLIST',ListChecks],['shop','SHOP',Award],['company','COMPANY',Building2],['yard','YARD',Warehouse],['energy','FUEL/SPOT',Fuel],['finance','FINANCE',Landmark],['service','SERVICE',Wrench]] as const;
const displayTrain=(id:string)=>id.replace(/^trn-0*/,'TRAIN-');
const artFor=(id:string)=>id==='rc-dp-01'?'./branding/starter-diesel.webp':id==='rc-ep-01'?'./branding/starter-electric.webp':null;

export function PrivateGameplay({session,companyName,baseStationId,onReady,onError,onRecovery}:{session:GuestSession;companyName:string;baseStationId?:string;onReady:()=>void;onError:(e:unknown)=>void;onRecovery:(required:boolean)=>void}){
 const [data,setData]=useState<Data>(),[points,setPoints]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[drawer,setDrawer]=useState<TrainBucket|null>(null),[selected,setSelected]=useState(''),[sub,setSub]=useState<Sub|null>(null);
 const [starterSeen,setStarterSeen]=useState(false);
 const [openingError,setOpeningError]=useState('');
 const [picking,setPicking]=useState(false),[target,setTarget]=useState(''),[prepared,setPrepared]=useState<Prepared|null>(null),[quoteId,setQuoteId]=useState(''),[receiptId,setReceiptId]=useState(''),[help,setHelp]=useState(false),[mail,setMail]=useState(false),[settings,setSettings]=useState(false),[showTracks,setShowTracks]=useState(true),[showLabels,setShowLabels]=useState(true);
 const [camera,setCamera]=useState({x:0,y:0,zoom:1}),[size,setSize]=useState({w:390,h:844});
 const lock=useRef(false),active=useRef(true),generation=useRef(0),initial=useRef(false),ready=useRef(false),pause=useRef(false),wake=useRef<()=>void>(()=>{});
 const plane=useRef<HTMLDivElement>(null),pointers=useRef(new Map<number,{x:number;y:number}>()),drag=useRef(false);
 const source=session.mapSource;
 const graph=useMemo(()=>source?boundedResearchGraph(source.graph,source.graph.graphSha256,source.scope==='PROVISIONAL_CORRIDOR_MAP'):null,[source]);
 // Coordinates are projected from the actual provisional graph, not invented terrain.
 const project=(p:readonly[number,number])=>[(p[0]-80)*100,(24-p[1])*100] as const;
 const line=(g:readonly(readonly[number,number])[])=>g.map((p,i)=>{const [x,y]=project(p);return(i?'L':'M')+x+' '+y;}).join(' ');
 const m=data?.management,row=m?.rows.find(x=>x.trainId===selected);
 const positions=useMemo(()=>source&&m?m.rows.map(r=>projectMapTrain(source.graph,r)):[],[source,m]);
 const starterPrompt=!!m&&!m.trips.length&&!starterSeen&&!drawer&&!picking&&positions.length===1?positions[0]?.trainId:undefined;
 const candidates=useMemo(()=>passengerDestinations(row,m?.templates??[]),[row,m?.templates]);
 const chosen=candidates.find(t=>t.id===target);
 const quote=m?.quotes.find(o=>o.quote.quote.id===quoteId)?.quote.quote;
 const receipt=m?.trips.find(t=>t.receipt.tripId===receiptId);
 const tutorial=m?tutorialStep(m.trips):null;
 const canAct=!!data&&!data.view.recoveryRequired&&!!data.view.clock&&!data.view.catchupPending&&!busy;
 pause.current=busy||picking||!!target||!!quoteId||!!sub||settings;
 const load=async()=>{const g=++generation.current;const d=await session.store.management();if(active.current&&g===generation.current){if(d.view.recoveryRequired){onRecovery(true);return d;}setData(d);if(!initial.current){initial.current=true;const first=d.management.rows[0];if(first){setSelected(first.trainId);if(source){const pos=projectMapTrain(source.graph,first);const [x,y]=project(pos.coordinates);setCamera({x,y,zoom:1.7});}}}}return d;};
 const loadPoints=()=>session.store.progressionView().then(v=>{if(active.current)setPoints(v.earnedPoints??null);}).catch(()=>{if(active.current)setPoints(null);});
 useEffect(()=>{active.current=true;void load().catch(e=>{if(active.current){setOpeningError(errorText(e));onError(e);}});void loadPoints();return()=>{active.current=false;generation.current++;};},[session]);
 useEffect(()=>{
   if(!data||ready.current)return;
   if(!source||!graph){const cause=new Error('The installed railway map is unavailable. Your save has not been reset.');setOpeningError(cause.message);onError(cause);return;}
   const frame=requestAnimationFrame(()=>{ready.current=true;onReady();});
   return()=>cancelAnimationFrame(frame);
 },[data,source,graph,onReady,onError]);
 useEffect(()=>{let disposed=false,stop:(()=>Promise<void>)|undefined;void bindRailwayLifecycle(session.runner,{closeRunnerOnDispose:false,foregroundHeartbeatMs:5000,canHeartbeat:()=>!lock.current&&!pause.current,onProgress:()=>{if(!disposed)void load().catch(e=>setError(errorText(e)));},onError:e=>{if(!disposed)setError(errorText(e));}}).then(b=>{if(disposed)void b.dispose();else{stop=b.dispose;wake.current=b.wake;}}).catch(e=>setError(errorText(e)));return()=>{disposed=true;wake.current=()=>{};void stop?.();};},[session]);
 useEffect(()=>{if(!plane.current)return;const el=plane.current;const observer=new ResizeObserver(()=>setSize({w:el.clientWidth||390,h:el.clientHeight||844}));observer.observe(el);setSize({w:el.clientWidth||390,h:el.clientHeight||844});return()=>observer.disconnect();},[sub,!!data]);
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(errorText(e)+' — saved state refreshed before any retry.');try{await load();}catch{}}finally{lock.current=false;setBusy(false);}};
 const cancel=()=>{if(busy)return;setPicking(false);setTarget('');setPrepared(null);setQuoteId('');};
 const selectTrain=(id:string)=>{if(busy)return;const t=m?.rows.find(x=>x.trainId===id);if(!t)return;setStarterSeen(true);cancel();setSelected(id);setDrawer(trainBucket(t.state));};
 const locate=()=>{const p=positions.find(x=>x.trainId===selected);if(p){const [x,y]=project(p.coordinates);setCamera(c=>({...c,x,y}));}};
 const zoom=(f:number)=>setCamera(c=>({...c,zoom:Math.max(.35,Math.min(8,c.zoom*f))}));
 const fit=(routes:readonly Template[])=>{
  if(!source||!routes.length)return;
  const coords=routes.flatMap(t=>t.route.edgeIds.flatMap(id=>source.graph.edge(id).geometry.map(project)));
  if(!coords.length)return;
  const xs=coords.map(p=>p[0]),ys=coords.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const z=Math.max(.35,Math.min(8,(size.w*.72)/Math.max(maxX-minX,1),(size.h*.48)/Math.max(maxY-minY,1)));
  setCamera({x:(minX+maxX)/2,y:(minY+maxY)/2-0.12*size.h/z,zoom:z});
 };
 const choose=(t:Template)=>{if(busy)return;setTarget(t.id);setPrepared(null);setQuoteId('');fit([t]);};
 const startPicker=()=>{if(!canAct||!row)return;setReceiptId('');setPicking(true);setDrawer(null);setTarget('');setPrepared(null);setQuoteId('');fit(candidates);};
 async function executeChecked(cmd:Command,d:Data){const checked=await session.store.checkManagement(cmd,cursor(d.view));if(!checked.ok)throw Error(checked.reason);await session.store.execute(cmd,cursor(d.view));return load();}
 async function assignAndQuote(t:Template,trainId:string,d:Data){
  let registry=d.management.licensedRoutes;if(!registry)throw Error('Route registry unavailable');
  let registered=registry.routes.find(x=>x.routeId===t.route.id);if(!registered)throw Error('Route licence missing');
  const previous=registry.assignments.find(a=>a.trainId===trainId);
  if(previous&&previous.routeId!==registered.routeId){const old=registry.routes.find(x=>x.routeId===previous.routeId);if(!old)throw Error('Previous route missing');d=await executeChecked({requestId:key(),kind:'licensed-route',input:{eventId:key(),type:'unassign',routeId:old.routeId,routeVersion:old.version,expectedRouteRevision:registry.revision,trainId}},d);registry=d.management.licensedRoutes!;registered=registry.routes.find(x=>x.routeId===t.route.id)!;}
  if(!registry.assignments.some(a=>a.trainId===trainId&&a.routeId===registered!.routeId))d=await executeChecked({requestId:key(),kind:'licensed-route',input:{eventId:key(),type:'assign',routeId:registered.routeId,routeVersion:registered.version,expectedRouteRevision:registry.revision,trainId}},d);
  const qid=key();await executeChecked({requestId:key(),kind:'quote',input:{quoteId:qid,trainId,templateId:t.id}},d);setQuoteId(qid);setPrepared(null);
 }
 const prepare=()=>void run(async()=>{if(!chosen||!row)return;const d=await load();const current=d.management.rows.find(x=>x.trainId===row.trainId);const t=passengerDestinations(current,d.management.templates).find(x=>x.id===chosen.id);if(!t||!current)throw Error('Route no longer eligible');const reg=d.management.licensedRoutes;if(!reg)throw Error('Route registry unavailable');
  if(reg.routes.some(x=>x.routeId===t.route.id)){await assignAndQuote(t,current.trainId,d);return;}
  const cmd={requestId:key(),kind:'licensed-route',input:{eventId:key(),type:'create',templateId:t.id,expectedRouteRevision:reg.revision,name:t.stations.map(s=>s.name.split(' ')[0]).join(' – '),color:'#9835a2'}};
  const checked=await session.store.checkManagement(cmd,cursor(d.view));if(!checked.ok)throw Error(checked.reason);const fee=(checked.result as {feeMinor?:string}).feeMinor;if(typeof fee!=='string')throw Error('Exact licence fee unavailable');setPrepared({command:cmd,cursor:cursor(d.view),fee});
 });
 const confirmLicence=()=>void run(async()=>{if(!prepared||!chosen||!row)return;await session.store.execute(prepared.command,prepared.cursor);setPrepared(null);await assignAndQuote(chosen,row.trainId,await load());});
 const depart=()=>void run(async()=>{if(!quoteId||!row)return;const d=await load();const offer=d.management.quotes.find(o=>o.quote.quote.id===quoteId&&o.quote.quote.trainId===row.trainId);if(!offer)throw Error('Saved departure quote missing');await executeChecked({requestId:key(),kind:'dispatch',input:{commandId:key(),quoteId}},d);const next=await load();const t=next.management.trips.find(x=>x.receipt.quoteId===quoteId);if(!t)throw Error('Departure receipt not found; inspect saved history');setReceiptId(t.receipt.tripId);setPicking(false);setTarget('');setQuoteId('');setPrepared(null);setDrawer(null);});
 const openSub=(s:Sub)=>{if(busy)return;cancel();setDrawer(null);setSub(s);};
 const closeSub=()=>{setSub(null);void load().catch(e=>setError(errorText(e)));void loadPoints();};
 const displayedRoute=m?.trips.filter((t,i,all)=>!t.closure||(t.receipt.trainId===selected&&!all.slice(i+1).some(n=>n.receipt.trainId===selected))).slice(-12)??[];
 const baseStation=graph?.stations.find(s=>s.id===baseStationId);
 const vb=[camera.x-size.w/2/camera.zoom,camera.y-size.h/2/camera.zoom,size.w/camera.zoom,size.h/camera.zoom].join(' ');
 const unit=1/camera.zoom;
 const stopSet=new Set(candidates.map(t=>t.stations.at(-1)?.id));
 const selectedRows=m?.rows.filter(x=>trainBucket(x.state)===drawer)??[];
 const fuel=percentStock(m?.inventory.find(i=>i.unit==='mL')),electric=percentStock(m?.inventory.find(i=>i.unit==='Wh'));
 if(!data||openingError)return <main className="rc-create" aria-label="Opening railway map" aria-busy={!openingError}>
   <section className="rc-recovery">{openingError?<><h1>Could not open the map</h1><p role="alert">{openingError}</p><button type="button" onClick={()=>location.reload()}>Retry opening saved company</button></>:<p role="status">Opening railway map…</p>}</section>
 </main>;
 if(sub==='checklist')return <RailwayProgressionScreen store={session.store} onExit={closeSub}/>;
 if(sub==='shop'||sub==='yard'||sub==='service')return <RailwayFleetScreen store={session.store} onExit={closeSub} initialSection={sub==='shop'?'catalog':sub==='yard'?'yard':'fleet'}/>;
 if(sub)return <RailwayFinanceScreen store={session.store} onExit={closeSub} initialSection={sub==='energy'?'energy':sub==='company'?'company':'summary'}/>;
 return <main className="rc-game" data-welcome={starterPrompt?true:undefined} aria-label="Railway CEO gameplay" aria-busy={busy}>
 <div className="rc-map-plane" ref={plane}><svg role="img" aria-label="Provisional railway corridor diagram" viewBox={vb} onWheel={e=>zoom(e.deltaY<0?1.15:1/1.15)}
 onPointerDown={e=>{if(e.button!==0&&e.pointerType==='mouse')return;if(!pointers.current.size)drag.current=false;pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});}}
 onPointerMove={e=>{const old=pointers.current.get(e.pointerId);if(!old)return;const dx=e.clientX-old.x,dy=e.clientY-old.y;if(Math.hypot(dx,dy)<2&&!drag.current)return;drag.current=true;try{e.currentTarget.setPointerCapture(e.pointerId);}catch{}const other=[...pointers.current].find(([id])=>id!==e.pointerId)?.[1];pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});if(other){const before=Math.hypot(old.x-other.x,old.y-other.y),after=Math.hypot(e.clientX-other.x,e.clientY-other.y);if(before>1&&after>1)zoom(after/before);}else setCamera(c=>({...c,x:c.x-dx/c.zoom,y:c.y-dy/c.zoom}));}}
 onPointerUp={e=>pointers.current.delete(e.pointerId)} onPointerCancel={e=>pointers.current.delete(e.pointerId)} onLostPointerCapture={e=>pointers.current.delete(e.pointerId)}>
 {showTracks&&graph?.edges.map(e=><path key={e.id} d={line(e.geometry)} stroke="#879b91" opacity=".55" strokeWidth={1.5*unit} fill="none"/>)}
 {displayedRoute.map(t=>{const path=m?.templates.find(x=>x.id===t.receipt.templateId);return path&&source?<g key={t.receipt.tripId}>{path.route.edgeIds.map((id,i)=><path key={i} d={line(source.graph.edge(id).geometry)} stroke="#9636a3" strokeWidth={4.5*unit} strokeLinecap="round" fill="none"/>)}{path.stations.map(s=>{const st=graph?.stations.find(x=>x.id===s.id);if(!st)return null;const [x,y]=project(st.coordinates);return <circle key={s.id} cx={x} cy={y} r={4*unit} fill="white" stroke="#9636a3" strokeWidth={2.5*unit}/>;})}</g>:null;})}
 {chosen&&source&&<g>{chosen.route.edgeIds.map((id,i)=><path key={i} d={line(source.graph.edge(id).geometry)} stroke="#2575d8" strokeWidth={4*unit} fill="none"/>)}</g>}
 {graph?.stations.map(s=>{const [x,y]=project(s.coordinates),eligible=picking&&stopSet.has(s.id);return <g key={s.id} role={eligible?'button':undefined} tabIndex={eligible?0:undefined} aria-label={eligible?'Destination '+s.name:undefined} onKeyDown={e=>{if(eligible&&(e.key==='Enter'||e.key===' ')){e.preventDefault();const t=candidates.find(t=>t.stations.at(-1)?.id===s.id);if(t)choose(t);}}} onClick={()=>{if(!drag.current&&eligible){const t=candidates.find(t=>t.stations.at(-1)?.id===s.id);if(t)choose(t);}}}>
 <circle cx={x} cy={y} r={(eligible?8:3.5)*unit} fill="white" stroke={eligible?'#2575d8':'#81958b'} strokeWidth={(eligible?3:1.3)*unit}/>{showLabels&&<text x={x+8*unit} y={y-5*unit} fontSize={11*unit}>{s.name}</text>}</g>;})}
 {baseStation&&(()=>{const [x,y]=project(baseStation.coordinates);return <g aria-label={'Company base '+baseStation.name} transform={'translate('+x+' '+y+') scale('+unit+')'} pointerEvents="none"><path d="M0 2 C-5 -5 -12 -10 -12 -18 A12 12 0 0 1 12 -18 C12 -10 5 -5 0 2Z" fill="#397d42" stroke="white" strokeWidth="2"/><circle cy="-18" r="5" fill="white"/></g>;})()}
 {positions.map(t=>{const [x,y]=project(t.coordinates);return <g key={t.trainId} data-testid={'ui05-marker-'+t.trainId} data-x={x} data-y={y} role="button" tabIndex={0} aria-label={displayTrain(t.trainId)} onClick={()=>{if(!drag.current)selectTrain(t.trainId);}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectTrain(t.trainId);}}}><circle cx={x} cy={y} r={22*unit} fill="transparent"/>{starterPrompt===t.trainId&&<path className="rc-starter-arrow" transform={'translate('+x+' '+y+') scale('+unit+')'} d="M0 19 9 29H4V39H-4V29H-9Z" fill="#c62f37" stroke="white" pointerEvents="none"/>}<circle cx={x} cy={y} r={13*unit} fill="white" stroke={t.state==='RUNNING'||t.state==='DWELL'?'#9636a3':'#377c3c'} strokeWidth={3*unit}/><g transform={'translate('+(x-7*unit)+' '+(y-6*unit)+') scale('+unit+')'} fill="#192044"><rect x="0" y="1" width="14" height="9" rx="3"/><circle cx="3" cy="11" r="2"/><circle cx="11" cy="11" r="2"/><rect x="9" y="3" width="3" height="3" fill="white"/></g></g>;})}
 </svg></div>
 <header className="rc-hud"><div className="rc-hud-value"><small>ACCOUNT</small><strong>{m?cash(m.liquidity.availableCashMinor):'—'}</strong></div><div className="rc-hud-value"><small>POINTS</small><strong className="rc-points">{points??'—'}</strong></div><div className="rc-hud-spacer"/>
 <button className="rc-ring" style={{borderColor:'#167bd5',borderRightColor:fuel===null||fuel<75?'#8992ad':'#167bd5',borderBottomColor:fuel===null||fuel<50?'#8992ad':'#167bd5',borderLeftColor:fuel===null||fuel<25?'#8992ad':'#167bd5'}} aria-label={'Fuel inventory '+(fuel===null?'unavailable':fuel+'%')} onClick={()=>openSub('energy')}><Fuel/></button>
 <button className="rc-ring" style={{borderColor:'#e6b52e',borderRightColor:electric===null||electric<75?'#8992ad':'#e6b52e',borderBottomColor:electric===null||electric<50?'#8992ad':'#e6b52e',borderLeftColor:electric===null||electric<25?'#8992ad':'#e6b52e'}} aria-label={'Electricity inventory '+(electric===null?'unavailable':electric+'%')} onClick={()=>openSub('energy')}><Zap/></button>
 <button aria-label="Notifications" onClick={()=>setMail(v=>!v)}><Mail/></button><button aria-label="Game settings" onClick={()=>setSettings(v=>!v)}><Settings/></button></header>
 <div className="rc-company-strip"><Building2 size={16}/><span>{companyName.toUpperCase()}</span><span style={{marginLeft:'auto'}}>{m?.governance.stage??'—'}</span></div>
 <div className="rc-map-note">Provisional corridor diagram · geographical basemap pending</div>
 {starterPrompt&&<div className="rc-coach rc-first-map-coach" role="status"><strong>Welcome to Railway CEO</strong><span>Tap your starter train on the map to begin.</span></div>}
 <nav className="rc-side-nav" aria-label="Game navigation">{NAV.map(([id,label,Icon])=><button key={id} className={id==='shop'?'rc-shop':undefined} disabled={busy} onClick={()=>openSub(id)}><span className="rc-hex"><Icon/></span><span>{label}</span></button>)}</nav>
 {!drawer&&!picking&&<button className="rc-list-toggle" aria-label="Open train list" onClick={()=>{setStarterSeen(true);setDrawer(row?trainBucket(row.state):'yarded');}}><List/></button>}
 <div className="rc-map-tools"><div><button aria-label="Toggle corridor layer" onClick={()=>setShowTracks(v=>!v)}><Layers/></button></div><div><button aria-label="Zoom in" onClick={()=>zoom(1.35)}><ZoomIn/></button><button aria-label="Zoom out" onClick={()=>zoom(1/1.35)}><ZoomOut/></button></div><div><button aria-label="Locate selected train" disabled={!row} onClick={locate}><Globe/></button><button aria-label="Toggle station labels" onClick={()=>setShowLabels(v=>!v)}><Lightbulb/></button></div></div>
 {drawer&&<aside className="rc-drawer" aria-label="Train list"><div className="rc-drawer-title">{TABS.find(t=>t[0]===drawer)?.[1]}<button aria-label="Close train list" onClick={()=>setDrawer(null)}><X size={20}/></button></div><div className="rc-drawer-scroll">{selectedRows.length===0&&<p>No trains in this category.</p>}{selectedRows.map(t=><article className="rc-train-card" key={t.trainId}><header><strong>{displayTrain(t.trainId)}</strong><button onClick={()=>selectTrain(t.trainId)}>{t.location?.[0]?.name??(t.state==='RUNNING'?'En route':t.state)}</button></header><div>{artFor(t.model.model.id)?<img className="rc-train-image" src={artFor(t.model.model.id)!} alt={t.model.name}/>:<div className="rc-train-image"><TrainFront size={48}/>{t.model.name}</div>}<div className="rc-card-row"><TrainFront/>{t.model.name.toUpperCase()}</div><div className="rc-card-row"><Wrench/> Wear <strong>{((10000-t.condition.conditionBps)/100).toFixed(2)}%</strong></div><button className="rc-detail" onClick={()=>{setSelected(t.trainId);openSub('service');}}>ALL DETAILS</button></div></article>)}</div>
 {row&&trainBucket(row.state)===drawer&&candidates.length>0&&<div className="rc-route-actions"><h2>ROUTE ACTIONS</h2><button className={'rc-primary-action'+(tutorial==='create'?' rc-teach-highlight':'')} disabled={!canAct} onClick={startPicker}>+ CREATE NEW ROUTE</button></div>}
 <button className="rc-drawer-handle" aria-label="Collapse train list" onClick={()=>setDrawer(null)}><ChevronLeft/></button>
 <div className="rc-drawer-tabs">{TABS.map(([id,label,Icon])=><button key={id} aria-pressed={drawer===id} onClick={()=>{setDrawer(id);const first=m?.rows.find(x=>trainBucket(x.state)===id);if(first)setSelected(first.trainId);}}><i>{m?.rows.filter(x=>trainBucket(x.state)===id).length??0}</i><Icon/>{label}</button>)}</div></aside>}
 {tutorial==='create'&&drawer&&candidates.length>0&&!picking&&<div className="rc-coach">Click to create new route</div>}
 {picking&&<section className="rc-panel" aria-label="Route selection"><h2>{chosen?'REVIEW ROUTE':'SELECT A DESTINATION ON THE MAP OR CLICK SUGGEST ROUTE'}</h2><div className="rc-mode"><span>PAX<TrainFront/></span><span>FREIGHT<Warehouse/></span></div><p>Passenger starter only. Freight selection pending.</p>
 {chosen?<><strong>{chosen.stations.map(s=>s.name).join(' → ')}</strong><p>{(chosen.route.distanceM/1000).toFixed(1)} km · {chosen.stations.length} stops · {Math.ceil(chosen.durationS/60)} sim min</p>{prepared&&<p>Route licence fee: {cash(prepared.fee)}</p>}{quote&&<><p>Expected revenue: {cash(quote.expectedRevenueMinor)}</p><p>Expected cost: {cash(quote.expectedCostMinor)} · reserve {cash(quote.reserveMinor)}</p></>}</>:<p>{candidates.length} configured destinations within current train range.</p>}
 <div className="rc-panel-actions"><button className="rc-cancel" disabled={busy} onClick={cancel}>CANCEL</button>{!chosen?<button disabled={!canAct||!candidates.length} onClick={()=>choose(candidates[0]!)}><Shuffle size={15}/> SUGGEST ROUTE</button>:prepared?<button disabled={busy} onClick={confirmLicence}>CONFIRM LICENCE</button>:quote?<button disabled={busy} onClick={depart}>DEPART</button>:<button disabled={!canAct} onClick={prepare}>PREPARE DEPARTURE</button>}</div></section>}
 {receipt&&<section className="rc-panel rc-summary" aria-label="Departure summary"><header><strong>{receipt.closure?'TRIP SUMMARY':'DEPARTURE SUMMARY'}</strong><button aria-label="Close departure summary" onClick={()=>setReceiptId('')}><X size={20}/></button></header><section><dl><div><dt>Departed</dt><dd>1</dd></div><div><dt>Train</dt><dd>{displayTrain(receipt.receipt.trainId)}</dd></div><div><dt>Expected revenue</dt><dd>{cash(receipt.receipt.quote.quote.expectedRevenueMinor)}</dd></div><div><dt>Expected cost</dt><dd>{cash(receipt.receipt.quote.quote.expectedCostMinor)}</dd></div></dl></section><h3>{receipt.revenue?'ACTUAL SALES':'SALES PENDING SETTLEMENT'}</h3><section><dl>{receipt.revenue?<><div><dt>Passenger revenue</dt><dd>{cash(receipt.revenue.passengerGrossMinor)}</dd></div><div><dt>Missed fares</dt><dd>{cash(receipt.revenue.unpaidFaceValueMinor)}</dd></div><div><dt>Net revenue</dt><dd>{cash(receipt.revenue.netRevenueMinor)}</dd></div></>:<div><dt>Actual revenue</dt><dd>Pending arrival</dd></div>}</dl></section><h3>ENERGY</h3><section><dl>{receipt.energy?.closed?<div><dt>Actual energy cost</dt><dd>{cash(receipt.energy.closed.totalCostMinor)}</dd></div>:receipt.receipt.quote.quote.energy.map(e=><div key={e.unit}><dt>Required {e.unit}</dt><dd>{e.quantity}</dd></div>)}</dl></section></section>}
 {mail&&<section className="rc-panel" aria-label="Notifications"><h2>Notifications</h2><p>{m?.trips.filter(t=>t.closure?.outcome==='settled').length??0} settled trips in saved history.</p><button onClick={()=>setMail(false)}>Close</button></section>}
 {settings&&<section className="rc-panel" aria-label="Game settings"><h2>Game settings</h2><p>Geographical map styles require approved offline map assets. No live map tiles installed.</p><button onClick={()=>{setSettings(false);setHelp(true);}}>Help</button> <button onClick={()=>{setSettings(false);onRecovery(false);}}>Save & recovery</button> <button onClick={()=>setSettings(false)}>Close</button></section>}
 {help&&<section className="rc-panel" aria-label="Tutorial help"><h2>How to play</h2><p>Choose a train, create a compatible route, review the actual quote and depart. The saved simulation clock advances trains automatically.</p><button onClick={()=>setHelp(false)}>Close</button></section>}
 {data?.view.catchupPending&&<div className="rc-game-error">Offline catch-up pending. <button onClick={()=>wake.current()}>Continue</button></div>}
 {error&&<div className="rc-game-error" role="alert"><button aria-label="Dismiss error" onClick={()=>setError('')}>×</button>{error}</div>}
 </main>;
}
