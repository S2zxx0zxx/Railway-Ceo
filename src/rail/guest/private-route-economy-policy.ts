import type {PrivateRuntimeDifficulty} from './private-runtime-policy';
import {PROVISIONAL_IN_REGION_ID} from './private-indian-network';

type Unit='paise'|'paise/km'|'paise/tonne-km'|'paise/s'|'kg'|'seats'|'basis-points'|'relative-weight'|'simulation-s'|'count';
type Quantity=number|string;
const value=<U extends Unit,T extends Quantity>(unit:U,value:T)=>Object.freeze({unit,value,provenance:'CALIBRATED_GAME' as const});
const mode=<T extends Quantity>(unit:Unit,easy:T,realism:T)=>Object.freeze({easy:value(unit,easy),realism:value(unit,realism)});

/** Existing private V6 game policy, not real prices, track data or passenger statistics.
 * These source and unit annotations are never emitted into a save or worker recipe. */
export const PRIVATE_ROUTE_ECONOMY_POLICY_V1=Object.freeze({
 id:'railway.private-route-economy.v1',
 version:1,
 source:'private-indian-scenarios.ts@b23d35a62112b9146b7262931b45d5170fd1a094',
 demand:Object.freeze({
  passengerSeats:mode('seats',240000,140000),freightKg:mode('kg',18000000,10000000),
  window: value('simulation-s',120*86_400),
  passengerOutside:mode('relative-weight',120,280),freightOutside:mode('relative-weight',150000,350000),
  passengerService:value('relative-weight',880),freightService:value('relative-weight',950),
 }),
 passenger:Object.freeze({base:mode('paise','2500','1800'),rate:mode('paise/km','130','98'),discount:value('basis-points',0),cap:mode('paise','240000','185000')}),
 freight:Object.freeze({rate:mode('paise/tonne-km','24000','18500'),serviceFactor:value('basis-points',10000)}),
 commercial:Object.freeze({
  estimateRate:mode('paise/km','14000','20000'),estimateBase:value('paise','800000'),
  holdRate:value('paise/km','35000'),holdBase:value('paise','3000000'),
  delayRate:mode('paise/s','15','45'),delayCap:mode('paise','120000','350000'),
 }),
 relocation:Object.freeze({
  estimateRate:value('paise/km','15000'),estimateBase:value('paise','200000'),
  holdRate:value('paise/km','32000'),holdBase:value('paise','500000'),
  delayRate:value('paise/s','0'),delayCap:value('paise','0'),
 }),
 licence:Object.freeze({
  createBase:mode('paise','2500000','5000000'),editBase:mode('paise','1000000','2000000'),rate:mode('paise/km','5000','9000'),
  departureGap:value('simulation-s',300),routes:value('count',200),history:value('count',5000),repeat:value('count',200),
 }),
 quoteTtl:value('simulation-s',3600),
});

function quoteTerms(distanceM:number,estimateRate:string,estimateBase:string,holdRate:string,holdBase:string){
 if(!Number.isSafeInteger(distanceM)||distanceM<0)throw RangeError('Invalid route metres');
 // Preserve the original rounded whole-km quote and minimum one km; changing it
 // here would invalidate signed quote terms. Distance physics is unrelated.
 const km=BigInt(Math.max(1,Math.round(distanceM/1000)));
 return {expectedCostMinor:String(km*BigInt(estimateRate)+BigInt(estimateBase)),reserveMinor:String(km*BigInt(holdRate)+BigInt(holdBase))};
}

export function privateRouteEconomyPolicyV1(difficulty:PrivateRuntimeDifficulty){
 const p=PRIVATE_ROUTE_ECONOMY_POLICY_V1;
 const tier=<T extends Quantity>(setting:Readonly<Record<PrivateRuntimeDifficulty,{readonly value:T}>>)=>setting[difficulty].value;
 return Object.freeze({
  demand:Object.freeze({
   passengerSeats:tier(p.demand.passengerSeats),freightKg:tier(p.demand.freightKg),windowS:p.demand.window.value,
   passengerOutside:tier(p.demand.passengerOutside),freightOutside:tier(p.demand.freightOutside),
   passengerService:p.demand.passengerService.value,freightService:p.demand.freightService.value,
  }),
  passengerFare:Object.freeze({baseMinor:tier(p.passenger.base),rateMinorPerKm:tier(p.passenger.rate),discountBps:p.passenger.discount.value,capMinor:tier(p.passenger.cap)}),
  freightFare:Object.freeze({rateMinorPerTonneKm:tier(p.freight.rate),serviceFactorBps:p.freight.serviceFactor.value}),
  licence:Object.freeze({
   createBaseMinor:tier(p.licence.createBase),editBaseMinor:tier(p.licence.editBase),rateMinorPerKm:tier(p.licence.rate),quoteTtlS:p.quoteTtl.value,
   minDepartureGapS:p.licence.departureGap.value,maxRoutes:p.licence.routes.value,maxHistory:p.licence.history.value,maxRepeatCount:p.licence.repeat.value,
  }),
  commercialQuote:(distanceM:number)=>({
   ...quoteTerms(distanceM,tier(p.commercial.estimateRate),p.commercial.estimateBase.value,p.commercial.holdRate.value,p.commercial.holdBase.value),
   quoteTtlS:p.quoteTtl.value,delayRateMinorPerSecond:tier(p.commercial.delayRate),delayCapMinor:tier(p.commercial.delayCap),
  }),
  relocationQuote:(distanceM:number)=>({
   ...quoteTerms(distanceM,p.relocation.estimateRate.value,p.relocation.estimateBase.value,p.relocation.holdRate.value,p.relocation.holdBase.value),
   quoteTtlS:p.quoteTtl.value,delayRateMinorPerSecond:p.relocation.delayRate.value,delayCapMinor:p.relocation.delayCap.value,
  }),
 });
}

/** V6 compatibility: recognize only the established authenticated opening
 * passenger windows from the provisional private game. Keep the first window
 * and the configured game-balanced count unchanged. Synthetic fixtures with
 * arbitrary horizons, freight, and unrelated regional scenarios are excluded. */
export function isPrivateRecurringPassengerAnchor(regionId:string,kind:string,b:{id:string;origin:string;destination:string;intervalStartS:number;intervalEndS:number;total:number}){
 const p=PRIVATE_ROUTE_ECONOMY_POLICY_V1.demand;
 return regionId===PROVISIONAL_IN_REGION_ID&&kind==='passenger'&&b.origin.startsWith('s-')&&b.destination.startsWith('s-')&&
   b.id===`od-p-${b.origin.slice(2)}-${b.destination.slice(2)}`&&b.intervalStartS===0&&b.intervalEndS===p.window.value&&
   (b.total===p.passengerSeats.easy.value||b.total===p.passengerSeats.realism.value);
}
