import { describe, expect, it } from 'vitest';
import { continuousRunningTimeline, sampleContinuousTimeline } from '../src/rail/movement/continuous-timeline';

const physics = {
  adhesionBps: 10000, consistMassKg: 100000, poweredMassKg: 100000, brakedMassKg: 100000,
  powerW: 10000000, maximumTractiveEffortN: 100000, maximumServiceBrakeN: 100000,
  davisA_N: 0, davisB_NPerMps: 0, davisC_NPerMpsSquared: 0,
  curveResistanceN: 0, gradientPermille: 0, trackSpeedKmh: 90,
};
describe('RC-11/13 continuous running boundary contract', () => {
  it('preserves subsecond crossings without adding a tick for every micro-edge', () => {
    const long = {distanceM: 1000, physics};
    const plan = continuousRunningTimeline([long, ...Array.from({length: 100}, () => ({distanceM: 1, physics})), long]);
    const unsplit = continuousRunningTimeline([{distanceM: 2100, physics}]);
    expect(plan.arrivalTickS).toBe(109);
    expect(plan.durationS).toBe(unsplit.durationS);
    expect(plan.crossings.length).toBe(102);
    expect(plan.crossings[1].endS - plan.crossings[1].startS).toBeCloseTo(0.04, 11);
    expect(plan.crossings[1].occupyUntilS).toBe(plan.crossings[2].occupyUntilS);
    for (const edge of plan.crossings) {
      expect(edge.occupyFromS).toBeLessThanOrEqual(edge.startS);
      expect(edge.occupyUntilS).toBeGreaterThanOrEqual(edge.endS);
      expect(edge.occupyUntilS).toBeGreaterThan(edge.occupyFromS);
    }
    const crossing = plan.crossings[2].startS;
    const near = sampleContinuousTimeline(plan, crossing - 0.000001);
    expect(near.edgeIndex).toBe(1);
    expect(near.distanceM).toBeCloseTo(1001, 4);
    expect(sampleContinuousTimeline(plan, crossing)).toEqual({edgeIndex: 2, edgeDistanceM: 0, distanceM: 1001, speedMmPerS: 25000});
    expect(sampleContinuousTimeline(plan, plan.arrivalTickS)).toEqual({edgeIndex: null, edgeDistanceM: 0, distanceM: 2100, speedMmPerS: 0});
  });
  it('keeps fractional physical completion separate from the first safe scheduler tick', () => {
    const plan = continuousRunningTimeline([{distanceM: 1051, physics}]);
    expect(plan.durationS).toBeCloseTo(67.04, 11);
    expect(plan.arrivalTickS).toBe(68);
    expect(sampleContinuousTimeline(plan, 67).edgeIndex).toBe(0);
    expect(sampleContinuousTimeline(plan, 68).distanceM).toBe(1051);
    expect(() => sampleContinuousTimeline(plan, -1)).toThrow('invalid elapsed');
    expect(() => sampleContinuousTimeline(plan, 69)).toThrow('invalid elapsed');
  });
});
