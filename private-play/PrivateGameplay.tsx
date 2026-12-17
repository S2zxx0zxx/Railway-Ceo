import {routeEntryReason} from './fleet-route-entry';
import {JourneyMapOverlay} from './JourneyMapOverlay';
import {configuredSkippedCalls,journeyCalls,nextJourneyPass,mapRoutePath,previewJourneyCalls,projectMapCoord} from './journey-map-model';
import {licenceFor,licensedReturns,recurringRerouteBlocked} from './licensed-service-options';
import {isPlayableNetworkRevision} from '../src/rail/guest/playable-network';
import {RailTrackBackdrop,useRailTrackPack} from './RailTrackBackdrop';
import {SatelliteBackdrop} from './SatelliteBackdrop';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Fuel, Zap, Mail, Settings, Building2, ListChecks, Award, Warehouse, Landmark, Wrench, List, Shuffle, CalendarClock} from 'lucide-react';
import type {GuestSession} from '../src/rail/guest';
import {bindRailwayLifecycle} from '../src/rail/offline/lifecycle';
import {boundedResearchGraph,projectMapTrain,type Management} from '../src/rail/map/projection';
import {RailwayFleetScreen} from '../src/ui/railway/FleetScreen';
import {RailwayFinanceScreen} from '../src/ui/railway/FinanceScreen';
import {confirmReviewed} from '../src/ui/railway/confirm-reviewed';
import {MissionChecklist} from './MissionChecklist';
import {ServicePanel} from './ServicePanel';
import {fleetBucket,serviceDestinations,destinationChoices,listedServiceChoices,sharedDestinationPath,suggestPlayableRoute,tutorialStep,type TrainBucket,type ServiceKind} from './gameplay-model.mjs';
import {FleetTrainDrawer} from './FleetTrainDrawer';
import {RouteTicketReview,DepartureReceiptPanel,type RouteTicketDraft} from './RouteTicketReview';
import {GeographicBackdrop,type GeographicStatus} from './GeographicBackdrop';
import {VerifiedTrainTween} from './VerifiedTrainTween';
import {EnergyMarketPanel,amount} from './EnergyMarketPanel';
import {GameOverlay} from './GameOverlay';
import {SettingsOverlay} from './GameplayMenus';
import type {CompanyRulesControls} from './company-build-rules';
import {SchedulingPanel} from './SchedulingPanel';
import {MapControls} from './MapControls';
import {AtlasBackdrop,useReferenceAtlas} from './ReferenceAtlas';
import {showArchiveStations} from '../src/rail/map/station-archive';
import {fitBounds,frameIndia,panCamera,zoomAround} from './camera-model.mjs';
import './gameplay.css';
import './control-deck.css';
import {ServicePlanner,serviceOptions} from './ServicePlanner';
import './finco-control-theme.css';

type Data=Awaited<ReturnType<GuestSession['store']['management']>>;
type View=Data['view'];type Template=Management['templates'][number];
type Sub='checklist'|'shop'|'company'|'yard'|'energy'|'finance'|'service'|'schedule';
type Command={requestId:string;kind:string;input:unknown};
type Prepared={command:Command;cursor:{revision:number;tag:string};fee:string};
const cursor=(v:View)=>({revision:v.revision,tag:v.tag});
const key=()=> 'ui05:'+crypto.randomUUID();
const cash=(v:string)=>{const n=BigInt(v),abs=n<0n?-n:n;return (n<0n?'-':'')+'₹'+(abs/100n).toLocaleString('en-IN')+'.'+String(abs%100n).padStart(2,'0');};
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
const NAV=[['checklist','CHECKLIST',ListChecks],['shop','SHOP',Award],['company','COMPANY',Building2],['yard','YARD',Warehouse],['energy','FUEL/SPOT',Fuel],['finance','FINANCE',Landmark],['service','SERVICE',Wrench],['schedule','TIMETABLE',CalendarClock]] as const;
const displayTrain=(id:string)=>id.replace(/^trn-0*/,'TRAIN-');

function EnergyRing({stock,unit,open}:{stock?:Management['inventory'][number];unit:'mL'|'Wh';open:()=>void}){
 const percent=stock&&BigInt(stock.capacity)>0n?100*Number(stock.liveOnHand)/Number(stock.capacity):0;
 const display=unit==='mL'?'Fuel':'Electricity';
 const summary=display+' inventory '+(stock?amount(stock.liveOnHand,unit)+' of '+amount(stock.capacity,unit):'unavailable');
 return <button className="rc-ring" data-unit={unit} data-quantity={stock?.liveOnHand} aria-label={summary} title={summary} onClick={open}>
  <svg className="rc-ring-meter" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17.5" fill="none" stroke="#8992ad" strokeWidth="4"/>
   <circle cx="20" cy="20" r="17.5" fill="none" stroke={unit==='mL'?'#42aafe':'#f4cd42'} strokeWidth="4" pathLength="100" strokeDasharray={percent+' 100'} transform="rotate(-90 20 20)"/></svg>
  {unit==='mL'?<Fuel/>:<Zap/>}
 </button>;
}
export function PrivateGameplay({session,companyName,baseStationId,onReady,onError,onRecovery,onLogout,companyRules}:{session:GuestSession;companyName:string;baseStationId?:string;onReady:()=>void;onError:(e:unknown)=>void;onRecovery:(required:boolean)=>void;onLogout:()=>void;companyRules?:CompanyRulesControls}){
 const [data,setData]=useState<Data>(),[points,setPoints]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[drawer,setDrawer]=useState<TrainBucket|null>(null),[selected,setSelected]=useState(''),[sub,setSub]=useState<Sub|null>(null);
 const [starterSeen,setStarterSeen]=useState(false);
 const [showTrainDetail,setShowTrainDetail]=useState(false);
 const [followDispatchTab,setFollowDispatchTab]=useState(false);
 const [serviceKind,setServiceKind]=useState<ServiceKind>('passenger');
 const [variantStation,setVariantStation]=useState('');
 const [showRouteTicket,setShowRouteTicket]=useState(false);
 const [geography,setGeography]=useState<GeographicStatus>('loading');
 const [openingError,setOpeningError]=useState('');
 const [picking,setPicking]=useState(false),[target,setTarget]=useState(''),[prepared,setPrepared]=useState<Prepared|null>(null),[quoteId,setQuoteId]=useState(''),[receiptId,setReceiptId]=useState(''),[mail,setMail]=useState(false),[settings,setSettings]=useState(false),[showLabels,setShowLabels]=useState(true);
 const [energyUnit,setEnergyUnit]=useState<'mL'|'Wh'>('mL');
 const [showTrains,setShowTrains]=useState(true);
 const [followOnMap,setFollowOnMap]=useState(false),[showEligibleTracks,setShowEligibleTracks]=useState(false);
 const [satellite,setSatellite]=useState(false),[railLayer,setRailLayer]=useState(true);
 const [mapMode,setMapMode]=useState<'physical'|'satellite'|'terrain'>(()=>{
  try{const saved=localStorage.getItem('rc-map-view');if(saved==='physical'||saved==='terrain')return saved;}catch{/* Default view */}
  return 'satellite';
 });
 const chooseMapMode=(mode:typeof mapMode)=>{setMapMode(mode);try{localStorage.setItem('rc-map-view',mode);}catch{/* In-session view */}};
 const satelliteMode=mapMode==='satellite',lightTerrain=mapMode==='terrain';
 const trackPack=useRailTrackPack();
 const mapStatus=useReferenceAtlas(),atlas=mapStatus.kind==='ready'?mapStatus.atlas:null;
 const [showCities,setShowCities]=useState(true),[showAdmin,setShowAdmin]=useState(true);
 const [battery,setBattery]=useState(()=>{try{return localStorage.getItem('rc-map-battery')==='on';}catch{return false;}});
 const setBatterySaver=(value:boolean)=>{setBattery(value);try{localStorage.setItem('rc-map-battery',value?'on':'off');}catch{/* keep in session */}};
 const indiaFramed=useRef(true),zoomAnimation=useRef(0);
 const [panelRevision,setPanelRevision]=useState<number>();
 const activePanel=useRef(sub);activePanel.current=sub;
 const [camera,setCamera]=useState(()=>frameIndia({w:390,h:844})),[size,setSize]=useState({w:390,h:844});
 const lock=useRef(false),active=useRef(true),generation=useRef(0),initial=useRef(false),ready=useRef(false),wake=useRef<()=>void>(()=>{});
 const plane=useRef<HTMLDivElement>(null),pointers=useRef(new Map<number,{x:number;y:number}>()),drag=useRef(false);
 const source=session.mapSource;
 const graph=useMemo(()=>source?boundedResearchGraph(source.graph,source.graph.graphSha256,source.scope==='PROVISIONAL_CORRIDOR_MAP'):null,[source]);
 // Coordinates are projected from the actual provisional graph, not invented terrain.
 const project=projectMapCoord;
 const m=data?.management;
 const rowsById=useMemo(()=>new Map(m?.rows.map(t=>[t.trainId,t])),[m?.rows]);
 const row=rowsById.get(selected);
 const tripsById=useMemo(()=>new Map(m?.trips.filter(t=>!t.closure).map(t=>[t.receipt.tripId,t])),[m?.trips]);
 const activeTrip=row?.tripId&&['RUNNING','DWELL'].includes(row.state)?tripsById.get(row.tripId):undefined;
 const templateById=useMemo(()=>new Map(m?.templates.map(t=>[t.id,t])),[m?.templates]);
 const activeTemplate=activeTrip?templateById.get(activeTrip.receipt.templateId):undefined;
 const activeRoute=activeTrip?.receipt.quote.routeSnapshot;
 const activeColor=m?.licensedRoutes?.routes.find(r=>r.routeId===activeTemplate?.route.id)?.settings.color??'#973f87';
 const liveCalls=useMemo(()=>source&&activeRoute&&activeTemplate?
  journeyCalls(source.graph,activeTemplate.stations,activeRoute,row?.trip?.motion):[],[source,activeRoute,activeTemplate,row?.trip?.motion]);
 const nextPass=useMemo(()=>source&&activeRoute?nextJourneyPass(source.graph,activeRoute,row?.trip?.motion,liveCalls):undefined,
  [source,activeRoute,row?.trip?.motion,liveCalls]);
 const simulationRate=isPlayableNetworkRevision(companyRules?.choice.playableNetworkRevision)?data?.view.clock?.policy.simSecondsPerWallSecond:undefined;
 const trainRangeM=row&&'rangeM' in row.model.model?row.model.model.rangeM:undefined;
 const positions=useMemo(()=>source&&m?m.rows.map(r=>projectMapTrain(source.graph,r)):[],[source,m]);
 const selectedPosition=positions.find(t=>t.trainId===selected);
 useEffect(()=>{
  if(!followOnMap||!activeTrip||!selectedPosition||drawer||picking)return;
  const [x,y]=project(selectedPosition.coordinates);
  indiaFramed.current=false;setCamera(c=>({...c,x,y}));
 },[followOnMap,activeTrip,selectedPosition,drawer,picking]);
 useEffect(()=>{setFollowOnMap(false);},[selected]);
 const starterPrompt=!!m&&!m.trips.length&&!starterSeen&&!drawer&&!picking&&positions.length===1?positions[0]?.trainId:undefined;
 const passenger=useMemo(()=>serviceDestinations(row,m?.templates??[],'passenger'),[row,m?.templates]);
 const freight=useMemo(()=>serviceDestinations(row,m?.templates??[],'freight'),[row,m?.templates]);
 const candidates=serviceKind==='freight'?freight:passenger;
 const choices=useMemo(()=>destinationChoices(candidates),[candidates]);
 const listedChoices=useMemo(()=>listedServiceChoices(candidates),[candidates]);
 const chosen=candidates.find(t=>t.id===target);
 const [routeQuery,setRouteQuery]=useState('');
 const visibleRoutes=useMemo(()=>{
  const term=routeQuery.trim().toLowerCase();
  if(!term)return listedChoices;
  return listedChoices.filter(({template,label,detail})=>
    [label,detail,...template.stations.slice(1).flatMap(s=>[s.name,s.id.slice(2)])]
     .some(value=>value.toLowerCase().includes(term)));
 },[listedChoices,routeQuery]);
 const editable=useMemo(()=>chosen&&!showRouteTicket&&serviceKind==='passenger'&&chosen.risks.some(r=>r.id==='service-pattern')
   ?serviceOptions(chosen,candidates):undefined,[chosen,showRouteTicket,serviceKind,candidates]);
 const previewCalls=useMemo(()=>source&&chosen?previewJourneyCalls(source.graph,chosen.stations,chosen.route.edgeIds):[],[source,chosen]);
 const eligibleTrackPath=useMemo(()=>source&&showEligibleTracks?mapRoutePath(source.graph,[...new Set(candidates.flatMap(t=>t.route.edgeIds))]):'', [source,candidates,showEligibleTracks]);
 const variants=listedChoices.filter(x=>x.template.stations.at(-1)?.id===variantStation);
 const activeVariants=variants.length>1?variants:null;
 const registered=m&&chosen?licenceFor(m,chosen):undefined;
 const licenceConflict=!!chosen&&!registered&&!!m?.licensedRoutes?.routes.some(r=>r.routeId===chosen.route.id);
 const offer=m?.quotes.find(o=>o.quote.quote.id===quoteId&&o.quote.quote.expiresAtSimS>m.simTimeS);
 const bucketFor=(train:Management['rows'][number])=>fleetBucket(train);
 const receipt=m?.trips.find(t=>t.receipt.tripId===receiptId);
 const tutorial=m?tutorialStep(m.trips):null;
 const canAct=!!data&&!data.view.recoveryRequired&&!!data.view.clock&&!data.view.catchupPending&&!busy;
 const companyCanDispatch=m?.governance.stage!=='LIQUIDATION'&&m?.governance.stage!=='RESTART_AUTHORIZED';
 const routeBlockReason=routeEntryReason(row,{hasRoutes:passenger.length>0||freight.length>0,clockReady:!!data?.view.clock,
   catchupPending:data?.view.catchupPending??false,recoveryRequired:data?.view.recoveryRequired??false,busy,companyStage:m?.governance.stage});
 useEffect(()=>{
   // Track the selected locomotive across lifecycle-driven bucket changes only
   // when its details are open. Leave a manually selected fleet tab unchanged.
   if(drawer&&showTrainDetail&&row&&!followDispatchTab){
     const actual=fleetBucket(row);
     if(actual!==drawer)setDrawer(actual);
   }
 },[drawer,showTrainDetail,row,followDispatchTab]);
 useEffect(()=>{
   if(followDispatchTab&&row){const tab=bucketFor(row);setDrawer(tab);if(tab==='station'||(tab==='yarded'&&(!row.tripId||row.state==='BLOCKED'||row.state==='OUT_OF_SERVICE')))setFollowDispatchTab(false);}
 },[followDispatchTab,row]);
 const load=async()=>{const g=++generation.current;const d=await session.store.management();if(active.current&&g===generation.current){if(d.view.recoveryRequired){onRecovery(true);return d;}setData(d);if(!initial.current){initial.current=true;const first=d.management.rows[0];if(first)setSelected(first.trainId);}}return d;};
 const loadPoints=()=>session.store.progressionView().then(v=>{if(active.current)setPoints(v.earnedPoints??null);}).catch(()=>{if(active.current)setPoints(null);});
 useEffect(()=>{active.current=true;void load().catch(e=>{if(active.current){setOpeningError(errorText(e));onError(e);}});void loadPoints();return()=>{active.current=false;generation.current++;};},[session]);
 useEffect(()=>{
   if(!data||ready.current)return;
   if(!source||!graph){const cause=new Error('The installed railway map is unavailable. Your save has not been reset.');setOpeningError(cause.message);onError(cause);return;}
   const frame=requestAnimationFrame(()=>{ready.current=true;onReady();});
   return()=>cancelAnimationFrame(frame);
 },[data,source,graph,onReady,onError]);
 useEffect(()=>{let disposed=false,stop:(()=>Promise<void>)|undefined;void bindRailwayLifecycle(session.runner,{closeRunnerOnDispose:false,foregroundHeartbeatMs:5000,onProgress:v=>{if(disposed)return;if(v.recoveryRequired){onRecovery(true);return;}
   if(activePanel.current==='company'||activePanel.current==='finance'||activePanel.current==='shop'||activePanel.current==='yard'){setPanelRevision(v.revision);return;}
   void load().catch(e=>{if(!disposed)setError(errorText(e));});
 },onError:e=>{if(!disposed)setError(errorText(e));}}).then(b=>{if(disposed)void b.dispose();else{stop=b.dispose;wake.current=b.wake;}}).catch(e=>setError(errorText(e)));return()=>{disposed=true;wake.current=()=>{};void stop?.();};},[session]);
 useEffect(()=>{if(!plane.current)return;const el=plane.current;const measure=()=>{const viewport={w:el.clientWidth||390,h:el.clientHeight||844};setSize(viewport);if(indiaFramed.current)setCamera(frameIndia(viewport));};const observer=new ResizeObserver(measure);observer.observe(el);measure();return()=>observer.disconnect();},[!!data]);
 const liveDeparture=m?.rows.some(r=>r.state==='RUNNING'||r.state==='DWELL'||r.state==='ARRIVED')??false;
 useEffect(()=>{
  if(!liveDeparture)return;
  const pulse=window.setInterval(()=>{if(document.visibilityState==='visible'&&!lock.current)wake.current();},1000);
  return()=>window.clearInterval(pulse);
 },[liveDeparture]);
 const runAction=<T,>(fn:()=>Promise<T>)=>session.runner.runExclusive(fn,{synchronizeClock:true});
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await runAction(fn);}catch(e){setError(errorText(e)+' — saved state refreshed before any retry.');try{await load();}catch{}}finally{lock.current=false;setBusy(false);}};
 const cancel=()=>{if(busy)return;setShowRouteTicket(false);setPicking(false);setTarget('');setPrepared(null);setQuoteId('');setVariantStation('');};
 const selectTrain=(id:string,openDetail=true)=>{if(busy)return;const t=m?.rows.find(x=>x.trainId===id);if(!t)return;setStarterSeen(true);cancel();setFollowDispatchTab(false);setSelected(id);setDrawer(bucketFor(t));setShowTrainDetail(openDetail);};
 const closeDrawer=()=>{setDrawer(null);setFollowDispatchTab(false);setShowTrainDetail(false);};
 const showBucket=(bucket:TrainBucket)=>{setFollowDispatchTab(false);setDrawer(bucket);setShowTrainDetail(false);};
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
 const locateSelected=()=>{if(!selectedPosition)return;setShowTrains(true);setFollowOnMap(false);closeDrawer();stopZoom();indiaFramed.current=false;
  const [x,y]=project(selectedPosition.coordinates);setCamera(c=>({x,y,zoom:Math.max(c.zoom,1.25)}));};
 const fitIndia=()=>{setFollowOnMap(false);stopZoom();indiaFramed.current=true;setCamera(frameIndia(size));};
 const fit=(routes:readonly Template[])=>{
  if(!source||!routes.length)return;
  const coords=routes.flatMap(t=>t.route.edgeIds.flatMap(id=>source.graph.edge(id).geometry.map(project)));
  if(!coords.length)return;
  const xs=coords.map(p=>p[0]),ys=coords.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  indiaFramed.current=false;
  setCamera(fitBounds({x:minX,y:minY,width:maxX-minX,height:maxY-minY},size,{top:size.h*.30,bottom:size.h*.10,left:20,right:Math.max(80,Math.min(size.w*.17,116))+10}));
 };
 const choose=(t:Template,refit=true)=>{if(busy)return;setShowRouteTicket(false);setTarget(t.id);setPrepared(null);setQuoteId('');if(refit)fit([t]);};
 const startPicker=()=>{if(!canAct||!companyCanDispatch||!row||(!passenger.length&&!freight.length))return;setReceiptId('');setPicking(true);setRouteQuery('');closeDrawer();setTarget('');setPrepared(null);setQuoteId('');setVariantStation('');setServiceKind(passenger.length?'passenger':'freight');fit(passenger.length?passenger:freight);};
 const switchService=(kind:ServiceKind)=>{if(busy)return;setRouteQuery('');setServiceKind(kind);setTarget('');setPrepared(null);setQuoteId('');setVariantStation('');fit(kind==='freight'?freight:passenger);};
 const backToPicker=()=>{if(busy)return;setShowRouteTicket(false);setTarget('');setPrepared(null);setQuoteId('');setVariantStation('');fit(candidates);};
 const backToSelectedRoute=()=>{if(busy)return;setShowRouteTicket(false);setPrepared(null);setQuoteId('');};
 const cancelPicker=()=>{cancel();if(row)selectTrain(row.trainId);};
 async function executeChecked(cmd:Command,d:Data){const checked=await session.store.checkManagement(cmd,cursor(d.view));if(!checked.ok)throw Error(checked.reason);await session.store.execute(cmd,cursor(d.view));return load();}
 async function assignAndQuote(t:Template,trainId:string,d:Data,planFuture=false){
  const registry=d.management.licensedRoutes;if(!registry)throw Error('Route registry unavailable');
  const registered=licenceFor(d.management,t);if(!registered)throw Error('Licence missing for this train model and route');
  const previous=registry.assignments.find(a=>a.trainId===trainId);
  if(previous?.routeId!==registered.routeId){
   const assignment=previous?{type:'reroute',previousRouteId:previous.routeId}:{type:'assign'};
   d=await executeChecked({requestId:key(),kind:'licensed-route',input:{...assignment,eventId:key(),routeId:registered.routeId,
     routeVersion:registered.version,expectedRouteRevision:registry.revision,trainId}},d);
  }
  const qid=key(),lead=planFuture?d.management.futureReservationMaxS:null;
  if(planFuture&&!lead)throw Error('Advance reservation is not enabled for this saved company.');
  await executeChecked({requestId:key(),kind:'quote',input:{quoteId:qid,trainId,templateId:t.id,...(lead?{plannedDepartureSimS:d.management.simTimeS+lead}:{})}},d);setQuoteId(qid);setPrepared(null);
 }
 const prepare=(draft:RouteTicketDraft)=>void run(async()=>{if(!chosen||!row)return;const d=await load();const current=d.management.rows.find(x=>x.trainId===row.trainId);const t=chosen.relocationYardId?d.management.templates.find(x=>x.id===chosen.id&&x.origin===current?.nodeId&&x.modelId===current?.model.model.id):
   serviceDestinations(current,d.management.templates,serviceKind).find(x=>x.id===chosen.id);if(!t||!current)throw Error('Route no longer eligible');const reg=d.management.licensedRoutes;if(!reg)throw Error('Route registry unavailable');
  if(recurringRerouteBlocked(d.management,current.trainId,t))throw Error('Stop future repeats before switching routes.');
  if(licenceFor(d.management,t)){await assignAndQuote(t,current.trainId,d);return;}
  if(reg.routes.some(x=>x.routeId===t.route.id))throw Error('This saved licence belongs to another train model. Choose a different route.');
  const cmd={requestId:key(),kind:'licensed-route',input:{eventId:key(),type:'create',templateId:t.id,expectedRouteRevision:reg.revision,name:draft.name,color:draft.color,...(d.management.allowDynamicFares&&draft.fares.length?{fares:draft.fares}:{})}};
  const checked=await session.store.checkManagement(cmd,cursor(d.view));if(!checked.ok)throw Error(checked.reason);const fee=(checked.result as {feeMinor?:string}).feeMinor;if(typeof fee!=='string')throw Error('Exact licence fee unavailable');setPrepared({command:cmd,cursor:cursor(d.view),fee});
 });
 const confirmLicence=()=>void run(async()=>{
  if(!prepared||!chosen||!row)return;
  const d=await load();
  const current=d.management.rows.find(x=>x.trainId===row.trainId);
  if(!current||current.tripId||current.nodeId!==chosen.origin||current.model.model.id!==chosen.modelId)
    throw Error('Train unavailable at this origin. Review the route again.');
  if(recurringRerouteBlocked(d.management,current.trainId,chosen))throw Error('Stop future repeats before switching routes.');
  const result=await confirmReviewed(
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
 const seriesAction=(type:'register'|'cancel',repeatHours?:number,count?:number,returnId?:string)=>void run(async()=>{
  if(!chosen||!row)return;
  const d=await load(),m=d.management;
  if(!m.futureReservationMaxS||!m.licensedRoutes)throw Error('Recurring reservations are unavailable for this saved company.');
  const existing=m.commercialSeries.find(x=>x.trainId===row.trainId&&x.status==='running');
  if(type==='cancel'){
   if(!existing)throw Error('No running service series for this train.');
   await executeChecked({requestId:key(),kind:'commercial-series',input:{type,seriesId:existing.seriesId}},d);return;
  }
  const outbound=m.templates.find(t=>t.id===chosen.id);
  const reciprocal=outbound&&licensedReturns(m,outbound,serviceKind==='freight'?'freight':'passenger').find(t=>t.id===returnId);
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
 const openSub=(s:Sub)=>{if(busy)return;cancel();closeDrawer();setMail(false);setSettings(false);setSub(s);};
 const energyFromFinance=useRef(false);
 const openEnergy=(unit:'mL'|'Wh',fromFinance=false)=>{if(busy)return;energyFromFinance.current=fromFinance;setEnergyUnit(unit);openSub('energy');};
 const reviewSelected=(id:string)=>{if(!canAct||!companyCanDispatch||!m)return;const train=rowsById.get(id),p=serviceDestinations(train,m.templates,'passenger'),f=serviceDestinations(train,m.templates,'freight');if(!p.length&&!f.length)return;setSelected(id);setReceiptId('');setPicking(true);setRouteQuery('');closeDrawer();setTarget('');setPrepared(null);setQuoteId('');setVariantStation('');setServiceKind(p.length?'passenger':'freight');fit(p.length?p:f);};
 const closeSub=()=>{setSub(null);void load().catch(e=>setError(errorText(e)));void loadPoints();};
 // Route lines are not a basemap layer. Show one actual path only after
 // the player has chosen a destination and knows which rail geometry applies.
 const focusStop=(i:number)=>{const call=previewCalls[i];if(!call)return;const [x,y]=project(call.coordinate);stopZoom();indiaFramed.current=false;setCamera(c=>({x,y,zoom:Math.max(c.zoom,1.25)}));};
 const selectedPath=picking?(chosen??sharedDestinationPath(activeVariants?.map(v=>v.template)??[])):undefined;
 const mapChoices=useMemo(()=>{
  if(!picking)return null;
  if(chosen)return null; // The explicitly selected itinerary draws its own terminus.
  if(variantStation){
   const match=choices.get(variantStation);
   return match?destinationChoices([match]):null;
  }
  return choices;
 },[picking,chosen,choices,variantStation]);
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
  if(!canAct||!picking||chosen)return;
  const stop=template.stations.at(-1);
  const available=candidates;
  if(!stop)return;
  const group=available.filter(t=>t.stations.at(-1)?.id===stop.id);
  if(group.length>1){setVariantStation(stop.id);fit(group);return;}
  if(group.length===1){setVariantStation('');choose(group[0]!);}
 };
 const vb=[camera.x-size.w/2/camera.zoom,camera.y-size.h/2/camera.zoom,size.w/camera.zoom,size.h/camera.zoom].join(' ');
 const unit=1/camera.zoom;
 const parkYard=row&&m?.yards.find(y=>y.owned&&y.nodeId===row.nodeId&&y.occupied<y.capacity&&y.baseOccupied<y.base.capacity);
 const backdropBounds=useMemo(()=>({x:camera.x-size.w/2/camera.zoom,y:camera.y-size.h/2/camera.zoom,width:size.w/camera.zoom,height:size.h/camera.zoom}),[camera,size]);
 const markerPoints=useMemo(()=>[
  ...(showTrains||starterPrompt?positions.map(t=>project(t.coordinates)):[]),
  ...destinationStations.map(({station})=>project(station.coordinates)),
  ...(picking?previewCalls:liveCalls).map(call=>project(call.coordinate)),
 ],[positions,showTrains,starterPrompt,destinationStations,picking,previewCalls,liveCalls]);
 if(!data||openingError)return <main className="rc-create" aria-label="Opening railway map" aria-busy={!openingError}>
   <section className="rc-recovery">{openingError?<><h1>Could not open the map</h1><p role="alert">{openingError}</p><button type="button" onClick={()=>location.reload()}>Retry opening saved company</button></>:<p role="status">Opening railway map…</p>}</section>
 </main>;
 const deckOpen=sub==='finance'||sub==='company'||sub==='yard'||sub==='shop';
 return <main className="rc-game" inert={deckOpen} data-fleet-open={drawer?true:undefined} data-welcome={starterPrompt?true:undefined} aria-label="Railway CEO gameplay" aria-busy={busy}>
 <div className="rc-map-plane" data-satellite={satellite&&satelliteMode?true:undefined} ref={plane}><svg role="img" aria-label={atlas?'Reviewed geographic railway atlas':geography==='ready'?'Geographic railway map':'Railway map'} viewBox={vb} onWheel={e=>{stopZoom();const r=e.currentTarget.getBoundingClientRect();zoom(Math.exp(-Math.max(-100,Math.min(100,e.deltaY))*.003),{x:e.clientX-r.left,y:e.clientY-r.top});}}
 onPointerDown={e=>{if(e.button!==0&&e.pointerType==='mouse')return;if(!pointers.current.size){drag.current=false;stopZoom();}pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});}}
 onPointerMove={e=>{
  const old=pointers.current.get(e.pointerId);if(!old)return;
  const dx=e.clientX-old.x,dy=e.clientY-old.y;if(Math.hypot(dx,dy)<2&&!drag.current)return;
  drag.current=true;indiaFramed.current=false;
  try{e.currentTarget.setPointerCapture(e.pointerId);}catch{/* pointer ended */}
  const other=[...pointers.current].find(([id])=>id!==e.pointerId)?.[1];
  const x=e.clientX,y=e.clientY;
  pointers.current.set(e.pointerId,{x,y});
  if(!other){if(drag.current)setFollowOnMap(false);setCamera(c=>panCamera(c,dx,dy));return;}
  const before=Math.hypot(old.x-other.x,old.y-other.y),after=Math.hypot(x-other.x,y-other.y),r=e.currentTarget.getBoundingClientRect();
  if(before>1&&after>1)setCamera(c=>panCamera(zoomAround(c,after/before,{x:(old.x+other.x)/2-r.left,y:(old.y+other.y)/2-r.top},size),dx/2,dy/2));
 }}
 onPointerUp={e=>pointers.current.delete(e.pointerId)} onPointerCancel={e=>pointers.current.delete(e.pointerId)} onLostPointerCapture={e=>pointers.current.delete(e.pointerId)}>
 <GeographicBackdrop bounds={backdropBounds} onStatus={setGeography}/>
 <SatelliteBackdrop bounds={backdropBounds} zoom={camera.zoom} onStatus={setSatellite} visible={satelliteMode||lightTerrain} lightTerrain={lightTerrain}/>
 {trackPack&&satelliteMode&&satellite&&railLayer&&!picking&&<RailTrackBackdrop pack={trackPack} bounds={backdropBounds} zoom={camera.zoom}/>}
 <AtlasBackdrop atlas={atlas} bounds={backdropBounds} zoom={camera.zoom} showCities={showCities} showAdmin={showAdmin}
   showTracks={false} route={null} selected={[]} showPreview={false} showStationNames={showLabels&&!picking&&!drawer&&!activeTrip} markerPoints={markerPoints}/>
 {picking&&!selectedPath&&eligibleTrackPath&&<path aria-hidden="true" data-eligible-track-preview d={eligibleTrackPath} stroke="#2774b1"
  strokeOpacity={.62} strokeWidth={1.65*unit} strokeLinecap="round" strokeLinejoin="round" fill="none" pointerEvents="none"/>}
 {selectedPath&&source&&<JourneyMapOverlay graph={source.graph} edges={selectedPath.route.edgeIds} calls={previewCalls} zoom={camera.zoom} showLabels={showLabels}
   id={selectedPath.route.id} previewDistance={selectedPath.route.distanceM} color="#2575d8" active={false}/>}
 {!picking&&activeRoute&&activeTrip&&source&&<JourneyMapOverlay graph={source.graph} edges={activeRoute.route.edgeIds} calls={liveCalls}
  zoom={camera.zoom} showLabels={showLabels} active id={activeTrip.receipt.tripId} color={activeColor}/>}
 {editable&&source&&editable.intermediate.map(stop=>{
   const option=editable.toggle(stop.id);
   if(!option)return null;
   const [x,y]=project(source.graph.station(stop.id).coordinates),included=editable.chosen.has(stop.id);
   const toggle=()=>{if(canAct)choose(option,false);};
   return <g key={stop.id} role="button" tabIndex={canAct?0:-1} aria-disabled={!canAct} aria-pressed={included}
     aria-label={'Stop at '+stop.name} data-stop-toggle={stop.id} transform={`translate(${x} ${y}) scale(${unit})`}
     onClick={()=>{if(!drag.current)toggle();}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle();}}}>
     <circle r={19} fill="transparent"/>
     <circle r={8} stroke="#fff" strokeWidth={2} fill={included?'#176c48':'#23436a'}/>
     <path d={included?'M -4 0 L -1 3 L 4 -3':'M -4 0 H 4 M 0 -4 V 4'} stroke="white" strokeWidth={1.8} fill="none" strokeLinecap="round"/>
   </g>;
 })}
 {destinationStations.map(({station:s,template})=>{
  const [x,y]=project(s.coordinates),marked=!!chosen||s.id===variantStation,eligible=canAct&&!marked;
  const nearest=destinationStations.reduce((min,{station:other})=>{if(other.id===s.id)return min;const [ox,oy]=project(other.coordinates);return Math.min(min,Math.hypot(ox-x,oy-y));},Infinity);
  const hit=Math.min(22*unit,nearest/2);
  return <g key={s.id} data-destination-station={s.id} data-distance-m={template.route.distanceM} role={eligible?'button':undefined} tabIndex={eligible?0:undefined} aria-label={(marked?'Selected destination ':'Destination ')+s.name} pointerEvents={eligible?undefined:'none'}
   onKeyDown={e=>{if(eligible&&(e.key==='Enter'||e.key===' ')){e.preventDefault();pickDestination(template);}}} onClick={()=>{if(!drag.current&&eligible)pickDestination(template);}}>
   {eligible&&<circle cx={x} cy={y} r={hit} fill="transparent"/>}<circle cx={x} cy={y} r={7.5*unit} fill={marked?'#2575d8':'white'} stroke={marked?'white':'#2575d8'} strokeWidth={2.7*unit} pointerEvents="none"/>{stationLabels.has(s.id)&&<text pointerEvents="none" data-destination-label x={x+10*unit} y={y-6*unit} textAnchor="start" fontSize={11*unit} strokeWidth={3*unit}>{s.name}</text>}</g>;
 })}
 {(showTrains||starterPrompt?positions:[]).map(t=>{const [x,y]=project(t.coordinates);return <g key={t.trainId} data-testid={'ui05-marker-'+t.trainId} data-x={x} data-y={y} pointerEvents={picking?'none':undefined} role={picking?undefined:'button'} tabIndex={picking?-1:0} aria-label={displayTrain(t.trainId)} onClick={()=>{if(!drag.current)selectTrain(t.trainId,tutorial!=='create');}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectTrain(t.trainId,tutorial!=='create');}}}>{source&&!battery&&<VerifiedTrainTween graph={source.graph} motion={rowsById.get(t.trainId)?.trip?.motion} route={tripsById.get(rowsById.get(t.trainId)?.tripId??'')?.receipt.quote.routeSnapshot}/>}<circle cx={x} cy={y} r={22*unit} fill="transparent"/>{starterPrompt===t.trainId&&<path className="rc-starter-arrow" transform={'translate('+x+' '+y+') scale('+unit+')'} d="M0 19 9 29H4V39H-4V29H-9Z" fill="#c62f37" stroke="white" pointerEvents="none"/>}<circle cx={x} cy={y} r={13*unit} fill="white" stroke={t.state==='RUNNING'||t.state==='DWELL'?'#9636a3':'#377c3c'} strokeWidth={3*unit}/><g transform={'translate('+(x-7*unit)+' '+(y-6*unit)+') scale('+unit+')'} fill="#192044"><rect x="0" y="1" width="14" height="9" rx="3"/><circle cx="3" cy="11" r="2"/><circle cx="11" cy="11" r="2"/><rect x="9" y="3" width="3" height="3" fill="white"/></g></g>;})}
 </svg></div>
 <header className="rc-hud"><div className="rc-hud-value"><small>ACCOUNT</small><strong>{m?cash(m.liquidity.availableCashMinor):'—'}</strong></div><div className="rc-hud-value"><small>POINTS</small><strong className="rc-points">{points??'—'}</strong></div><div className="rc-hud-spacer"/>
 <EnergyRing unit="mL" stock={m?.inventory.find(i=>i.unit==='mL')} open={()=>openEnergy('mL')}/>
 <EnergyRing unit="Wh" stock={m?.inventory.find(i=>i.unit==='Wh')} open={()=>openEnergy('Wh')}/>
 <button aria-label="Notifications" onClick={()=>setMail(v=>!v)}><Mail/></button><button aria-label="Game settings" onClick={()=>setSettings(v=>!v)}><Settings/></button></header>
 <div className="rc-company-strip"><Building2 size={16}/><span>{companyName.toUpperCase()}</span><span style={{marginLeft:'auto'}}>{m?.governance.stage??'—'}</span></div>
 <div className="rc-map-credits" aria-label="Map attribution">
  {satellite&&(satelliteMode||lightTerrain)&&<a href="https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-2" target="_blank" rel="noreferrer">Contains modified Copernicus Sentinel data 2025</a>}
  {(!satellite||!satelliteMode)&&geography==='ready'&&<a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>}
  {(atlas||trackPack&&satellite&&satelliteMode&&railLayer&&!picking)&&<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>}
  {atlas&&<a href="https://surveyofindia.gov.in/" target="_blank" rel="noreferrer">Survey of India</a>}
  {!atlas&&showArchiveStations(camera.zoom,showLabels&&!picking&&!drawer&&!activeTrip,false)&&
    <a href="https://github.com/datameet/railways" target="_blank" rel="noreferrer">DataMeet</a>}
 </div>
 {starterPrompt&&<div className="rc-coach rc-first-map-coach" role="status"><strong>Welcome to Railway CEO</strong><span>Tap your starter train on the map to begin.</span></div>}
 <nav className="rc-side-nav" aria-label="Game navigation">{NAV.map(([id,label,Icon])=><button key={id} className={id==='shop'?'rc-shop':undefined} disabled={busy} onClick={()=>id==='energy'?openEnergy('mL'):openSub(id)}><span className="rc-hex"><Icon/></span><span>{label}</span></button>)}</nav>
 {!drawer&&!picking&&<button className="rc-list-toggle" aria-label="Open train list" onClick={()=>{setStarterSeen(true);showBucket(row?bucketFor(row):'yarded');}}><List/></button>}
 {!drawer&&<MapControls zoom={camera.zoom} onZoom={zoomButton} onFrameIndia={fitIndia} labelsVisible={showLabels} onToggleLabels={()=>setShowLabels(v=>!v)} trainsVisible={showTrains} onToggleTrains={()=>setShowTrains(v=>!v)}
   following={!!activeTrip&&followOnMap} onToggleFollow={!picking&&activeTrip&&showTrains?()=>setFollowOnMap(v=>!v):undefined}
   citiesVisible={showCities} onToggleCities={()=>setShowCities(v=>!v)}
   satelliteReady={satellite} satelliteActive={satellite&&satelliteMode} onChooseSatellite={active=>chooseMapMode(active?'satellite':'physical')}
   terrainActive={satellite&&lightTerrain} onChooseTerrain={()=>chooseMapMode('terrain')}
   tracksVisible={trackPack&&satellite&&satelliteMode?railLayer:undefined} onToggleTracks={()=>setRailLayer(v=>!v)}
   adminVisible={showAdmin} adminLayerLabel={atlas?"States, UTs and capitals":"Capital labels"} onToggleAdmin={()=>setShowAdmin(v=>!v)}/> }
 {drawer&&m&&<FleetTrainDrawer management={m} bucket={drawer} selectedId={selected} detail={showTrainDetail} busy={busy} bucketFor={bucketFor} onBucket={showBucket}
   onSelect={selectTrain} onReviewSelected={reviewSelected} canReviewSelected={train=>canAct&&companyCanDispatch&&(serviceDestinations(train,m.templates,'passenger').length>0||serviceDestinations(train,m.templates,'freight').length>0)} onBack={()=>setShowTrainDetail(false)} onClose={closeDrawer}
   onCreateRoute={canAct&&companyCanDispatch&&(passenger.length>0||freight.length>0)?startPicker:undefined} routeBlockReason={routeBlockReason}
   onPark={canAct&&parkYard&&row&&!row.yardId&&['IDLE','ASSIGNED'].includes(row.state)?()=>changeParking('park'):undefined}
   onUnpark={canAct&&companyCanDispatch&&row?.state==='PARKED'&&row.maintenance.availability==='AVAILABLE'?()=>changeParking('unpark'):undefined}
   nextScheduledStop={liveCalls.find(call=>call.state==='next')?.name}
   currentScheduledStop={liveCalls.find(call=>call.state==='at')?.name} nextPass={nextPass}
   onLocate={selectedPosition?locateSelected:undefined} onOpenTripReceipt={setReceiptId} catchupPending={data.view.catchupPending} tutorial={tutorial==='create'}/>}
 {tutorial==='create'&&drawer&&!showTrainDetail&&(passenger.length>0||freight.length>0)&&!picking&&<div className="rc-coach">Click to create new route</div>}
 {drawer&&showTrainDetail&&row&&m&&canAct&&companyCanDispatch&&!picking&&m.templates.filter(t=>t.id.startsWith('industry-return-')&&t.origin===row.nodeId&&t.modelId===row.model.model.id&&['IDLE','ASSIGNED'].includes(row.state)).map(t=>
  <div className="rc-game-error rc-industry-return" key={t.id}><button type="button" onClick={()=>{setPicking(true);closeDrawer();choose(t);}}>REVIEW EMPTY RETURN TO {t.stations.at(-1)?.name}</button></div>)}
 {picking&&!chosen&&<section className="rc-panel rc-destination-panel" aria-label="Route selection"><h2>{activeVariants?activeVariants[0]!.template.stations.at(-1)?.name+': choose a service':'Select a destination on the map or suggest a route'}</h2>
  {!activeVariants&&<><div className="rc-mode" aria-label="Available service modes">
   {passenger.length>0&&<button type="button" aria-pressed={serviceKind==='passenger'} onClick={()=>switchService('passenger')}>PAX</button>}
   {freight.length>0&&<button type="button" aria-pressed={serviceKind==='freight'} onClick={()=>switchService('freight')}>FREIGHT</button>}
  </div>
  {!activeVariants&&<button type="button" aria-pressed={showEligibleTracks} onClick={()=>setShowEligibleTracks(v=>!v)}>{showEligibleTracks?'Hide eligible tracks':'Preview eligible tracks'}</button>}
  <p data-train-range-m={trainRangeM}>{choices.size} service destinations in range{listedChoices.length>choices.size?' · '+listedChoices.length+' service variants':''} · {trainRangeM===undefined?'No powered unit range':(trainRangeM/1000)+' km train range'}</p>
  <div className="rc-panel-actions"><button className="rc-cancel" disabled={busy} onClick={cancelPicker}>CANCEL</button>
   <button disabled={!canAct||!candidates.length} onClick={()=>{const t=suggestPlayableRoute(candidates,simulationRate);if(t)pickDestination(t);}}><Shuffle size={15}/> SUGGEST ROUTE</button></div></>}
  {activeVariants?<div aria-label="Services to selected destination" role="region">
   <div className="rc-destination-list">{activeVariants.map(({template,label,detail})=><button key={template.id} data-route-template={template.id} type="button" disabled={!canAct} onClick={()=>choose(template)}>{label}{detail&&<small>{detail}</small>}</button>)}</div>
   {!selectedPath&&<p>These services follow different paths. Choose a service to show its route.</p>}
   <button type="button" disabled={busy} onClick={()=>{setVariantStation('');fit(candidates);}}>Show all destinations</button>
  </div>:<details><summary>Choose a destination by name</summary>
   <input className="rc-route-search" type="search" value={routeQuery} maxLength={80}
     placeholder="Station, code or line" aria-label="Search available routes" onChange={e=>setRouteQuery(e.currentTarget.value)}/>
   {!visibleRoutes.length&&<p role="status">No matching service for this train from this station.</p>}
   <div className="rc-destination-list">
   {visibleRoutes.map(({template,label,detail})=><button key={template.id} data-route-template={template.id} type="button" disabled={!canAct} onClick={()=>{setVariantStation(template.stations.at(-1)?.id??'');choose(template);}}>{label}{detail&&<small>{detail}</small>}</button>)}
  </div></details>}
 </section>}
 {picking&&chosen&&!showRouteTicket&&<section className="rc-panel rc-destination-panel rc-selected-route-panel" aria-label="Selected route">
  <h2>{chosen.stations.at(-1)?.name}</h2>
  <p>{(chosen.route.distanceM/1000).toLocaleString('en-IN',{maximumFractionDigits:3})} km{chosen.risks.some(x=>x.id==='game-distance')?' · game-modelled':chosen.risks.some(x=>x.id==='dated-chainage')?' · published chainage':' by rail'}</p>
  {simulationRate!==undefined&&<p>Base run ≈ {Math.ceil(chosen.durationS/simulationRate)} real sec · {simulationRate}× game clock</p>}
  {m&&row&&serviceKind==='passenger'&&<ServicePlanner selected={chosen} eligible={candidates} management={m} train={row} disabled={!canAct} onChange={t=>choose(t,false)}/>}
  {previewCalls.length>1&&<details className="rc-map-calls"><summary>Stops on this service</summary><ol>{previewCalls.map((s,i)=><li key={s.id+':'+i}><button type="button" onClick={()=>focusStop(i)}>{i+1}. {s.name}</button></li>)}</ol></details>}
  <div className="rc-panel-actions"><button type="button" className="rc-cancel" onClick={backToPicker}>ALL STATIONS</button>
   <button type="button" disabled={!canAct} onClick={()=>setShowRouteTicket(true)}>REVIEW TICKET</button></div>
 </section>}
 {picking&&chosen&&showRouteTicket&&row&&m&&<RouteTicketReview key={chosen.id} template={chosen} registered={registered} licenceConflict={licenceConflict} recurringConflict={recurringRerouteBlocked(m,row.trainId,chosen)} allowDynamicFares={m.allowDynamicFares} capacitySeats={row.model.model.capacitySeats} simulationRate={simulationRate} feeMinor={prepared?.fee} offer={offer} busy={busy} blocked={!canAct}
   availableCashMinor={m.liquidity.availableCashMinor} remainingDemand={m.passengerDemand[chosen.id]} passThrough={source?configuredSkippedCalls(source.graph,chosen,candidates):[]} onBack={backToSelectedRoute} onPreview={prepare} onConfirmLicence={confirmLicence} onDepart={depart} industry={m.industry}
   onPrepareFuture={registered&&!chosen.relocationYardId&&m.futureReservationMaxS?prepareFuture:undefined}
   series={m.commercialSeries.find(x=>x.trainId===row.trainId&&x.status==='running')??m.commercialSeries.filter(x=>x.trainId===row.trainId).at(-1)}
   returnOptions={licensedReturns(m,chosen,serviceKind==='freight'?'freight':'passenger')}
   onRegisterSeries={registered&&!chosen.relocationYardId&&m.futureReservationMaxS?(h,n,id)=>seriesAction('register',h,n,id):undefined}
   onCancelSeries={m.futureReservationMaxS?()=>seriesAction('cancel'):undefined}/>}
 {receipt&&<DepartureReceiptPanel trip={receipt} stations={m?.templates.find(t=>t.id===receipt.receipt.templateId)?.stations} atSimS={m?.simTimeS} onCancelReservation={cancelReservedTrip} busy={busy} onClose={()=>setReceiptId('')}/>}
 {mail&&<GameOverlay title="NOTIFICATIONS" onClose={()=>setMail(false)}><div className="rc-deck-notice"><Mail aria-hidden="true"/><span><strong>Trip records</strong><small>{m?.trips.filter(t=>t.closure?.outcome==='settled').length??0} settled trips in saved history.</small></span></div></GameOverlay>}
 {(sub==='shop'||sub==='yard')&&<GameOverlay key={sub} title={sub==='shop'?'Orders deck':'Yard deck'} embedded onClose={closeSub}><RailwayFleetScreen store={session.store} runSerialized={runAction} localClock={session.runner.canRefreshReview} revision={panelRevision} onExit={closeSub} initialSection={sub==='shop'?'catalog':'yard'}/></GameOverlay>}
 {(sub==='company'||sub==='finance')&&<GameOverlay key={sub} title={sub==='company'?'Company deck':'Finance deck'} embedded variant="finance" onClose={()=>{energyFromFinance.current=false;closeSub();}}><RailwayFinanceScreen store={session.store} runSerialized={runAction} localClock={session.runner.canRefreshReview} revision={panelRevision} onExit={()=>{energyFromFinance.current=false;closeSub();}} onOpenEnergyMarket={unit=>openEnergy(unit,true)} initialSection={sub==='company'?'company':energyFromFinance.current?'energy':'summary'}/></GameOverlay>}
 {sub==='checklist'&&<MissionChecklist store={session.store} runSerialized={runAction} onExit={closeSub} revision={data.view.revision}/>}
 {sub==='service'&&m&&<ServicePanel store={session.store} runSerialized={runAction} localClock={session.runner.canRefreshReview} management={m} onRefresh={load} onClose={closeSub}
   blocked={data.view.recoveryRequired?'Recover your saved company first.':data.view.catchupPending?'Finish offline catch-up first.':!data.view.clock?'Waiting for the saved simulation clock.':undefined}/>}
 {sub==='energy'&&<EnergyMarketPanel store={session.store} runSerialized={runAction} localClock={session.runner.canRefreshReview} onClose={()=>{if(energyFromFinance.current){setSub('finance');void load().catch(e=>setError(errorText(e)));}else closeSub();}} initialUnit={energyUnit} inventory={m?.inventory} onPurchase={()=>{void load().catch(e=>setError(errorText(e)));}} revision={data.view.revision}/>}
 {sub==='schedule'&&m&&<SchedulingPanel store={session.store} management={m} onClose={closeSub} onRefresh={load} runSerialized={runAction} localClock={session.runner.canRefreshReview} blocked={!canAct} onOpenTrip={tripId=>{setSub(null);setReceiptId(tripId);}}/>}
 {settings&&<SettingsOverlay companyRules={companyRules} batterySaver={battery} onBatterySaver={setBatterySaver} onClose={()=>setSettings(false)} onLogout={onLogout} onRecovery={()=>{setSettings(false);onRecovery(false);}}/>}
 {data?.view.catchupPending&&<div className="rc-game-error">Offline catch-up pending. <button onClick={()=>wake.current()}>Continue</button></div>}
 {error&&<div className="rc-game-error" role="alert"><button aria-label="Dismiss error" onClick={()=>setError('')}>×</button>{error}</div>}
 </main>;
}
