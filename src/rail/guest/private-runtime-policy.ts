import type {OfflinePolicy} from '../offline';

export type PrivateRuntimeDifficulty='easy'|'realism';
type Unit='wall-ms'|'simulation-s'|'simulation-s/wall-s'|'basis-points'|'event-count'|'batch-count'|'boolean';
const SIM_DAY_S=86_400;
const calibrated=<T extends number|boolean,U extends Unit>(unit:U,value:T)=>
 Object.freeze({value,unit,provenance:'CALIBRATED_GAME' as const});

/**
 * Immutable RC-02 registry for the existing private-play runtime.
 * CALIBRATED_GAME describes game parameters, never real railway/finance data.
 * The registry ID and metadata are deliberately not part of persistence layouts.
 */
export const PRIVATE_RUNTIME_POLICY_V1=Object.freeze({
 id:'railway.private-runtime.v1',
 version:1 as const,
 source:'private-indian-scenarios.ts@6ef9e6c9dd4842a5b748fcdf4a2d7e563357434f',
 offline:Object.freeze({
  saveSchemaVersion:1 as const,
  maxWallDeltaMs:calibrated('wall-ms',7*SIM_DAY_S*1_000),
  simSecondsPerWallSecond:Object.freeze({
   easy:calibrated('simulation-s/wall-s',300),
   realism:calibrated('simulation-s/wall-s',180),
  }),
  maxBacklogSimS:calibrated('simulation-s',7*SIM_DAY_S),
  maxBatchSimS:calibrated('simulation-s',6*3_600),
  maxBatchEvents:calibrated('event-count',500),
  maxBatchesPerWake:calibrated('batch-count',12),
  autoSettleArrivals:calibrated('boolean',true),
 }),
 operations:Object.freeze({
  payrollOriginSimS:calibrated('simulation-s',0),
  payrollPeriodS:calibrated('simulation-s',7*SIM_DAY_S),
  agePeriodS:calibrated('simulation-s',30*SIM_DAY_S),
  ageIncrementBps:Object.freeze({
   easy:calibrated('basis-points',120),
   realism:calibrated('basis-points',240),
  }),
  serviceIntervalS:Object.freeze({
   easy:calibrated('simulation-s',14*SIM_DAY_S),
   realism:calibrated('simulation-s',7*SIM_DAY_S),
  }),
  serviceUsefulLifeS:calibrated('simulation-s',1_800*SIM_DAY_S),
 }),
});

/** Translate only primitive values into the existing runtime/save schemas.
 * Field order is fixed to the original scenario. V1 is never edited in place
 * for a future calibration; that requires an explicit compatibility plan. */
export function privateRuntimePolicyV1(difficulty:PrivateRuntimeDifficulty){
 const {offline,operations}=PRIVATE_RUNTIME_POLICY_V1;
 const offlinePolicy:Readonly<OfflinePolicy>=Object.freeze({
  schemaVersion:offline.saveSchemaVersion,
  maxWallDeltaMs:offline.maxWallDeltaMs.value,
  simSecondsPerWallSecond:offline.simSecondsPerWallSecond[difficulty].value,
  maxBacklogSimS:offline.maxBacklogSimS.value,
  maxBatchSimS:offline.maxBatchSimS.value,
  maxBatchEvents:offline.maxBatchEvents.value,
  maxBatchesPerWake:offline.maxBatchesPerWake.value,
  autoSettleArrivals:offline.autoSettleArrivals.value,
 });
 const operationsTiming=Object.freeze({
  payrollOriginSimS:operations.payrollOriginSimS.value,
  payrollPeriodS:operations.payrollPeriodS.value,
  agePeriodS:operations.agePeriodS.value,
  ageIncrementBps:operations.ageIncrementBps[difficulty].value,
  serviceIntervalS:operations.serviceIntervalS[difficulty].value,
  serviceUsefulLifeS:operations.serviceUsefulLifeS.value,
 });
 return Object.freeze({offlinePolicy,operationsTiming});
}

/** One clock drives movement, payroll, settlement and replay. V1 saves retain their rate. */
export function privatePlayableClock(base:Readonly<OfflinePolicy>,difficulty:PrivateRuntimeDifficulty):Readonly<OfflinePolicy> {
 return Object.freeze({...base,simSecondsPerWallSecond:difficulty==='easy'?60:36});
}
