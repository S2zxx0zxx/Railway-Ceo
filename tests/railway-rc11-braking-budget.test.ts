import { describe, expect, it } from 'vitest';
import { stoppingBudget, curveSpeedLimit } from '../src/rail/movement/physics-envelope';

import { continuousSpeedEnvelope } from '../src/rail/movement/continuous-envelope';

describe('RC-11 analytical response and cant boundaries', () => {
  it('reconciles the 90 km/h reference with a two-second reaction, without inventing build-up', () => {
    const example = {approachMmPerS: 25000, reactionMs: 2000, buildUpMs: 0, accelerationUpperMmPerS2: 0, brakeLowerMmPerS2: 700, marginMm: 0};
    expect(stoppingBudget(example)).toEqual({ stoppingDistanceCeilMm: 496429n, stoppingTimeCeilMs: 37715n, brakeEntrySpeedCeilMmPerS: 25000n });
    const down = stoppingBudget({...example, buildUpMs:1000, accelerationUpperMmPerS2:500,marginMm:10000});
    expect(down.brakeEntrySpeedCeilMmPerS).toBe(26500n);
    // 75 m + 2.25 m lag, 26.5² / 1.4 metres braking, plus 10 m margin.
    expect(down.stoppingDistanceCeilMm).toBe(588858n);
    expect(down.stoppingTimeCeilMs).toBe(40858n);
    expect(() => stoppingBudget({...example, brakeLowerMmPerS2:0})).toThrow('deceleration');
  });
  it('floors the cant-constrained speed, with directional sign', () => {
    const base = { radiusMm: 400000, cantRiseMm: 0, cantRunMm: 1500, allowedUnbalancedMicromPerS2:1000000 };
    expect(curveSpeedLimit(base)).toBe(20000);
    expect(curveSpeedLimit({...base, cantRiseMm:75})).toBe(24415);
    expect(curveSpeedLimit({...base, cantRiseMm:-75})).toBe(14278);
    expect(() => curveSpeedLimit({...base,cantRiseMm:-200})).toThrow('no positive speed');
  });
  it('uses curve-limited speed in the actual continuous envelope', () => {
    const physics = {
      adhesionBps: 10000, consistMassKg: 100000, poweredMassKg: 100000, brakedMassKg: 100000,
      powerW: 10000000, maximumTractiveEffortN: 100000, maximumServiceBrakeN: 100000,
      davisA_N: 0, davisB_NPerMps: 0, davisC_NPerMpsSquared: 0,
      curveResistanceN: 0, gradientPermille: 0, trackSpeedKmh: 90,
    };
    const [lead, curve] = continuousSpeedEnvelope([{distanceM: 1000, physics}, {distanceM: 1000, physics,
      curve: {radiusMm: 400000, cantRiseMm: 0, cantRunMm: 1500, allowedUnbalancedMicromPerS2:1000000},
    }]);
    expect(lead.exitMmPerS).toBe(20000);
    expect(curve.entryMmPerS).toBe(20000);
    expect(curve.peakMmPerS).toBe(20000);
  });

});
