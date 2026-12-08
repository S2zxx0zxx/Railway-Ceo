import {useMemo,useState,type CSSProperties} from 'react';
import {ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, CircleDot, Clock, Fuel, Zap, MapPin, TrainFront, Warehouse, Wrench, X} from 'lucide-react';
import type {Management} from '../src/rail/map/projection';
import {ModelArtwork} from '../src/ui/railway/ModelArtwork';
import {inServiceAtStation,type TrainBucket} from './gameplay-model.mjs';
import {amount} from './EnergyMarketPanel';
import {TrainOperationsPanel} from './TrainOperationsPanel';
import './fleet-train-drawer.css';

type Row=Management['rows'][number];
type Trip=Management['trips'][number];
const tabs=[['enroute','ENROUTE',ArrowRight],['station','STATION',CircleDot],['yarded','YARDED',Warehouse],['pending','PENDING',Clock]] as const;
const statuses:Record<string,string>={IDLE:'Available',ASSIGNED:'Assigned',PARKED:'Parked',RUNNING:'En route',DWELL:'At intermediate stop',ARRIVED:'Arrived',SETTLED:'At station',SERVICE:'In maintenance',OUT_OF_SERVICE:'Out of service',RESERVED:'Awaiting departure'};
const integer=new Intl.NumberFormat('en-IN');
const decimal=new Intl.NumberFormat('en-IN',{maximumFractionDigits:2});
const kilometres=(metres:number)=>decimal.format(metres/1000)+' km';
const cash=(minor:string)=>{const n=BigInt(minor);const abs=n<0n?-n:n;return (n<0n?'−':'')+'₹'+(abs/100n).toLocaleString('en-IN')+'.'+String(abs%100n).padStart(2,'0');};
const wear=(row:Row)=>((10000-row.condition.conditionBps)/100).toFixed(2)+'%';
const trainName=(id:string)=>id.replace(/^trn-0*/,'TRAIN-');
const centre=(row:Row)=>row.location?.[0]?.name;

function letters(index:number){
 let n=index+1,label='';
 while(n>0){n--;label=String.fromCharCode(65+n%26)+label;n=Math.floor(n/26);}
 return label;
}
function time(seconds:number){
 const minutes=Math.floor(Math.max(0,seconds)/60),h=Math.floor(minutes/60),m=minutes%60;
 if(h>=24)return Math.floor(h/24)+'d '+h%24+'h';
 if(h>0)return h+'h '+m+'m';
 return m>0?m+'m':'<1m';
}
function arrival(row:Row,trip:Trip|undefined,simTimeS:number){
 if(row.state==='RESERVED'&&row.trip){
  return row.trip.departureSimS>simTimeS?'Departs in '+time(row.trip.departureSimS-simTimeS):'Departure due';
 }
 if(row.state==='RUNNING'||row.state==='DWELL'){
  const expected=row.trip?.expectedArrivalSimS;
  if(expected===undefined)return null;
  return expected>simTimeS?time(expected-simTimeS)+' ETA':'Arrival due';
 }
 const arrived=trip?.closure?.arrivalSimS;
 if(!row.yardId&&trip?.closure?.outcome==='settled'&&trip.closure.nodeId===row.nodeId&&arrived!==undefined&&arrived!==null){
  return arrived>=simTimeS?'Just arrived':time(simTimeS-arrived)+' ago';
 }
 return null;
}

/** Only recorded departures determine a line alias; filtering, sales and tab changes cannot renumber aliases. */
function buildHistory(trips:Management['trips']){
 const latest=new Map<string,Trip>();
 const aliases=new Map<string,string>();
 const byId=new Map<string,Trip>();
 for(const trip of trips){
  const id=trip.receipt.trainId;
  if(!aliases.has(id))aliases.set(id,letters(aliases.size)+'-Line');
  byId.set(trip.receipt.tripId,trip);
  const prior=latest.get(id);
  if(!prior||trip.receipt.atSimS>=prior.receipt.atSimS)latest.set(id,trip);
 }
 return {latest,aliases,byId};
}

export function FleetTrainDrawer({management,bucket,selectedId,detail,busy,bucketFor,onBucket,onSelect,onBack,onClose,onCreateRoute,routeBlockReason,onPark,onUnpark,onReviewSelected,canReviewSelected,tutorial=false,onOpenTripReceipt,catchupPending,nextScheduledStop,currentScheduledStop,nextPass,onLocate}: {
 management:Management; bucket:TrainBucket; selectedId:string; detail:boolean; busy:boolean;
 bucketFor:(row:Row)=>TrainBucket; onBucket:(bucket:TrainBucket)=>void; onSelect:(trainId:string)=>void; onBack:()=>void; onClose:()=>void;
 onCreateRoute?:()=>void; routeBlockReason?:string; onPark?:()=>void; onUnpark?:()=>void; tutorial?:boolean;
 onReviewSelected?:(trainId:string)=>void; canReviewSelected?:(row:Row)=>boolean;
 onOpenTripReceipt?:(tripId:string)=>void; catchupPending?:boolean;
 nextScheduledStop?:string;currentScheduledStop?:string;nextPass?:{name:string;distanceM:number};onLocate?:()=>void;
}) {
 const [serviceOnly,setServiceOnly]=useState(false);
 const [checked,setChecked]=useState<ReadonlySet<string>>(()=>new Set());
 const history=useMemo(()=>buildHistory(management.trips),[management.trips]);
 const restyledRoutes=useMemo(()=>({
  assignments:new Map(management.licensedRoutes?.assignments.map(a=>[a.trainId,a.routeId])),
  colors:new Map(management.licensedRoutes?.routes.map(r=>[r.routeId,r.settings.color])),
  templateRoutes:new Map(management.templates.map(t=>[t.id,t.route.id])),
 }),[management.licensedRoutes,management.templates]);
 const rows=useMemo(()=>{
  const groups={enroute:[],station:[],yarded:[],pending:[]} as Record<TrainBucket,Row[]>;
  for(const row of management.rows)groups[bucketFor(row)].push(row);
  return groups;
 },[management.rows,bucketFor]);
 const current=rows[bucket].find(row=>row.trainId===selectedId);
 const firstStarter=management.trips.length===0&&management.rows.length===1&&!!current;
 const showCard=!!current&&(detail||firstStarter);
 const stationList=bucket==='station'&&!showCard;
 const compactRows=stationList&&serviceOnly ? rows.station.filter(inServiceAtStation) : rows[bucket];
 const reviewable=stationList&&onReviewSelected&&canReviewSelected ? compactRows.filter(canReviewSelected) : [];
 const reviewableIds=new Set(reviewable.map(r=>r.trainId));
 const selectedForReview=reviewable.filter(r=>checked.has(r.trainId));
 const hideServiceToggle=rows.station.length===0;
 const chooseRow=(id:string,value:boolean)=>setChecked(old=>{const next=new Set(old);if(value)next.add(id);else next.delete(id);return next;});
 const chooseAll=(value:boolean)=>setChecked(value?new Set(reviewableIds):new Set());
 const title=(row:Row)=>history.aliases.get(row.trainId)??trainName(row.trainId);
 const currentTrip=current?(current.tripId?history.byId.get(current.tripId):history.latest.get(current.trainId)):undefined;
 const currentSeries=current?management.commercialSeries?.find(s=>s.trainId===current.trainId&&s.status==='running'):undefined;
 const metered=current?.trip?.energyUsed;
 const closed=currentTrip?.energy?.closed?.consumed;
 const consumed=new Map<string,bigint>();
 for(const a of metered??closed??[])consumed.set(a.unit,(consumed.get(a.unit)??0n)+BigInt(a.quantity));
 const trainRates=current&&'energyPerKm' in current.model?current.model.energyPerKm:[];
 const renderDraw=[...consumed].map(([u,n])=>u==='mL'||u==='Wh'?amount(n,u):decimal.format(Number(n)/1000)+' kg').join(' · ');
 const assignment=current?management.licensedRoutes?.assignments.find(item=>item.trainId===current.trainId):undefined;
 const routeId=assignment?.routeId??current?.routeId;
 const route=management.licensedRoutes?.routes.find(item=>item.routeId===routeId);
 const latestTemplate=management.templates.find(item=>item.id===currentTrip?.receipt.templateId);
 const assignedTemplate=route&&current?management.templates.find(item=>item.route.id===route.routeId&&item.modelId===current.model.model.id):undefined;
 const template=current?.trip ? latestTemplate??assignedTemplate : assignedTemplate??latestTemplate;
 const remainingDemand=template?management.passengerDemand?.[template.id]:undefined;

 const fare=route?.settings.fares.length===1?route.settings.fares[0]:undefined;
 const status=(row:Row)=>row.condition.conditionBps===0&&bucketFor(row)==='yarded'?'Needs repair':bucketFor(row)==='station'?'At station':statuses[row.state]??row.state.replaceAll('_',' ').toLowerCase();
 const rowColor=(row:Row)=>{
  const historyTemplate=history.latest.get(row.trainId)?.receipt.templateId;
  const pastRoute=historyTemplate?restyledRoutes.templateRoutes.get(historyTemplate):undefined;
  const assigned=restyledRoutes.assignments.get(row.trainId)??row.routeId??pastRoute;
  return assigned?restyledRoutes.colors.get(assigned):undefined;
 };
 return <aside className="rc-drawer rc-fleet-drawer" aria-label="Train list" aria-busy={busy}>
   <header className="rc-drawer-title">{detail&&current&&<button className="rc-fleet-back" type="button" aria-label="Back to train list" onClick={onBack}><ArrowLeft size={18}/></button>}{bucket==='station'?'AT STATION':tabs.find(t=>t[0]===bucket)?.[1]}<button type="button" aria-label="Close train list" onClick={onClose}><X size={20}/></button></header>
   {current&&(showCard||tutorial)&&(onCreateRoute||routeBlockReason||onPark||onUnpark)&&<div className="rc-route-actions rc-fleet-actions rc-fleet-route-entry" aria-label="Route actions">
    {onUnpark&&<button className="rc-primary-action" disabled={busy} type="button" onClick={onUnpark}>RELEASE FROM YARD</button>}
    {(onCreateRoute||routeBlockReason)&&<button className={'rc-primary-action'+(tutorial&&onCreateRoute?' rc-teach-highlight':'')} disabled={busy||!onCreateRoute}
      aria-describedby={routeBlockReason?'rc-fleet-route-reason':undefined} type="button" onClick={onCreateRoute}>+ CREATE NEW ROUTE</button>}
    {routeBlockReason&&<p id="rc-fleet-route-reason">{routeBlockReason}</p>}
   </div>}
   <div className="rc-drawer-scroll rc-fleet-scroll">
     {rows[bucket].length===0&&<p className="rc-fleet-empty">No trains in this category.</p>}
     {showCard&&current?<article className="rc-train-card rc-fleet-feature" aria-label={title(current)+' train details'}>
       <header><strong>{title(current)}</strong><span><MapPin size={14} aria-hidden="true"/>{centre(current)??status(current)}</span></header>
       <div>
         {detail&&<TrainOperationsPanel row={current} trip={currentTrip} stations={latestTemplate?.stations}
           series={currentSeries} simTimeS={management.simTimeS} busy={busy} catchupPending={catchupPending}
           onReceipt={onOpenTripReceipt&&currentTrip?()=>onOpenTripReceipt(currentTrip.receipt.tripId):undefined}/>}
         {firstStarter&&(current.model.model.id==='rc-dp-01'||current.model.model.id==='rc-ep-01')?
          <img className="rc-train-image" alt={current.model.name} width="720" height={current.model.model.id==='rc-dp-01'?430:348} src={current.model.model.id==='rc-dp-01'?'./branding/starter-diesel.webp':'./branding/starter-electric.webp'}/>:
          <ModelArtwork reference={{...management.catalogIdentity,modelId:current.model.model.id,modelRevision:current.model.modelRevision}} name={current.model.name}/>}
         <div className="rc-card-row"><TrainFront aria-hidden="true"/>{current.model.name.toUpperCase()}</div>
         <div className="rc-card-row"><Wrench aria-hidden="true"/> Wear <strong>{wear(current)}</strong></div>
         {trainRates.map(rate=><div className="rc-card-row" key={rate.mode}>{rate.unit==='Wh'?<Zap aria-hidden="true"/>:<Fuel aria-hidden="true"/>}
          <span>{rate.unit==='Wh'?'Electricity':rate.unit==='mL'?'Diesel':rate.mode}</span><strong>{decimal.format(Number(rate.quantityPerKm)/1000)} {rate.unit==='Wh'?'kWh':rate.unit==='mL'?'L':'kg'}/km</strong>
         </div>)}
         {!detail&&<button className="rc-detail" type="button" onClick={()=>onSelect(current.trainId)}>ALL DETAILS</button>}
         {detail&&onLocate&&<button className="rc-fleet-secondary rc-fleet-receipt" type="button" onClick={onLocate} disabled={busy}><MapPin size={15} aria-hidden="true"/> LOCATE THIS TRAIN</button>}
         {detail&&<dl className="rc-fleet-facts">
           <div><dt>Status</dt><dd>{status(current)}</dd></div>
           {currentScheduledStop&&<div><dt>Stopped at</dt><dd>{currentScheduledStop}</dd></div>}
           {nextScheduledStop&&<div><dt>Next scheduled stop</dt><dd>{nextScheduledStop}</dd></div>}
           {nextPass&&<div><dt>Pass-through ahead</dt><dd>{nextPass.name} · {kilometres(nextPass.distanceM)}</dd></div>}
           {arrival(current,currentTrip,management.simTimeS)&&<div><dt>{current.state==='RESERVED'?'Departure (sim)':'Arrival (sim)'}</dt><dd>{arrival(current,currentTrip,management.simTimeS)}</dd></div>}
           {current.maintenance?.activeJob&&<div><dt>Maintenance time left (sim)</dt><dd>{current.maintenance.activeJob.job.endS>management.simTimeS?time(current.maintenance.activeJob.job.endS-management.simTimeS):'Completion due'}</dd></div>}
           {template&&<><div><dt>Route</dt><dd>{template.stations[0]?.name} → {template.stations.at(-1)?.name}</dd></div><div><dt>Track length</dt><dd>{kilometres(template.route.distanceM)}</dd></div><div><dt>Stops en route</dt><dd>{Math.max(0,template.stations.length-2)}</dd></div></>}
           <div><dt>Max speed</dt><dd>{decimal.format(current.model.model.maxSpeedKmh)} km/h</dd></div>
           {'rangeM' in current.model.model&&<div><dt>Range</dt><dd>{kilometres(current.model.model.rangeM)}</dd></div>}
           {current.model.model.capacitySeats>0&&<div><dt>Passenger seats</dt><dd>{integer.format(current.model.model.capacitySeats)}</dd></div>}
           {current.model.model.cargoCapacityKg>0&&<div><dt>Cargo capacity</dt><dd>{integer.format(current.model.model.cargoCapacityKg)} kg</dd></div>}
           {renderDraw&&<div><dt>{metered?'Used on this trip':'Used on last trip'}</dt><dd data-testid="train-energy-used">{renderDraw}</dd></div>}
           {fare&&<div><dt>Configured base fare</dt><dd>{cash(fare.policy.baseMinor)}</dd></div>}
           {remainingDemand!==undefined&&<div><dt>Remaining passenger demand</dt><dd>{integer.format(remainingDemand)}</dd></div>}
         </dl>}
       </div>
     </article>:compactRows.length>0&&<div className="rc-fleet-compact" data-selectable={reviewable.length>0||undefined}>
       <div className="rc-fleet-columns"><span>ROUTE</span><span>WEAR</span><span>{bucket==='station'?'ARRIVED':bucket==='enroute'?'ARRIVAL':bucket==='pending'?'DEPARTURE':'STATUS'}</span>{reviewable.length>0&&<input aria-label="Select all reviewable trains" type="checkbox" checked={selectedForReview.length===reviewable.length} ref={input=>{if(input)input.indeterminate=selectedForReview.length>0&&selectedForReview.length<reviewable.length;}} onChange={e=>chooseAll(e.target.checked)} disabled={busy}/>}</div>
       {compactRows.map(row=>{const color=rowColor(row);const available=inServiceAtStation(row);return <div className="rc-fleet-row-wrap" key={row.trainId} style={color?{'--fleet-route-color':color} as CSSProperties:undefined}>
         <button className="rc-fleet-compact-row" type="button" onClick={()=>onSelect(row.trainId)} aria-label={'Open '+title(row)+' train details'} disabled={busy}>
           <span className="rc-fleet-line"><span><b>{title(row)}</b>{bucket!=='station'&&<small>{status(row)}</small>}</span><TrainFront size={14} aria-hidden="true"/></span>
           <span className="rc-fleet-wear">{wear(row)}</span><span className="rc-fleet-arrival">{bucket==='yarded'?status(row):arrival(row,history.latest.get(row.trainId),management.simTimeS)??'—'}{bucket==='station'?<i className="rc-fleet-status-dot" data-ready={available} aria-label={available?'In service':'Not in service'}/>:<ChevronRight size={12} aria-hidden="true"/>}</span>
         </button>
         {reviewable.length>0&&(reviewableIds.has(row.trainId)?<input type="checkbox" aria-label={'Select '+title(row)+' for departure review'} checked={checked.has(row.trainId)} onChange={e=>chooseRow(row.trainId,e.target.checked)} disabled={busy}/>:<span className="rc-fleet-row-spacer"/>)}
       </div>;})}
     </div>}
     {stationList&&serviceOnly&&rows.station.length>0&&!compactRows.length&&<p className="rc-fleet-empty">No trains at this station are currently in service.</p>}
   </div>
   {stationList&&!hideServiceToggle&&<div className="rc-route-actions rc-fleet-actions rc-fleet-station-actions"><h2>FLEET ACTIONS</h2>
    {onReviewSelected&&reviewable.length>0&&<button type="button" className="rc-primary-action" disabled={busy||selectedForReview.length!==1} onClick={()=>{const selected=selectedForReview[0];if(selectedForReview.length===1&&selected)onReviewSelected(selected.trainId);}}>REVIEW DEPARTURE</button>}
    {onReviewSelected&&reviewable.length>0&&<p>{selectedForReview.length>1?'Review one train at a time.':'Ticket review is required before departure.'}</p>}
    <label className="rc-fleet-service-switch"><span>IN SERVICE</span><input type="checkbox" role="switch" aria-label="Show only in-service trains" checked={serviceOnly} disabled={busy} onChange={e=>{setServiceOnly(e.target.checked);setChecked(new Set());}}/><i aria-hidden="true"/></label>
   </div>}
   {current&&(showCard||tutorial)&&onPark&&<div className="rc-route-actions rc-fleet-actions rc-fleet-parking"><button className="rc-fleet-secondary" disabled={busy} type="button" onClick={onPark}>PARK LOCOMOTIVE</button></div>}
   <button className="rc-drawer-handle" type="button" aria-label="Collapse train list" onClick={onClose}><ChevronLeft/></button>
   <nav className="rc-drawer-tabs" aria-label="Fleet status">{tabs.map(([id,name,Icon])=><button type="button" key={id} aria-pressed={bucket===id} aria-label={name+' ('+rows[id].length+')'} onClick={()=>{setChecked(new Set());onBucket(id);}}><i>{rows[id].length}</i><Icon aria-hidden="true"/>{name}</button>)}</nav>
 </aside>;
}
