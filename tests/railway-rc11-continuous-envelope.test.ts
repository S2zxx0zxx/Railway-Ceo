import { describe, expect, it } from 'vitest';
import { continuousSpeedEnvelope, sampleContinuousEdge } from '../src/rail/movement/continuous-envelope';
import { physicsSpeedEnvelope } from '../src/rail/movement/physics-envelope';

const physics = {
  adhesionBps: 10000, consistMassKg: 100000, poweredMassKg: 100000, brakedMassKg: 100000,
  powerW: 10000000, maximumTractiveEffortN: 100000, maximumServiceBrakeN: 100000,
  davisA_N: 0, davisB_NPerMps: 0, davisC_NPerMpsSquared: 0,
  curveResistanceN: 0, gradientPermille: 0, trackSpeedKmh: 90,
};
const edge = { distanceM: 1000, physics };
describe('RC-11 continuous force-bounded envelope', () => {
  it('solves an analytical short triangular and long trapezoidal profile', () => {
    const [short] = continuousSpeedEnvelope([{ ...edge, distanceM: 100 }]);
    expect(short).toMatchObject({entryMmPerS: 0, exitMmPerS: 0, peakMmPerS: 10000, accelM: 50, cruiseM: 0, brakeM: 50, durationS: 20});
    const [long] = continuousSpeedEnvelope([edge]);
    expect(long).toMatchObject({ peakMmPerS: 25000, accelM: 312.5, brakeM: 312.5, cruiseM: 375, durationS: 65 });
  });
  it('shares speed across ordinary edges, and stops even without dwell at a declared stop', () => {
    const [left, right] = continuousSpeedEnvelope([edge, edge]);
    expect(left.exitMmPerS).toBe(25000);
    expect(right.entryMmPerS).toBe(left.exitMmPerS);
    expect(left.durationS + right.durationS).toBe(105);
    const [stop, restart] = continuousSpeedEnvelope([{ ...edge, stopAfter: true }, edge]);
    expect(stop.exitMmPerS).toBe(0);
    expect(restart.entryMmPerS).toBe(0);
    expect(stop.durationS + restart.durationS).toBe(130);
  });
  it('propagates a lower speed and the braking distance backward through a short approach', () => {
    const [left, approach, restricted] = continuousSpeedEnvelope([
      edge, { ...edge, distanceM: 1 }, { ...edge, physics: {...physics, trackSpeedKmh: 18} },
    ]);
    expect(restricted.entryMmPerS).toBe(5000);
    expect(approach.exitMmPerS).toBe(5000);
    expect(approach.entryMmPerS).toBe(5196);
    expect(left.exitMmPerS).toBe(5196);
  });
  it('adds rotating inertia without increasing adhesion, and respects signed grade', () => {
    const withInertia = physicsSpeedEnvelope(physics, 10000);
    const base = physicsSpeedEnvelope(physics);
    expect(withInertia.acceleratingForceLowerN).toBe(base.acceleratingForceLowerN);
    expect(withInertia.serviceStoppingDistanceCeilM).toBeGreaterThan(base.serviceStoppingDistanceCeilM);
    const [up] = continuousSpeedEnvelope([{ ...edge, physics: { ...physics, gradientPermille: 30 } }]);
    const [down] = continuousSpeedEnvelope([{ ...edge, physics: { ...physics, gradientPermille: -30 } }]);
    expect(up.accelS).toBeGreaterThan(down.accelS);
    expect(down.brakeS).toBeGreaterThan(up.brakeS);
    expect(() => continuousSpeedEnvelope([{ ...edge, physics: {...physics, gradientPermille: -200} }])).toThrow('cannot guarantee a stop');
  });
  it('samples the same boundary speed and exact terminal position from the analytic envelope', () => {
    const [a, b] = continuousSpeedEnvelope([edge, edge]);
    expect(sampleContinuousEdge(a, 5)).toEqual({distanceM: 12.5, speedMmPerS: 5000});
    expect(sampleContinuousEdge(a, a.durationS)).toEqual({distanceM: 1000, speedMmPerS: 25000});
    expect(sampleContinuousEdge(b, 0)).toEqual({distanceM: 0, speedMmPerS: 25000});
    expect(sampleContinuousEdge(b, b.durationS-5)).toEqual({distanceM: 987.5, speedMmPerS: 5000});
    expect(sampleContinuousEdge(b, b.durationS)).toEqual({distanceM: 1000, speedMmPerS: 0});
    expect(() => sampleContinuousEdge(b, b.durationS+0.1)).toThrow('invalid elapsed');
  });
  it('preserves distance and force bounds across 120 deterministic varying scenarios', () => {
    for(let i = 1; i <= 120; i++) {
      const edges = Array.from({length: 4}, (_, j) => ({
        distanceM: 1 + (i * 369 + j * 713) % 997,
        physics: {...physics, gradientPermille: ((i * 7 + j * 29) % 81) - 40, trackSpeedKmh: 18 + (i * 11 + j * 17) % 101},
        rotatingMassKg: i * 97,
        stopAfter: (i + j) % 13 === 0,
      }));
      const result = continuousSpeedEnvelope(edges);
      expect(result).toEqual(continuousSpeedEnvelope(edges));
      for(const [j, p] of result.entries()) {
        const e = edges[j], bound = physicsSpeedEnvelope(e.physics, e.rotatingMassKg);
        const mass = BigInt(e.physics.consistMassKg + e.rotatingMassKg);
        const sq = (v: number) => BigInt(v) ** 2n;
        expect(p.accelM + p.brakeM + p.cruiseM).toBeCloseTo(e.distanceM, 9);
        expect(p.entryMmPerS).toBe(j ? result[j-1].exitMmPerS : 0);
        expect(p.exitMmPerS).toBe(e.stopAfter || j === result.length - 1 ? 0 : result[j+1].entryMmPerS);
        expect(BigInt(p.peakMmPerS) * 9n).toBeLessThanOrEqual(BigInt(bound.speedLimitKmh) * 2500n);
        const allowance = BigInt(e.distanceM) * 2000000n;
        expect((sq(p.peakMmPerS) - sq(p.entryMmPerS)) * mass).toBeLessThanOrEqual(allowance * bound.acceleratingForceLowerN);
        expect((sq(p.peakMmPerS) - sq(p.exitMmPerS)) * mass).toBeLessThanOrEqual(allowance * bound.brakingForceLowerN);
      }
    }
  });
});
