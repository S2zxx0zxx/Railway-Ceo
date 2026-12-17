import {serviceRouteLabel} from './licensed-service-options';
import {previewRouteHold,projectBaseTripSettlement} from '../src/ui/railway/route-financial-view';
import {useState, type CSSProperties, type ReactNode} from 'react';
import {ArrowLeft, X} from 'lucide-react';
import {calculateFare} from '../src/rail/economy/revenue';
import type {Management} from '../src/rail/map/projection';
import {stationBookingLabels} from './gameplay-model.mjs';
import {energyQuantityText as energyUnit,energyTotals,payloadLegRows} from './train-operations';
import './route-ticket-review.css';

type Template=Management['templates'][number];
type Registered=NonNullable<Management['licensedRoutes']>['routes'][number];
type Offer=Management['quotes'][number];
type Trip=Management['trips'][number];
type FarePolicy={baseMinor:string;rateMinorPerKm:string;discountBps:number;capMinor:string};
export type RouteTicketDraft={name:string;color:string;fares:{classId:string;policy:FarePolicy}[]};
type FareInput={base:string;rate:string;discount:string;cap:string};

function decimalText(value:string|number|bigint){
  const n=BigInt(value), abs=n<0n?-n:n;
  return (n<0n?'-':'')+(abs/100n).toString()+'.'+(abs%100n).toString().padStart(2,'0');
}
const money=(value:string|bigint)=>{
  const [whole,fraction]=decimalText(value).split('.');
  return (whole.startsWith('-')?'−':'')+'₹'+BigInt(whole.replace('-','')).toLocaleString('en-IN')+'.'+fraction;
};
function parseDecimal(value:string){
  const part=/^(\d{1,28})(?:\.(\d{1,2}))?$/.exec(value.trim());
  return part?(BigInt(part[1])*100n+BigInt((part[2]??'').padEnd(2,'0'))).toString():null;
}
const toInputs=(p:FarePolicy):FareInput=>({base:decimalText(p.baseMinor),rate:decimalText(p.rateMinorPerKm),discount:decimalText(p.discountBps),cap:decimalText(p.capMinor)});
function toPolicy(input:FareInput):FarePolicy|null{
  const baseMinor=parseDecimal(input.base),rateMinorPerKm=parseDecimal(input.rate),capMinor=parseDecimal(input.cap);
  const discount=parseDecimal(input.discount);
  if(baseMinor===null||rateMinorPerKm===null||capMinor===null||discount===null||BigInt(discount)>10000n)return null;
  return {baseMinor,rateMinorPerKm,capMinor,discountBps:Number(discount)};
}
const count=(value:number)=>value.toLocaleString('en-IN');
const distance=(m:number)=>(m/1000).toLocaleString('en-IN',{maximumFractionDigits:3})+' km';
function duration(s:number){
  const h=Math.floor(s/3600),m=Math.floor(s/60)%60,t=s%60;
  return [h,m,t].map(n=>String(n).padStart(2,'0')).join(':');
}
const rows=(values:readonly (readonly [string,ReactNode])[])=><dl className="rc-ticket-values">{values.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;

export function RouteTicketReview({template,registered,licenceConflict=false,recurringConflict=false,allowDynamicFares,capacitySeats,simulationRate,feeMinor,offer,busy,blocked=false,onBack,onPreview,onConfirmLicence,onDepart,onPrepareFuture,onRegisterSeries,onCancelSeries,returnOptions=[],series,industry,suggestedName,remainingDemand,availableCashMinor,passThrough=[]}:{
  template:Template;registered?:Registered|null;licenceConflict?:boolean;recurringConflict?:boolean;allowDynamicFares:boolean;capacitySeats?:number; simulationRate?:number;
  feeMinor?:string;offer?:Offer|null;busy:boolean;blocked?:boolean;onBack:()=>void;
  onPreview:(draft:RouteTicketDraft)=>void;onConfirmLicence:()=>void;onDepart:()=>void;onPrepareFuture?:()=>void;returnOptions?:readonly Template[];onRegisterSeries?:(hours:number,count:number,returnId:string)=>void;onCancelSeries?:()=>void;
  industry?:{mineAvailableKg:string;mineralReservedKg:string;plantInputKg:string;steelAvailableKg:string;steelReservedKg:string;steelDeliveredKg:string}|null;
  series?:{status:string;count:number;attempts:readonly {tripId:string|null;reason:string|null;rescheduledDepartureSimS?:number}[]};
  suggestedName?:string;remainingDemand?:number;availableCashMinor?:string;
  passThrough?:readonly {id:string;name:string;distanceM:number}[];
}){
  const configured=new Map(template.claims.flatMap(c=>c.pricing.kind==='passenger'?[[c.pricing.classId,c.pricing.policy] as const]:[]));
  const baseFares=registered?new Map(registered.settings.fares.map(f=>[f.classId,f.policy] as const)):configured;
  const [name,setName]=useState(suggestedName??template.stations.map(x=>x.name).join(' – ').slice(0,80));
  const [color,setColor]=useState('#9835a2');
  const [repeatHours,setRepeatHours]=useState('12'),[repeatCount,setRepeatCount]=useState('4');
  const [returnId,setReturnId]=useState('');
  const selectedReturn=returnOptions.find(t=>t.id===returnId)??(!returnId&&returnOptions.length===1?returnOptions[0]:undefined);
  const [fareInputs,setFareInputs]=useState(()=>Object.fromEntries([...baseFares].map(([id,p])=>[id,toInputs(p)])));
  const isPrepared=feeMinor!==undefined, quote=offer?.quote.quote;
  const hold=quote&&availableCashMinor!==undefined?previewRouteHold(availableCashMinor,quote.reserveMinor):null;
  const editable=!registered&&!isPrepared&&!offer&&!busy;
  const fareEditable=editable&&allowDynamicFares;
  const fareList=[...baseFares].map(([classId,defaults])=>{
    const input=registered?toInputs(defaults):fareInputs[classId]??toInputs(defaults);
    return {classId,input,policy:allowDynamicFares&&!registered?toPolicy(input):defaults};
  });
  const invalid=fareList.some(f=>!f.policy)||(!registered&&!name.trim());
  const action=quote?onDepart:isPrepared?onConfirmLicence:()=>onPreview({name:registered?.settings.name??name.trim(),color:registered?.settings.color??color,fares:fareList.flatMap(x=>x.policy?[{classId:x.classId,policy:x.policy}]:[])});
  const stationLabels=stationBookingLabels(template);
  const inspection=template.inspection;
  const routeColor=registered?.settings.color??color;
  const servicePattern=template.risks?.find(r=>r.id==='service-pattern')?.reason;
  const lineLabel=template.risks?.find(r=>r.id==='batch01-line-label')?.reason;
  return <section className="rc-ticket-review" aria-label="Route and ticket review" aria-busy={busy}>
    <header className="rc-ticket-header"><button type="button" disabled={busy} onClick={onBack} aria-label="Back from route review"><ArrowLeft size={21}/></button><h2>{quote?'DEPARTURE REVIEW':'NEW ROUTE'}</h2></header>
    <div className="rc-ticket-scroll">
      {recurringConflict&&!quote&&<section className="rc-ticket-box" aria-label="Recurring service conflict">
        <p role="status">Stop future repeats before switching routes. Existing reservations stay in place.</p>
        {onCancelSeries&&<button type="button" disabled={busy||blocked} onClick={onCancelSeries}>STOP FUTURE REPEATS</button>}
      </section>}
      <section className="rc-ticket-box" aria-labelledby="rc-route-info">
        <h3 id="rc-route-info">ROUTE DATA</h3>
        <div className="rc-ticket-identity">
          <label>Line name<input value={registered?.settings.name??name} maxLength={80} disabled={!editable} onChange={e=>setName(e.currentTarget.value)}/></label>
          <label>Line color<input type="color" value={routeColor} disabled={!editable} onChange={e=>setColor(e.currentTarget.value.toLowerCase())}/></label>
        </div>
        {lineLabel&&<p className="rc-ticket-line-name">{lineLabel}</p>}
        <div className="rc-ticket-glance" aria-label="Route summary">
          <div><small>Rail distance</small><strong>{distance(template.route.distanceM)}</strong></div>
          <div><small>Intermediate stops</small><strong>{count(Math.max(0,template.stations.length-2))}</strong></div>
          <div><small>Base run (est.)</small><strong>{duration(template.durationS)}</strong></div>
        </div>
        <ol className="rc-ticket-path" aria-label="Ordered station stops" style={{'--rc-line':routeColor} as CSSProperties}>
          {template.stations.map((s,i)=><li key={s.id+':'+i} data-call={i===0?'origin':i===template.stations.length-1?'destination':'intermediate'}>
           <span className="rc-ticket-stop-dot" aria-hidden="true">{i+1}</span><span className="rc-ticket-stop-name">{s.name}</span><small className="rc-ticket-status">{i===0?'Start':i===template.stations.length-1?'Arrival':'Stop'}</small>
          </li>)}
        </ol>
        {passThrough.length>0&&<details className="rc-ticket-passes">
          <summary>Skipped stations ({passThrough.length})</summary>
          <p>These stations are calls on a configured alternative using the same tracks. This service has no scheduled stop or boarding there.</p>
          <ul aria-label="Skipped stations">{passThrough.map(s=><li key={s.id+':'+s.distanceM}><span>{s.name}</span><small>{distance(s.distanceM)} · Skip</small></li>)}</ul>
        </details>}
        {rows([
          ...(template.runningS!==undefined?[['In motion',duration(template.runningS)],['Scheduled dwell',duration(template.dwellS)],['Highest planned speed limit',template.peakLimitKmh+' km/h']] as const:[]),
          ...(servicePattern?[['Service pattern',servicePattern]] as const:[]),
          ...(stationLabels.length?[['Where bookings travel',stationLabels.join(' · ')]] as const:[]),
          ...(simulationRate?[[`Approx. real time at ${simulationRate}×`,duration(Math.ceil(template.durationS/simulationRate))]] as const:[]),
          ...(template.risks??[]).filter(r=>r.id==='dated-chainage'||r.id==='game-distance').map(r=>['Distance basis',r.reason] as const),
          ...(capacitySeats===undefined?[]:[['Passenger capacity',count(capacitySeats)+' seats']] as const),
          ...(remainingDemand===undefined?[]:[['Remaining demand',count(remainingDemand)]] as const),
          ['Subsidy',inspection?.subsidyProgramId?'Configured; awarded at settlement if eligible':'No programme for this service'],
          ['Railway usage licence',licenceConflict?'Licensed for another train model':isPrepared?money(feeMinor):registered?'Already licensed':'Calculated in licence preview'],
        ])}
      </section>
      {industry&&(template.route.id==='dhn-tata-coal'||template.route.id==='tata-bsp-steel')&&<section className="rc-ticket-box" aria-label="Industrial stock">
        <h3>INDUSTRIAL STOCK</h3>
        {rows(template.route.id==='dhn-tata-coal'?
          [['Mine available',count(Number(industry.mineAvailableKg))+' kg'],['Already held',count(Number(industry.mineralReservedKg))+' kg']]:
          [['Plant mineral input',count(Number(industry.plantInputKg))+' kg'],['Steel available',count(Number(industry.steelAvailableKg))+' kg'],['Steel delivered',count(Number(industry.steelDeliveredKg))+' kg']])}
        <p>Bookable cargo depends on both stock and freight capacity.</p>
      </section>}
      <section className="rc-ticket-box" aria-labelledby="rc-ticket-info">
        <h3 id="rc-ticket-info">TICKETING</h3>
        {fareList.length===0&&<p>No passenger fare classes on this service.</p>}
        {fareList.map(({classId,input,policy})=><fieldset className="rc-ticket-fares" disabled={!fareEditable} key={classId}>
          <legend>{classId==='std'?'Standard':classId}</legend>
          {([['base','Base fare (₹)'],['rate','Per kilometre (₹)'],['discount','Discount (%)'],['cap','Maximum fare (₹)']] as const).map(([field,label])=>
            <label key={field}><span>{label}</span><input inputMode="decimal" maxLength={31} value={input[field]} aria-label={label+' '+classId}
              onChange={e=>{const value=e.currentTarget.value;setFareInputs(p=>({...p,[classId]:{...input,[field]:value}}));}}/></label>
          )}
          <output>{policy?'End-to-end ticket: '+money(calculateFare({distanceM:template.route.distanceM,policy})):'Enter valid amounts with up to two decimals and a discount from 0–100%.'}</output>
        </fieldset>)}
        {fareEditable&&fareList.length>0&&<button className="rc-ticket-secondary" type="button"
          onClick={()=>setFareInputs(Object.fromEntries([...configured].map(([id,p])=>[id,toInputs(p)])))}>AUTO SET TEMPLATE FARES</button>}
        {rows([
          ['Inspector policy',inspection?.inspectionMode==='configured'?decimalText(inspection.checkedBps)+'% checked':'No configured inspection'],
          ['Ticket fines',inspection?.inspectionMode==='configured'?'Service policy; not editable here':'No configured fine collection'],
        ])}
        {inspection?.inspectionMode==='configured'&&<p className="rc-ticket-warning">Collectible share is {decimalText(inspection.collectedBps)}% under this service’s inspection policy; actual fines are settled from the trip record.</p>}
      </section>
      {quote&&<section className="rc-ticket-box" aria-label="Issued departure quote">
        <h3>DEPARTURE QUOTE</h3>
        {offer.quote.plannedDepartureSimS!==undefined&&<p>Scheduled to depart {duration(offer.quote.plannedDepartureSimS-offer.quote.issuedAtSimS)} after this quote on the game clock. Confirm to hold cash, energy, crew and track capacity.</p>}
        {rows([['Projected gross sales',money(quote.expectedRevenueMinor)],['Configured cost estimate',money(quote.expectedCostMinor)],['Cash held, not an expense',money(quote.reserveMinor)],...quote.energy.map(e=>['Required '+e.unit,energyUnit(e.unit,e.quantity)] as const)])}
        {hold&&<p>{hold.kind==='available'?'Cash left after the hold: '+money(hold.remainingMinor):'Cash shortfall for this hold: '+money(hold.shortfallMinor)}. The estimate is not a settlement or profit figure.</p>}
        {offer.quote.risks.length>0&&<ul>{offer.quote.risks.map(r=><li key={r.id}>{r.reason}</li>)}</ul>}
      </section>}
      {!recurringConflict&&onRegisterSeries&&!quote&&!isPrepared&&<details className="rc-ticket-box">
        <summary>Recurring service</summary>
        <p>Runs only when the train and resources are ready.</p>
        {series&&<p>{series.attempts.filter(x=>x.tripId).length} reserved · {series.attempts.filter(x=>x.reason).length} skipped · {series.status}{series.attempts.some(x=>x.rescheduledDepartureSimS!==undefined)?' · Some departures rebooked':''}
          {series.attempts.at(-1)?.reason?' · '+series.attempts.at(-1)?.reason:''}</p>}
        {series?.status==='running'?<button type="button" disabled={busy||blocked} onClick={onCancelSeries}>STOP FUTURE REPEATS</button>:<>
          {returnOptions.length===0?<p>Licence a reciprocal route from the destination before starting repeats.</p>:
          <label className="rc-ticket-return">Licensed return<select value={selectedReturn?.id??''} disabled={busy||blocked} onChange={e=>setReturnId(e.currentTarget.value)}>
            <option value="" disabled>Select a return route</option>
            {returnOptions.map(t=><option key={t.id} value={t.id}>{serviceRouteLabel(t)}</option>)}
          </select></label>}
          <label>Hours between departures<input min="1" max="168" step="1" type="number" value={repeatHours} onChange={e=>setRepeatHours(e.currentTarget.value)}/></label>
          <label>Number of departures<input min="2" max="120" step="1" type="number" value={repeatCount} onChange={e=>setRepeatCount(e.currentTarget.value)}/></label>
          <button type="button" disabled={busy||blocked||!selectedReturn||!Number.isInteger(Number(repeatHours))||Number(repeatHours)<1||Number(repeatHours)>168||!Number.isInteger(Number(repeatCount))||Number(repeatCount)<2||Number(repeatCount)>120}
           onClick={()=>{if(selectedReturn)onRegisterSeries(Number(repeatHours),Number(repeatCount),selectedReturn.id);}}>START RECURRING SERVICE</button>
        </>}
      </details>}
      {busy&&<p className="rc-ticket-loading"  role="status">Checking saved route and ticket terms…</p>}
    </div>
    <footer className="rc-ticket-footer">{!recurringConflict&&onPrepareFuture&&!quote&&!isPrepared&&<button className="rc-ticket-secondary" type="button" disabled={busy||blocked} onClick={onPrepareFuture}>REVIEW ADVANCE RESERVATION</button>}<button type="button" disabled={busy||blocked||licenceConflict||(!quote&&recurringConflict)||(!quote&&!isPrepared&&invalid)} onClick={action}>{quote?(offer?.quote.plannedDepartureSimS===undefined?'DEPART':'CONFIRM RESERVATION'):isPrepared?'CONFIRM LICENCE':registered?'PREPARE DEPARTURE':'PREVIEW ROUTE LICENCE'}</button></footer>
  </section>;
}

export function DepartureReceiptPanel({trip,stations,onClose,atSimS,onCancelReservation,busy}:{trip:Trip;stations?:Template['stations'];onClose:()=>void;atSimS?:number;onCancelReservation?:()=>void;busy?:boolean}){
  const {receipt,closure,revenue,energy,contribution,wagons,commodityBanks,feederSettlement}=trip;
  const quote=receipt.quote.quote;
  const settled=closure?.outcome==='settled';
  const waiting=!closure&&receipt.quote.plannedDepartureSimS!==undefined&&atSimS!==undefined&&atSimS<receipt.quote.plannedDepartureSimS;
  const actual=closure?projectBaseTripSettlement(trip.postings):null;
  const loads=payloadLegRows(receipt,stations);
  const reserved=energy&&!energy.closed?energyTotals(energy.allocations):[];
  const consumed=energy?.closed?energyTotals(energy.closed.consumed):[];
  return <section className="rc-ticket-review" data-deck-receipt={settled?'settled':closure?.outcome==='cancelled'?'cancelled':waiting?'reserved':'running'} aria-label="Departure summary">
    <header className="rc-ticket-header"><button type="button" aria-label="Close departure summary" onClick={onClose}><X size={21}/></button><h2>{settled?'ARRIVAL SUMMARY':closure?.outcome==='cancelled'?'TRIP CANCELLED':'DEPARTURE SUMMARY'}</h2></header>
    <div className="rc-ticket-scroll">
      <section className="rc-ticket-box"><h3>TRIP RECEIPT</h3>
        {rows([['Train',receipt.trainId.replace(/^trn-0*/,'TRAIN-')],['Departed',waiting||closure?.outcome==='cancelled'&&closure.distanceM===0?'0':'1'],['Status',settled?'Arrived and settled':closure?.outcome==='cancelled'?'Cancelled':waiting?'Reserved, not yet departed':'En route'],['Track length',distance(quote.route.distanceM)],
          ...(closure?[['Recorded distance travelled',distance(closure.distanceM)]] as const:[])])}
      </section>
      <section className="rc-ticket-box"><h3>{revenue?'ACTUAL SALES':'ESTIMATED SALES'}</h3>
        {revenue?rows([['Passenger sales',money(revenue.passengerGrossMinor)],['Passenger refunds',money(revenue.passengerRefundMinor)],['Unpaid fare value',money(revenue.unpaidFaceValueMinor)],['Cargo sales',money(revenue.cargoGrossMinor)],['Delay penalties',money(revenue.delayPenaltyMinor)],['Net ticket and cargo revenue',money(revenue.netRevenueMinor)]]):rows([['Projected gross sales',money(quote.expectedRevenueMinor)],['Actual revenue',closure?.outcome==='cancelled'?'No settled revenue record':'Pending settlement']])}
      </section>
      <section className="rc-ticket-box"><h3>{energy?.closed?'ACTUAL ENERGY':'ESTIMATED EXPENSES'}</h3>
        {energy?.closed?rows([
          ...consumed.map(e=>[e.unit==='mL'?'Diesel used':e.unit==='Wh'?'Electricity used':'Fuel used',e.text] as const),
          ...(energy.closed.outcome==='released'?[['Energy hold','Released without use']] as const:[]),
          ['Inventory cost of energy used',money(energy.closed.totalCostMinor)],...(actual?[
          ['Base settlement cash received',money(actual.cashReceivedMinor)],
          ['Base settlement cash paid',money(actual.cashPaidMinor)],
        ] as const:[])]):rows([['Configured cost estimate',money(quote.expectedCostMinor)],['Departure cash hold',money(quote.reserveMinor)],
          ...reserved.map(e=>[e.unit==='mL'?'Diesel held':e.unit==='Wh'?'Electricity held':'Fuel held',e.text] as const),
          ...(!energy?quote.energy.map(e=>['Quoted '+e.unit,energyUnit(e.unit,e.quantity)] as const):[])])}
      </section>
      {feederSettlement&&<section className="rc-ticket-box" aria-label="Regenerative braking and shared feeder">
        <h3>REGENERATIVE BRAKING AND SHARED FEEDER</h3>
        {rows([['Braking energy presented',energyUnit('Wh',feederSettlement.brakingInputWh)],
          ['Accepted into storage',energyUnit('Wh',feederSettlement.chargedWh)],
          ['Conversion loss',energyUnit('Wh',feederSettlement.conversionLossWh)],
          ['Not accepted',energyUnit('Wh',feederSettlement.unacceptedWh)],
          ['Shared storage after settlement',energyUnit('Wh',feederSettlement.storedWh)],
          ['Shared feeder export',energyUnit('Wh',feederSettlement.exportedWh)],
          ['Metered export credit',money(feederSettlement.exportCreditMinor)]])}
        <p>Shared feeder export may use energy stored by earlier trips.</p>
      </section>}
      {loads.length>0&&<section className="rc-ticket-box" aria-label="Booked payload by leg">
        <h3>BOOKED PAYLOAD BY LEG</h3>
        {rows(loads.map(({label,kg,index})=>[(index+1)+'. '+label,kg===0?'Empty':count(kg)+' kg'] as const))}
      </section>}
      {loads.length===0&&receipt.payloadKg!==undefined&&<section className="rc-ticket-box" aria-label="Booked payload"><h3>BOOKED PAYLOAD</h3>{rows([['Booked load',count(receipt.payloadKg)+' kg']])}</section>}
      {commodityBanks&&<section className="rc-ticket-box" aria-label="Separate commodity bookings">
        <h3>SEPARATE COMMODITY BOOKINGS</h3>
        {rows(commodityBanks.map(b=>[b.commodityId.replaceAll('-',' ').replace(/^./,x=>x.toUpperCase()),count(b.bookedKg)+' kg booked · '+count(b.capacityKg)+' kg compartment limit'] as const))}
      </section>}
      {wagons&&<section className="rc-ticket-box" aria-label="Wagon load">
        <h3>BOOKED WAGON LOAD</h3>
        {rows(wagons.groups.map(g=>[g.wagonModelId+' × '+count(g.wagons),count(g.bookedKg)+' kg booked · '+count(g.maxLoadedAxleKg)+' kg per peak axle'] as const))}
        <p>Game-calibrated wagon checks for this shipment.</p>
      </section>}
      {contribution&&<section className="rc-ticket-box"><h3>TRIP CONTRIBUTION</h3>
        {rows([['Track access charges',money(contribution.trackMinor)],['Terminal charges',money(contribution.terminalMinor)],
          ['Crew wages',money(contribution.crewMinor)],...(contribution.gridExportMinor==='0'?[]:[['Feeder export credit',money(contribution.gridExportMinor)]] as const),['Contract subsidy',money(contribution.subsidyMinor)],
          ['Inspection fines received',money(contribution.fineMinor)],['Total variable expense',money(contribution.variableExpenseMinor)],
          ['Settled contribution',money(contribution.contributionMinor)],['Actual cost less quote',money(contribution.actualVsQuotedCostMinor)]])}
        <p>Trip contribution includes used energy inventory. It excludes company overhead, financing and depreciation.</p>
      </section>}
    </div>
    {waiting&&onCancelReservation&&<footer className="rc-ticket-footer"><button type="button" disabled={busy} onClick={onCancelReservation}>CANCEL ADVANCE RESERVATION</button></footer>}
  </section>;
}
