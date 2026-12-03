import {describe,expect,it} from 'vitest';
import {comparePassengerFareCandidates} from '../src/rail/economy/fare-candidates';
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
