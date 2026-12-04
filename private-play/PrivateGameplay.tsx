import {useEffect,useMemo,useRef,useState} from 'react';
import {Fuel, Zap, Mail, Settings, Building2, ListChecks, Award, Warehouse, Landmark, Wrench, List, Shuffle} from 'lucide-react';
import type {GuestSession} from '../src/rail/guest';
import {bindRailwayLifecycle} from '../src/rail/offline/lifecycle';
import {boundedResearchGraph,projectMapTrain,type Management} from '../src/rail/map/projection';
import {RailwayFleetScreen} from '../src/ui/railway/FleetScreen';
import {RailwayFinanceScreen} from '../src/ui/railway/FinanceScreen';
import {confirmReviewed} from '../src/ui/railway/confirm-reviewed';
import {MissionChecklist} from './MissionChecklist';
import {ServicePanel} from './ServicePanel';
import {fleetBucket,serviceDestinations,destinationChoices,listedServiceChoices,percentStock,tutorialStep,type TrainBucket,type ServiceKind} from './gameplay-model.mjs';
import {FleetTrainDrawer} from './FleetTrainDrawer';
import {RouteTicketReview,DepartureReceiptPanel,type RouteTicketDraft} from './RouteTicketReview';
import {GeographicBackdrop,type GeographicStatus} from './GeographicBackdrop';
import {VerifiedTrainTween} from './VerifiedTrainTween';
import {EnergyMarketPanel} from './EnergyMarketPanel';
import {FinancePreview,SettingsOverlay} from './GameplayMenus';
import {MapControls} from './MapControls';
import {AtlasBackdrop,AtlasScale,AtlasSearch,AtlasTrackLegend,findAtlasRoute,useReferenceAtlas} from './ReferenceAtlas';
import {atlasProject} from '../src/rail/map/reference-atlas';
import {matchAtlasDispatch} from './atlas-dispatch';
import type {GraphStation} from '../src/rail/graph';
import {fitBounds,frameIndia,panCamera,zoomAround} from './camera-model.mjs';
import './gameplay.css';

type Data=Awaited<ReturnType<GuestSession['store']['management']>>;
type View=Data['view'];type Template=Management['templates'][number];
type Sub='checklist'|'shop'|'company'|'yard'|'energy'|'finance'|'service';
type Command={requestId:string;kind:string;input:unknown};
type Prepared={command:Command;cursor:{revision:number;tag:string};fee:string};
const cursor=(v:View)=>({revision:v.revision,tag:v.tag});
const key=()=> 'ui05:'+crypto.randomUUID();
const cash=(v:string)=>{const n=BigInt(v),abs=n<0n?-n:n;return (n<0n?'-':'')+'₹'+(abs/100n).toLocaleString('en-IN')+'.'+String(abs%100n).padStart(2,'0');};
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
const NAV=[['checklist','CHECKLIST',ListChecks],['shop','SHOP',Award],['company','COMPANY',Building2],['yard','YARD',Warehouse],['energy','FUEL/SPOT',Fuel],['finance','FINANCE',Landmark],['service','SERVICE',Wrench]] as const;
const displayTrain=(id:string)=>id.replace(/^trn-0*/,'TRAIN-');

export function PrivateGameplay({session,companyName,onReady,onError,onRecovery,onLogout}:{session:GuestSession;companyName:string;onReady:()=>void;onError:(e:unknown)=>void;onRecovery:(required:boolean)=>void;onLogout:()=>void}){
 const [data,setData]=useState<Data>(),[points,setPoints]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[drawer,setDrawer]=useState<TrainBucket|null>(null),[selected,setSelected]=useState(''),[sub,setSub]=useState<Sub|null>(null);
 const [starterSeen,setStarterSeen]=useState(false);
 const [showTrainDetail,setShowTrainDetail]=useState(false);
 const [trainMapSelection,setTrainMapSelection]=useState(false);
 const [followDispatchTab,setFollowDispatchTab]=useState(false);
 const [serviceKind,setServiceKind]=useState<ServiceKind>('passenger');
 const [variantStation,setVariantStation]=useState('');
 const [geography,setGeography]=useState<GeographicStatus>('loading');
 const [openingError,setOpeningError]=useState('');
 const [picking,setPicking]=useState(false),[target,setTarget]=useState(''),[prepared,setPrepared]=useState<Prepared|null>(null),[quoteId,setQuoteId]=useState(''),[receiptId,setReceiptId]=useState(''),[mail,setMail]=useState(false),[settings,setSettings]=useState(false),[showTracks,setShowTracks]=useState(true),[showLabels,setShowLabels]=useState(true);
 const [energyUnit,setEnergyUnit]=useState<'mL'|'Wh'>('mL');
 const [showTrains,setShowTrains]=useState(true);
 const mapStatus=useReferenceAtlas(),atlas=mapStatus.kind==='ready'?mapStatus.atlas:null;
 const [showCities,setShowCities]=useState(false),[showAdmin,setShowAdmin]=useState(true),[mapSearch,setMapSearch]=useState(false);
 const [atlasStart,setAtlasStart]=useState(''),[atlasEnd,setAtlasEnd]=useState('');
 const selectedAtlasStations=useMemo(()=>[atlasStart,atlasEnd].filter(Boolean),[atlasStart,atlasEnd]);
 const atlasRoute=useMemo(()=>atlas&&atlasStart&&atlasEnd?findAtlasRoute(atlas.graph,atlasStart,atlasEnd):null,[atlas,atlasStart,atlasEnd]);
 const [battery,setBattery]=useState(()=>{try{return localStorage.getItem('rc-map-battery')==='on';}catch{return false;}});
 const setBatterySaver=(value:boolean)=>{setBattery(value);try{localStorage.setItem('rc-map-battery',value?'on':'off');}catch{/* keep in session */}};
 const indiaFramed=useRef(false),zoomAnimation=useRef(0);
 const [panelRevision,setPanelRevision]=useState<number>();
 const activePanel=useRef(sub);activePanel.current=sub;
 const [camera,setCamera]=useState({x:0,y:0,zoom:1}),[size,setSize]=useState({w:390,h:844});
 const lock=useRef(false),active=useRef(true),generation=useRef(0),initial=useRef(false),ready=useRef(false),wake=useRef<()=>void>(()=>{});
 const plane=useRef<HTMLDivElement>(null),pointers=useRef(new Map<number,{x:number;y:number}>()),drag=useRef(false);
 const source=session.mapSource;
 const graph=useMemo(()=>source?boundedResearchGraph(source.graph,source.graph.graphSha256,source.scope==='PROVISIONAL_CORRIDOR_MAP'):null,[source]);
 // Coordinates are projected from the actual provisional graph, not invented terrain.
 const project=(p:readonly[number,number])=>[(p[0]-80)*100,(24-p[1])*100] as const;
 const line=(g:readonly(readonly[number,number])[])=>g.map((p,i)=>{const [x,y]=project(p);return(i?'L':'M')+x+' '+y;}).join(' ');
 const m=data?.management;
 const rowsById=useMemo(()=>new Map(m?.rows.map(t=>[t.trainId,t])),[m?.rows]);
 const row=rowsById.get(selected);
 const positions=useMemo(()=>source&&m?m.rows.map(r=>projectMapTrain(source.graph,r)):[],[source,m]);
 const starterPrompt=!!m&&!m.trips.length&&!starterSeen&&!drawer&&!picking&&positions.length===1?positions[0]?.trainId:undefined;
 const passenger=useMemo(()=>serviceDestinations(row,m?.templates??[],'passenger'),[row,m?.templates]);
 const freight=useMemo(()=>serviceDestinations(row,m?.templates??[],'freight'),[row,m?.templates]);
 const candidates=serviceKind==='freight'?freight:passenger;
 const choices=useMemo(()=>destinationChoices(candidates),[candidates]);
 const listedChoices=useMemo(()=>listedServiceChoices(candidates),[candidates]);
 const chosen=candidates.find(t=>t.id===target);
 const variants=listedChoices.filter(x=>x.template.stations.at(-1)?.id===variantStation);
 const activeVariants=variants.length>1?variants:null;
 const registered=m?.licensedRoutes?.routes.find(r=>r.routeId===chosen?.route.id);
 const offer=m?.quotes.find(o=>o.quote.quote.id===quoteId&&o.quote.quote.expiresAtSimS>m.simTimeS);
 const atlasDispatch=useMemo(()=>matchAtlasDispatch(atlas?.graph??null,source?.graph??null,atlasStart,atlasEnd,
   atlasRoute,{passenger,freight}),[atlas,source,atlasStart,atlasEnd,atlasRoute,passenger,freight]);
 const bucketFor=(train:Management['rows'][number])=>fleetBucket(train);
 const receipt=m?.trips.find(t=>t.receipt.tripId===receiptId);
 const tutorial=m?tutorialStep(m.trips):null;
 const canAct=!!data&&!data.view.recoveryRequired&&!!data.view.clock&&!data.view.catchupPending&&!busy;
 useEffect(()=>{
   if(followDispatchTab&&row){const tab=bucketFor(row);setDrawer(tab);if(tab==='station'||(tab==='yarded'&&(!row.tripId||row.state==='BLOCKED'||row.state==='OUT_OF_SERVICE')))setFollowDispatchTab(false);}
 },[followDispatchTab,row]);
 const load=async()=>{const g=++generation.current;const d=await session.store.management();if(active.current&&g===generation.current){if(d.view.recoveryRequired){onRecovery(true);return d;}setData(d);if(!initial.current){initial.current=true;const first=d.management.rows[0];if(first){setSelected(first.trainId);if(source){const pos=projectMapTrain(source.graph,first);const [x,y]=project(pos.coordinates);setCamera({x,y,zoom:1.7});}}}}return d;};
 const loadPoints=()=>session.store.progressionView().then(v=>{if(active.current)setPoints(v.earnedPoints??null);}).catch(()=>{if(active.current)setPoints(null);});
 useEffect(()=>{active.current=true;void load().catch(e=>{if(active.current){setOpeningError(errorText(e));onError(e);}});void loadPoints();return()=>{active.current=false;generation.current++;};},[session]);
 useEffect(()=>{
   if(!data||ready.current)return;
   if(!source||!graph){const cause=new Error('The installed railway map is unavailable. Your save has not been reset.');setOpeningError(cause.message);onError(cause);return;}
   const frame=requestAnimationFrame(()=>{ready.current=true;onReady();});
   return()=>cancelAnimationFrame(frame);
 },[data,source,graph,onReady,onError]);
 useEffect(()=>{let disposed=false,stop:(()=>Promise<void>)|undefined;void bindRailwayLifecycle(session.runner,{closeRunnerOnDispose:false,foregroundHeartbeatMs:5000,onProgress:v=>{if(disposed)return;if(v.recoveryRequired){onRecovery(true);return;}
   if(activePanel.current==='company'||activePanel.current==='shop'||activePanel.current==='yard'){setPanelRevision(v.revision);return;}
   void load().catch(e=>{if(!disposed)setError(errorText(e));});
 },onError:e=>{if(!disposed)setError(errorText(e));}}).then(b=>{if(disposed)void b.dispose();else{stop=b.dispose;wake.current=b.wake;}}).catch(e=>setError(errorText(e)));return()=>{disposed=true;wake.current=()=>{};void stop?.();};},[session]);
 useEffect(()=>{if(!plane.current)return;const el=plane.current;const measure=()=>{const viewport={w:el.clientWidth||390,h:el.clientHeight||844};setSize(viewport);if(indiaFramed.current)setCamera(frameIndia(viewport));};const observer=new ResizeObserver(measure);observer.observe(el);measure();return()=>observer.disconnect();},[sub,!!data]);
 const runAction=<T,>(fn:()=>Promise<T>)=>session.runner.runExclusive(fn,{synchronizeClock:true});
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await runAction(fn);}catch(e){setError(errorText(e)+' — saved state refreshed before any retry.');try{await load();}catch{}}finally{lock.current=false;setBusy(false);}};
 const cancel=()=>{if(busy)return;setPicking(false);setTarget('');setPrepared(null);setQuoteId('');setVariantStation('');};
 const selectTrain=(id:string,openDetail=true)=>{if(busy)return;const t=m?.rows.find(x=>x.trainId===id);if(!t)return;setStarterSeen(true);cancel();setFollowDispatchTab(false);setSelected(id);setDrawer(bucketFor(t));setTrainMapSelection(true);setMapSearch(false);setShowTrainDetail(openDetail);frameTrainChoices(t);};
 const closeDrawer=()=>{setTrainMapSelection(false);setDrawer(null);setFollowDispatchTab(false);setShowTrainDetail(false);};
 const showBucket=(bucket:TrainBucket)=>{setTrainMapSelection(false);setFollowDispatchTab(false);setDrawer(bucket);setShowTrainDetail(false);};
 const zoom=(f:number,anchor={x:size.w/2,y:size.h/2})=>{indiaFramed.current=false;setCamera(c=>zoomAround(c,f,anchor,size));};
 const stopZoom=()=>cancelAnimationFrame(zoomAnimation.current);
 useEffect(()=>()=>cancelAnimationFrame(zoomAnimation.current),[]);
 const zoomButton=(factor:number)=>{
  stopZoom();indiaFramed.current=false;
  const start=camera,anchor={x:size.w/2,y:size.h/2};
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){zoom(factor);return;}
  const from=performance.now();
  const animate=(now:number)=>{const t=Math.min(1,(now-from)/145);setCamera(zoomAround(start,Math.pow(factor,1-Math.pow(1-t,3)),anchor,size));if(t<1)zoomAnimation.current=requestAnimationFrame(animate);};
  zoomAnimation.current=requestAnimationFrame(animate);
 };
 const fitIndia=()=>{stopZoom();indiaFramed.current=true;setCamera(frameIndia(size));};
 const centerAtlas=(at:readonly[number,number])=>{
   stopZoom();indiaFramed.current=false;
   const start=camera,end={x:at[0],y:at[1],zoom:Math.max(camera.zoom,1.25)};
   if(matchMedia('(prefers-reduced-motion: reduce)').matches){setCamera(end);return;}
   const begin=performance.now();
   const advance=(time:number)=>{
    const f=Math.max(0,Math.min(1,(time-begin)/240)),g=1-(1-f)**3;
    setCamera(f===1?end:{x:start.x+(end.x-start.x)*g,y:start.y+(end.y-start.y)*g,zoom:start.zoom*(end.zoom/start.zoom)**g});
    if(f<1)zoomAnimation.current=requestAnimationFrame(advance);
   };
   zoomAnimation.current=requestAnimationFrame(advance);
 };
 const pickAtlas=(s:GraphStation)=>{
   centerAtlas(atlasProject(s.coordinates));
   if(!atlas){setMapSearch(false);return;}
   if(!atlasStart||atlasEnd||atlasStart===s.id){setAtlasStart(s.id);setAtlasEnd('');}else setAtlasEnd(s.id);
 };
 const clearAtlas=()=>{setAtlasStart('');setAtlasEnd('');};
 useEffect(()=>{
   if(!atlasRoute||atlasRoute.kind!=='route'||!atlasRoute.edges.length)return;
   let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
   for(const edge of atlasRoute.edges)for(const point of edge.geometry){
     const [x,y]=atlasProject(point);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
   }
   stopZoom();indiaFramed.current=false;
   setCamera(fitBounds({x:minX,y:minY,width:maxX-minX,height:maxY-minY},size,{top:size.h*.26,bottom:92,left:18,right:size.w*.18}));
 },[atlasRoute,size.w,size.h]);
 const fit=(routes:readonly Template[])=>{
  if(!source||!routes.length)return;
  const coords=routes.flatMap(t=>t.route.edgeIds.flatMap(id=>source.graph.edge(id).geometry.map(project)));
  if(!coords.length)return;
  const xs=coords.map(p=>p[0]),ys=coords.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  indiaFramed.current=false;
  setCamera(fitBounds({x:minX,y:minY,width:maxX-minX,height:maxY-minY},size,{top:size.h*.30,bottom:size.h*.10,left:20,right:size.w*.17}));
 };
 // Frame destinations in the unobstructed strip next to the existing fleet
 // drawer so selecting a train does not leave the only actionable dot under it.
 const frameTrainChoices=(train:Management['rows'][number])=>{
  const routes=serviceDestinations(train,m?.templates??[],'passenger');
  const available=routes.length?routes:serviceDestinations(train,m?.templates??[],'freight');
  const stops=[...destinationChoices(available).values()].flatMap(t=>{
   const station=graph?.stations.find(s=>s.id===t.stations.at(-1)?.id);
   return station?[project(station.coordinates)]:[];
  });
  if(!stops.length)return;
  const nearest=stops[0]!, xs=stops.map(p=>p[0]),ys=stops.map(p=>p[1]);
  const minX=Math.min(...xs),minY=Math.min(...ys);
  const left=Math.min(size.w*(size.w>size.h&&size.h<=500?.48:.68),520)+25;
  const right=Math.max(20,Math.min(85,size.w*.13));
  const w=size.w-left-right,h=size.h*.17;
  const zoom=Math.max(.08,Math.min(2,w/Math.max(1,Math.max(...xs)-minX),h/Math.max(1,Math.max(...ys)-minY)));
  const fits=w>35&&(Math.max(...xs)-minX)*zoom<=w&&(Math.max(...ys)-minY)*zoom<=h;
  stopZoom();indiaFramed.current=false;
  const nextZoom=fits?zoom:Math.max(.08,Math.min(camera.zoom,1.3));
  setCamera({
   x:(fits?(minX+Math.max(...xs))/2:nearest[0])+(size.w/2-(left+Math.max(w,30)/2))/nextZoom,
   y:(fits?(minY+Math.max(...ys))/2:nearest[1])+(size.h*.20)/nextZoom,zoom:nextZoom,
  });
 };
 const choose=(t:Template)=>{if(busy)return;setTarget(t.id);setPrepared(null);setQuoteId('');fit([t]);};
 const startPicker=()=>{if(!canAct||!row||(!passenger.length&&!freight.length))return;setReceiptId('');setPicking(true);closeDrawer();setTarget('');setPrepared(null);setQuoteId('');setVariantStation('');setServiceKind(passenger.length?'passenger':'freight');fit(passenger.length?passenger:freight);};
 const reviewAtlasService=()=>{
   if(!canAct||!atlasDispatch||!row)return;
   setMapSearch(false);startPicker();setServiceKind(atlasDispatch.kind);choose(atlasDispatch.template);
 };
 const switchService=(kind:ServiceKind)=>{if(busy)return;setServiceKind(kind);setTarget('');setPrepared(null);setQuoteId('');setVariantStation('');fit(kind==='freight'?freight:passenger);};
 const backToPicker=()=>{if(busy)return;setTarget('');setPrepared(null);setQuoteId('');fit(candidates);};
 const cancelPicker=()=>{cancel();if(row){selectTrain(row.trainId);setTrainMapSelection(false);}};
 async function executeChecked(cmd:Command,d:Data){const checked=await session.store.checkManagement(cmd,cursor(d.view));if(!checked.ok)throw Error(checked.reason);await session.store.execute(cmd,cursor(d.view));return load();}
 async function assignAndQuote(t:Template,trainId:string,d:Data,planFuture=false){
  let registry=d.management.licensedRoutes;if(!registry)throw Error('Route registry unavailable');
  let registered=registry.routes.find(x=>x.routeId===t.route.id);if(!registered)throw Error('Route licence missing');
  const previous=registry.assignments.find(a=>a.trainId===trainId);
  if(previous&&previous.routeId!==registered.routeId){const old=registry.routes.find(x=>x.routeId===previous.routeId);if(!old)throw Error('Previous route missing');d=await executeChecked({requestId:key(),kind:'licensed-route',input:{eventId:key(),type:'unassign',routeId:old.routeId,routeVersion:old.version,expectedRouteRevision:registry.revision,trainId}},d);registry=d.management.licensedRoutes!;registered=registry.routes.find(x=>x.routeId===t.route.id)!;}
  if(!registry.assignments.some(a=>a.trainId===trainId&&a.routeId===registered!.routeId))d=await executeChecked({requestId:key(),kind:'licensed-route',input:{eventId:key(),type:'assign',routeId:registered.routeId,routeVersion:registered.version,expectedRouteRevision:registry.revision,trainId}},d);
  const qid=key(),lead=planFuture?d.management.futureReservationMaxS:null;
  if(planFuture&&!lead)throw Error('Advance reservation is not enabled for this saved company.');
  await executeChecked({requestId:key(),kind:'quote',input:{quoteId:qid,trainId,templateId:t.id,...(lead?{plannedDepartureSimS:d.management.simTimeS+lead}:{})}},d);setQuoteId(qid);setPrepared(null);
 }
 const prepare=(draft:RouteTicketDraft)=>void run(async()=>{if(!chosen||!row)return;const d=await load();const current=d.management.rows.find(x=>x.trainId===row.trainId);const t=chosen.relocationYardId?d.management.templates.find(x=>x.id===chosen.id&&x.origin===current?.nodeId&&x.modelId===current?.model.model.id):
   serviceDestinations(current,d.management.templates,serviceKind).find(x=>x.id===chosen.id);if(!t||!current)throw Error('Route no longer eligible');const reg=d.management.licensedRoutes;if(!reg)throw Error('Route registry unavailable');
  if(reg.routes.some(x=>x.routeId===t.route.id)){await assignAndQuote(t,current.trainId,d);return;}
  const cmd={requestId:key(),kind:'licensed-route',input:{eventId:key(),type:'create',templateId:t.id,expectedRouteRevision:reg.revision,name:draft.name,color:draft.color,...(d.management.allowDynamicFares&&draft.fares.length?{fares:draft.fares}:{})}};
  const checked=await session.store.checkManagement(cmd,cursor(d.view));if(!checked.ok)throw Error(checked.reason);const fee=(checked.result as {feeMinor?:string}).feeMinor;if(typeof fee!=='string')throw Error('Exact licence fee unavailable');setPrepared({command:cmd,cursor:cursor(d.view),fee});
 });
 const confirmLicence=()=>void run(async()=>{
  if(!prepared||!chosen||!row)return;
  const d=await load(), result=await confirmReviewed(
   session.store,prepared.command,{cursor:prepared.cursor,result:{feeMinor:prepared.fee}},cursor(d.view),
   (before,after)=>before.feeMinor===after.feeMinor,session.runner.canRefreshReview,
  );
  if(result.kind==='review'){setPrepared({...prepared,cursor:result.cursor,fee:result.result.feeMinor});setError('The licence fee changed. Review the updated fee before confirming.');return;}
  setPrepared(null);await assignAndQuote(chosen,row.trainId,await load());
 });
 const prepareFuture=()=>void run(async()=>{
  if(!chosen||!row)return;
  const d=await load(),current=d.management.rows.find(x=>x.trainId===row.trainId);
  const t=serviceDestinations(current,d.management.templates,serviceKind).find(x=>x.id===chosen.id);
  if(!t||!current)throw Error('Route no longer eligible');
  await assignAndQuote(t,current.trainId,d,true);
 });
 const depart=()=>void run(async()=>{if(!quoteId||!row)return;const d=await load();const offer=d.management.quotes.find(o=>o.quote.quote.id===quoteId&&o.quote.quote.trainId===row.trainId);if(!offer||offer.quote.quote.expiresAtSimS<=d.management.simTimeS||(offer.quote.plannedDepartureSimS!==undefined&&offer.quote.plannedDepartureSimS<=d.management.simTimeS)){setQuoteId('');throw Error('Departure quote expired or is no longer valid. Prepare a new quote before departing.');}await executeChecked({requestId:key(),kind:'dispatch',input:{commandId:key(),quoteId}},d);const next=await load();const t=next.management.trips.find(x=>x.receipt.quoteId===quoteId);if(!t)throw Error('Departure receipt not found; inspect saved history');setReceiptId(t.receipt.tripId);setPicking(false);setTarget('');setQuoteId('');setPrepared(null);setShowTrainDetail(false);setDrawer('enroute');setFollowDispatchTab(true);});
 const seriesAction=(type:'register'|'cancel',repeatHours?:number,count?:number)=>void run(async()=>{
  if(!chosen||!row)return;
  const d=await load(),m=d.management;
  if(!m.futureReservationMaxS||!m.licensedRoutes)throw Error('Recurring reservations are unavailable for this saved company.');
  const existing=m.commercialSeries.find(x=>x.trainId===row.trainId&&x.status==='running');
  if(type==='cancel'){
   if(!existing)throw Error('No running service series for this train.');
   await executeChecked({requestId:key(),kind:'commercial-series',input:{type,seriesId:existing.seriesId}},d);return;
  }
  const reciprocal=m.templates.find(t=>t.origin===chosen.destination&&t.destination===chosen.origin&&t.modelId===chosen.modelId&&
   t.claims.some(c=>c.pricing.kind===(serviceKind==='freight'?'freight':'passenger'))&&m.licensedRoutes!.routes.some(r=>r.routeId===t.route.id));
  if(!reciprocal)throw Error('Licence the reciprocal commercial route before starting a recurring service.');
  await executeChecked({requestId:key(),kind:'commercial-series',input:{type,seriesId:key(),trainId:row.trainId,outboundTemplateId:chosen.id,inboundTemplateId:reciprocal.id,
    firstDepartureSimS:m.simTimeS+600,intervalS:Number(repeatHours)*3600,count}},d);
 });
 const cancelReservedTrip=()=>void run(async()=>{
  if(!receiptId)return;
  const d=await load(),trip=d.management.trips.find(x=>x.receipt.tripId===receiptId);
  const planned=trip?.receipt.quote.plannedDepartureSimS;
  if(!trip||trip.closure||planned===undefined||planned<=d.management.simTimeS)throw Error('The train is no longer waiting for its reserved departure.');
  await executeChecked({requestId:key(),kind:'cancel',input:{commandId:key(),tripId:receiptId}},d);
 });
 const changeParking=(action:'park'|'unpark')=>void run(async()=>{
  if(!row)return;
  const d=await load(),train=d.management.rows.find(t=>t.trainId===row.trainId);
  if(!train)throw Error('Selected train unavailable');
  const yard=d.management.yards.find(y=>y.owned&&y.nodeId===train.nodeId&&y.occupied<y.capacity&&y.baseOccupied<y.base.capacity);
  if(action==='park'&&!yard)throw Error('No space at an owned yard at the actual train location');
  const next=await executeChecked({requestId:key(),kind:'fleet',input:{commandId:key(),trainId:train.trainId,action,yardId:action==='park'?yard!.id:null}},d);
  const updated=next.management.rows.find(t=>t.trainId===train.trainId);
  if(updated){setFollowDispatchTab(false);setDrawer(fleetBucket(updated));}
 });
 const openSub=(s:Sub)=>{if(busy)return;setMapSearch(false);cancel();closeDrawer();setSub(s);};
 const openEnergy=(unit:'mL'|'Wh')=>{if(busy)return;setEnergyUnit(unit);openSub('energy');};
 const reviewSelected=(id:string)=>{if(!canAct||!m)return;const train=rowsById.get(id),p=serviceDestinations(train,m.templates,'passenger'),f=serviceDestinations(train,m.templates,'freight');if(!p.length&&!f.length)return;setSelected(id);setReceiptId('');setPicking(true);closeDrawer();setTarget('');setPrepared(null);setQuoteId('');setVariantStation('');setServiceKind(p.length?'passenger':'freight');fit(p.length?p:f);};
 const closeSub=()=>{setSub(null);void load().catch(e=>setError(errorText(e)));void loadPoints();};
 const displayedRoute=m?.trips.filter((t,i,all)=>!t.closure||(t.receipt.trainId===selected&&!all.slice(i+1).some(n=>n.receipt.trainId===selected))).slice(-12)??[];
 // Merely loading a company selects a train internally, but does not enter
 // station selection. Only explicit player intent reveals dispatchable stops.
 const mapChoices=useMemo(()=>{
  if(picking)return chosen?destinationChoices([chosen]):choices;
  return trainMapSelection&&drawer?destinationChoices(passenger.length?passenger:freight):null;
 },[picking,chosen,choices,trainMapSelection,drawer,passenger,freight]);
 const destinationStations=useMemo(()=>graph?.stations.flatMap(station=>{
  const template=mapChoices?.get(station.id);
  return template?[{station,template}]:[];
 })??[],[graph,mapChoices]);
 const stationLabels=useMemo(()=>{
  const labels=new Set<string>(),boxes:number[][]=[];
  if(!showLabels)return labels;
  for(const {station} of destinationStations){
   const [x,y]=project(station.coordinates),left=x*camera.zoom+10,top=y*camera.zoom-19;
   const right=left+Math.max(35,station.name.length*6.4)+5,bottom=top+16;
   if(boxes.some(box=>left<box[2]&&right>box[0]&&top<box[3]&&bottom>box[1]))continue;
   boxes.push([left,top,right,bottom]);labels.add(station.id);
  }
  return labels;
 },[showLabels,destinationStations,camera.zoom]);
 const pickDestination=(template:Template)=>{
  if(!canAct||chosen)return;
  if(!picking){if(!trainMapSelection||!drawer)return;startPicker();}
  const stop=template.stations.at(-1);
  const available=picking?candidates:passenger.length?passenger:freight;
  if(!stop)return;
  const group=available.filter(t=>t.stations.at(-1)?.id===stop.id);
  if(group.length>1){setVariantStation(stop.id);fit(group);return;}
  if(group.length===1){setVariantStation('');choose(group[0]!);}
 };
 const vb=[camera.x-size.w/2/camera.zoom,camera.y-size.h/2/camera.zoom,size.w/camera.zoom,size.h/camera.zoom].join(' ');
 const unit=1/camera.zoom;
 const parkYard=row&&m?.yards.find(y=>y.owned&&y.nodeId===row.nodeId&&y.occupied<y.capacity&&y.baseOccupied<y.base.capacity);
 const backdropBounds=useMemo(()=>({x:camera.x-size.w/2/camera.zoom,y:camera.y-size.h/2/camera.zoom,width:size.w/camera.zoom,height:size.h/camera.zoom}),[camera,size]);
 const fuel=percentStock(m?.inventory.find(i=>i.unit==='mL')),electric=percentStock(m?.inventory.find(i=>i.unit==='Wh'));
 if(!data||openingError)return <main className="rc-create" aria-label="Opening railway map" aria-busy={!openingError}>
   <section className="rc-recovery">{openingError?<><h1>Could not open the map</h1><p role="alert">{openingError}</p><button type="button" onClick={()=>location.reload()}>Retry opening saved company</button></>:<p role="status">Opening railway map…</p>}</section>
 </main>;
 if(sub==='shop'||sub==='yard')return <RailwayFleetScreen store={session.store} runSerialized={runAction} localClock={session.runner.canRefreshReview} revision={panelRevision} onExit={closeSub} initialSection={sub==='shop'?'catalog':'yard'}/>;
 if(sub==='company')return <RailwayFinanceScreen store={session.store} runSerialized={runAction} localClock={session.runner.canRefreshReview} revision={panelRevision} onExit={closeSub} initialSection="company"/>;
 return <main className="rc-game" data-fleet-open={drawer?true:undefined} data-welcome={starterPrompt?true:undefined} aria-label="Railway CEO gameplay" aria-busy={busy}>
 <div className="rc-map-plane" ref={plane}><svg role="img" aria-label={atlas?'Reviewed geographic railway atlas':geography==='ready'?'Geographic map with configured railway corridors':'Provisional railway corridor diagram'} viewBox={vb} onWheel={e=>{stopZoom();const r=e.currentTarget.getBoundingClientRect();zoom(Math.exp(-Math.max(-100,Math.min(100,e.deltaY))*.003),{x:e.clientX-r.left,y:e.clientY-r.top});}}
 onPointerDown={e=>{if(e.button!==0&&e.pointerType==='mouse')return;if(!pointers.current.size){drag.current=false;stopZoom();}pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});}}
 onPointerMove={e=>{
  const old=pointers.current.get(e.pointerId);if(!old)return;
  const dx=e.clientX-old.x,dy=e.clientY-old.y;if(Math.hypot(dx,dy)<2&&!drag.current)return;
  drag.current=true;indiaFramed.current=false;
  try{e.currentTarget.setPointerCapture(e.pointerId);}catch{/* pointer ended */}
  const other=[...pointers.current].find(([id])=>id!==e.pointerId)?.[1];
  const x=e.clientX,y=e.clientY;
  pointers.current.set(e.pointerId,{x,y});
  if(!other){setCamera(c=>panCamera(c,dx,dy));return;}
  const before=Math.hypot(old.x-other.x,old.y-other.y),after=Math.hypot(x-other.x,y-other.y),r=e.currentTarget.getBoundingClientRect();
  if(before>1&&after>1)setCamera(c=>panCamera(zoomAround(c,after/before,{x:(old.x+other.x)/2-r.left,y:(old.y+other.y)/2-r.top},size),dx/2,dy/2));
 }}
 onPointerUp={e=>pointers.current.delete(e.pointerId)} onPointerCancel={e=>pointers.current.delete(e.pointerId)} onLostPointerCapture={e=>pointers.current.delete(e.pointerId)}>
 <GeographicBackdrop bounds={backdropBounds} onStatus={setGeography}/>
 <AtlasBackdrop atlas={atlas} bounds={backdropBounds} zoom={camera.zoom} showCities={showCities} showAdmin={showAdmin}
   showTracks={showTracks} route={picking?null:atlasRoute} selected={selectedAtlasStations} showPreview={!picking&&!drawer} showStationNames={showLabels&&!picking&&!drawer}/>
 {showTracks&&source?.scope==='PROVISIONAL_CORRIDOR_MAP'&&mapChoices&&graph?.edges.map(e=><path data-configured-link key={e.id} d={line(e.geometry)} stroke="#56626c" opacity=".40" strokeDasharray={`${3*unit} ${3*unit}`} strokeWidth={1.25*unit} fill="none" pointerEvents="none"/>)}
 {showTracks&&displayedRoute.map(t=>{const path=m?.templates.find(x=>x.id===t.receipt.templateId);return path&&source?<g key={t.receipt.tripId} pointerEvents="none">{path.route.edgeIds.map((id,i)=><path key={i} d={line(source.graph.edge(id).geometry)} stroke={m?.licensedRoutes?.routes.find(r=>r.routeId===path.route.id)?.settings.color??'#9636a3'} strokeWidth={4.5*unit} strokeLinecap="round" fill="none"/>)}</g>:null;})}
 {chosen&&source&&<g>{chosen.route.edgeIds.map((id,i)=><path key={i} d={line(source.graph.edge(id).geometry)} stroke="#2575d8" strokeWidth={4*unit} fill="none" pointerEvents="none"/>)}</g>}
 {destinationStations.map(({station:s,template})=>{const [x,y]=project(s.coordinates),eligible=canAct&&!chosen;return <g key={s.id} data-destination-station={s.id} role={eligible?'button':undefined} tabIndex={eligible?0:undefined} aria-label={(chosen?'Selected destination ':'Destination ')+s.name} pointerEvents={eligible?undefined:'none'}
  onKeyDown={e=>{if(eligible&&(e.key==='Enter'||e.key===' ')){e.preventDefault();pickDestination(template);}}} onClick={()=>{if(!drag.current&&eligible)pickDestination(template);}}>
  {eligible&&<circle cx={x} cy={y} r={22*unit} fill="transparent"/>}<circle cx={x} cy={y} r={7.5*unit} fill={chosen?'#2575d8':'white'} stroke={chosen?'white':'#2575d8'} strokeWidth={2.7*unit}/>{stationLabels.has(s.id)&&<text data-destination-label x={drawer?x:x+10*unit} y={y-(drawer?12:6)*unit} textAnchor={drawer?'middle':'start'} fontSize={(drawer?9.5:11)*unit} strokeWidth={3*unit}>{s.name}</text>}</g>;})}
 {(showTrains||starterPrompt?positions:[]).map(t=>{const [x,y]=project(t.coordinates);return <g key={t.trainId} data-testid={'ui05-marker-'+t.trainId} data-x={x} data-y={y} role="button" tabIndex={0} aria-label={displayTrain(t.trainId)} onClick={()=>{if(!drag.current)selectTrain(t.trainId,tutorial!=='create');}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectTrain(t.trainId,tutorial!=='create');}}}>{source&&!battery&&<VerifiedTrainTween graph={source.graph} motion={rowsById.get(t.trainId)?.trip?.motion}/>}<circle cx={x} cy={y} r={22*unit} fill="transparent"/>{starterPrompt===t.trainId&&<path className="rc-starter-arrow" transform={'translate('+x+' '+y+') scale('+unit+')'} d="M0 19 9 29H4V39H-4V29H-9Z" fill="#c62f37" stroke="white" pointerEvents="none"/>}<circle cx={x} cy={y} r={13*unit} fill="white" stroke={t.state==='RUNNING'||t.state==='DWELL'?'#9636a3':'#377c3c'} strokeWidth={3*unit}/><g transform={'translate('+(x-7*unit)+' '+(y-6*unit)+') scale('+unit+')'} fill="#192044"><rect x="0" y="1" width="14" height="9" rx="3"/><circle cx="3" cy="11" r="2"/><circle cx="11" cy="11" r="2"/><rect x="9" y="3" width="3" height="3" fill="white"/></g></g>;})}
 {geography==='ready'&&!picking&&!drawer&&!mapSearch&&<AtlasScale bounds={backdropBounds} zoom={camera.zoom}/>}
 </svg></div>
 <header className="rc-hud"><div className="rc-hud-value"><small>ACCOUNT</small><strong>{m?cash(m.liquidity.availableCashMinor):'—'}</strong></div><div className="rc-hud-value"><small>POINTS</small><strong className="rc-points">{points??'—'}</strong></div><div className="rc-hud-spacer"/>
 <button className="rc-ring" style={{borderColor:'#167bd5',borderRightColor:fuel===null||fuel<75?'#8992ad':'#167bd5',borderBottomColor:fuel===null||fuel<50?'#8992ad':'#167bd5',borderLeftColor:fuel===null||fuel<25?'#8992ad':'#167bd5'}} aria-label={'Fuel inventory '+(fuel===null?'unavailable':fuel+'%')} onClick={()=>openEnergy('mL')}><Fuel/></button>
 <button className="rc-ring" style={{borderColor:'#e6b52e',borderRightColor:electric===null||electric<75?'#8992ad':'#e6b52e',borderBottomColor:electric===null||electric<50?'#8992ad':'#e6b52e',borderLeftColor:electric===null||electric<25?'#8992ad':'#e6b52e'}} aria-label={'Electricity inventory '+(electric===null?'unavailable':electric+'%')} onClick={()=>openEnergy('Wh')}><Zap/></button>
 <button aria-label="Notifications" onClick={()=>setMail(v=>!v)}><Mail/></button><button aria-label="Game settings" onClick={()=>setSettings(v=>!v)}><Settings/></button></header>
 <div className="rc-company-strip"><Building2 size={16}/><span>{companyName.toUpperCase()}</span><span style={{marginLeft:'auto'}}>{m?.governance.stage??'—'}</span></div>
 <div className="rc-map-note">{geography==='ready'?'Made with Natural Earth':geography==='loading'?'Loading local geographic tiles…':'Geographic tiles unavailable'}
 {atlas?<> · SoI boundaries · {source?.scope==='PROVISIONAL_CORRIDOR_MAP'?'Reference tracks only; this company uses configured game links · ':null}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a><br/>{showTracks&&<AtlasTrackLegend graph={atlas.graph}/>}</>:<> · current rail data not installed{showTracks&&camera.zoom<.65&&<><br/>Thin lines: historical rail overview</>}{showTracks&&mapChoices&&<><br/>Dashed: configured game links</>}</>}</div>
 {starterPrompt&&!mapSearch&&<div className="rc-coach rc-first-map-coach" role="status"><strong>Welcome to Railway CEO</strong><span>Tap your starter train on the map to begin.</span></div>}
 <nav className="rc-side-nav" aria-label="Game navigation">{NAV.map(([id,label,Icon])=><button key={id} className={id==='shop'?'rc-shop':undefined} disabled={busy} onClick={()=>id==='energy'?openEnergy('mL'):openSub(id)}><span className="rc-hex"><Icon/></span><span>{label}</span></button>)}</nav>
 {!drawer&&!picking&&<button className="rc-list-toggle" aria-label="Open train list" onClick={()=>{setStarterSeen(true);showBucket(row?bucketFor(row):'yarded');}}><List/></button>}
 {!drawer&&<MapControls zoom={camera.zoom} onZoom={zoomButton} onFrameIndia={fitIndia} tracksVisible={showTracks} onToggleTracks={()=>setShowTracks(v=>!v)} labelsVisible={showLabels} onToggleLabels={()=>setShowLabels(v=>!v)} trainsVisible={showTrains} onToggleTrains={()=>setShowTrains(v=>!v)}
   citiesVisible={showCities} onToggleCities={()=>setShowCities(v=>!v)}
   adminVisible={showAdmin} adminLayerLabel={atlas?"States, UTs and capitals":"Capital labels"} onToggleAdmin={()=>setShowAdmin(v=>!v)}
   onSearch={!picking?()=>setMapSearch(v=>!v):undefined}/>}
 {mapSearch&&!drawer&&!picking&&graph&&<AtlasSearch status={mapStatus} gameStations={graph.stations} route={atlasRoute}
   start={atlasStart} end={atlasEnd} onCenter={centerAtlas} onPick={pickAtlas}
   onClose={()=>setMapSearch(false)} onClear={clearAtlas} onReviewService={canAct&&atlasDispatch?reviewAtlasService:undefined}/>}
 {drawer&&m&&<FleetTrainDrawer management={m} bucket={drawer} selectedId={selected} detail={showTrainDetail} busy={busy} bucketFor={bucketFor} onBucket={showBucket}
   onSelect={selectTrain} onReviewSelected={reviewSelected} canReviewSelected={train=>canAct&&(serviceDestinations(train,m.templates,'passenger').length>0||serviceDestinations(train,m.templates,'freight').length>0)} onBack={()=>{setShowTrainDetail(false);setTrainMapSelection(false);}} onClose={closeDrawer}
   onCreateRoute={canAct&&(passenger.length>0||freight.length>0)?startPicker:undefined}
   onPark={canAct&&parkYard&&row&&!row.yardId&&['IDLE','ASSIGNED'].includes(row.state)?()=>changeParking('park'):undefined}
   onUnpark={canAct&&row?.state==='PARKED'&&row.maintenance.availability==='AVAILABLE'?()=>changeParking('unpark'):undefined}
   tutorial={tutorial==='create'}/>}
 {tutorial==='create'&&drawer&&!showTrainDetail&&(passenger.length>0||freight.length>0)&&!picking&&<div className="rc-coach">Click to create new route</div>}
 {drawer&&showTrainDetail&&row&&m&&canAct&&!picking&&m.templates.filter(t=>t.id.startsWith('industry-return-')&&t.origin===row.nodeId&&t.modelId===row.model.model.id&&['IDLE','ASSIGNED'].includes(row.state)).map(t=>
  <div className="rc-game-error rc-industry-return" key={t.id}><button type="button" onClick={()=>{setPicking(true);closeDrawer();choose(t);}}>REVIEW EMPTY RETURN TO {t.stations.at(-1)?.name}</button></div>)}
 {picking&&!chosen&&<section className="rc-panel rc-destination-panel" aria-label="Route selection"><h2>{activeVariants?activeVariants[0]!.template.stations.at(-1)?.name+': choose a service':'Select a destination on the map or suggest a route'}</h2>
  {!activeVariants&&<><div className="rc-mode" aria-label="Available service modes">
   {passenger.length>0&&<button type="button" aria-pressed={serviceKind==='passenger'} onClick={()=>switchService('passenger')}>PAX</button>}
   {freight.length>0&&<button type="button" aria-pressed={serviceKind==='freight'} onClick={()=>switchService('freight')}>FREIGHT</button>}
  </div>
  <p>{choices.size} verified service destinations{listedChoices.length>choices.size?' · '+listedChoices.length+' service variants':''} · {row&&'rangeM' in row.model.model?(row.model.model.rangeM/1000)+' km train range':'No powered unit range'}</p>
  <div className="rc-panel-actions"><button className="rc-cancel" disabled={busy} onClick={cancelPicker}>CANCEL</button>
   <button disabled={!canAct||!candidates.length} onClick={()=>pickDestination(candidates[0]!)}><Shuffle size={15}/> SUGGEST ROUTE</button></div></>}
  {activeVariants?<div aria-label="Services to selected destination" role="region">
   <div className="rc-destination-list">{activeVariants.map(({template,label,detail})=><button key={template.id} data-route-template={template.id} type="button" disabled={!canAct} onClick={()=>choose(template)}>{label}{detail&&<small>{detail}</small>}</button>)}</div>
   <button type="button" disabled={busy} onClick={()=>{setVariantStation('');fit(candidates);}}>Show all destinations</button>
  </div>:<details><summary>Choose a destination by name</summary><div className="rc-destination-list">
   {listedChoices.map(({template,label,detail})=><button key={template.id} data-route-template={template.id} type="button" disabled={!canAct} onClick={()=>{setVariantStation(template.stations.at(-1)?.id??'');choose(template);}}>{label}{detail&&<small>{detail}</small>}</button>)}
  </div></details>}
 </section>}
 {picking&&chosen&&row&&m&&<RouteTicketReview key={chosen.id} template={chosen} registered={registered} allowDynamicFares={m.allowDynamicFares} capacitySeats={row.model.model.capacitySeats} feeMinor={prepared?.fee} offer={offer} busy={busy} blocked={!canAct}
   availableCashMinor={m.liquidity.availableCashMinor} remainingDemand={m.passengerDemand[chosen.id]} onBack={backToPicker} onPreview={prepare} onConfirmLicence={confirmLicence} onDepart={depart} industry={m.industry}
   onPrepareFuture={registered&&!chosen.relocationYardId&&m.futureReservationMaxS?prepareFuture:undefined}
   series={m.commercialSeries.find(x=>x.trainId===row.trainId&&x.status==='running')??m.commercialSeries.filter(x=>x.trainId===row.trainId).at(-1)}
   onRegisterSeries={registered&&!chosen.relocationYardId&&m.futureReservationMaxS?(h,n)=>seriesAction('register',h,n):undefined}
   onCancelSeries={registered&&!chosen.relocationYardId&&m.futureReservationMaxS?()=>seriesAction('cancel'):undefined}/>}
 {receipt&&<DepartureReceiptPanel trip={receipt} stations={m?.templates.find(t=>t.id===receipt.receipt.templateId)?.stations} atSimS={m?.simTimeS} onCancelReservation={cancelReservedTrip} busy={busy} onClose={()=>setReceiptId('')}/>}
 {mail&&<section className="rc-panel" aria-label="Notifications"><h2>Notifications</h2><p>{m?.trips.filter(t=>t.closure?.outcome==='settled').length??0} settled trips in saved history.</p><button onClick={()=>setMail(false)}>Close</button></section>}
 {sub==='checklist'&&<MissionChecklist store={session.store} runSerialized={runAction} onExit={closeSub} revision={data.view.revision}/>}
 {sub==='service'&&m&&<ServicePanel store={session.store} runSerialized={runAction} localClock={session.runner.canRefreshReview} management={m} onRefresh={load} onClose={closeSub}
   blocked={data.view.recoveryRequired?'Recover your saved company first.':data.view.catchupPending?'Finish offline catch-up first.':!data.view.clock?'Waiting for the saved simulation clock.':undefined}/>}
 {sub==='energy'&&<EnergyMarketPanel store={session.store} runSerialized={runAction} localClock={session.runner.canRefreshReview} onClose={closeSub} initialUnit={energyUnit} revision={data.view.revision}/>}
 {sub==='finance'&&m&&<FinancePreview store={session.store} revision={data.view.revision} onClose={closeSub}/>}
 {settings&&<SettingsOverlay batterySaver={battery} onBatterySaver={setBatterySaver} onClose={()=>setSettings(false)} onLogout={onLogout} onRecovery={()=>{setSettings(false);onRecovery(false);}}/>}
 {data?.view.catchupPending&&<div className="rc-game-error">Offline catch-up pending. <button onClick={()=>wake.current()}>Continue</button></div>}
 {error&&<div className="rc-game-error" role="alert"><button aria-label="Dismiss error" onClick={()=>setError('')}>×</button>{error}</div>}
 </main>;
}
