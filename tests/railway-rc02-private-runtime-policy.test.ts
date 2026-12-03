import {createHash} from 'node:crypto';
import {describe,expect,it,vi} from 'vitest';
import {anchorClock,checkClock,decodeOfflineClock,observeClock} from '../src/rail/offline';
import {PRIVATE_RUNTIME_POLICY_V1,privateRuntimePolicyV1,type PrivateRuntimeDifficulty} from '../src/rail/guest/private-runtime-policy';
import type {createGuestSession} from '../src/rail/guest';

const {captureOffline}=vi.hoisted(()=>({captureOffline:vi.fn()}));
vi.mock('../src/rail/guest',async importOriginal=>{
 const original=await importOriginal<typeof import('../src/rail/guest')>();
 return {...original,createGuestSession:(scenario:Parameters<typeof createGuestSession>[0],options:Parameters<typeof createGuestSession>[1])=>{
  captureOffline(JSON.stringify(scenario.offlinePolicy));
  return original.createGuestSession(scenario,options);
 }};
});
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const expected=(rate:number)=>JSON.parse(
 '{"schemaVersion":1,"maxWallDeltaMs":604800000,"simSecondsPerWallSecond":'+rate+
 ',"maxBacklogSimS":604800,"maxBatchSimS":21600,"maxBatchEvents":500,"maxBatchesPerWake":12,"autoSettleArrivals":true}',
) as unknown;

// Captured from 6ef9e6c before the RC-02 refactor, using the exact input below.
const GOLDEN=[
 ['easy','rc-dp-01',undefined,'80724f8081c437302d46c9b66298a578290897cfd294d9cc7aa4af21e38ca62c','f0d197db6555dd0c052e71ee36c0a5e620560d966960251c213518995deca65d','6077fe74ead16b5e26684c11b62cc3df6b4706c3a6142edd757317e32816d804','8a5066d1e1a51afddf8770d47129eda415c2c34f84e60b78be6b8f2a38ed201f'],
 ['easy','rc-dp-01','starter-v2','be8b3df368e4a3ef6869e87500844c2cfe8c0be3cbbe9c6cf34e31652a84685a','1f61091fe592cae74079fcc86bce682160fc48820f726dfab77a521cfaf4b18f','6077fe74ead16b5e26684c11b62cc3df6b4706c3a6142edd757317e32816d804','14554b72ea32e618a0ae80aa15eda8dae4a555bd96e0c310f899c79f127aaa21'],
 ['realism','rc-ep-01',undefined,'39b242332167292644b1c60c04d16aa02cca1a7acc4fce3923190472e1415316','995260cf548c8a0c4bacc8eae47b7ef61d9bad024254997001d648a6246a0306','99046a6b91b2fce80e9aeda619a6f4aa0eb3e3c53450508c9f35c0a2c18ee713','5a0dfadced9d8c51663357c25cbf4c1c8648051e7fa30d270a567fc60f3ece13'],
 ['realism','rc-ep-01','starter-v2','042af3e73392e95c0f00655614541317ea690d1f6e96b08b3a7b00dee289bc8f','a638101641e1c4ad20e0c81a836f236f2b979ac5ec1780fdcee7f27d7dea7da9','99046a6b91b2fce80e9aeda619a6f4aa0eb3e3c53450508c9f35c0a2c18ee713','9bdd7620be7218376448ff34bbe5d68789c170a21acd3a7a66a70a4f00ba8b90'],
] as const;
const sample={wallMs:1000,sessionId:'rc02-golden',monotonicMs:1000};

describe('RC-02 V1 private runtime policy',()=>{
 it('keeps immutable metadata out of live values and says what units mean',()=>{
  const assertFrozen=(v:unknown)=>{
   if(v===null||typeof v!=='object')return;
   expect(Object.isFrozen(v)).toBe(true);
   Object.values(v).forEach(assertFrozen);
  };
  assertFrozen(PRIVATE_RUNTIME_POLICY_V1);
  expect(PRIVATE_RUNTIME_POLICY_V1.version).toBe(1);
  expect(PRIVATE_RUNTIME_POLICY_V1.offline.maxWallDeltaMs).toEqual({value:604800000,unit:'wall-ms',provenance:'CALIBRATED_GAME'});
  expect(PRIVATE_RUNTIME_POLICY_V1.operations.ageIncrementBps.realism).toEqual({value:240,unit:'basis-points',provenance:'CALIBRATED_GAME'});
  expect(PRIVATE_RUNTIME_POLICY_V1.operations.payrollPeriodS.unit).toBe('simulation-s');
  assertFrozen(privateRuntimePolicyV1('easy'));
 });

 it.each([['easy',300],['realism',180]] as [PrivateRuntimeDifficulty,number][])(
  'reads and advances a legacy serialized %s clock under identical policy', (difficulty,rate)=>{
   const before=anchorClock(expected(rate),sample,0);
   const decoded=decodeOfflineClock(JSON.parse(JSON.stringify(before)));
   const policy=privateRuntimePolicyV1(difficulty).offlinePolicy;
   expect(JSON.stringify(decoded.policy)).toBe(JSON.stringify(policy));
   expect(JSON.stringify(policy)).toBe(JSON.stringify(expected(rate)));
   expect(checkClock(decoded,policy,0)).toEqual(before);
   const next=observeClock(decoded,{...sample,wallMs:6000,monotonicMs:6000},0);
   expect(next.creditedSimS).toBe(5*rate);
   expect(next.clock.policy).toEqual(before.policy);
  });

 it.each(GOLDEN)('preserves %s %s %s scenario identity and genesis',async(difficulty,starterModelId,economyStart,configuration,recipe,operations,snapshot)=>{
  const seed=20261130,scenario=await createIndianPlayableScenario({companyName:'RC02 Baseline Mumbai',baseStationId:'s-csmt',difficulty,starterModelId,economyStart,seed});
  try{
   expect(captureOffline).toHaveBeenLastCalledWith(JSON.stringify(expected(difficulty==='easy'?300:180)));
   expect(scenario.runtime.configurationSha256).toBe(configuration);
   expect(hash(scenario.runtime.workerRecipe)).toBe(recipe);
   expect(hash(scenario.opening.operations.policy)).toBe(operations);
   expect((await scenario.runtime.initialize(0,seed,scenario.opening)).snapshot().checksum).toBe(snapshot);
  }finally{scenario.session.close();}
 });
});
