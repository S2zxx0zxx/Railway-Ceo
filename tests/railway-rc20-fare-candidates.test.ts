import {describe,expect,it} from 'vitest';
import {comparePassengerFareCandidates, decodeDispatchPricing, selectDispatchPricing, validateDispatchPricing} from '../src/rail/economy/fare-candidates';
const policy = (fare:string) => ({ baseMinor:fare, rateMinorPerKm:'0',discountBps:0,capMinor:'20000' });
const input = { distanceM: 1000, demandFactors: {
  baseDemand:100,referenceFareMinor:'10000',generalizedTimeS:100,referenceTimeS:100,
  fareElasticityBps:-12000,timeElasticityBps:0,serviceQualityBps:10000,
  seasonBps:10000,minRatioBps:5000,maxRatioBps:20000,maxDemand:200,
},outstandingDemand:200,remainingSeats:100,floorMinor:'10000',ceilingMinor:'12000',
  costPerBoardedMinor:'500',tripVariableCostMinor:'100000',candidates:[policy('10000'),policy('12000')] };
describe('RC-20 advisory contribution by actual fare',()=>{
 it('floors the reference elasticity example to 80 available bookings at ₹120',()=>{
  const r=comparePassengerFareCandidates(input);
  expect(r.estimates.map(x=>[x.expectedBoarded,x.grossMinor,x.contributionMinor])).toEqual([[100,'1000000','850000'],[80,'960000','820000']]);
  expect(r.recommendedCandidateIndex).toBe(0);
 });
 it('does not exceed seats or outstanding inventory',()=>{
  const r=comparePassengerFareCandidates({...input,remainingSeats:50,outstandingDemand:40});
  expect(r.estimates.map(x=>x.expectedBoarded)).toEqual([40,40]);
  expect(r.recommendedCandidateIndex).toBe(1);
 });
 it('returns no recommendation for zero demand or non-positive contribution',()=>{
  for(const extra of [{outstandingDemand:0},{tripVariableCostMinor:'2000000'}]){
   expect(comparePassengerFareCandidates({...input,...extra}).recommendedCandidateIndex).toBeNull();
  }
 });
 it('rejects disallowed fare and caller-supplied alternative price authority',()=>{
  expect(()=>comparePassengerFareCandidates({...input,ceilingMinor:'11000'})).toThrow('permitted bounds');
  expect(()=>comparePassengerFareCandidates({...input,demandFactors:{...input.demandFactors,fareMinor:'10000'}})).toThrow('candidate policy');
 });
});

describe('RC-20 live candidate bounds and empty response',()=>{
 const claim={bucketId:'od',distanceM:1000,kind:'passenger' as const,requested:1};
 const cfg=(prices:string[])=>decodeDispatchPricing({schemaVersion:1,provenance:'CALIBRATED_GAME',
  tripVariableCostMinor:'0',responses:[{bucketId:'od',referenceUnitPriceMinor:'100',floorUnitPriceMinor:'100',ceilingUnitPriceMinor:'200',
   baseUnits:1,referenceTimeS:100,fareElasticityBps:-10000,timeElasticityBps:0,seasonBps:10000,serviceQualityBps:10000,
   minRatioBps:5000,maxRatioBps:20000,marginalCostMinor:'0'}],
  candidates:prices.map((p,i)=>({id:'option-'+i,prices:[{bucketId:'od',price:{kind:'passenger',policy:policy(p)}}]})),
 });
 const accepted=(r:ReadonlyMap<string,number>)=>({book:r,allocated:r});
 it('skips a zero-response vector without losing an eligible alternative',()=>{
  const q=cfg(['200','100']);
  validateDispatchPricing(q,[claim]);
  expect(selectDispatchPricing(q,[claim],100,accepted)).toMatchObject({id:'option-1',expectedGrossMinor:'100'});
  expect(()=>selectDispatchPricing(cfg(['200']),[claim],100,()=>{throw Error('should not allocate zero response');}))
   .toThrow('no responsive demand');
 });
 it('rejects effective freight rates above the ceiling even when floor rounding masks a fraction',()=>{
  const input=cfg(['100']);
  const q=decodeDispatchPricing({...input,candidates:[{id:'fractional',prices:[
    {bucketId:'od',price:{kind:'freight',rateMinorPerTonneKm:'201',serviceFactorBps:9999}},
  ]}]});
  const belowOnePaise=decodeDispatchPricing({...q,candidates:[{id:'fractional',prices:[
    {bucketId:'od',price:{kind:'freight',rateMinorPerTonneKm:'201',serviceFactorBps:9975}},
  ]}]});
  expect(()=>validateDispatchPricing(belowOnePaise,[{...claim,kind:'freight'}])).toThrow('approved bounds');
 });
});
