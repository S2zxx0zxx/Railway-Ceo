import {minor} from '../src/domain/units';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,test} from 'vitest';
import type {ComponentProps} from 'react';
import type {Management} from '../src/rail/map/projection';
import {getServiceAction,ServicePanel,wearLinerBlockReason} from '../private-play/ServicePanel';
import {PRIVATE_WEAR_LINER} from '../src/rail/economy/reliability-refit';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

type Row=Management['rows'][number];
type Props=ComponentProps<typeof ServicePanel>;
const row={trainId:'trn-01',nodeId:'hwh',state:'PARKED',yardId:'yard-hwh',condition:{conditionBps:8200},maintenance:{availability:'REPAIR_DUE',activeJob:null},model:{name:'River Finch'},location:[{name:'Howrah Junction'}]} as unknown as Row;
const yard={id:'yard-hwh',owned:true,nodeId:'hwh',stationName:'Howrah Junction',capacity:2,occupied:1,baseOccupied:1,base:{capacity:2}};
const m={rows:[row],trips:[],yards:[yard],governance:{stage:'HEALTHY'},simTimeS:7200,catalogIdentity:{catalogId:'fictional-in',catalogRevision:1,catalogSha256:'0'.repeat(64)}} as unknown as Management;

describe('service popup',()=>{
 test('only a due train parked at an owned yard can start an exact service quote',()=>{
  expect(getServiceAction(m,row)).toEqual({action:'service',yardId:null});
  expect(getServiceAction(m,{...row,tripId:'active'})).toHaveProperty('reason');
  expect(getServiceAction(m,{...row,maintenance:{...row.maintenance,availability:'AVAILABLE'}})).toHaveProperty('reason','No servicing or repair is due.');
  expect(getServiceAction({...m,yards:[]},row)).toHaveProperty('reason','Service requires an owned yard.');
 });
 test('an idle due train may park only at a real co-located owned yard with capacity',()=>{
  const waiting={...row,state:'IDLE',yardId:null} as Row;
  expect(getServiceAction(m,waiting)).toEqual({action:'park',yardId:'yard-hwh',yardName:'Howrah Junction'});
  expect(getServiceAction(m,{...waiting,nodeId:'somewhere-else'})).toHaveProperty('reason');
  expect(getServiceAction({...m,yards:[{...m.yards[0],occupied:2}]},waiting)).toHaveProperty('reason');
  expect(getServiceAction({...m,yards:[{...m.yards[0],owned:false}]},waiting)).toHaveProperty('reason');
 });
 test('shows wear-liner eligibility only for an idle compatible train parked in an owned yard',()=>{
  const eligible={...row,refit:{policy:PRIVATE_WEAR_LINER,installed:null}} as Row;
  const view={...m,liquidity:{...m.liquidity,availableCashMinor:minor(PRIVATE_WEAR_LINER.expenseMinor)}};
  expect(wearLinerBlockReason(view,eligible)).toBeUndefined();
  expect(wearLinerBlockReason({...view,yards:[]},eligible)).toContain('owned yard');
  expect(wearLinerBlockReason(view,{...eligible,inboundYardId:'pending'})).toContain('active trip');
  expect(wearLinerBlockReason({...view,liquidity:{...view.liquidity,availableCashMinor:minor('0')}},eligible)).toContain('cash');
  expect(wearLinerBlockReason(view,{...eligible,condition:{...eligible.condition,conditionBps:6900}})).toContain('70%');
 });
 test('renders real wear and a quote, not an automatic or fake repair charge',()=>{
  const html=renderToStaticMarkup(<ServicePanel store={{} as Props['store']} management={m} onRefresh={async()=>{}} onClose={()=>{}}/>);
  for(const value of ['SERVICE','SERVICING','MODIFICATIONS','River Finch','18.00%','Quote required','REVIEW SERVICE QUOTE'])expect(html).toContain(value);
  expect(html).not.toContain('START SERVICING');
  expect(html).not.toContain('₹');
 });
 test('v2 starter naturally becomes due, safely previews and charges servicing, completes, then earns the configured service reward once',async()=>{
  const scenario=await createIndianPlayableScenario({companyName:'Yard works test',difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01',economyStart:'starter-v2',seed:2442});
  const auth=await scenario.runtime.initialize(0,2442,scenario.opening);
  const starter=scenario.starterTrainId;
  const getRow=(data:Management)=>data.rows.find(r=>r.trainId===starter)!;
  const day=86400;
  const advance=async(simTime:number)=>{const result=await auth.advance(simTime,5000,auth.snapshot().checksum);expect(result.snapshot.simTimeS).toBe(simTime);};
  expect(getRow(await auth.inspectManagement()).maintenance.availability).toBe('AVAILABLE');
  await advance(14*day);
  const atStation=await auth.inspectManagement();
  expect(getRow(atStation).maintenance.availability).toBe('SERVICE_DUE');
  const parking=getServiceAction(atStation,getRow(atStation));
  expect(parking).toMatchObject({action:'park',yardId:'yard-hwh-main'});
  await auth.fleetCommand({commandId:'service-test-park',trainId:starter,action:'park',yardId:'yard-hwh-main'},auth.snapshot().checksum);
  {
   const before=await auth.inspectManagement();
   expect(getServiceAction(before,getRow(before))).toEqual({action:'service',yardId:null});
   const command={commandId:'service-test-start',trainId:starter,action:'service',yardId:null};
   // Exercise the exact command against an isolated snapshot as persistence
   // checkManagement does, then commit against the unchanged genuine authority.
   const preview=await scenario.runtime.open(auth.snapshot());
   await preview.fleetCommand(command,preview.snapshot().checksum);
   const quoted=getRow(await preview.inspectManagement()).maintenance.activeJob!;
   expect(BigInt(quoted.job.costMinor)).toBeGreaterThan(0n);
   expect(getRow(await auth.inspectManagement()).maintenance.activeJob).toBeNull();
   const beforeCash=BigInt((await auth.inspectFinance()).accounting.liquidityView.cashMinor);
   await auth.fleetCommand(command,auth.snapshot().checksum);
   const after=await auth.inspectManagement();
   expect(getRow(after).state).toBe('SERVICE');
   expect(getRow(after).maintenance.activeJob).toEqual(quoted);
   expect(BigInt((await auth.inspectFinance()).accounting.liquidityView.cashMinor)).toBe(beforeCash-BigInt(quoted.job.costMinor));
   await advance(quoted.job.endS);
   const finished=getRow(await auth.inspectManagement());
   expect(finished).toMatchObject({state:'PARKED',maintenance:{activeJob:null,availability:'AVAILABLE'}});
   expect(finished.condition.conditionBps).toBe(quoted.targetConditionBps);
  }
  const beforeReward=await auth.inspectFinance();
  const mission=beforeReward.governance.missions.find(m=>m.id==='maintenance-pro');
  const policy=beforeReward.governancePolicy.progression?.rewards.find(r=>r.milestoneId==='maintenance-pro');
  expect(mission?.completed).toBe(true);
  expect(policy).toBeDefined();
  await auth.finance({commandId:'service-test-reward',action:{type:'claim-reward',milestoneId:'maintenance-pro'}},auth.snapshot().checksum);
  const afterReward=await auth.inspectFinance();
  expect(afterReward.governance.progression!.earnedPoints-beforeReward.governance.progression!.earnedPoints).toBe(policy!.points);
  await expect(auth.finance({commandId:'service-test-reward-duplicate',action:{type:'claim-reward',milestoneId:'maintenance-pro'}},auth.snapshot().checksum)).rejects.toThrow();
 },60_000);
});
