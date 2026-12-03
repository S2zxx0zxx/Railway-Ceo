import { describe, expect, it } from 'vitest';
import { continuousMovementWork } from '../src/rail/movement/continuous-work';
import { continuousElectricEnergy } from '../src/rail/movement/continuous-electric';
import type { ContinuousEdge } from '../src/rail/movement/continuous-envelope';

const flat:ContinuousEdge={
  distanceM:1000,
  physics:{adhesionBps:10000,poweredMassKg:1000,brakedMassKg:1000,consistMassKg:1000,
    powerW:100000,maximumTractiveEffortN:1000,maximumServiceBrakeN:1000,
    davisA_N:0,davisB_NPerMps:0,davisC_NPerMpsSquared:0,curveResistanceN:0,gradientPermille:0,trackSpeedKmh:36},
};
const controls={
  tractionEfficiencyBps:8000,regenerationEfficiencyBps:10000,
  maximumRegenerativeElectricalPowerW:4000,movingAuxiliaryPowerW:50,
  stationaryAuxiliaryPowerW:100,stationaryDurationUs:2_500_000,
  storageHeadroomJ:5000,sinkPriority:'grid-first' as const,edgeAllocations:[{gridPowerW:1000,storagePowerW:2000}],
};
const j=(x:string)=>Number(BigInt(x))/1e6;

describe('RC16 continuous line energy',()=>{
  it('integrates generator clipping analytically and keeps import separate from mixed reception',()=>{
    const r=continuousElectricEnergy(continuousMovementWork([flat]),controls);
    expect(j(r.tractionWheelMicroJ)).toBeCloseTo(50000,5);
    expect(j(r.brakingWheelMicroJ)).toBeCloseTo(50000,5);
    expect(j(r.potentialRecoveryMicroJ)).toBeCloseTo(32000,5);
    expect(j(r.gridExportMicroJ)).toBeCloseTo(9500,5);
    expect(j(r.storageAcceptedMicroJ)).toBeCloseTo(5000,5);
    expect(j(r.rejectedPotentialMicroJ)).toBeCloseTo(17500,5);
    expect(j(r.auxiliaryMicroJ)).toBeCloseTo(5750,5);
    expect(r.quantity).toBe('19'); // ceil((62500+5750)/3600), not a net bill.
  });
  it('releases the remaining reception to the grid when storage saturates mid-brake',()=>{
    const options={...controls,sinkPriority:'storage-first' as const,maximumRegenerativeElectricalPowerW:1500,
      storageHeadroomJ:2000,edgeAllocations:[{gridPowerW:1000,storagePowerW:1000}]};
    const wheel=continuousMovementWork([flat]);
    const r=continuousElectricEnergy(wheel,options);
    // In seconds 0..2, storage takes 1000W, grid 500W. Afterwards the
    // grid takes 1000W until t=9s, and a taper from 1000W to zero until 10s.
    expect(j(r.storageAcceptedMicroJ)).toBeCloseTo(2000,5);
    expect(j(r.gridExportMicroJ)).toBeCloseTo(8500,5);
    expect(j(r.potentialRecoveryMicroJ)).toBeCloseTo(13875,5);
    expect(j(r.rejectedPotentialMicroJ)).toBeCloseTo(3375,5);
  });
  it('does not infer line reception and keeps subsecond energy on a short interior edge',()=>{
    const work=continuousMovementWork([flat,{...flat,distanceM:1},flat]);
    expect(work[1].profile.durationS).toBeCloseTo(0.1,8);
    const result=continuousElectricEnergy(work,{...controls,edgeAllocations:work.map(()=>({gridPowerW:0,storagePowerW:0}))});
    expect(j(result.auxiliaryMicroJ)).toBeCloseTo(50*work.reduce((n,x)=>n+x.profile.durationS,0)+250,5);
    expect(result.gridExportMicroJ).toBe('0');
    expect(result.storageAcceptedMicroJ).toBe('0');
    expect(result.rejectedPotentialMicroJ).toBe(result.potentialRecoveryMicroJ);
    expect(()=>continuousElectricEnergy(work,controls)).toThrow('one allocation');
  });
});
