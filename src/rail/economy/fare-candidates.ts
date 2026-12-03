import { basisPoints, integer, metres, minor, signedMinor } from '../../domain/units';
import { distinct, enumeration, id, list, object, record, refine, version1 } from '../../domain/validation';
import { estimateDemand } from './demand';
import { calculateCargoRevenue, calculateFare } from './revenue';
import type { ReadonlyTree } from '../graph';

const pricing = object({ baseMinor: minor, rateMinorPerKm: minor, discountBps: basisPoints, capMinor: minor });
const decode = object({
  distanceM: metres, demandFactors: (v:unknown,p='demand factors')=>record(v,p), outstandingDemand: integer, remainingSeats: integer,
  floorMinor: minor, ceilingMinor: minor, costPerBoardedMinor: minor, tripVariableCostMinor: minor,
  candidates: list(pricing, 1, 64),
});

/**
 * Bounded advisory for a single passenger OD/service. Apply existing fare
 * and generalized demand rules once per supplied policy: this is not a
 * booking, locked quote, funding decision, or guarantee of actual demand.
 * Cost per passenger and other avoidable trip costs belong to disjoint
 * inputs. Period costs and realized net profit are intentionally not assumed.
 */
export function comparePassengerFareCandidates(input: unknown) {
  const q = decode(input);
  if (Object.hasOwn(q.demandFactors, 'fareMinor')) throw new RangeError('RC-20 fare must come from the candidate policy');
  if (BigInt(q.floorMinor) > BigInt(q.ceilingMinor)) throw new RangeError('RC-20 fare limits reversed');
  const estimates = q.candidates.map((policy, index) => {
    const fareMinor = calculateFare({distanceM:q.distanceM, policy});
    if (BigInt(fareMinor) < BigInt(q.floorMinor) || BigInt(fareMinor) > BigInt(q.ceilingMinor)) {
      throw new RangeError('RC-20 candidate fare outside permitted bounds');
    }
    const responsiveDemand = estimateDemand({...q.demandFactors, fareMinor});
    const expectedBoarded = Math.min(responsiveDemand, q.outstandingDemand, q.remainingSeats);
    const gross = BigInt(fareMinor) * BigInt(expectedBoarded);
    const cost = BigInt(q.tripVariableCostMinor) + BigInt(q.costPerBoardedMinor) * BigInt(expectedBoarded);
    return Object.freeze({index, fareMinor, responsiveDemand, expectedBoarded,
      grossMinor:minor(String(gross)), variableCostMinor:minor(String(cost)),
      contributionMinor:signedMinor(String(gross-cost))});
  });
  // Lexicographic policy: best eligible contribution, lower fare on ties,
  // then original stable candidate position. No dispatch if none clear zero.
  let best = estimates[0];
  for (const next of estimates.slice(1)) {
    if (BigInt(next.contributionMinor) > BigInt(best.contributionMinor) ||
        next.contributionMinor === best.contributionMinor && BigInt(next.fareMinor) < BigInt(best.fareMinor)) best = next;
  }
  return Object.freeze({estimates:Object.freeze(estimates),
    recommendedCandidateIndex:BigInt(best.contributionMinor)>0n && best.expectedBoarded>0?best.index:null});
}

// Scenario-owned bounded route quote optimization. Legacy fixed/manual fares
// never enter this adapter. Passenger sensitivity is in paise/seat, freight in
// effective paise/tonne-km; physical kg and metres are used only for settlement.

const nonzeroMinor=refine(minor,x=>x!=='0','positive reference unit price required');
const positive=(v:unknown,p?:string)=>integer(v,p,1);
const elasticity=(v:unknown,p?:string)=>integer(v,p,-40000,0);
const ratioBound=(v:unknown,p?:string)=>integer(v,p,100,1000000);
const factor=(v:unknown,p?:string)=>integer(v,p,0,100000);
const passengerCandidate=object({kind:enumeration(['passenger']),policy:pricing});
const freightCandidate=object({kind:enumeration(['freight']),rateMinorPerTonneKm:minor,serviceFactorBps:basisPoints});
const candidatePrice=(v:unknown,p='candidate price')=>record(v,p).kind==='passenger'?passengerCandidate(v,p):freightCandidate(v,p);
const odResponse=object({
  bucketId:id,referenceUnitPriceMinor:nonzeroMinor,floorUnitPriceMinor:minor,ceilingUnitPriceMinor:minor,
  baseUnits:integer,referenceTimeS:positive,fareElasticityBps:elasticity,timeElasticityBps:elasticity,
  serviceQualityBps:factor,seasonBps:factor,minRatioBps:ratioBound,maxRatioBps:ratioBound,
  // Passenger: paise per boarded passenger. Freight: paise per loaded tonne.
  marginalCostMinor:minor,
});
const dispatchPricingShape={
  schemaVersion:version1,
  provenance:enumeration(['CALIBRATED_GAME']),
  tripVariableCostMinor:minor,
  responses:distinct(list(odResponse,1,128),x=>x.bucketId),
  candidates:distinct(list(object({id,prices:distinct(list(object({bucketId:id,price:candidatePrice}),1,128),x=>x.bucketId)}),1,16),x=>x.id),
};
const monthlyFactor=(v:unknown,p?:string)=>integer(v,p,5000,15000);
const privateDemandCycle=object({schemaVersion:version1,
  yearS:(v:unknown,p?:string)=>integer(v,p,86400),
  passengerSeasonBps:list(monthlyFactor,12,12),freightSeasonBps:list(monthlyFactor,12,12),
  passengerMinQualityBps:basisPoints,freightMinQualityBps:basisPoints,
});
const baselinePricing=object(dispatchPricingShape),cyclicPricing=object({...dispatchPricingShape,demandCycle:privateDemandCycle});
export const decodeDispatchPricing=(v:unknown,p='dispatch pricing'):ReturnType<typeof baselinePricing>&{demandCycle?:ReturnType<typeof privateDemandCycle>}=>
  Object.hasOwn(record(v,p),'demandCycle')?cyclicPricing(v,p):baselinePricing(v,p);
export type DispatchPricing=ReadonlyTree<ReturnType<typeof decodeDispatchPricing>>;
export type CandidatePrice=ReadonlyTree<ReturnType<typeof candidatePrice>>;
export type PricingClaim=Readonly<{bucketId:string;distanceM:number;kind:'passenger'|'freight';requested:number;configuredPassengerRefundMinor?:string}>;
const fail=(s:string):never=>{throw new RangeError('RC-20 '+s);};
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const unitPrice=(price:CandidatePrice,distanceM:number)=>price.kind==='passenger'
  ?calculateFare({distanceM,policy:price.policy})
  :minor(String(BigInt(price.rateMinorPerTonneKm)*BigInt(price.serviceFactorBps)/10000n));

/** Reject malformed or unpermitted trusted settings before the first quote. */
export function validateDispatchPricing(policy:DispatchPricing,claims:readonly PricingClaim[]){
  const byClaim=new Map(claims.map(c=>[c.bucketId,c]));
  const response=new Map(policy.responses.map(r=>[r.bucketId,r]));
  if(response.size!==byClaim.size||[...byClaim.keys()].some(k=>!response.has(k)))fail('pricing policy must cover every eligible claim');
  for(const r of policy.responses){
    if(BigInt(r.floorUnitPriceMinor)>BigInt(r.ceilingUnitPriceMinor))fail('pricing floor exceeds ceiling');
    if(r.minRatioBps>10000||r.maxRatioBps<10000)fail('price/time bounds must bracket one');
  }
  for(const c of policy.candidates){
    if(c.prices.length!==claims.length)fail('candidate must cover every eligible claim');
    for(const row of c.prices){
      const claim=byClaim.get(row.bucketId),r=response.get(row.bucketId);
      if(!claim||!r||claim.kind!==row.price.kind)throw new RangeError('RC-20 candidate claim or commodity kind mismatch');
      const value=BigInt(unitPrice(row.price,claim.distanceM));
      // Exact freight basis-point bound; displayed and elasticity whole-paise
      // rates must not permit a sub-paise violation of a contractual ceiling.
      const denominator=row.price.kind==='freight'?10000n:1n;
      const numerator=row.price.kind==='freight'?BigInt(row.price.rateMinorPerTonneKm)*BigInt(row.price.serviceFactorBps):value;
      const min=BigInt(r.floorUnitPriceMinor),max=BigInt(r.ceilingUnitPriceMinor);
      if(numerator<min*denominator||numerator>max*denominator||
        row.price.kind==='passenger'&&value<BigInt(claim.configuredPassengerRefundMinor??'0'))fail('candidate outside approved bounds or refund limit');
    }
  }
}

export type PricingRuntimeContext = Readonly<{simTimeS:number;conditionBps:number}>;

/** Authorized annual simulation clock, not a civil calendar or a second timer. */
export function pricingDemandFactors(policy:DispatchPricing,kind:PricingClaim['kind'],ctx:PricingRuntimeContext){
  const c=policy.demandCycle;
  if(!c)return {seasonBps:10000,qualityBps:10000};
  const at=BigInt(integer(ctx.simTimeS,'pricing simulation seconds')),year=BigInt(c.yearS);
  const month=Number((at%year)*12n/year);
  const condition=BigInt(basisPoints(ctx.conditionBps,'pricing train condition'));
  const min=BigInt(kind==='passenger'?c.passengerMinQualityBps:c.freightMinQualityBps);
  return {seasonBps:(kind==='passenger'?c.passengerSeasonBps:c.freightSeasonBps)[month],
    qualityBps:Number(min+(10000n-min)*condition/10000n)};
}
const multiplier=(baseline:number,live:number)=>Math.min(100000,Number(BigInt(baseline)*BigInt(live)/10000n));

/** Pick an entire price vector, not each claim in isolation. Caller supplies
 * the same pure OD allocator used by dispatch, including shared segment seats,
 * competition, current stock and physical cargo capacity. The returned book
 * is the chosen allocation and is the only candidate the caller may commit. */
export function selectDispatchPricing<T>(
  policy:DispatchPricing,claims:readonly PricingClaim[],generalizedTimeS:number,
  reserve:(requested:ReadonlyMap<string,number>)=>{book:T;allocated:ReadonlyMap<string,number>},
  ctx?:PricingRuntimeContext,
){
  if(policy.demandCycle&&!ctx)fail('seasonal pricing requires authoritative simulation and train state');
  const factors=new Map(claims.map(c=>[c.bucketId,ctx?pricingDemandFactors(policy,c.kind,ctx):{seasonBps:10000,qualityBps:10000}]));
  const responses=new Map(policy.responses.map(r=>[r.bucketId,r]));
  let best: {id:string;prices:ReadonlyMap<string,CandidatePrice>;book:T;gross:bigint;contribution:bigint}|undefined;
  for(const candidate of policy.candidates){
    const prices=new Map(candidate.prices.map(row=>[row.bucketId,row.price]));
    const requested=new Map(claims.map(c=>{
      const r=responses.get(c.bucketId)!,price=prices.get(c.bucketId)!,live=factors.get(c.bucketId)!;
      return [c.bucketId,estimateDemand({
        baseDemand:r.baseUnits,fareMinor:unitPrice(price,c.distanceM),referenceFareMinor:r.referenceUnitPriceMinor,
        generalizedTimeS,referenceTimeS:r.referenceTimeS,fareElasticityBps:r.fareElasticityBps,timeElasticityBps:r.timeElasticityBps,
        serviceQualityBps:multiplier(r.serviceQualityBps,live.qualityBps),seasonBps:multiplier(r.seasonBps,live.seasonBps),minRatioBps:r.minRatioBps,maxRatioBps:r.maxRatioBps,maxDemand:c.requested,
      })];
    }));
    // Commercial dispatch cannot omit every demand claim. One zero-response
    // vector must not prevent an alternative with legitimate interest.
    if(![...requested.values()].some(n=>n>0))continue;
    const {book,allocated}=reserve(requested);
    let gross=0n, cost=BigInt(policy.tripVariableCostMinor);
    for(const c of claims){
      const n=allocated.get(c.bucketId)??0,price=prices.get(c.bucketId)!,r=responses.get(c.bucketId)!;
      if(n>requested.get(c.bucketId)!)fail('allocation exceeds responsive demand');
      if(price.kind==='passenger'){
        gross+=BigInt(n)*BigInt(unitPrice(price,c.distanceM));
        cost+=BigInt(n)*(BigInt(r.marginalCostMinor)+BigInt(c.configuredPassengerRefundMinor??'0'));
      }else{
        gross+=BigInt(calculateCargoRevenue({deliveredKg:n,paidDistanceM:c.distanceM,rateMinorPerTonneKm:price.rateMinorPerTonneKm,serviceFactorBps:price.serviceFactorBps}));
        // Conservative ceil once per consignment; no multiplication in floats.
        cost+=(BigInt(n)*BigInt(r.marginalCostMinor)+999n)/1000n;
      }
    }
    const contribution=gross-cost;
    if(!best||contribution>best.contribution||contribution===best.contribution&&(gross<best.gross||gross===best.gross&&cmp(candidate.id,best.id)<0)){
      best={id:candidate.id,prices,book,gross,contribution};
    }
  }
  if(!best)return fail('no responsive demand at permitted prices');
  return {id:best.id,prices:best.prices,book:best.book,expectedGrossMinor:minor(String(best.gross))};
}
