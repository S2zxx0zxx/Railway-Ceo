import type {Management} from '../src/rail/map/projection';

type Row = Management['rows'][number];
type Trip = Management['trips'][number];
type Station = Management['templates'][number]['stations'][number];
type EnergyLot = {readonly unit:string;readonly quantity:string};
const units:Readonly<Record<string,string>> = {mL:'L',Wh:'kWh',g:'kg'};

export function energyQuantityText(unit:string, quantity:string|bigint) {
 const scaled=units[unit];
 if(!scaled)return BigInt(quantity).toLocaleString('en-IN')+' '+unit;
 const n=BigInt(quantity);
 const fraction=(n%1000n).toString().padStart(3,'0').replace(/0+$/,'');
 return (n/1000n).toLocaleString('en-IN')+(fraction?'.'+fraction:'')+' '+scaled;
}

/** Allocation and use can cover several inventory lots of the same fuel. */
export function energyTotals(lots:readonly EnergyLot[]) {
 const byUnit=new Map<string,bigint>();
 for(const lot of lots)byUnit.set(lot.unit,(byUnit.get(lot.unit)??0n)+BigInt(lot.quantity));
 return [...byUnit].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([unit,quantity])=>({
  unit,quantity,text:energyQuantityText(unit,quantity),
 }));
}

export function payloadLegRows(receipt:Trip['receipt'],stations?:readonly Station[]) {
 if(!('payloadSlotsKg' in receipt)||!receipt.payloadSlotsKg)return [];
 return receipt.payloadSlotsKg.map((kg,i)=>({
  index:i,label:stations?.[i]?.name&&stations?.[i+1]?.name?stations[i].name+' → '+stations[i+1].name:'Leg '+(i+1),kg,
 }));
}

/** No wall-clock extrapolation. The numbers belong to the displayed saved simulation sample. */
export function readTrainMotion(row:Row,trip:Trip|undefined,simTimeS:number) {
 const leg=row.trip,motion=leg?.motion;
 if(!motion||motion.trainId!==row.trainId||motion.tripId!==row.tripId||!leg)return null;
 if(!Number.isSafeInteger(motion.distanceM)||motion.distanceM<0||motion.distanceM>leg.distanceM)return null;
 let activeLeg:number|undefined;
 if(trip?.receipt.tripId===motion.tripId&&motion.edgeId){
  // A route can visit one edge twice. Match the accumulated distance as
  // well as the edge id; ambiguity leaves the tagged leg unavailable.
  let before=0,slot=0;
  const candidates:number[]=[];
  const route=trip.receipt.quote.routeSnapshot;
  for(const step of route.steps){
   if(step.edgeId===motion.edgeId&&before+motion.edgeDistanceM===motion.distanceM)candidates.push(slot);
   before+=step.distanceM;
   if(step.to===route.stopAnchors[slot+1])slot++;
  }
  if(candidates.length===1)activeLeg=candidates[0];
 }
 return {
  status:motion.status, sampleSimS:simTimeS, activeLeg,
  speedKmh:motion.speedMmPerS*0.0036, travelledM:motion.distanceM,
  remainingM:leg.distanceM-motion.distanceM,totalM:leg.distanceM,
  arrivalEtaS:motion.status==='RUNNING'||motion.status==='DWELL'?Math.max(0,leg.expectedArrivalSimS-simTimeS):null,
  departureEtaS:motion.status==='RESERVED'?Math.max(0,leg.departureSimS-simTimeS):null,
 };
}
