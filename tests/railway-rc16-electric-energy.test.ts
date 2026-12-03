import { describe, expect, it } from 'vitest';
import { estimateElectricEnergy } from '../src/rail/economy/electric-energy';

const motor = (wheelWorkJ: number, durationS = 10, auxiliaryPowerW = 0) =>
  ({ state: 'motor', wheelWorkJ, durationS, auxiliaryPowerW });
const brake = (brakingWheelWorkJ: number, gridReceptiveLimitJ: number, storageReceptiveLimitJ: number, durationS = 10) =>
  ({ state: 'brake', brakingWheelWorkJ, durationS, gridReceptiveLimitJ, storageReceptiveLimitJ, auxiliaryPowerW: 0 });
const stationary = (durationS: number, auxiliaryPowerW: number) =>
  ({ state: 'stationary', durationS, auxiliaryPowerW });
const fixture = (intervals: unknown[]) => ({
  tractionEfficiencyBps: 8000,
  regenerationEfficiencyBps: 8000,
  maximumRegenerativeElectricalPowerW: 1000000,
  storageHeadroomJ: 2500,
  sinkPriority: 'grid-first',
  intervals,
});
const joules = (numerator: number, denominator = 1) => ({ numerator: String(numerator), denominator: String(denominator) });

describe('RC-16 exact line-side electrical model (synthetic inputs)', () => {
  it('converts wheel work by dividing by efficiency, with separate moving and stationary auxiliaries', () => {
    const result = estimateElectricEnergy(fixture([motor(28800, 10, 120), stationary(5, 480)]));
    expect(result.quantity).toBe('11');
    expect(result.tractionLineDrawJ).toEqual(joules(36000));
    expect(result.tractionConversionLossJ).toEqual(joules(7200));
    expect(result.movingAuxiliaryJ).toEqual(joules(1200));
    expect(result.stationaryAuxiliaryJ).toEqual(joules(2400));
    expect(result.grossGridDrawJ).toEqual(joules(39600));
  });

  it('conserves actual braking work and exposes unaccepted potential without discounting line draw', () => {
    const result = estimateElectricEnergy(fixture([motor(28800), brake(10000, 2500, 2500)]));
    expect(result.quantity).toBe('10');
    expect(result.brakingWheelWorkJ).toEqual(joules(10000));
    expect(result.potentialRecoveryJ).toEqual(joules(8000));
    expect(result.acceptedRecoveryJ).toEqual(joules(5000));
    expect(result.gridExportJ).toEqual(joules(2500));
    expect(result.storageAcceptedJ).toEqual(joules(2500));
    expect(result.rejectedPotentialJ).toEqual(joules(3000));
    // 5000 J electrical + 1250 J conversion loss + 3750 J other brakes.
    expect(result.regenerativeConversionLossJ).toEqual(joules(1250));
    expect(result.nonRegenerativeWheelWorkJ).toEqual(joules(3750));
  });

  it('uses chronological headroom and both interval capacities without double allocating', () => {
    const intervals = [brake(10000, 5000, 7000), brake(10000, 5000, 7000)];
    const storageFirst = estimateElectricEnergy({ ...fixture(intervals), sinkPriority: 'storage-first' });
    expect(storageFirst.storageAcceptedJ).toEqual(joules(2500));
    expect(storageFirst.gridExportJ).toEqual(joules(10000));
    expect(storageFirst.acceptedRecoveryJ).toEqual(joules(12500));
    expect(storageFirst.quantity).toBe('0');
    const contested = fixture([brake(10000, 8000, 2500)]);
    expect(estimateElectricEnergy(contested).gridExportJ).toEqual(joules(8000));
    expect(estimateElectricEnergy(contested).storageAcceptedJ).toEqual(joules(0));
    expect(estimateElectricEnergy({ ...contested, sinkPriority: 'storage-first' }).gridExportJ).toEqual(joules(5500));
    const lowPower = estimateElectricEnergy({
      ...fixture([brake(2000, 5000, 7000)]), maximumRegenerativeElectricalPowerW: 100,
    });
    expect(lowPower.potentialRecoveryJ).toEqual(joules(1000));
    expect(lowPower.acceptedRecoveryJ).toEqual(joules(1000));
    expect(lowPower.nonRegenerativeWheelWorkJ).toEqual(joules(750));
  });

  it('does not convert any mechanical braking work if energy is not accepted', () => {
    for (const result of [
      estimateElectricEnergy(fixture([brake(1, 0, 0)])),
      estimateElectricEnergy({ ...fixture([brake(1, 1000, 1000)]), regenerationEfficiencyBps: 0 }),
    ]) {
      expect(result.acceptedRecoveryJ).toEqual(joules(0));
      expect(result.regenerativeConversionLossJ).toEqual(joules(0));
      expect(result.nonRegenerativeWheelWorkJ).toEqual(joules(1));
    }
  });

  it('keeps exact fractional joules and rounds import once across partitions', () => {
    expect(estimateElectricEnergy(fixture([motor(1), motor(2)]))).toEqual(estimateElectricEnergy(fixture([motor(3)])));
    const result = estimateElectricEnergy(fixture([motor(3), brake(1, 1, 1)]));
    expect(result.quantity).toBe('1');
    expect(result.tractionLineDrawJ).toEqual(joules(15, 4));
    expect(result.acceptedRecoveryJ).toEqual(joules(4, 5));
    expect(result.regenerativeConversionLossJ).toEqual(joules(1, 5));
  });

  it.each([
    { tractionEfficiencyBps: 0 }, { tractionEfficiencyBps: 10001 },
    { regenerationEfficiencyBps: -1 }, { maximumRegenerativeElectricalPowerW: Infinity },
    { storageHeadroomJ: -1 }, { sinkPriority: null },
    { intervals: [motor(-1)] }, { intervals: [brake(1, -1, 0)] },
    { intervals: [{ ...stationary(1, 1), wheelWorkJ: 3 }] }, { intervals: [] },
    { intervals: [stationary(0, 1)] },
  ])('rejects invalid or unrepresentable calibration/interval inputs %j', input => {
    expect(() => estimateElectricEnergy({ ...fixture([motor(1)]), ...input })).toThrow();
  });
});
