import {indexedCapexMinor} from '../../rail/economy/region-index';
import {confirmReviewed,type ClockReview,type RunSerialized} from './confirm-reviewed';
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {TrainFront,Route,Warehouse,Wrench,ClipboardList,RefreshCw,ShieldCheck,ChevronDown,ArrowDownLeft,ArrowUpRight} from 'lucide-react';
import type {createRailwayStore} from '../../rail/persistence';
import {bindRailwayLifecycle,type createOfflineRunner} from '../../rail/offline/lifecycle';
import './fleet.css';
import './catalog-orders.css';
import {stationFootprint} from './station-footprint';
import {RailwayCatalogPanel} from './CatalogPanel';
import {ModelArtwork} from './ModelArtwork';
import {stockCategory} from '../../rail/catalog/presentation';

type Store=ReturnType<typeof createRailwayStore>;
type Runner=ReturnType<typeof createOfflineRunner>;
type Data=Awaited<ReturnType<Store['management']>>;
type M=Data['management'];type Row=M['rows'][number];type Template=M['templates'][number];type Offer=M['quotes'][number];
type Kind='quote'|'dispatch'|'bulk'|'fleet'|'settle'|'cancel'|'licensed-route'|'finance';
type Command={requestId:string;kind:Kind;input:unknown};
type Checked={command:Command;cursor:{revision:number;tag:string};label:string;result:unknown};
const cursor=(d:Data)=>({revision:d.view.revision,tag:d.view.tag});
const id=()=>crypto.randomUUID();
const command=(kind:Kind,input:unknown):Command=>({requestId:'ui:'+id(),kind,input});
const money=(v:string)=>{const n=BigInt(v),a=n<0n?-n:n;return (n<0n?'−':'')+'₹'+(a/100n).toLocaleString('en-IN')+'.'+String(a%100n).padStart(2,'0');};
const duration=(s:number)=>{const h=Math.floor(s/3600),m=Math.floor(s%3600/60);return (h?h+'h ':'')+m+'m '+s%60+'s';};
const err=(e:unknown)=>e instanceof Error?e.message:String(e);
const routeName=(t:Template)=>t.stations.map(s=>s.name).join(' → ');
const isLive=(o:Offer,m:M)=>o.quote.quote.stateVersion===m.stateRevision&&o.quote.quote.expiresAtSimS>m.simTimeS&&!m.trips.some(t=>t.receipt.quoteId===o.quote.quote.id);
const minorOk=(v:string)=>/^\d+$/.test(v.trim());
// Keep clock-only changes out of consent for the existing operations screens.
// Changed fees, demand allocations, service terms or settlement evidence still
// produce a new review rather than a commit.
type CapexReview={priceMinor:string;index:{indexBps:number;tick:number}};
type SaleReview={bookValueMinor:string;noncashExpenseMinor:string;resaleProceedsMinor:string;disposalGainLossMinor:string};
export function reviewedFleetTerms(kind:Kind,value:unknown):unknown{
 const x=value as Record<string,unknown>;
 switch(kind){
  case 'quote':{
   const o=value as Offer,{expiresAtSimS,stateVersion,...terms}=o.quote.quote;
   return [terms,o.allocationSha256,o.quote.risks];
  }
  case 'finance':{
   // Fleet consent covers its cash, estimated capital terms and exact journal.
   // An unrelated lender payoff accrues on every clock step, but is neither
   // displayed in this fleet quote nor charged by the capital transaction.
   const action=(x.action as {type?:string}|undefined)?.type;
   const fleetCapital=action==='buy-train'||action==='sell-train'||action==='expand-yard'||action==='acquire-yard';
   return [x.cashBeforeMinor,x.cashAfterMinor,x.availableAfterMinor,...(fleetCapital?[]:[x.debtBeforeMinor,x.debtAfterMinor]),x.lot,x.contract,x.capex,(()=>{const v=x.sale as SaleReview|undefined;return v&&[v.bookValueMinor,v.noncashExpenseMinor,v.resaleProceedsMinor,v.disposalGainLossMinor];})(),(x.journal as readonly {postings:unknown}[]|undefined)?.map(j=>j.postings)];}
  case 'licensed-route':return [x.feeMinor,x.routesRevision];
  case 'fleet':{
   const j=(x.job??null) as Row['maintenance']['activeJob'];
   const event=x.receipt as Record<string,unknown>;
   const {atSimS,...proof}=event;
   return [proof,j&&[j.job.costMinor,j.job.endS-j.job.startS,j.targetConditionBps,j.repairCostMinor,j.scheduledCostMinor]];
  }
  case 'dispatch':return [x.quoteId,x.quoteSha256,x.allocationSha256,x.tripId];
  case 'bulk':return (value as readonly Record<string,unknown>[]).map(r=>[r.commandId,r.ok,r.reason,r.receipt&&reviewedFleetTerms('dispatch',r.receipt)]);
  case 'settle':case 'cancel':{
   const {atSimS,...proof}=x;
   return proof;
  }
 }
}

function Pair({label,children}:{label:string;children:ReactNode}){return <div className="rf-pair"><span>{label}</span><strong>{children}</strong></div>;}
function Blocked({children}:{children:ReactNode}){return <p className="rf-blocked"><ShieldCheck size={16} aria-hidden="true"/>{children}</p>;}
function Disabled({label,reason}:{label:string;reason:string}){return <div className="rf-disabled"><button type="button" disabled>{label}</button><small>{reason}</small></div>;}
function QuoteCard({offer}:{offer:Offer}){
 const q=offer.quote.quote;
 return <section className="rf-card rf-quote"><h3>Locked departure quote</h3>
  <Pair label="Train">{q.trainId}</Pair><Pair label="Projected gross sales">{money(q.expectedRevenueMinor)}</Pair>
  <Pair label="Configured cost estimate">{money(q.expectedCostMinor)}</Pair><Pair label="Quote scope">Not an actual profit figure</Pair>
  <Pair label="Cash reserve (not expense)">{money(q.reserveMinor)}</Pair><Pair label="Distance">{q.route.distanceM.toLocaleString()} m</Pair>
  <Pair label="Expires at simulation second">{q.expiresAtSimS}</Pair>
  <h4>Required energy</h4>{q.energy.length?q.energy.map(e=><Pair key={e.unit} label={e.unit}>{e.quantity}</Pair>):<p>No energy reservation in this quote.</p>}
  <h4>Demand buckets</h4><p>{q.demandBucketIds.join(', ')||'None — noncommercial route'}</p>
  {offer.quote.risks.map(r=><p className="rf-blocked" key={r.id}>{r.reason}</p>)}
  <details><summary>Quote verification</summary><p>State revision {q.stateVersion}</p><code>{offer.quoteSha256}</code><code>{q.route.graphSha256}</code><code>{q.policySha256}</code></details>
 </section>;
}
function TemplateCard({t,licensed=false,allowDynamicFares=false}:{t:Template;licensed?:boolean;allowDynamicFares?:boolean}){
 return <div className="rf-card"><h3>{t.relocationYardId?'Relocation':'Configured route'}</h3>
  <ol className="rf-stops">{t.stations.map((s,i)=><li key={i}>{s.name}<small>{s.id}</small></li>)}</ol>
  <Pair label="Distance">{t.route.distanceM.toLocaleString()} m</Pair><Pair label="Scheduled duration">{duration(t.durationS)}</Pair>
  <Pair label="Path">{t.route.edgeIds.join(' → ')}</Pair>
  {t.relocationYardId&&<Pair label="Authorized arrival yard">{t.relocationYardId}</Pair>}
  <h4>Ticketing & freight terms</h4>
  {t.claims.length===0?<p>No passenger or freight sale.</p>:t.claims.map(c=><div className="rf-sub" key={c.bucketId}><strong>{c.pricing.kind==='passenger'?c.pricing.classId:'Freight'} · {c.bucketId}</strong><Pair label="Requested units">{c.requested}</Pair><Pair label="Board / alight">{t.stations[c.boardIndex]?.name} → {t.stations[c.alightIndex]?.name}</Pair>{c.pricing.kind==='passenger'?<><Pair label="Base fare">{money(c.pricing.policy.baseMinor)}</Pair><Pair label="Per km">{money(c.pricing.policy.rateMinorPerKm)}</Pair><Pair label="Discount">{c.pricing.policy.discountBps/100}%</Pair><Pair label="Fare cap">{money(c.pricing.policy.capMinor)}</Pair></>:<><Pair label="Per tonne-km">{money(c.pricing.rateMinorPerTonneKm)}</Pair><Pair label="Service factor">{c.pricing.serviceFactorBps/100}%</Pair></>}</div>)}
  {t.inspection&&<><Pair label="Inspection">{t.inspection.inspectionMode}</Pair><Pair label="Checked / collected">{t.inspection.checkedBps/100}% / {t.inspection.collectedBps/100}%</Pair><Pair label="Subsidy programme">{t.inspection.subsidyProgramId??'None'}</Pair>{t.inspection.refunds.map(r=><Pair key={r.classId} label={'Refund / paid '+r.classId}>{money(r.minorPerPaid)}</Pair>)}</>}
  {t.inferences.map((r,i)=><p className="rf-blocked" key={i}>Route inference: {r.edgeId} / {r.field}</p>)}
  {t.risks.map(r=><p className="rf-blocked" key={r.id}>{r.reason}</p>)}
  <Disabled label="Edit stops / alternate tracks" reason="Pick alternate corridors in Configured compatible route or on Railway map."/>
  {!licensed&&<Disabled label="Edit route name or colour" reason="No explicit licensed route policy is configured."/>}
  {!allowDynamicFares&&<Disabled label="Edit fares / auto-set fares" reason="Fare policies are locked to the approved route template."/>}
 </div>;
}
function TrainCard({row:r}:{row:Row}){
 const m=r.model.model;
 return <section className="rf-card"><h3>{r.model.name} <span className="rf-state">{r.state}</span></h3>
 <Pair label="Train ID">{r.trainId}</Pair><Pair label="Actual location">{r.nodeId===null?'Moving between nodes':r.location?.map(x=>x.name).join(', ')||r.nodeId}</Pair>
 <Pair label="Condition">{r.condition.conditionBps/100}%</Pair><progress aria-label="Train condition" max={10000} value={r.condition.conditionBps}/>
 <Pair label="Odometer">{r.condition.odometerM.toLocaleString()} m</Pair>
 <Pair label="Maintenance">{r.maintenance.availability}</Pair><Pair label="Yard">{r.yardId??'None'}</Pair>
 <Pair label="Reserved arrival yard">{r.inboundYardId??'None'}</Pair><Pair label="Assigned route">{r.routeId??'None'}</Pair>
 {r.trip&&<><Pair label="Departure simulation second">{r.trip.departureSimS}</Pair><Pair label="Expected arrival second">{r.trip.expectedArrivalSimS}</Pair></>}
 {r.maintenance.activeJob&&<><Pair label="Service ends at second">{r.maintenance.activeJob.job.endS}</Pair><Pair label="Locked service cost">{money(r.maintenance.activeJob.job.costMinor)}</Pair><Pair label="Target condition">{r.maintenance.activeJob.targetConditionBps/100}%</Pair></>}
 {'traction' in m&&<><Pair label="Traction">{m.traction}</Pair><Pair label="Speed ceiling">{m.maxSpeedKmh} km/h</Pair><Pair label="Seats">{m.capacitySeats}</Pair><Pair label="Cargo capacity">{m.cargoCapacityKg} kg</Pair><Pair label="Track gauge">{m.gaugesMm.join(', ')} mm</Pair><Pair label="Electrical supply">{m.voltagesV.length?m.voltagesV.join(', ')+' V / '+m.frequenciesHz.join(', ')+' Hz':'Not electric'}</Pair></>}
 </section>;
}
function TerminalCard({t}:{t:M['trips'][number]}){
 return <article className="rf-card"><h3>{t.receipt.trainId} · {t.closure?.outcome??'Open trip'}</h3><Pair label="Trip">{t.receipt.tripId}</Pair><Pair label="Template">{t.receipt.templateId}</Pair><Pair label="Departure second">{t.receipt.atSimS}</Pair>
 {t.closure?<><Pair label="Actual arrival second">{t.closure.arrivalSimS??'Cancelled'}</Pair><Pair label="Actual distance">{t.closure.distanceM} m</Pair><Pair label="Settled at second">{t.closure.atSimS}</Pair></>:<p>Revenue is not recognized until actual settlement.</p>}
 {t.revenue&&<><h4>Actual revenue</h4><Pair label="Passenger gross">{money(t.revenue.passengerGrossMinor)}</Pair><Pair label="Cargo gross">{money(t.revenue.cargoGrossMinor)}</Pair><Pair label="Refunds">{money(t.revenue.passengerRefundMinor)}</Pair><Pair label="Delay penalty">{money(t.revenue.delayPenaltyMinor)}</Pair><Pair label="Missed fare (not expense)">{money(t.revenue.unpaidFaceValueMinor)}</Pair><Pair label="Net ticket/cargo revenue">{money(t.revenue.netRevenueMinor)}</Pair></>}
 {t.energy?.closed&&<><h4>Actual energy</h4><Pair label="Energy cost">{money(t.energy.closed.totalCostMinor)}</Pair>{t.energy.closed.consumed.map((e,i)=><Pair key={i} label={e.unit+' · '+e.lotId}>{e.quantity} / {money(e.costMinor)}</Pair>)}</>}
 {t.postings.length>0&&<details open><summary>Actual accounting postings</summary>{t.postings.map((p,i)=><Pair key={i} label={p.accountId}>{p.debitMinor!=='0'?'Dr '+money(p.debitMinor):'Cr '+money(p.creditMinor)}</Pair>)}</details>}
 </article>;
}
function OrderHistory({store,revision,models,yards}:{store:Store;revision:number;models:M['models'];yards:M['yards']}){
 const [result,setResult]=useState<Awaited<ReturnType<Store['rollingStockOrders']>>>(),[error,setError]=useState('');
 useEffect(()=>{let mounted=true;setError('');void store.rollingStockOrders().then(x=>{if(mounted)setResult(x);},e=>{if(mounted)setError(err(e));});return()=>{mounted=false;};},[store,revision]);
 return <section aria-label="Order history" className="rf-order-history"><h2>Order history</h2>
  {error?<p role="alert">{error}</p>:result?<>{result.entries.length===0?<p>No confirmed train purchases or sales in this save.</p>:
   <><p>Latest {result.entries.length} confirmed purchases and sales. The starter train is not an order.</p>
   <ul>{result.entries.map(entry=>{
    const model=entry.modelId?models.find(m=>m.model.id===entry.modelId):undefined;
    const station=entry.yardId?yards.find(y=>y.id===entry.yardId)?.stationName??entry.yardId:null;
    const movement=BigInt(entry.cashMovementMinor);
    const Icon=movement>0n?ArrowDownLeft:ArrowUpRight;
    return <li key={entry.requestId}><details><summary>
     <span className="rf-order-receipt-icon" data-credit={movement>0n}><Icon size={17} aria-hidden="true"/></span>
     <span><strong>{entry.type==='buy-train'?'Purchased':'Sold'} · {model?.name??entry.modelId??entry.trainId}</strong>
      <small>{station?station+' · ':''}Day {Math.floor(entry.simTimeS/86400)+1} · {duration(entry.simTimeS%86400)}</small></span>
     <span className="rf-order-row-amount"><strong data-credit={movement>0n}>{movement>0n?'+':''}{money(entry.cashMovementMinor)}</strong><ChevronDown size={15} aria-hidden="true"/></span>
    </summary><div className="rf-order-receipt-details">
     <Pair label="Train ID">{entry.trainId}</Pair>{entry.modelId&&<Pair label="Saved model ID">{entry.modelId}</Pair>}
     {entry.yardId&&<Pair label="Delivery yard">{entry.yardId}</Pair>}
     <Pair label="Simulation second">{entry.simTimeS.toLocaleString('en-IN')}</Pair>
     <Pair label="Saved request">{entry.requestId}</Pair>
    </div></details></li>;
   })}</ul></>}</>:<p role="status">Loading saved order history…</p>}
 </section>;
}
export function RailwayFleetScreen({store,runner,runSerialized,localClock,revision,onExit,initialSection='fleet'}:{store:Store;runner?:Runner;runSerialized?:RunSerialized;localClock?:ClockReview;revision?:number;onExit?:()=>void;initialSection?:'fleet'|'routes'|'yard'|'receipts'|'catalog'}){
 const [data,setData]=useState<Data>(),[tab,setTab]=useState<'fleet'|'routes'|'yard'|'receipts'|'catalog'>(initialSection),[train,setTrain]=useState(''),[template,setTemplate]=useState(''),[yard,setYard]=useState(''),[filter,setFilter]=useState('all'),[query,setQuery]=useState(''),[selected,setSelected]=useState<string[]>([]),[checked,setChecked]=useState<Checked>(),[retry,setRetry]=useState<Checked>(),[feedback,setFeedback]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [routeNameInput,setRouteNameInput]=useState(''),[routeColor,setRouteColor]=useState('#295e99');
 const [fareBaseMinor,setFareBaseMinor]=useState('2500'),[fareRateMinorPerKm,setFareRateMinorPerKm]=useState('130'),[fareDiscountBps,setFareDiscountBps]=useState('0'),[fareCapMinor,setFareCapMinor]=useState('240000');
 const [buyYard,setBuyYard]=useState(''),[showOrdersHistory,setShowOrdersHistory]=useState(false);
 const [yardStage,setYardStage]=useState<'yards'|'trains'>('yards');
 const yardReviewRef=useRef<HTMLElement>(null);
 useEffect(()=>{if(tab==='yard'&&checked){
  yardReviewRef.current?.focus({preventScroll:true});
  yardReviewRef.current?.scrollIntoView({block:'nearest',behavior:'auto'});
 }},[tab,checked]);
 const gate=useRef(false),mounted=useRef(false),refreshGeneration=useRef(0),wakeRef=useRef<(()=>void)|undefined>(undefined);
 const refresh=async()=>{const gen=++refreshGeneration.current;const d=await store.management();if(mounted.current&&gen===refreshGeneration.current){setData(d);}return d;};
 useEffect(()=>{mounted.current=true;let disposed=false,cleanup:(()=>Promise<void>)|undefined;
  void refresh().catch(e=>{if(!disposed)setError(err(e));});
  if(runner)void bindRailwayLifecycle(runner,{canHeartbeat:()=>!gate.current&&!document.querySelector('main[aria-busy="true"],.rf-confirm'),onProgress:()=>{if(!disposed&&!document.querySelector('.rf-confirm'))void refresh().catch(e=>{if(!disposed)setError(err(e));});},onError:e=>{if(!disposed)setError(err(e));}}).then(x=>{if(disposed)void x.dispose();else{cleanup=x.dispose;wakeRef.current=x.wake;}}).catch(e=>{if(!disposed)setError(err(e));});
  return()=>{disposed=true;mounted.current=false;refreshGeneration.current++;wakeRef.current=undefined;void cleanup?.();};
 },[store,runner]);
 useEffect(()=>{if(revision!==undefined&&!gate.current)void refresh().catch(e=>{if(mounted.current)setError(err(e));});},[revision]);
 const run=async(fn:()=>Promise<void>)=>{if(gate.current)return;gate.current=true;setBusy(true);setError('');try{const serial=runSerialized??runner?.runExclusive;await(serial?serial(fn):fn());}catch(e){if(mounted.current)setError(err(e));}finally{gate.current=false;if(mounted.current)setBusy(false);}};
 const m=data?.management,r=m?.rows.find(x=>x.trainId===train),yardTrain=r??(m?.rows.length===1?m.rows[0]:undefined),t=m?.templates.find(x=>x.id===template&&x.modelId===r?.model.model.id);
 const quote=m&&m.quotes.find(o=>o.templateId===template&&o.quote.quote.trainId===train&&isLive(o,m));
 const live=m?m.quotes.filter(o=>isLive(o,m)):[];
 const registry=m?.licensedRoutes,registered=registry?.routes.find(x=>x.routeId===t?.route.id),assignment=registry?.assignments.find(x=>x.trainId===train);
 const routeBlocked=!!m&&m.rows.some(x=>!!x.tripId||!!x.inboundYardId||!!x.jobId);
 const blocked=data?.view.recoveryRequired?'Save recovery required':data?.view.catchupPending?'Offline backlog must finish first':runner&&!data?.view.clock?'Waiting for offline clock anchor':'';
 const commerce=m?.commerce??null;
 const allowFares=!!m?.allowDynamicFares;
 const [yardFilter,setYardFilter]=useState<'all'|'owned'|'configured'>('all');
 const ownedYards=m?.yards.filter(y=>y.owned)??[];
 const footprints=useMemo(()=>tab==='yard'&&yardStage==='yards'&&m?new Map(m.yards.map(y=>[y.nodeId,stationFootprint(m.templates,y.nodeId)])):null,[tab,yardStage,m?.yards,m?.templates]);
 const localParking=ownedYards.filter(y=>y.nodeId===yardTrain?.nodeId);
 const parkedAtOwned=ownedYards.some(y=>y.id===yardTrain?.yardId);
 const room=(y:M['yards'][number])=>y.occupied<y.capacity&&y.baseOccupied<y.base.capacity;
 const parkable=localParking.filter(room);
 const parkChoice=localParking.find(y=>y.id===yard)??(parkable.length===1?parkable[0]:undefined);
 const outboundModels=useMemo(()=>{
   const byNode=new Map<string,Set<string>>();
   const ranges=new Map(m?.models.map(entry=>[entry.model.id,'energyPerKm' in entry?entry.model.rangeM:0]));
   for(const t of m?.templates??[]){
     if(t.relocationYardId||!t.claims.length||t.route.distanceM>(ranges.get(t.modelId)??0))continue;
     const models=byNode.get(t.origin)??new Set<string>();
     models.add(t.modelId);byNode.set(t.origin,models);
   }
   return byNode;
 },[m?.templates,m?.models]);
 const activeBuyYard=(ownedYards.some(y=>y.id===buyYard)?buyYard:undefined)??ownedYards.find(y=>y.occupied<y.capacity&&y.baseOccupied<y.base.capacity)?.id??ownedYards[0]?.id??'';
 const reset=()=>{setChecked(undefined);setFeedback('');};
 const chooseTrain=(v:string)=>{if(gate.current)return;reset();setTrain(v);setTemplate('');setYard('');};
 const preview=(label:string,cmd:Command)=>void run(async()=>{if(!data)return;setChecked(undefined);const e=cursor(await refresh()),result=await store.checkManagement(cmd,e);if(!result.ok){setError(result.reason);await refresh();return;}setChecked({label,command:cmd,cursor:e,result:result.result});setFeedback('Validation passed against saved revision '+e.revision+'. Confirm to commit.');});
 const commit=(p:Checked)=>void run(async()=>{setChecked(undefined);setRetry(p);
  try{const latest=await refresh(),review=await confirmReviewed(store,p.command,p,cursor(latest),(a,b)=>JSON.stringify(reviewedFleetTerms(p.command.kind,a))===JSON.stringify(reviewedFleetTerms(p.command.kind,b)),localClock??runner?.canRefreshReview);
   if(review.kind==='review'){setRetry(undefined);setChecked({...p,cursor:review.cursor,result:review.result});setFeedback('Saved terms changed. Review the updated preview before confirming.');return;}
   const result=review.receipt;setRetry(undefined);const bulk=p.command.kind==='bulk'?(result.result as {results:{commandId:string;ok:boolean;reason?:string}[]}).results:null;
   setFeedback(bulk?bulk.map(x=>x.commandId+': '+(x.ok?'Dispatched':x.reason)).join('\n'):(result.replayed?'Already committed (replay): ':'Committed: ')+p.label);setSelected([]);await refresh();
  }catch(e){setError(err(e)+' — refresh and check the durable receipt before retrying.');try{await refresh();}catch{/* preserve original error */}}
 });
 const action=(label:string,kind:Kind,input:unknown,reason='')=><div className="rf-action"><button type="button" disabled={busy||!!blocked||!!reason} onClick={()=>preview(label,command(kind,input))}>{label}</button>{reason&&<small>{reason}</small>}</div>;
 const fleet=(label:string,a:'park'|'unpark'|'service',reason='')=>action(label,'fleet',{commandId:'ui:'+id(),trainId:yardTrain?.trainId??train,action:a,yardId:a==='park'?parkChoice?.id??null:null},reason);
 const pick=(v:string)=>{
  if(gate.current)return;reset();setTemplate(v);
  const pickedTmpl=m?.templates.find(y=>y.id===v);
  const existing=m?.licensedRoutes?.routes.find(x=>x.routeId===pickedTmpl?.route.id);
  setRouteNameInput(existing?.settings.name??(pickedTmpl?routeName(pickedTmpl):''));
  setRouteColor(existing?.settings.color??'#295e99');
  const existingFare=existing?.settings.fares.find(f=>f.classId==='std')?.policy??pickedTmpl?.claims.find(c=>c.pricing.kind==='passenger')?.pricing;
  if(existingFare&&'baseMinor'in existingFare){
   setFareBaseMinor(existingFare.baseMinor);setFareRateMinorPerKm(existingFare.rateMinorPerKm);setFareDiscountBps(String(existingFare.discountBps));setFareCapMinor(existingFare.capMinor);
  }
 };
 const customFaresValid=minorOk(fareBaseMinor)&&minorOk(fareRateMinorPerKm)&&minorOk(fareCapMinor)&&/^\d+$/.test(fareDiscountBps)&&Number(fareDiscountBps)<=10000;
 const customFares=allowFares&&t?.claims.some(c=>c.pricing.kind==='passenger')&&customFaresValid?[{classId:'std',policy:{baseMinor:fareBaseMinor.trim(),rateMinorPerKm:fareRateMinorPerKm.trim(),discountBps:Number(fareDiscountBps),capMinor:fareCapMinor.trim()}}]:undefined;
 const nextTrainId=()=>{const nums=new Set(m?.rows.map(x=>x.trainId)??[]);let idx=(m?.rows.length??0)+1;while(nums.has('trn-'+String(idx).padStart(2,'0')))idx++;return 'trn-'+String(idx).padStart(2,'0');};
 return <main className={'rf'+(tab==='catalog'?' rf-catalog-screen':tab==='yard'?' rf-yard-screen':'')} aria-busy={busy}>
  <header className="rf-top"><div><small>RAILWAY CEO</small><h1>Operations control</h1></div><button type="button" aria-label="Refresh saved operations" disabled={busy} onClick={()=>void run(async()=>{await refresh();})}><RefreshCw size={20}/></button>{onExit&&<button type="button" disabled={busy} onClick={onExit}>Back</button>}</header>
  {!data?<section className="rf-card"><p role="status">{error?'Unable to open saved railway company.':'Loading authenticated railway save…'}</p>{error&&<p role="alert">{error}</p>}</section>:<>
  <div className={(tab==='yard'||tab==='catalog')?'rf-stock-overview':'rf-hud'}><div><small>Available cash</small><strong>{money(m!.liquidity.availableCashMinor)}</strong></div><div><small>Fleet</small><strong>{m!.rows.length}</strong></div><div><small>Simulation second</small><strong>{m!.simTimeS.toLocaleString('en-IN')}</strong></div></div>
  <nav className="rf-nav" aria-label="Operations sections">{([{id:'fleet',label:'Fleet',icon:TrainFront},{id:'routes',label:'Routes',icon:Route},{id:'yard',label:'Yard',icon:Warehouse},{id:'receipts',label:'Receipts',icon:ClipboardList},{id:'catalog',label:'Catalogue',icon:Wrench}] as const).map(n=><button type="button" key={n.id} aria-pressed={tab===n.id} disabled={busy} onClick={()=>{reset();setTab(n.id);}}><n.icon size={18}/>{n.label}</button>)}</nav>
  {blocked&&<Blocked>{blocked}{runner&&data.view.catchupPending&&<button type="button" disabled={busy} onClick={()=>wakeRef.current?.()}>Continue catch-up</button>}</Blocked>}
  {error&&<p className="rf-error" role="alert">{error}</p>}{feedback&&<p className="rf-feedback" role="status">{feedback}</p>}
  {retry&&<button type="button" disabled={busy} onClick={()=>commit(retry)}>Retry same request (idempotent)</button>}
  {tab==='yard'&&<nav className="rf-order-filters rf-yard-stages" aria-label="Yard sections"><button type="button" aria-pressed={yardStage==='yards'} disabled={busy} onClick={()=>{reset();setYardStage('yards');}}>Yards</button><button type="button" aria-pressed={yardStage==='trains'} disabled={busy} onClick={()=>{reset();setYardStage('trains');}}>Manage trains</button></nav>}
  {tab==='yard'&&yardStage==='yards'&&<section className="rf-card rf-yard-deck"><header className="rf-orders-title"><h2>Owned and configured yards</h2><span>{ownedYards.length} owned</span></header>
  <div className="rf-order-filters" role="group" aria-label="Filter yards">{([['all','All'],['owned','Owned'],['configured','Not owned']] as const).map(([id,label])=><button type="button" key={id} aria-pressed={yardFilter===id} disabled={busy} onClick={()=>{reset();setYardFilter(id);}}>{label}</button>)}</div>
  {yardFilter==='all'&&!m!.yards.length&&<p>No yards configured.</p>}
  {yardFilter==='configured'&&m!.yards.every(y=>y.owned)&&<p>No unowned configured yards.</p>}
  {yardFilter==='owned'&&ownedYards.length===0&&<p>No owned yards.</p>}
{m!.yards.filter(y=>yardFilter==='all'||y.owned===(yardFilter==='owned')).map(y=>{
   const footprint=footprints?.get(y.nodeId);
   const price=indexedCapexMinor(commerce?.yardExpandCostMinor??'0',m!.capexIndexByYard?.[y.id]?.indexBps??10000);
   return <details className="rf-yard-summary" key={y.id}><summary><span className="rf-order-receipt-icon"><Warehouse size={17} aria-hidden="true"/></span>
    <span><strong>{y.stationName}</strong><small>{y.owned?'Owned':'Not owned'} · {y.occupied} / {y.capacity} slots used or reserved</small></span><ChevronDown size={15} aria-hidden="true"/>
   </summary><div className="rf-order-receipt-details"><Pair label="Yard ID">{y.id}</Pair><Pair label="Base occupied / reserved">{y.baseOccupied} / {y.base.capacity}</Pair>
   {footprint&&<details><summary>Station route coverage</summary>
    <Pair label="Configured outbound paths">{footprint.paths}</Pair>
    <Pair label="Configured destinations">{footprint.destinations.length}</Pair>
    {footprint.longestM>0&&<Pair label="Longest configured outbound path">{(footprint.longestM/1000).toLocaleString('en-IN',{maximumFractionDigits:3})} km</Pair>}
    {footprint.destinations.length>0&&<p>{footprint.destinations.map(([,name])=>name).join(' · ')}</p>}
    <p>Configured routes, not unlocked services. Departure still depends on the train, its range and the route licence.</p>
   </details>}
   {commerce&&y.forSale&&<>
    <Pair label="Yard operating rights">{money(price)}</Pair>
    <Pair label="New route licences included">0</Pair>
    <details><summary>Models with a commercial route here ({outboundModels.get(y.nodeId)?.size??0})</summary>
     <ul>{m!.models.filter(entry=>outboundModels.get(y.nodeId)?.has(entry.model.id)).map(entry=>
       <li key={entry.model.id}>{entry.name}</li>)}</ul>
     <p>Each model has an outbound service within range. Train purchase and departure checks still apply.</p>
    </details>
    <p>Opens {y.capacity} slots for delivery, parking and service at {y.stationName}. Route licences are separate.</p>
    {action('Acquire '+y.stationName+' yard','finance',{commandId:'ui:'+id(),action:{type:'acquire-yard',yardId:y.id}},
      m!.governance.stage!=='HEALTHY'?'Company must be healthy.':BigInt(m!.liquidity.availableCashMinor)<BigInt(price)?'Need '+money(price):'')}
   </>}
   {commerce?.allowExpandYard==='yes'&&y.owned&&<><Pair label="Expansion price">{money(price)}</Pair>{action('Expand '+y.id+' (+'+commerce.yardStepCapacity+' slots)','finance',{commandId:'ui:'+id(),action:{type:'expand-yard',yardId:y.id}},m!.governance.stage!=='HEALTHY'?'Company must be healthy.':y.capacity+commerce.yardStepCapacity>commerce.maxYardCapacity?'Maximum yard capacity reached.':BigInt(m!.liquidity.availableCashMinor)<BigInt(price)?'Need '+money(price):'')}</>}
   </div></details>;})}
   {commerce?.allowExpandYard!=='yes'&&<Disabled label="Expand yard" reason="Capacity expansion is not enabled for this company."/>}
  </section>}
  {(tab==='fleet'||tab==='routes')&&<section className="rf-card"><h2>Select train</h2>
   <div className="rf-form"><label>Search fleet<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Train ID or model"/></label><label>State<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All states</option>{[...new Set(m!.rows.map(x=>x.state))].sort().map(s=><option key={s}>{s}</option>)}</select></label></div>
   <div className="rf-fleet-list">{m!.rows.filter(x=>(filter==='all'||x.state===filter)&&(x.trainId+' '+x.model.name).toLowerCase().includes(query.toLowerCase())).map(x=><button type="button" key={x.trainId} aria-pressed={train===x.trainId} disabled={busy} onClick={()=>chooseTrain(x.trainId)}><TrainFront size={20} aria-hidden="true"/><span><strong>{x.trainId} · {x.model.name}</strong><small>{x.state} · {x.condition.conditionBps/100}%</small></span></button>)}</div>
   {!m!.rows.length&&<p>No owned trains.</p>}
  </section>}
  {tab==='fleet'&&r&&<><TrainCard row={r}/><section className="rf-card"><h2>Train actions</h2>
   <div className="rf-btn-row"><button type="button" onClick={()=>{reset();setTab('routes');}}>Route & departure</button><button type="button" onClick={()=>{reset();setYardStage('trains');setTab('yard');}}>Parking & service</button></div>
   {r.tripId&&<>{action('Settle actual arrival','settle',{commandId:'ui:'+id(),tripId:r.tripId},r.state!=='ARRIVED'?'Train has not arrived.':'')}{action('Cancel trip','cancel',{commandId:'ui:'+id(),tripId:r.tripId},r.state==='ARRIVED'?'Arrived trips must settle.':'')}</>}
   {commerce?.allowSellTrain==='yes'
    ?action('Sell parked train','finance',{commandId:'ui:'+id(),action:{type:'sell-train',trainId:r.trainId}},r.state!=='PARKED'||!r.yardId?'Park this train at an owned yard first.':registry?.assignments.some(a=>a.trainId===r.trainId)?'Unassign route before sale.':'')
    :<Disabled label="Modify train / sell train" reason="No durable modification or ownership-transfer command is available."/>}
  </section></>}
  {tab==='routes'&&<><section className="rf-card"><h2>Destination & route selection</h2>
   {!r?<p>Choose a train first.</p>:<label>Configured compatible route<select value={template} disabled={busy} onChange={e=>pick(e.target.value)}><option value="">Select a route</option>{m!.templates.filter(p=>p.modelId===r.model.model.id).map(p=><option key={p.id} value={p.id}>{routeName(p)}{p.relocationYardId?' · Relocation':''} · {p.id}</option>)}</select></label>}
   {!registry?<Disabled label="Create named route / pay licence" reason="No explicit licensed route policy is configured."/>:t&&<div className="rf-sub"><h3>Licensed route registry</h3><p>{allowFares?'Set route branding and passenger fares, then preview exact licence fee.':'Only the configured path, fares and operating terms can be licensed. Preview and confirm exact fee; no new geometry.'}</p>
    <label>Route name<input value={routeNameInput} maxLength={80} disabled={busy} onChange={e=>{reset();setRouteNameInput(e.target.value);}}/></label><label>Route colour<input type="color" value={routeColor} disabled={busy} onChange={e=>{reset();setRouteColor(e.target.value);}}/></label>
    {allowFares&&t.claims.some(c=>c.pricing.kind==='passenger')&&<div className="rf-sub"><h4>Passenger tariff settings (paise)</h4><div className="rf-form">
     <label>Base fare (paise)<input inputMode="numeric" value={fareBaseMinor} disabled={busy} onChange={e=>{reset();setFareBaseMinor(e.target.value);}}/></label>
     <label>Per km (paise)<input inputMode="numeric" value={fareRateMinorPerKm} disabled={busy} onChange={e=>{reset();setFareRateMinorPerKm(e.target.value);}}/></label>
     <label>Discount (bps, 0-10000)<input inputMode="numeric" value={fareDiscountBps} disabled={busy} onChange={e=>{reset();setFareDiscountBps(e.target.value);}}/></label>
     <label>Fare cap (paise)<input inputMode="numeric" value={fareCapMinor} disabled={busy} onChange={e=>{reset();setFareCapMinor(e.target.value);}}/></label>
    </div></div>}
    {action(registered?'Preview route edit':'Preview route licence','licensed-route',{eventId:'ui:'+id(),type:registered?'edit':'create',templateId:t.id,expectedRouteRevision:registry.revision,name:routeNameInput.trim(),color:routeColor,...(customFares?{fares:customFares}:{})},routeBlocked?'Finish active movement and service first.':!routeNameInput.trim()?'Enter route name.':allowFares&&t.claims.some(c=>c.pricing.kind==='passenger')&&!customFaresValid?'Enter valid passenger fare numbers.':registered&&registry.assignments.some(a=>a.routeId===registered.routeId)?'Unassign trains before editing.':'')}
    {registered&&<><Pair label="Licensed route version">{registered.version}</Pair><Pair label="Registered name">{registered.settings.name}</Pair>
    {action(assignment?.routeId===registered.routeId?'Unassign selected train':'Assign selected train','licensed-route',{eventId:'ui:'+id(),type:assignment?.routeId===registered.routeId?'unassign':'assign',trainId:train,routeId:registered.routeId,routeVersion:registered.version,expectedRouteRevision:registry.revision},routeBlocked?'Finish active movement and service first.':assignment&&assignment.routeId!==registered.routeId?'Unassign the other route first.':'')}
    {action('Delete unassigned route','licensed-route',{eventId:'ui:'+id(),type:'delete',routeId:registered.routeId,routeVersion:registered.version,expectedRouteRevision:registry.revision},routeBlocked?'Finish active movement and service first.':registry.assignments.some(a=>a.routeId===registered.routeId)?'Unassign trains before deletion.':'')}</>}
   </div>}
  </section>{t&&r&&<><TemplateCard t={t} licensed={!!registry} allowDynamicFares={allowFares}/>{quote?<><QuoteCard offer={quote}/>{action('Dispatch locked quote','dispatch',{commandId:'ui:'+id(),quoteId:quote.quote.quote.id})}</>:action('Issue departure quote','quote',{quoteId:'ui:'+id(),trainId:r.trainId,templateId:t.id},registry&&(!registered||assignment?.routeId!==registered.routeId)?'License and assign this route first.':r.nodeId!==t.origin?'Train is not at the configured route origin.':'')}</>}
  <section className="rf-card"><h2>Bulk departures</h2><p>{live.length} live saved quotes · configured limit {m!.maxBulk}</p>
   {live.map(o=><label className="rf-check" key={o.quote.quote.id}><input type="checkbox" checked={selected.includes(o.quote.quote.id)} disabled={busy||!selected.includes(o.quote.quote.id)&&(selected.length>=m!.maxBulk||selected.some(q=>live.find(x=>x.quote.quote.id===q)?.quote.quote.trainId===o.quote.quote.trainId))} onChange={e=>{reset();setSelected(prev=>e.target.checked?[...prev,o.quote.quote.id]:prev.filter(x=>x!==o.quote.quote.id));}}/>{o.quote.quote.trainId} · {o.templateId}</label>)}
   {action('Depart selected trains','bulk',selected.map(quoteId=>({commandId:'ui:'+id(),quoteId})),!selected.length?'Select saved live quotes.':selected.some(q=>!live.some(o=>o.quote.quote.id===q))?'A selected quote is stale.':'')}
  </section><section className="rf-card"><h2>Saved quote history</h2>{m!.quotes.map(o=><details key={o.quote.quote.id}><summary>{o.quote.quote.trainId} · {o.templateId} · {isLive(o,m!)?'Live':'Used or stale'}</summary><QuoteCard offer={o}/></details>)}</section></>}
  {tab==='yard'&&yardStage==='trains'&&<section className="rf-card rf-yard-workbench"><h2>Parking & maintenance</h2>
   {m!.rows.length>1?<label>Manage train<select value={yardTrain?.trainId??''} disabled={busy} onChange={e=>chooseTrain(e.target.value)}><option value="">Choose a train</option>{m!.rows.map(x=><option key={x.trainId} value={x.trainId}>{x.trainId} · {x.model.name}</option>)}</select></label>:m!.rows.length===0?<p>No owned trains.</p>:null}
   {yardTrain&&<>
    <div className="rf-yard-train-identity">
     <span className="rf-order-art"><ModelArtwork compact reference={{...m!.catalogIdentity,modelId:yardTrain.model.model.id,modelRevision:yardTrain.model.modelRevision}} name={yardTrain.model.name}/></span>
     <div><strong>{yardTrain.model.name}</strong><small>{stockCategory(yardTrain.model).replaceAll('-',' ')} · {yardTrain.state} · {yardTrain.condition.conditionBps/100}% condition</small></div>
    </div>
    <Pair label="Actual location">{yardTrain.nodeId===null?'Moving between nodes':yardTrain.location?.map(x=>x.name).join(', ')||yardTrain.nodeId}</Pair>
    {yardTrain.state==='PARKED'?<>
     <Pair label="Parked at">{ownedYards.find(y=>y.id===yardTrain.yardId)?.stationName??yardTrain.yardId??'Unknown yard'}</Pair>
     <Pair label="Maintenance">{yardTrain.maintenance.availability.replaceAll('_',' ').toLowerCase()}</Pair>
     {fleet('Unpark','unpark',m!.governance.stage==='LIQUIDATION'?'Company cannot unpark during liquidation.':yardTrain.maintenance.availability!=='AVAILABLE'?'Finish service before unparking.':'')}
     {fleet('Start service / repair','service',!parkedAtOwned?'Park at an owned yard first.':m!.governance.stage==='LIQUIDATION'?'Company is in liquidation.':!['SERVICE_DUE','REPAIR_DUE'].includes(yardTrain.maintenance.availability)?'No scheduled service or repair is due.':'')}
    </>:['IDLE','ASSIGNED'].includes(yardTrain.state)?<>
     {localParking.length>1?<label>Parking yard<select aria-label="Yard" value={parkChoice?.id??''} disabled={busy} onChange={e=>{reset();setYard(e.target.value);}}><option value="">Choose yard</option>{localParking.map(y=><option value={y.id} disabled={!room(y)} key={y.id}>{y.stationName} · {y.occupied}/{y.capacity} used or reserved{room(y)?'':' · Full'}</option>)}</select></label>:parkChoice&&<Pair label="Parking yard">{parkChoice.stationName} · {parkChoice.occupied}/{parkChoice.capacity} used or reserved</Pair>}
     {fleet('Park at actual location','park',!localParking.length?'No owned yard at this location.':!parkable.length?'Yard or station capacity is full.':!parkChoice?'Choose a yard for this train.':!room(parkChoice)?'Selected yard or station is full.':'')}
    </>:<p>Complete the current movement or service before changing parking.</p>}
    {yardTrain.maintenance.activeJob&&<Pair label="Service ends at second">{yardTrain.maintenance.activeJob.job.endS}</Pair>}
    <details className="rf-yard-sale"><summary>More train actions</summary>
     <button type="button" disabled={busy} onClick={()=>{chooseTrain(yardTrain.trainId);setTab('routes');}}>Relocate using a validated route</button>
     <details><summary>Train details</summary><TrainCard row={yardTrain}/></details>
    </details>
    {commerce?.allowSellTrain==='yes'&&<details className="rf-yard-sale"><summary>Sell train</summary>
      <p>Review the saved train’s sale proceeds and carrying value before committing.</p>
      {action('Sell parked train','finance',{commandId:'ui:'+id(),action:{type:'sell-train',trainId:yardTrain.trainId}},m!.governance.stage!=='HEALTHY'?'Company must be healthy.':yardTrain.state!=='PARKED'||!parkedAtOwned||yardTrain.tripId||yardTrain.jobId?'Park this train at an owned yard first.':registry?.assignments.some(a=>a.trainId===yardTrain.trainId)?'Unassign route before sale.':'')}
    </details>}
   </>}
  </section>}
  {tab==='receipts'&&<section><h2>Departure and settlement history</h2>{m!.trips.length?m!.trips.map(t=><TerminalCard key={t.receipt.tripId} t={t}/>):<p className="rf-card">No dispatch receipts yet.</p>}</section>}
  {tab==='catalog'&&<section className="rf-card">
   <nav className="rf-order-filters" aria-label="Order sections"><button type="button" aria-pressed={!showOrdersHistory} disabled={busy} onClick={()=>{reset();setShowOrdersHistory(false);}}>Shop</button><button type="button" aria-pressed={showOrdersHistory} disabled={busy} onClick={()=>{reset();setShowOrdersHistory(true);}}>Order history</button></nav>
   {showOrdersHistory?<OrderHistory store={store} revision={data.view.revision} models={m!.models} yards={m!.yards}/>:<>
   {m!.fleetProgress&&<div className="rf-order-capacity"><Pair label="Company fleet capacity">{m!.fleetProgress.activeFleet} / {m!.fleetProgress.limit}</Pair></div>}

   <RailwayCatalogPanel models={m!.models} identity={m!.catalogIdentity} deliveryOptions={commerce?.allowBuyTrain==='yes'&&ownedYards.length>0?<div className="rf-order-yard"><label>Delivery yard<select value={activeBuyYard} disabled={busy} onChange={e=>{reset();setBuyYard(e.target.value);}}>{ownedYards.map(y=><option key={y.id} value={y.id}>{y.stationName} ({y.occupied}/{y.capacity})</option>)}</select></label><p>A confirmed purchase puts the train in this yard immediately.</p></div>:undefined} busy={busy} onSelectionChange={reset} priceMinor={entry=>indexedCapexMinor(entry.model.purchasePriceMinor,m!.capexIndexByYard?.[activeBuyYard]?.indexBps??10000)} actions={commerce?.allowBuyTrain==='yes'?entry=>{const powered='energyPerKm' in entry;const index=m!.capexIndexByYard?.[activeBuyYard];const amount=index?indexedCapexMinor(entry.model.purchasePriceMinor,index.indexBps):entry.model.purchasePriceMinor;const price=BigInt(amount);const targetYard=ownedYards.find(y=>y.id===activeBuyYard);const noRoom=!targetYard||targetYard.occupied>=targetYard.capacity||targetYard.baseOccupied>=targetYard.base.capacity;return action('Purchase '+entry.name+' ('+money(amount)+')','finance',{commandId:'ui:'+id(),action:{type:'buy-train',trainId:nextTrainId(),modelId:entry.model.id,yardId:activeBuyYard}},!powered?'Powered trainset or locomotive required.':noRoom?'Selected yard is full; expand yard first.':commerce.yardOffers&&!outboundModels.get(targetYard.nodeId)?.has(entry.model.id)?'No commercial service for this model here. Choose another delivery yard or train.':m!.fleetProgress?.availableSlots===0?'Company fleet limit reached; earn the next charter.':BigInt(m!.liquidity.availableCashMinor)<price?'Insufficient available cash.':'');}:undefined}/>
   {commerce?.allowBuyTrain!=='yes'&&<><Disabled label="Choose starter / order or purchase" reason="Approved company onboarding and ownership acquisition authority are pending."/><Disabled label="Create company" reason="Approved region, base, difficulty and starter scenario are not yet available."/></>}
   </>}
  </section>}
  {checked&&<section ref={yardReviewRef} tabIndex={tab==='yard'?-1:undefined} className="rf-card rf-confirm" aria-label="Confirm validated action"><h2>Confirm {checked.label}</h2><p>Validated at durable revision {checked.cursor.revision}. No game state has changed.</p>
    {checked.command.kind==='quote'&&<QuoteCard offer={checked.result as Offer}/>}
    {checked.command.kind==='licensed-route'&&<div><Pair label="Exact licence fee">{money((checked.result as {feeMinor:string}).feeMinor)}</Pair><p>Only the validated configured route will change. Existing trip terms remain immutable.</p></div>}
    {checked.command.kind==='fleet'&&(()=>{const job=(checked.result as {job:Row['maintenance']['activeJob']}).job;return job?<div><Pair label="Actual service cost if committed">{money(job.job.costMinor)}</Pair><Pair label="Service duration">{duration(job.job.endS-job.job.startS)}</Pair><Pair label="Repair / scheduled cost">{money(job.repairCostMinor)} / {money(job.scheduledCostMinor)}</Pair></div>:null;})()}
    {checked.command.kind==='finance'&&(()=>{const res=checked.result as {cashBeforeMinor:string;cashAfterMinor:string;sale?:SaleReview;capex?:CapexReview};return <div><Pair label="Cash before">{money(res.cashBeforeMinor)}</Pair><Pair label="Cash after">{money(res.cashAfterMinor)}</Pair>{res.capex&&<><Pair label="Indexed capital cost">{money(res.capex.priceMinor)}</Pair><Pair label="Game regional index / period">{res.capex.index.indexBps/100}% / {res.capex.index.tick}</Pair></>}{res.sale&&<><Pair label="Train carrying value at sale">{money(res.sale.bookValueMinor)}</Pair><Pair label="Additional noncash depreciation">{money(res.sale.noncashExpenseMinor)}</Pair><Pair label="Sale proceeds">{money(res.sale.resaleProceedsMinor)}</Pair><Pair label="Disposal gain / loss">{money(res.sale.disposalGainLossMinor)}</Pair></>}</div>;})()}
    {checked.command.kind==='bulk'&&<div>{(checked.result as {commandId:string;ok:boolean;reason?:string}[]).map(x=><p key={x.commandId}>{x.commandId}: {x.ok?'Eligible':x.reason}</p>)}</div>}
    <button className="rf-primary" type="button" disabled={busy||!!blocked} onClick={()=>commit(checked)}>Confirm commit</button><button className="rf-danger" type="button" disabled={busy} onClick={()=>setChecked(undefined)}>Cancel preview</button>
  </section>}
  <footer>Saved revision {data.view.revision} · {m!.companyId} · {m!.governance.stage}. Route and financial authority remain in the simulation.</footer>
 </>}
 </main>;
}
