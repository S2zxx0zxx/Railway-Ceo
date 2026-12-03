import { basisPoints, integer, metres, minor } from '../../domain/units';
import { enumeration, id, object, record } from '../../domain/validation';
import { calculateFare } from '../economy/revenue';
import { decodeDispatchPricing, validateDispatchPricing } from '../economy/fare-candidates';
import type { PrivateRuntimeDifficulty } from './private-runtime-policy';

/** New-company recipe marker; saved markerless games remain on fixed prices. */
export const PRIVATE_FARE_POLICY_REVISION = 'contribution-fares-v1' as const;
export const PRIVATE_TARIFF_FARE_POLICY_REVISION = 'contribution-fares-v2' as const;
export const PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION = 'contribution-fares-v3' as const;
export const PRIVATE_FULL_COST_FARE_REVISION = 'contribution-fares-v4' as const;
export type PrivateFarePolicyRevision=typeof PRIVATE_FARE_POLICY_REVISION|typeof PRIVATE_TARIFF_FARE_POLICY_REVISION|typeof PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION|typeof PRIVATE_FULL_COST_FARE_REVISION;
export const usesPrivateCalibratedTariff=(value:unknown)=>
 value===PRIVATE_TARIFF_FARE_POLICY_REVISION||value===PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION||value===PRIVATE_FULL_COST_FARE_REVISION;
export function privateCampaignPassengerFare(fare:Readonly<{baseMinor:string;rateMinorPerKm:string;discountBps:number;capMinor:string}>, difficulty:PrivateRuntimeDifficulty, revision:unknown) {
 if((revision!==PRIVATE_ACTIVE_CAMPAIGN_FARE_REVISION&&revision!==PRIVATE_FULL_COST_FARE_REVISION)||difficulty!=='easy')return fare;
 // CALIBRATED_GAME: Easy's more costly diesel starter needs to earn its
 // replacement reserve from paid service after the temporary grant expires.
 const rebase=(field:string)=>String(BigInt(minor(field))*13000n/10000n);
 return {...fare,baseMinor:rebase(fare.baseMinor),rateMinorPerKm:rebase(fare.rateMinorPerKm),capMinor:rebase(fare.capMinor)};
}
export const isPrivateFarePolicyRevision=(value:unknown):value is PrivateFarePolicyRevision=>
 value===PRIVATE_FARE_POLICY_REVISION||usesPrivateCalibratedTariff(value);
/** Fictional policy derived from the Indian Railways FY2024–25 national
 * weighted average, not a corridor or commodity-specific tariff.
 * Easy rounds a 25% gameplay uplift, Realism takes the reference directly. */
export const privateFreightTariffV2=(difficulty:PrivateRuntimeDifficulty)=>
 ({rateMinorPerTonneKm:difficulty==='easy'?'216':'173',serviceFactorBps:10000} as const);
/** Easy v4 uses a fictional 230 paise/t-km reference; the v3 campaign
 * required 3.77% additional receipts to cover full-cost loss. Add 6.48%
 * to allow for candidate rounding and a small reserve margin. */
export function privateCampaignFreightTariff(difficulty:PrivateRuntimeDifficulty,revision:unknown){
 const previous=privateFreightTariffV2(difficulty);
 return revision===PRIVATE_FULL_COST_FARE_REVISION&&difficulty==='easy'?{...previous,rateMinorPerTonneKm:'230' as const}:previous;
}
/** Opening capture of the OD pool at reference service weight, before
 * availability caps and price response. These are fictional target loads
 * selected to make the cited monetary scale usable with the game's costs.
 * The reservoir continues to deplete normally on actual bookings. */
export function privateFreightOutsideWeightV2(difficulty:PrivateRuntimeDifficulty,initialKg:number,serviceWeight:number){
 const targetKg=difficulty==='easy'?280_000:230_000;
 if(!Number.isSafeInteger(initialKg)||initialKg<=targetKg||!Number.isSafeInteger(serviceWeight)||serviceWeight<=0)throw RangeError('Invalid freight baseline market size or service weight');
 return Number(BigInt(serviceWeight)*BigInt(initialKg-targetKg)/BigInt(targetKg));
}

/**
 * A bounded gameplay policy, not traffic statistics or railway tariffs. Use the
 * existing authorized baseline fare, OD request size, route time, and variable
 * cost. Price bands are symmetric around the existing passenger fare (±5%)
 * and narrower for freight (±4%). Elasticity design anchors are roughly
 * 9–11 fewer passengers at +10% fare and 5–8 fewer kg units at +10% rates per
 * 100 otherwise requested. Bounds prohibit extrapolation; scale is in paise,
 * seconds, seats, and kg exclusively. There are no modeled marginal
 * passenger/tonne costs separate from the supplied trip cost.
 */
const PARAMETERS = Object.freeze({
 easy: Object.freeze({
  passenger: Object.freeze({fareElasticityBps:-10000,timeElasticityBps:-3500}),
  freight: Object.freeze({fareElasticityBps:-7000,timeElasticityBps:-1500}),
 }),
 realism: Object.freeze({
  passenger: Object.freeze({fareElasticityBps:-12000,timeElasticityBps:-5000}),
  freight: Object.freeze({fareElasticityBps:-8500,timeElasticityBps:-2500}),
 }),
});
const BAND = Object.freeze({ passenger:[9500n,10000n,10500n] as const, freight:[9600n,10000n,10400n] as const });
const MIN_RATIO_BPS=8500, MAX_RATIO_BPS=12000;
// Fictional annual demand around a 10,000 bps mean, deliberately bounded.
// Industrial traffic has a different cycle. Condition affects comfort and
// reliability proxy, but cannot erase the non-zero demand floor on its own.
const DEMAND_CYCLE={
 schemaVersion:1,yearS:365*86400,
 passengerSeasonBps:[10000,9800,9900,10300,10700,10000,9600,9700,10100,10600,9800,9500],
 freightSeasonBps:[9700,9900,10200,10100,10000,9900,9900,10000,10200,10200,10100,9800],
 passengerMinQualityBps:8500,freightMinQualityBps:9500,
};
const passenger=object({kind:enumeration(['passenger']),classId:id,
 policy:object({baseMinor:minor,rateMinorPerKm:minor,discountBps:basisPoints,capMinor:minor})});
const freight=object({kind:enumeration(['freight']),rateMinorPerTonneKm:minor,serviceFactorBps:basisPoints});
const qPositive=(v:unknown,p?:string)=>integer(v,p,1);
const money=(v:bigint)=>minor(v.toString());
const scale=(p:bigint,ratio:bigint)=>p*ratio/10000n;
const above=(a:bigint,b:bigint)=>a>b?a:b;
const below=(a:bigint,b:bigint)=>a<b?a:b;
const decodeClaim=(value:unknown)=>{
 const q=record(value,'private pricing claim'), p=record(q.pricing,'private pricing');
 return {bucketId:id(q.bucketId),requested:qPositive(q.requested),
  price:p.kind==='passenger'?passenger(p):freight(p)};
};
const effectiveFreight=(p:{rateMinorPerTonneKm:string;serviceFactorBps:number})=>BigInt(p.rateMinorPerTonneKm)*BigInt(p.serviceFactorBps);
const candidatesFor=(baseline:bigint,factors:readonly bigint[])=>[...new Set(factors.map(f=>scale(baseline,f)))];
const ceilRate=(v:bigint)=>money((v+9999n)/10000n);

export function createPrivateFarePolicy(input:{
 claims:readonly unknown[];
 distanceM:number;
 referenceTimeS:number;
 tripVariableCostMinor:string;
 passengerRefundMinor:string;
 difficulty:PrivateRuntimeDifficulty;
}) {
 if(input.claims.length===0)return undefined; // repositioning is not a priced commercial service.
 // Private production templates currently have at most one class and one freight OD,
 // both from origin to terminus. Do not quietly build a policy for a new layout.
 if(input.claims.length>2||!Object.hasOwn(PARAMETERS,input.difficulty))throw new RangeError('unsupported private fare configuration');
 const distanceM=metres(input.distanceM), referenceTimeS=qPositive(input.referenceTimeS);
 if(distanceM===0)throw new RangeError('private pricing needs a positive route distance');
 const refund=BigInt(minor(input.passengerRefundMinor)), params=PARAMETERS[input.difficulty];
 const claims=input.claims.map(decodeClaim);
 if(new Set(claims.map(c=>c.price.kind)).size!==claims.length)throw new RangeError('expected at most one private demand claim per kind');

 const rows=claims.map(c=>{
  const common={bucketId:c.bucketId, baseUnits:c.requested, referenceTimeS,
   serviceQualityBps:10000,seasonBps:10000,minRatioBps:MIN_RATIO_BPS,maxRatioBps:MAX_RATIO_BPS,marginalCostMinor:'0'};
  if(c.price.kind==='passenger'){
   const baseline=BigInt(calculateFare({distanceM,policy:c.price.policy}));
   const max=BigInt(c.price.policy.capMinor);
   if(baseline===0n||baseline<refund)throw new RangeError('private passenger baseline cannot cover the locked refund');
   const prices=candidatesFor(baseline,BAND.passenger).map(v=>above(refund,below(max,v)));
   const levels=[...new Set(prices)];
   return {
    response:{...common,...params.passenger,referenceUnitPriceMinor:money(baseline),floorUnitPriceMinor:money(levels[0]),
     ceilingUnitPriceMinor:money(levels[levels.length-1])},
    options:levels.map(baseMinor=>({kind:'passenger',policy:{baseMinor:money(baseMinor),rateMinorPerKm:'0',discountBps:0,capMinor:money(baseMinor)}})),
   };
  }
  const factor=BigInt(c.price.serviceFactorBps);
  const baseline=effectiveFreight(c.price);
  if(baseline<10000n)throw new RangeError('private freight baseline is below one paise per tonne-km');
  const rates=candidatesFor(BigInt(c.price.rateMinorPerTonneKm),BAND.freight);
  return {
   response:{...common,...params.freight,referenceUnitPriceMinor:money(baseline/10000n),floorUnitPriceMinor:money(rates[0]*factor/10000n),
    ceilingUnitPriceMinor:ceilRate(rates[rates.length-1]*factor)},
   options:rates.map(rate=>({kind:'freight',rateMinorPerTonneKm:money(rate),serviceFactorBps:c.price.kind==='freight'?c.price.serviceFactorBps:0})),
  };
 });
 const vectors=rows.reduce<unknown[][]>((prefixes,row)=>prefixes.flatMap(prefix=>row.options.map(price=>[...prefix,{bucketId:row.response.bucketId,price}])),[[]]);
 const policy=decodeDispatchPricing({schemaVersion:1,provenance:'CALIBRATED_GAME',tripVariableCostMinor:minor(input.tripVariableCostMinor),
  demandCycle:DEMAND_CYCLE,responses:rows.map(row=>row.response),candidates:vectors.map((prices,i)=>({id:'fare-v1-'+i,prices}))});
 validateDispatchPricing(policy,claims.map(c=>({bucketId:c.bucketId,distanceM,kind:c.price.kind,requested:c.requested,configuredPassengerRefundMinor:c.price.kind==='passenger'?refund.toString():undefined})));
 return policy;
}
