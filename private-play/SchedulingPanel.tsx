import {useMemo,useRef,useState} from 'react';
import type {GuestSession} from '../src/rail/guest';
import type {Management} from '../src/rail/map/projection';
import {seriesDeparture} from '../src/rail/dispatch/commercial-series';
import {money} from '../src/ui/railway/FinanceStatements';
import {confirmReviewed,type ClockReview,type RunSerialized,type SavedCursor} from '../src/ui/railway/confirm-reviewed';
import {GameOverlay,OverlayBand,OverlayTabs} from './GameOverlay';
import './scheduling-panel.css';
import {licenceFor,licensedReturns,serviceRouteLabel as routeName} from './licensed-service-options';

type Store=GuestSession['store'];
type Series=Management['commercialSeries'][number];
type Train=Management['rows'][number];
type Industry=NonNullable<Management['industry']>;
type Trip=Management['trips'][number];
type Request={requestId:string;kind:'commercial-series';input:
 {type:'register';seriesId:string;trainId:string;outboundTemplateId:string;inboundTemplateId:string;firstDepartureSimS:number;intervalS:number;count:number}
 |{type:'cancel';seriesId:string}};
type Review={command:Request;cursor:SavedCursor;result:Series};
type Tab='schedules'|'industry';
const tabs=[{id:'schedules',label:'Timetable'},{id:'industry',label:'Industry'}] as const;
const active=(train:Train)=>train.nodeId!==null&&!train.tripId&&['IDLE','ASSIGNED'].includes(train.state);
const trainName=(row:Train)=>row.model.name+' · '+row.trainId.replace(/^trn-0*/,'TRAIN-');
const cursor=(view:{revision:number;tag:string})=>({revision:view.revision,tag:view.tag});
const formatKg=(kg:string)=>BigInt(kg).toLocaleString('en-IN')+' kg';
const quantity=(n:string,unit:string)=>unit==='Wh'||unit==='mL'
 ?(BigInt(n)/1000n).toLocaleString('en-IN')+'.'+String(BigInt(n)%1000n).padStart(3,'0')+' '+(unit==='Wh'?'kWh':'L')
 :BigInt(n).toLocaleString('en-IN')+' '+unit;

export function scheduleTime(seconds:number){
 const h=Math.floor(seconds/3600)%24,m=Math.floor(seconds/60)%60,s=seconds%60;
 return 'Day '+(Math.floor(seconds/86400)+1)+' · '+[h,m,s].map(x=>String(x).padStart(2,'0')).join(':');
}
export function scheduleOptions(m:Pick<Management,'licensedRoutes'|'templates'|'rows'|'commercialSeries'>){
 const plans=m.templates.filter(t=>licenceFor(m,t)&&t.claims.length>0&&!t.relocationYardId);
 const running=new Set(m.commercialSeries.filter(s=>s.status==='running').map(s=>s.trainId));
 return m.rows.filter(r=>active(r)&&!running.has(r.trainId)).flatMap(train=>{
  const model=plans.filter(t=>t.modelId===train.model.model.id);
  const outbound=model.filter(t=>t.origin===train.nodeId).flatMap(t=>{
   const reciprocal=licensedReturns(m,t);
   return reciprocal.length?[{template:t,reciprocal}]:[];
  });
  return outbound.length?[{train,outbound}]:[];
 });
}

export function nextScheduledDeparture(series:Series){
 return series.status==='running'&&series.attempts.length<series.count?seriesDeparture(series,series.attempts.length):null;
}
type ScheduledDayRow=
 | {key:string;time:number;kind:'Reserved';trainId:string;trip:Trip}
 | {key:string;time:number;kind:'Planned check';trainId:string;series:Series};

export function timetableDays(upcoming:readonly Trip[],series:readonly Series[],now:number){
 const events:ScheduledDayRow[]=[];
 for(const trip of upcoming){
  const {receipt}=trip, at=receipt.quote.plannedDepartureSimS;
  if(!trip.closure&&at!==undefined&&at>now)events.push({key:receipt.tripId,time:at,kind:'Reserved',trainId:receipt.trainId,trip});
 }
 for(const row of series){
  const departure=nextScheduledDeparture(row);
  if(departure!==null&&departure>now){
   events.push({key:row.seriesId,time:departure,kind:'Planned check',trainId:row.trainId,series:row});
  }
 }
 const groups=new Map<number,ScheduledDayRow[]>();
 for(const event of events.sort((a,b)=>a.time-b.time||a.key.localeCompare(b.key))){
  const day=Math.floor(event.time/86400)+1;
  const group=groups.get(day)??[];
  group.push(event);groups.set(day,group);
 }
 return [...groups.entries()];
}
function comparable(series:Series){
 const {registeredAtSimS:_,...visible}=series;
 return visible;
}
export function sameScheduleReview(a:Series,b:Series){return JSON.stringify(comparable(a))===JSON.stringify(comparable(b));}
const details=(items:readonly (readonly [string,string])[])=><dl className="rc-schedule-values">{items.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;

function IndustryPanel({industry,simTime,templates}:{industry:Industry|null;simTime:number;templates:Management['templates']}){
 if(!industry)return <p className="rc-schedule-note">Industrial stock is not enabled for the rules saved with this company.</p>;
 const routes=templates.filter(t=>t.route.id==='dhn-tata-coal'||t.route.id==='tata-bsp-steel');
 return <><OverlayBand>Industrial freight</OverlayBand><section className="rc-schedule-card" aria-label="Industrial stock">
  <h3>Mine → steel plant → customer</h3>
  <p>Saved simulation at {scheduleTime(simTime)}. Book in the existing Freight route picker using a compatible train at the origin.</p>
  {details([
   ['Mine stock',formatKg(industry.mineAvailableKg)],['Mineral reserved',formatKg(industry.mineralReservedKg)],
   ['Plant mineral input',formatKg(industry.plantInputKg)],['Steel in stock',formatKg(industry.steelAvailableKg)],
   ['Steel reserved',formatKg(industry.steelReservedKg)],['Steel delivered',formatKg(industry.steelDeliveredKg)],
   ['Mineral mined',formatKg(industry.minedKg)],['Mineral processed',formatKg(industry.processedMineralKg)],
   ['Steel produced',formatKg(industry.producedSteelKg)],['Plant waste',formatKg(industry.plantWasteKg)],
   ['Recorded transit loss',formatKg(industry.inTransitLossKg)],
  ])}
  {routes.length>0&&<p>Configured corridors: {[...new Set(routes.map(routeName))].join(' · ')}.</p>}
 </section></>;
}

function ReservationCard({trip,open}:{trip:Trip;open?:()=>void}){
 const {receipt}=trip,at=receipt.quote.plannedDepartureSimS;
 return <article className="rc-schedule-card">
  <h3>{receipt.trainId.replace(/^trn-0*/,'TRAIN-')} · Reserved</h3>
  {details([['Departure (game time)',at===undefined?'Not available':scheduleTime(at)],['Cash held at booking',money(receipt.quote.quote.reserveMinor)],...receipt.quote.quote.energy.map(e=>['Energy reserved at booking: '+e.unit,quantity(e.quantity,e.unit)] as const)])}
  {open&&<button type="button" onClick={open}>View departure receipt</button>}
 </article>;
}

export function SchedulingPanel({store,management:m,onClose,onRefresh,runSerialized,localClock,blocked,onOpenTrip}:{
 store:Store;management:Management;onClose:()=>void;onRefresh:()=>Promise<unknown>;runSerialized:RunSerialized;localClock?:ClockReview;blocked:boolean;onOpenTrip?:(tripId:string)=>void;
}){
 const [view,setView]=useState<'list'|'day'>('list');
 const [tab,setTab]=useState<Tab>('schedules'),[selection,setSelection]=useState({train:'',out:'',back:''});
 const [intervalHours,setIntervalHours]=useState('12'),[count,setCount]=useState('4'),[startMinutes,setStartMinutes]=useState('120');
 const [review,setReview]=useState<Review|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const options=useMemo(()=>scheduleOptions(m),[m]);
 const templates=useMemo(()=>new Map(m.templates.map(t=>[t.id,t])),[m.templates]);
 const trips=useMemo(()=>new Map(m.trips.map(t=>[t.receipt.tripId,t])),[m.trips]);
 const current=options.find(r=>r.train.trainId===selection.train)??options[0];
 const out=current?.outbound.find(r=>r.template.id===selection.out)??current?.outbound[0];
 const back=out?.reciprocal.find(r=>r.id===selection.back)??out?.reciprocal[0];
 const disabled=busy||blocked,hasAuthority=m.futureReservationMaxS!==null&&m.licensedRoutes!==null;
 const numbers=[Number(startMinutes),Number(intervalHours),Number(count)];
 const valid=numbers.every(Number.isInteger)&&numbers[0]>=3&&numbers[0]<=1440&&numbers[1]>=1&&numbers[1]<=168&&numbers[2]>=2&&numbers[2]<=120;
 const upcoming=m.trips.filter(t=>!t.closure&&(t.receipt.quote.plannedDepartureSimS??-1)>m.simTimeS)
  .sort((a,b)=>a.receipt.quote.plannedDepartureSimS!-b.receipt.quote.plannedDepartureSimS!);
 const series=[...m.commercialSeries].sort((a,b)=>Number(b.status==='running')-Number(a.status==='running')||b.registeredAtSimS-a.registeredAtSimS);
 const days=timetableDays(upcoming,series,m.simTimeS);
 const showDays=view==='day'&&days.length>0;
 function run(action:()=>Promise<void>){
  if(lock.current||blocked)return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  void runSerialized(action).catch((e:unknown)=>setError(e instanceof Error?e.message:String(e))).finally(()=>{lock.current=false;setBusy(false);});
 }
 async function preview(command:Request,c:SavedCursor){
  const checked=await store.checkManagement(command,c);
  if(!checked.ok)throw Error(checked.reason);
  if(!checked.result)throw Error('The simulator did not return a reviewed schedule.');
  setReview({command,cursor:c,result:checked.result as Series});
 }
 const reviewStart=()=>run(async()=>{
  if(!current||!out||!back||!valid||!hasAuthority)return;
  const data=await store.management(),live=scheduleOptions(data.management).find(r=>r.train.trainId===current.train.trainId);
  if(!live?.outbound.some(c=>c.template.id===out.template.id&&c.reciprocal.some(t=>t.id===back.id)))throw Error('Train or licensed route choices changed. Refresh and review again.');
  await preview({requestId:'timetable:'+crypto.randomUUID(),kind:'commercial-series',input:{
   type:'register',seriesId:'schedule:'+crypto.randomUUID(),trainId:current.train.trainId,outboundTemplateId:out.template.id,inboundTemplateId:back.id,
   firstDepartureSimS:data.management.simTimeS+numbers[0]*60,intervalS:numbers[1]*3600,count:numbers[2],
  }},cursor(data.view));
 });
 const reviewStop=(s:Series)=>run(async()=>{
  const data=await store.management();
  if(!data.management.commercialSeries.some(t=>t.seriesId===s.seriesId&&t.status==='running'))throw Error('This series is no longer running.');
  await preview({requestId:'timetable:'+crypto.randomUUID(),kind:'commercial-series',input:{type:'cancel',seriesId:s.seriesId}},cursor(data.view));
 });
 const confirm=()=>run(async()=>{
  if(!review)return;
  const data=await store.management();
  const res=await confirmReviewed(store,review.command,review,cursor(data.view),sameScheduleReview,localClock);
  if(res.kind==='review'){setReview({...review,cursor:res.cursor,result:res.result});setNotice('The saved schedule changed. Review the updated terms before confirming.');return;}
  setReview(null);
  setNotice(review.command.input.type==='register'?'Recurring service saved. Checks and reservations happen on the game clock.':'Future repeat checks stopped. Existing trip reservations were kept.');
  await onRefresh();
 });
 return <GameOverlay title="TIMETABLE" busy={busy} onClose={onClose} tabs={<OverlayTabs items={tabs} selected={tab} onSelect={setTab} label="Timetable sections" disabled={busy}/>}>
  {tab==='industry'?<IndustryPanel industry={m.industry} simTime={m.simTimeS} templates={m.templates}/>:<>
   <OverlayBand>Recurring service</OverlayBand>
   <p className="rc-schedule-note">Game time: {scheduleTime(m.simTimeS)}. The simulator checks cash, stock, crew and track at each departure. Registering a schedule is not a reservation.</p>
   {error&&<p className="rc-schedule-note rc-schedule-alert" role="alert">{error}</p>}
   {notice&&<p className="rc-schedule-note" role="status">{notice}</p>}
   {blocked&&<p className="rc-schedule-note">Time catch-up or save recovery must finish before changing a schedule.</p>}
   {review&&<section className="rc-schedule-card" aria-label="Review timetable changes">
    <h3>{review.command.input.type==='cancel'?'Stop future repeats?':'Confirm recurring service'}</h3>
    {details([['Outbound',routeName(templates.get(review.result.outboundTemplateId))],['Return',routeName(templates.get(review.result.inboundTemplateId))],['First planned departure',scheduleTime(review.result.firstDepartureSimS)],['Departures',String(review.result.count)],['Hours between departures',String(review.result.intervalS/3600)]])}
    {review.command.input.type==='cancel'&&<p>Stopping future checks does not cancel trips already booked.</p>}
    <div className="rc-schedule-actions"><button type="button" disabled={disabled} onClick={confirm}>{review.command.input.type==='cancel'?'Confirm stopping repeats':'Confirm recurring service'}</button>
    <button type="button" disabled={busy} onClick={()=>{setReview(null);setError('');}}>Discard review</button></div>
   </section>}
   {!hasAuthority&&<p className="rc-schedule-note">Recurring departures are not enabled in this company’s saved rules.</p>}
   {hasAuthority&&!review&&(!current||!out||!back?<p className="rc-schedule-note">To start a schedule, license both directions in route review and have an available, compatible train at either terminus.</p>:<section className="rc-schedule-card" aria-label="Set up repeating trips">
    <h3>Set up a recurring service</h3>
    <label>Train<select disabled={disabled} value={current.train.trainId} onChange={e=>setSelection({train:e.currentTarget.value,out:'',back:''})}>{options.map(x=><option key={x.train.trainId} value={x.train.trainId}>{trainName(x.train)}</option>)}</select></label>
    <label>Outbound<select disabled={disabled} value={out.template.id} onChange={e=>setSelection({train:current.train.trainId,out:e.currentTarget.value,back:''})}>{current.outbound.map(x=><option key={x.template.id} value={x.template.id}>{routeName(x.template)}</option>)}</select></label>
    <label>Return<select disabled={disabled} value={back.id} onChange={e=>setSelection({train:current.train.trainId,out:out.template.id,back:e.currentTarget.value})}>{out.reciprocal.map(t=><option key={t.id} value={t.id}>{routeName(t)}</option>)}</select></label>
    <div className="rc-schedule-inputs">
     <label>Start in (sim minutes)<input type="number" min="3" max="1440" step="1" value={startMinutes} disabled={disabled} onChange={e=>setStartMinutes(e.currentTarget.value)}/></label>
     <label>Hours between departures<input type="number" min="1" max="168" step="1" value={intervalHours} disabled={disabled} onChange={e=>setIntervalHours(e.currentTarget.value)}/></label>
     <label>Number of departures<input type="number" min="2" max="120" step="1" value={count} disabled={disabled} onChange={e=>setCount(e.currentTarget.value)}/></label>
    </div>
    <button type="button" disabled={disabled||!valid} onClick={reviewStart}>Review recurring service</button>
   </section>)}
   {days.length>0&&<div className="rc-schedule-mode"><OverlayTabs items={[{id:'list',label:'List'},{id:'day',label:'By game day'}] as const} selected={view} onSelect={setView} label="Timetable view" disabled={busy}/></div>}
   {showDays?<><OverlayBand>Upcoming departures by game day</OverlayBand>
    <p className="rc-schedule-note">Confirmed reservations and the next planned departure of each repeating service. A planned departure is not booked yet.</p>
    {days.map(([day,events])=><section className="rc-schedule-card rc-schedule-day" key={day} aria-label={'Departures on day '+day}>
     <h3>Day {day}</h3><ol>{events.map(event=>{
      const train=m.rows.find(x=>x.trainId===event.trainId);
      return <li key={event.kind+':'+event.key}>
       <div><strong>{train?trainName(train):event.trainId}</strong><small>{scheduleTime(event.time)}</small></div>
       <span className="rc-schedule-pill" data-reserved={event.kind==='Reserved'}>{event.kind==='Reserved'?'Reserved':'Planned'}</span>
       {event.kind==='Reserved'&&onOpenTrip&&<button type="button" onClick={()=>onOpenTrip(event.trip.receipt.tripId)}>View departure receipt</button>}
       {event.kind==='Planned check'&&<small>Check: {scheduleTime(event.time-event.series.leadS)}</small>}
      </li>;
     })}</ol>
    </section>)}
   </>:<>
   <OverlayBand>Saved timetables</OverlayBand>
   {!series.length&&<p className="rc-schedule-note">No recurring services saved.</p>}
   {series.map(s=>{
    const train=m.rows.find(t=>t.trainId===s.trainId),next=nextScheduledDeparture(s),last=s.attempts.at(-1);
    return <article key={s.seriesId} className="rc-schedule-card" aria-label="Saved recurring service">
     <h3>{train?trainName(train):s.trainId}</h3>
     {details([['Status',s.status],['Outbound',routeName(templates.get(s.outboundTemplateId))],['Return',routeName(templates.get(s.inboundTemplateId))],
      ['Checks made',s.attempts.length+' of '+s.count],['Bookings made',String(s.attempts.filter(x=>x.tripId).length)],['Checks missed',String(s.attempts.filter(x=>x.reason).length)],
      ...(last?[['Latest check',last.reason?'Missed: '+last.reason:last.rescheduledDepartureSimS!==undefined?'Rebooked for '+scheduleTime(last.rescheduledDepartureSimS):last.tripId?'Trip booked':'No trip recorded']] as const:[]),
      ...(next===null?[]:[['Next planned departure',scheduleTime(next)],['Next automatic check',scheduleTime(next-s.leadS)]] as const)])}
     {s.attempts.length>0&&<details><summary>Departure check history ({s.attempts.length})</summary><ol className="rc-schedule-attempts">
      {s.attempts.map((a,i)=>{
       const trip=a.tripId?trips.get(a.tripId):null;
       return <li key={a.departureSimS}><strong>{i+1}. {scheduleTime(a.departureSimS)}</strong>
        <div>{a.reason?'Missed: '+a.reason:!a.tripId?'No trip recorded':trip?.closure?.outcome==='cancelled'?'Trip cancelled':trip?.closure?.outcome==='settled'?'Trip settled':trip&&(trip.receipt.quote.plannedDepartureSimS??-1)>m.simTimeS?'Reserved':'Trip booked'}
         {a.rescheduledDepartureSimS!==undefined?' · Rebooked for '+scheduleTime(a.rescheduledDepartureSimS):''}</div>
        {a.tripId&&trip&&onOpenTrip&&<button type="button" onClick={()=>onOpenTrip(a.tripId!)}>View departure receipt</button>}</li>;
      })}
     </ol></details>}
     {s.status==='running'&&<button type="button" disabled={disabled||!!review} onClick={()=>reviewStop(s)}>Review stopping repeats</button>}
    </article>;
   })}
   <OverlayBand>Confirmed advance reservations</OverlayBand>
   {!upcoming.length&&<p className="rc-schedule-note">No train is waiting for a confirmed departure.</p>}
   {upcoming.map(t=><ReservationCard key={t.receipt.tripId} trip={t} open={onOpenTrip?()=>onOpenTrip(t.receipt.tripId):undefined}/>)}
   </>}
  </>}
 </GameOverlay>;
}
