import {seriesDeparture} from '../src/rail/dispatch/commercial-series';
import type {Management} from '../src/rail/map/projection';
import {energyTotals,payloadLegRows,readTrainMotion} from './train-operations';

type Row=Management['rows'][number];
type Trip=Management['trips'][number];
type Stations=Management['templates'][number]['stations'];
type Series=Management['commercialSeries'][number];
const number=new Intl.NumberFormat('en-IN',{maximumFractionDigits:3});
const kilometres=(m:number)=>number.format(m/1000)+' km';
const clock=(total:number)=>{
 const s=Math.max(0,Math.floor(total)),h=Math.floor(s/3600);
 return h+'h '+String(Math.floor(s/60)%60).padStart(2,'0')+'m '+String(s%60).padStart(2,'0')+'s';
};
const kg=(n:number)=>number.format(n)+' kg'+(n===0?' (empty)':'');

export function TrainOperationsPanel({row,trip,stations,series,simTimeS,catchupPending,onReceipt,busy}:{
 row:Row;trip?:Trip;stations?:Stations;series?:Series;simTimeS:number;catchupPending?:boolean;onReceipt?:()=>void;busy:boolean;
}){
 const sample=readTrainMotion(row,trip,simTimeS);
 const legs=trip?payloadLegRows(trip.receipt,stations):[];
 const closed=trip?.energy?.closed;
 const closedDistance=trip?.closure?.distanceM;
 const knownClosedDistance=closedDistance!==undefined&&Number.isSafeInteger(closedDistance)?closedDistance:null;
 const carried=trip?.energy&&!closed?energyTotals(trip.energy.allocations):[];
 const used=closed?energyTotals(closed.consumed):[];
 const peakBooked=trip?.receipt&&'payloadKg' in trip.receipt?trip.receipt.payloadKg:undefined;
 const attempts=series?.attempts??[];
 const success=attempts.filter(a=>a.tripId!==null).length;
 const missed=attempts.filter(a=>a.reason!==null).length;
 const planned=series?.status==='running'&&attempts.length<series.count
  ?seriesDeparture(series,attempts.length):null;
 return <section className="rc-fleet-operation" aria-label="Train operations">
  <h3>{sample?'LIVE TRIP':trip?'LATEST TRIP':'TRAIN OPERATIONS'}</h3>
  <p>{catchupPending?'Saved simulation sample · offline catch-up pending':sample?'Authoritative simulation sample · '+clock(sample.sampleSimS):row.trip?'Live telemetry is not available for this saved sample.':trip?'Recorded trip · no live movement for this train.':'No trip recorded for this train yet.'}</p>
  {(sample||knownClosedDistance!==null||peakBooked!==undefined||carried.length>0||closed)&&<dl className="rc-fleet-facts">
   {sample&&<>
    <div><dt>Current speed</dt><dd>{number.format(sample.speedKmh)} km/h</dd></div>
    <div><dt>Distance travelled</dt><dd>{kilometres(sample.travelledM)} of {kilometres(sample.totalM)}</dd></div>
    <div><dt>Distance remaining</dt><dd>{kilometres(sample.remainingM)}</dd></div>
    {sample.arrivalEtaS!==null&&<div><dt>Expected ETA (sim)</dt><dd>{sample.arrivalEtaS>0?clock(sample.arrivalEtaS):'Arrival due'}</dd></div>}
    {sample.departureEtaS!==null&&<div><dt>Scheduled departure (sim)</dt><dd>{sample.departureEtaS>0?clock(sample.departureEtaS):'Departure due'}</dd></div>}
   </>}
   {!sample&&trip?.closure&&knownClosedDistance!==null&&<div><dt>Recorded distance</dt><dd>{kilometres(knownClosedDistance)} · {trip.closure.outcome==='settled'?'settled':'cancelled'}</dd></div>}
   {peakBooked!==undefined&&<div><dt>{legs.length?'Peak booked load':'Booked load'}</dt><dd>{kg(peakBooked)}</dd></div>}
   {legs.map(leg=><div data-active-leg={sample?.activeLeg===leg.index||undefined} key={leg.index}>
    <dt>{leg.label}{sample?.activeLeg===leg.index?' (current leg)':''}</dt><dd>{kg(leg.kg)}</dd>
   </div>)}
   {carried.map(item=><div key={item.unit}><dt>{item.unit==='Wh'?'Electricity held':item.unit==='mL'?'Diesel held':'Fuel held'}</dt><dd>{item.text}</dd></div>)}
   {closed&&used.map(item=><div key={item.unit}><dt>{item.unit==='Wh'?'Electricity used':item.unit==='mL'?'Diesel used':'Fuel used'}</dt><dd>{item.text}</dd></div>)}
   {closed?.outcome==='released'&&<div><dt>Energy hold</dt><dd>Released without use</dd></div>}
  </dl>}
  {carried.length>0&&<p>Held inventory is not consumption. Actual use posts when the trip settles.</p>}
  {trip&&onReceipt&&<button className="rc-fleet-secondary rc-fleet-receipt" type="button" disabled={busy} onClick={onReceipt}>OPEN TRIP RECEIPT</button>}
  {series&&<div aria-label="Recurring service status">
   <h4>RECURRING SERVICE</h4>
   <dl className="rc-fleet-facts">
    <div><dt>Status</dt><dd>{series.status}</dd></div>
    <div><dt>Slot attempts</dt><dd>{attempts.length} of {series.count}</dd></div>
    <div><dt>Accepted / skipped</dt><dd>{success} / {missed}</dd></div>
    {planned!==null&&<div><dt>Next planned slot (sim)</dt><dd>{planned>simTimeS?'In '+clock(planned-simTimeS):'Slot due'}</dd></div>}
   </dl>
  </div>}
 </section>;
}
