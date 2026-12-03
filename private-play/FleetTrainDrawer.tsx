import {useMemo} from 'react';
import {ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, CircleDot, Clock, MapPin, TrainFront, Warehouse, Wrench, X} from 'lucide-react';
import type {Management} from '../src/rail/map/projection';
import {ModelArtwork} from '../src/ui/railway/ModelArtwork';
import type {TrainBucket} from './gameplay-model.mjs';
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

function nextStop(row:Row,trip:Trip|undefined,template:Management['templates'][number]|undefined){
 const motion=row.trip?.motion;
 if(!motion||!trip||!template||motion.tripId!==trip.receipt.tripId)return;
 if(motion.stationId){
  const index=template.stations.findIndex(stop=>stop.id===motion.stationId);
  return index<0?undefined:template.stations[index+1]?.name;
 }
 const route=trip.receipt.quote.routeSnapshot;
 if(!motion.edgeId)return;
 const edge=route.steps.findIndex(step=>step.edgeId===motion.edgeId);
 if(edge<0||route.steps.slice(edge+1).some(step=>step.edgeId===motion.edgeId))return;
 for(const step of route.steps.slice(edge)){
  const index=route.stopAnchors.indexOf(step.to);
  if(index>0)return template.stations[index]?.name;
 }
}

/** Only recorded departures determine a line alias; filtering, sales and tab changes cannot renumber aliases. */
function buildHistory(trips:Management['trips']){
 const latest=new Map<string,Trip>();
 const aliases=new Map<string,string>();
 for(const trip of trips){
  const id=trip.receipt.trainId;
  if(!aliases.has(id))aliases.set(id,letters(aliases.size)+'-Line');
  latest.set(id,trip);
 }
 return {latest,aliases};
}

export function FleetTrainDrawer({management,bucket,selectedId,detail,busy,bucketFor,onBucket,onSelect,onBack,onClose,onCreateRoute,onPark,onUnpark,tutorial=false}: {
 management:Management; bucket:TrainBucket; selectedId:string; detail:boolean; busy:boolean;
 bucketFor:(row:Row)=>TrainBucket; onBucket:(bucket:TrainBucket)=>void; onSelect:(trainId:string)=>void; onBack:()=>void; onClose:()=>void;
 onCreateRoute?:()=>void; onPark?:()=>void; onUnpark?:()=>void; tutorial?:boolean;
}) {
 const history=useMemo(()=>buildHistory(management.trips),[management.trips]);
 const rows=useMemo(()=>{
  const groups={enroute:[],station:[],yarded:[],pending:[]} as Record<TrainBucket,Row[]>;
  for(const row of management.rows)groups[bucketFor(row)].push(row);
  return groups;
 },[management.rows,bucketFor]);
 const current=rows[bucket].find(row=>row.trainId===selectedId);
 const firstStarter=management.trips.length===0&&management.rows.length===1&&!!current;
 const showCard=!!current&&(detail||firstStarter);
 const title=(row:Row)=>history.aliases.get(row.trainId)??trainName(row.trainId);
 const currentTrip=current?history.latest.get(current.trainId):undefined;
 const assignment=current?management.licensedRoutes?.assignments.find(item=>item.trainId===current.trainId):undefined;
 const routeId=assignment?.routeId??current?.routeId;
 const route=management.licensedRoutes?.routes.find(item=>item.routeId===routeId);
 const latestTemplate=management.templates.find(item=>item.id===currentTrip?.receipt.templateId);
 const assignedTemplate=route&&current?management.templates.find(item=>item.route.id===route.routeId&&item.modelId===current.model.model.id):undefined;
 const template=current?.trip ? latestTemplate??assignedTemplate : assignedTemplate??latestTemplate;
 const remainingDemand=template?management.passengerDemand?.[template.id]:undefined;
 const next=current?nextStop(current,currentTrip,template):undefined;
 const fare=route?.settings.fares.length===1?route.settings.fares[0]:undefined;
 const status=(row:Row)=>row.condition.conditionBps===0&&bucketFor(row)==='yarded'?'Needs repair':bucketFor(row)==='station'?'At station':statuses[row.state]??row.state.replaceAll('_',' ').toLowerCase();
 return <aside className="rc-drawer rc-fleet-drawer" aria-label="Train list" aria-busy={busy}>
   <header className="rc-drawer-title">{detail&&current&&<button className="rc-fleet-back" type="button" aria-label="Back to train list" onClick={onBack}><ArrowLeft size={18}/></button>}{tabs.find(t=>t[0]===bucket)?.[1]}<button type="button" aria-label="Close train list" onClick={onClose}><X size={20}/></button></header>
   <div className="rc-drawer-scroll rc-fleet-scroll">
     {rows[bucket].length===0&&<p className="rc-fleet-empty">No trains in this category.</p>}
     {showCard&&current?<article className="rc-train-card rc-fleet-feature" aria-label={title(current)+' train details'}>
       <header><strong>{title(current)}</strong><span><MapPin size={14} aria-hidden="true"/>{centre(current)??status(current)}</span></header>
       <div>
         {firstStarter&&(current.model.model.id==='rc-dp-01'||current.model.model.id==='rc-ep-01')?
          <img className="rc-train-image" alt={current.model.name} width="720" height={current.model.model.id==='rc-dp-01'?430:348} src={current.model.model.id==='rc-dp-01'?'./branding/starter-diesel.webp':'./branding/starter-electric.webp'}/>:
          <ModelArtwork reference={{...management.catalogIdentity,modelId:current.model.model.id,modelRevision:current.model.modelRevision}} name={current.model.name}/>}
         <div className="rc-card-row"><TrainFront aria-hidden="true"/>{current.model.name.toUpperCase()}</div>
         <div className="rc-card-row"><Wrench aria-hidden="true"/> Wear <strong>{wear(current)}</strong></div>
         {!detail&&<button className="rc-detail" type="button" onClick={()=>onSelect(current.trainId)}>ALL DETAILS</button>}
         {detail&&<dl className="rc-fleet-facts">
           <div><dt>Status</dt><dd>{status(current)}</dd></div>
           {next&&<div><dt>Next station</dt><dd>{next}</dd></div>}
           {arrival(current,currentTrip,management.simTimeS)&&<div><dt>{current.state==='RESERVED'?'Departure (sim)':'Arrival (sim)'}</dt><dd>{arrival(current,currentTrip,management.simTimeS)}</dd></div>}
           {current.maintenance?.activeJob&&<div><dt>Maintenance time left (sim)</dt><dd>{current.maintenance.activeJob.job.endS>management.simTimeS?time(current.maintenance.activeJob.job.endS-management.simTimeS):'Completion due'}</dd></div>}
           {template&&<><div><dt>Route</dt><dd>{template.stations[0]?.name} → {template.stations.at(-1)?.name}</dd></div><div><dt>Track length</dt><dd>{kilometres(template.route.distanceM)}</dd></div><div><dt>Stops en route</dt><dd>{Math.max(0,template.stations.length-2)}</dd></div></>}
           <div><dt>Max speed</dt><dd>{decimal.format(current.model.model.maxSpeedKmh)} km/h</dd></div>
           {current.trip?.motion&&<div><dt>Current speed</dt><dd>{decimal.format(current.trip.motion.speedMmPerS*.0036)} km/h</dd></div>}
           {'rangeM' in current.model.model&&<div><dt>Range</dt><dd>{kilometres(current.model.model.rangeM)}</dd></div>}
           {current.model.model.capacitySeats>0&&<div><dt>Passenger seats</dt><dd>{integer.format(current.model.model.capacitySeats)}</dd></div>}
           {current.model.model.cargoCapacityKg>0&&<div><dt>Cargo capacity</dt><dd>{integer.format(current.model.model.cargoCapacityKg)} kg</dd></div>}
           {'energyPerKm' in current.model&&current.model.energyPerKm.map(rate=><div key={rate.unit}><dt>{rate.unit==='mL'?'Diesel':rate.unit==='Wh'?'Electricity':'Fuel'} per km</dt><dd>{decimal.format(Number(rate.quantityPerKm)/1000)} {rate.unit==='mL'?'L':rate.unit==='Wh'?'kWh':'kg'}</dd></div>)}
           {fare&&<div><dt>Configured base fare</dt><dd>{cash(fare.policy.baseMinor)}</dd></div>}
           {remainingDemand!==undefined&&<div><dt>Remaining passenger demand</dt><dd>{integer.format(remainingDemand)}</dd></div>}
         </dl>}
       </div>
     </article>:rows[bucket].length>0&&<div className="rc-fleet-compact">
       <div className="rc-fleet-columns" aria-hidden="true"><span>LINE</span><span>WEAR</span><span>ARRIVAL</span></div>
       {rows[bucket].map(row=><button className="rc-fleet-compact-row" type="button" key={row.trainId} onClick={()=>onSelect(row.trainId)} aria-label={'Open '+title(row)+' train details'}>
         <span className="rc-fleet-line"><TrainFront size={14} aria-hidden="true"/><span><b>{title(row)}</b><small>{bucket==='station'?centre(row)??status(row):status(row)}</small></span></span>
         <span className="rc-fleet-wear">{wear(row)}</span><span className="rc-fleet-arrival">{arrival(row,history.latest.get(row.trainId),management.simTimeS)??'—'}<ChevronRight size={14} aria-hidden="true"/></span>
       </button>)}
     </div>}
   </div>
   {current&&(showCard||tutorial)&&(onCreateRoute||onPark||onUnpark)&&<div className="rc-route-actions rc-fleet-actions"><h2>ROUTE ACTIONS</h2>
    {onCreateRoute&&<button className={'rc-primary-action'+(tutorial?' rc-teach-highlight':'')} disabled={busy} type="button" onClick={onCreateRoute}>+ CREATE NEW ROUTE</button>}
    {onPark&&<button className="rc-fleet-secondary" disabled={busy} type="button" onClick={onPark}>PARK LOCOMOTIVE</button>}
    {onUnpark&&<button className="rc-fleet-secondary" disabled={busy} type="button" onClick={onUnpark}>RELEASE FROM YARD</button>}
   </div>}
   <button className="rc-drawer-handle" type="button" aria-label="Collapse train list" onClick={onClose}><ChevronLeft/></button>
   <nav className="rc-drawer-tabs" aria-label="Fleet status">{tabs.map(([id,name,Icon])=><button type="button" key={id} aria-pressed={bucket===id} aria-label={name+' ('+rows[id].length+')'} onClick={()=>onBucket(id)}><i>{rows[id].length}</i><Icon aria-hidden="true"/>{name}</button>)}</nav>
 </aside>;
}
