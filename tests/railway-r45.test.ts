import {describe,it,expect} from 'vitest';
import {achievementReceipts,claimAchievement,projectAchievements,projectEventWindows,projectRivalRankings,prepareSeasonalDemandTransform} from '../src/rail/progression';
import {fixture} from './fixtures/railway-r39';
import {createRailwaySaveKey,sealRailwaySave,decodeRailwaySave} from '../src/rail/persistence';
const hash='a'.repeat(64),mission={id:'first',target:1,progress:1,metric:'completed-trips',completed:true};
const claim=()=>claimAchievement([mission],[],hash,10,{missionId:'first'});
const row=()=>({kind:'achievement',payload:'{"missionId":"first"}',result:claim()});
describe('R45 deterministic recognition and event boundaries',()=>{
 it('uses R31 progress and refuses unknown or incomplete claims',async()=>{
  const {authority}=await fixture({governance:{milestones:[{id:'first',metric:'completed-trips',target:1}]}});
  const f=await authority.inspectFinance();
  expect(projectAchievements(f.governance.missions,[],f.governance.policySha256,f.simTimeS)[0].claimable).toBe(false);
  expect(()=>claimAchievement(f.governance.missions,[],f.governance.policySha256,f.simTimeS,{missionId:'first'})).toThrow();
  expect(()=>claimAchievement([mission],[],hash,10,{missionId:'other'})).toThrow();
 });
 it('rejects injected amounts, duplicates and altered policy or time',()=>{
  expect(claim()).toEqual({missionId:'first',policySha256:hash,atSimS:10,reward:'recognition'});
  expect(()=>claimAchievement([mission],[],hash,10,{missionId:'first',amountMinor:'999'})).toThrow();
  expect(()=>claimAchievement([mission],[row()],hash,11,{missionId:'first'})).toThrow();
  expect(()=>achievementReceipts([row(),row()])).toThrow();
  expect(()=>projectAchievements([mission],[row()],'b'.repeat(64),11)).toThrow();
  expect(()=>projectAchievements([mission],[row()],hash,9)).toThrow();
 });
 it('retains claim through authenticated save codec and rejects duplicate receipts',async()=>{
  const k=await createRailwaySaveKey(),limits={maxJournalEntries:20,maxBytes:1000000};
  const r={...row(),kind:'achievement' as const,requestId:'one',committedRevision:2};
  const body={format:'railway-ceo-save' as const,schemaVersion:2 as const,companyId:'co',configurationSha256:hash,revision:2,previousTag:hash,limits,snapshot:{},quotes:[],journal:[r]};
  const b=await decodeRailwaySave(await sealRailwaySave(body,k),k,limits);
  expect(projectAchievements([mission],b.journal,hash,11)[0].claimable).toBe(false);
  const invalid={...body,revision:3,journal:[r,{...r,requestId:'two',committedRevision:3}]};
  await expect(decodeRailwaySave(await sealRailwaySave(invalid,k),k,limits)).rejects.toThrow('duplicate');
 });
 it('scopes events to station and exact half-open interval, with no invented effects',()=>{
  const events=[{id:'season',kind:'seasonal-demand',startSimS:10,endSimS:20,stationIds:['s-a']},{id:'boost',kind:'speed-boost',startSimS:10,endSimS:20,stationIds:[]}];
  expect(projectEventWindows(events,9,'s-a').every(e=>e.status==='upcoming'&&!e.applies)).toBe(true);
  expect(projectEventWindows(events,10,'s-a').every(e=>e.applies&&!e.effectEnabled)).toBe(true);
  expect(projectEventWindows(events,19,'s-b').find(e=>e.id==='season')?.applies).toBe(false);
  expect(projectEventWindows(events,20,'s-a').every(e=>e.status==='expired'&&!e.applies)).toBe(true);
  expect(()=>projectEventWindows([{...events[0],endSimS:10}],10)).toThrow();
  expect(()=>projectEventWindows([events[0],events[0]],10)).toThrow();
 });
});

 describe('C35 configured earned rewards and simulated rivals',()=>{
 it('claims configured points only after real settled milestone; survives restore and refuses duplicates',async()=>{
  const {authority:a,runtime}=await fixture({governance:{milestones:[{id:'first',metric:'completed-trips',target:1}],progression:{difficulty:'easy',scenarioPolicySha256:hash,rewards:[{milestoneId:'first',points:7}],recoveryOfferIds:[]}}});
  const run=(commandId:string)=>a.finance({commandId,action:{type:'claim-reward',milestoneId:'first'}},a.snapshot().checksum);
  const initial=a.snapshot().checksum;await expect(run('early')).rejects.toThrow();expect(a.snapshot().checksum).toBe(initial);
  await a.quoteTrip({quoteId:'earned-q',trainId:'t1',templateId:'service-template'},a.snapshot().checksum);
  const d=await a.dispatch({commandId:'earned-dispatch',quoteId:'earned-q'},a.snapshot().checksum);
  await a.advance(220,20,a.snapshot().checksum);
  await a.settle({commandId:'earned-settle',tripId:d.receipt.tripId},a.snapshot().checksum);
  const result=await run('earned');expect(result.result.governance.progression?.earnedPoints).toBe(7);expect(result.result.cashAfterMinor).toBe(result.result.cashBeforeMinor);
  const before=a.snapshot().checksum;await expect(run('again')).rejects.toThrow();expect(a.snapshot().checksum).toBe(before);
  const restored=await runtime.openPersisted(a.snapshot(),a.issuedQuotes());expect((await restored.inspectFinance()).governance.progression?.claimedMilestones).toEqual(['first']);
 },30000);
 it('projects configured rivals deterministically with tied ranks and no fake online users',()=>{
  const policy={schemaVersion:1,startSimS:0,periodS:10,rivals:[{id:'npc-a',name:'Sim A',openingTrips:0,tripsPerPeriod:2,maxTrips:9},{id:'npc-b',name:'Sim B',openingTrips:4,tripsPerPeriod:0,maxTrips:4}]};
  const result=projectRivalRankings(policy,'co',4,20);expect(result.rows.map(r=>r.rank)).toEqual([1,1,1]);expect(result.online).toBe(false);expect(result.rows.filter(r=>r.simulated)).toHaveLength(2);expect(projectRivalRankings(policy,'co',4,20)).toEqual(result);expect(projectRivalRankings(policy,'co',4,100).rows[0].completedTrips).toBe(9);expect(()=>projectRivalRankings(policy,'npc-a',4,20)).toThrow();
 });
});

it('C35 seasonal candidate only affects fully covered passenger OD windows at configured stations',()=>{const event={id:'season',kind:'seasonal-demand',startSimS:10,endSimS:20,stationIds:['s-a']};const t=prepareSeasonalDemandTransform([event],[{eventId:'season',multiplierBps:15000}]);const w={kind:'passenger',origin:'s-a',destination:'s-b',intervalStartS:10,intervalEndS:20,baseDemand:10};expect(t(w)).toBe(15);expect(t({...w,intervalStartS:9})).toBe(10);expect(t({...w,kind:'freight'})).toBe(10);expect(t({...w,origin:'s-c'})).toBe(10);expect(t({...w,intervalStartS:20,intervalEndS:30})).toBe(10);});
