import {describe,it,expect} from 'vitest';
import {fixture} from './fixtures/railway-r39';
import {CASES,PROFILE} from '../tools/balance/railway-lab';
import {campaignHash,prepareCampaign,runBoundScenario,summarizeBound,pairedSensitivity,executeCampaign} from '../tools/balance/profile-campaign';
import {writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
// Both research profiles are explicitly fictional. Track rates are existing
// R41 fixture values (ordinary 100 and rural 1500), not approved difficulty values.
const empty={passengers:null,freight:null,trackRateMinor:null,openingCashMinor:null,energyQuantity:null,staffMinor:null,reserveMinor:null};
const sourceSha256='d634a4f5a3e3bb8d0787365d4ff2318cf624171eda9e957f79c1fe7de8c78a87';
const profile=(id:string,rate:string)=>({schemaVersion:1,id,revision:1,scope:'SYNTHETIC_RESEARCH',referenceProfile:PROFILE.id,sourceSha256,caseOverrides:CASES.map(kind=>({kind,overrides:{...empty,trackRateMinor:kind==='new-player'?rate:null}})),objectives:[30,90].map(days=>({days,minPositiveMarginRuns:1,minNegativeMarginRuns:1,maxLiquidations:100,minExpansionEligible:0,minMedianProfitMinor:null,maxFirstProfitMedianS:null}))});
async function input(){const f=await fixture();return {schemaVersion:1,profiles:[profile('research-track-a','100'),profile('research-track-b','1500')],seeds:Array.from({length:100},(_,i)=>i+1),datasetSha256:f.g.graphSha256};}
const ready=async()=>{const x=await input();return (await prepareCampaign(x,await campaignHash(x))).campaign;};
describe('C31 source-bound difficulty research campaign',()=>{
 it('validates two explicit profiles, 100 unique seeds and both horizons',async()=>{const c=await ready();expect(c.profiles).toHaveLength(2);expect(c.seeds).toHaveLength(100);expect(c.profiles.every(p=>p.objectives.length===2)).toBe(true);});
 it('rejects stale manifest and unsupported approval label',async()=>{const x=await input();await expect(prepareCampaign(x,'0'.repeat(64))).rejects.toThrow('identity');x.profiles[0].scope='APPROVED';await expect(campaignHash(x)).rejects.toThrow();});
 it('rejects missing or duplicate seeds, incomplete case coverage and missing override fields',async()=>{const x=await input();await expect(campaignHash({...x,seeds:x.seeds.slice(1)})).rejects.toThrow();await expect(campaignHash({...x,seeds:[...x.seeds.slice(1),2]})).rejects.toThrow();await expect(campaignHash({...x,profiles:[{...x.profiles[0],caseOverrides:x.profiles[0].caseOverrides.slice(1)}]})).rejects.toThrow();const y=structuredClone(x);delete (y.profiles[0].caseOverrides[0].overrides as Partial<typeof empty>).staffMinor;await expect(campaignHash(y)).rejects.toThrow();});
 it('rejects impossible objective counts and negative/noncanonical money',async()=>{const x=await input();x.profiles[0].objectives[0].minPositiveMarginRuns=101;await expect(prepareCampaign(x,await campaignHash(x))).rejects.toThrow('impossible');const y=await input();await expect(campaignHash({...y,profiles:[profile('bad','-1')]})).rejects.toThrow();await expect(campaignHash({...y,profiles:[profile('bad','010')]})).rejects.toThrow();});
 it('actual paired same-seed economic sensitivity and invariants',async()=>{const c=await ready(),a=await runBoundScenario(c,c.profiles[0],0,30),b=await runBoundScenario(c,c.profiles[1],0,30);expect(a.result.productionAccepted).toBe(false);expect(a.result.metrics.settled).toBe(1);expect(b.result.metrics.settled).toBe(1);expect(BigInt(b.result.metrics.operatingMarginMinor)).toBeLessThan(BigInt(a.result.metrics.operatingMarginMinor));expect(a.scenarioSha256).not.toBe(b.scenarioSha256);const d=pairedSensitivity([a],[b]);expect(d.matched).toBe(1);expect(BigInt(d.deltas[0].profitDeltaMinor)).toBeLessThan(0n);await expect(summarizeBound(c,c.profiles[0],[a],30)).rejects.toThrow('incomplete');expect(()=>pairedSensitivity([a],[{...b,result:{...b.result,seed:2}}])).toThrow('unmatched');},30000);
 it('actual 90-day same-seed partition replay and source identity',async()=>{const c=await ready(),a=await runBoundScenario(c,c.profiles[0],5,90),b=await runBoundScenario(c,c.profiles[0],5,90,'narrow');expect(a.scenarioSha256).toBe(b.scenarioSha256);expect(a.result.checksum).toBe(b.result.checksum);expect(a.result.metrics).toEqual(b.result.metrics);expect(a.result.metrics.market).not.toBeNull();},30000);
 it('wrong dataset cannot yield accepted research row',async()=>{const x=await input();x.datasetSha256='0'.repeat(64);const {campaign:c}=await prepareCampaign(x,await campaignHash(x));await expect(runBoundScenario(c,c.profiles[0],0,30)).rejects.toThrow('dataset');},30000);
 it('profile mutation cannot be substituted after manifest validation',async()=>{const c=await ready();await expect(runBoundScenario(c,{...c.profiles[0],revision:2},0,30)).rejects.toThrow('outside');});
});
if(process.env.C31_BALANCE_EVIDENCE){
 it('actual two-profile 400-run paired campaign with all failures retained',async()=>{
  const x=await input(),hash=await campaignHash(x),report=await executeCampaign(x,hash),dir=process.env.C31_BALANCE_EVIDENCE!;
  mkdirSync(dir,{recursive:true});const bytes=JSON.stringify(report,null,2)+'\n';writeFileSync(dir+'/campaign.json',bytes);
  writeFileSync(dir+'/manifest.json',JSON.stringify(x,null,2)+'\n');
  console.log('C31_REPORT_SHA256 '+createHash('sha256').update(bytes).digest('hex'));
  console.log('C31_SUMMARY '+JSON.stringify({expectedRuns:report.expectedRuns,completedRuns:report.completedRuns,failures:report.failures,summaries:report.summaries,sensitivity:report.sensitivity.map(x=>({from:x.from,to:x.to,matched:x.matched,medianProfitDeltaMinor:x.medianProfitDeltaMinor})),productionAccepted:report.productionAccepted}));
  expect(report.failures).toEqual([]);expect(report.completedRuns).toBe(400);expect(report.summaries).toHaveLength(4);expect(report.summaries.every(x=>x.runs===100&&x.coverage.every(c=>c.count===10))).toBe(true);expect(report.sensitivity[0].matched).toBe(200);expect(report.productionAccepted).toBe(false);
 },1200000);
}

import {observeRecurringCandidate} from '../tools/balance/recurring-candidate';
import {recurringDemandPolicyHash} from '../src/rail/economy/demand';
describe('C31 isolated recurring demand candidate study',()=>{
 const day=86400;
 const parameters={baseDemand:100,fareMinor:'100',referenceFareMinor:'100',generalizedTimeS:100,referenceTimeS:100,fareElasticityBps:-10000,timeElasticityBps:-10000,serviceQualityBps:10000,minRatioBps:100,maxRatioBps:1000000,maxDemand:1000};
 const p={schemaVersion:1,policyId:'c31-fictional-series',revision:1,series:[{seriesId:'pax',kind:'passenger',origin:'a',destination:'b',startSimS:0,endSimS:90*day,periodS:day,seasonCycleBps:[10000,5000],parameters},{seriesId:'cargo',kind:'freight',origin:'a',destination:'b',startSimS:0,endSimS:90*day,periodS:day,seasonCycleBps:[10000,5000],parameters:{...parameters,baseDemand:1000,serviceQualityBps:5000}}]};
 it('90-day explicit windows and partition equivalence through actual R21, no duplicate replay',async()=>{const h=await recurringDemandPolicyHash(p),a=await observeRecurringCandidate(p,h,[30*day,90*day],1000),b=await observeRecurringCandidate(p,h,[30*day,60*day,90*day],7);expect(a.inventorySha256).toBe(b.inventorySha256);expect(a.book.buckets).toHaveLength(180);expect(a.observations.at(-1)).toMatchObject({windows:180,passengerTotal:'6750',freightTotal:'33750',expiredPassenger:'6750',expiredFreight:'33750'});expect(a.aggregateActivated).toBe(false);},30000);
 it('rejects wrong policy and unordered observations',async()=>{const h=await recurringDemandPolicyHash(p);await expect(observeRecurringCandidate(p,'0'.repeat(64),[90*day],10)).rejects.toThrow('identity');await expect(observeRecurringCandidate(p,h,[90*day,30*day],10)).rejects.toThrow('increase');});
 it('validated campaign is immutable and source digest is exact',async()=>{const c=await ready();expect(Object.isFrozen(c.profiles[0].caseOverrides[0].overrides)).toBe(true);const x=await input();x.profiles[0].sourceSha256='0'.repeat(64);await expect(campaignHash(x)).rejects.toThrow();});
});
