import { describe, expect, it } from 'vitest';
import { physicsSpeedEnvelope, type PhysicsSpeedEnvelopeInput } from '../src/rail/movement/physics-envelope';

const fixture = (override: Partial<PhysicsSpeedEnvelopeInput> = {}): PhysicsSpeedEnvelopeInput => ({
  adhesionBps: 2500, poweredMassKg: 20000, brakedMassKg: 20000, consistMassKg: 20000,
  powerW: 1000000, maximumTractiveEffortN: 30000, maximumServiceBrakeN: 20000,
  davisA_N: 1000, davisB_NPerMps: 20, davisC_NPerMpsSquared: 2, curveResistanceN: 500,
  gradientPermille: 0, trackSpeedKmh: 36, ...override,
});

describe('RC-09 conservative physics envelope (synthetic SI fixtures)', () => {
  it('reconciles Newton, Davis, mechanical power and braking distance on level track', () => {
    // 36 km/h = 10 m/s. Davis + curve = 1000 + 20×10 + 2×100 + 500 N.
    // 30000 - 1900 = 28100 N. Worst braking: 20000 + 1000 + 500 N at rest.
    // Times: ceil(20,000×10/28100)=8 s and ceil(200,000/21500)=10 s.
    expect(physicsSpeedEnvelope(fixture())).toEqual({
      speedLimitKmh: 36, accelerationS: 8, brakingS: 10,
      acceleratingForceLowerN: 28100n, brakingForceLowerN: 21500n,
      serviceStoppingDistanceCeilM: 47n,
    });
  });

  it('searches the greatest integer speed with strictly positive force under wheel power', () => {
    const p = fixture({ trackSpeedKmh: 100, powerW: 10000, davisB_NPerMps: 0, davisC_NPerMpsSquared: 0, curveResistanceN: 0 });
    // Power/force == 10 m/s == 36 km/h. Equality is not acceleration.
    const result = physicsSpeedEnvelope(p);
    expect(result.speedLimitKmh).toBe(35);
    expect(result.acceleratingForceLowerN).toBe(28n);
    expect(physicsSpeedEnvelope({ ...p, trackSpeedKmh: 12 }).speedLimitKmh).toBe(12);
    expect(physicsSpeedEnvelope({ ...p, powerW: 20000 }).speedLimitKmh).toBe(71);
  });

  it('bounds adhesion separately on driven and braked axle loads', () => {
    const out = physicsSpeedEnvelope(fixture({
      poweredMassKg: 4000, brakedMassKg: 8000, davisA_N: 0, davisB_NPerMps: 0, davisC_NPerMpsSquared: 0, curveResistanceN: 0,
    }));
    expect(out.acceleratingForceLowerN).toBe(9806n);
    expect(out.brakingForceLowerN).toBe(19613n);
  });

  it('accounts for direction: uphill costs traction, downhill costs braking', () => {
    const level = physicsSpeedEnvelope(fixture());
    const uphill = physicsSpeedEnvelope(fixture({ gradientPermille: 35 }));
    const downhill = physicsSpeedEnvelope(fixture({ gradientPermille: -35 }));
    expect(uphill.acceleratingForceLowerN).toBeLessThan(level.acceleratingForceLowerN);
    expect(uphill.brakingForceLowerN).toBeGreaterThan(level.brakingForceLowerN);
    expect(downhill.acceleratingForceLowerN).toBeGreaterThan(level.acceleratingForceLowerN);
    expect(downhill.brakingForceLowerN).toBeLessThan(level.brakingForceLowerN);
    expect(downhill.serviceStoppingDistanceCeilM).toBeGreaterThan(level.serviceStoppingDistanceCeilM);
  });

  it('rejects impossible climbs, powerless stop guarantees and unsafe duration', () => {
    expect(() => physicsSpeedEnvelope(fixture({ gradientPermille: 250 }))).toThrow('cannot guarantee acceleration');
    expect(() => physicsSpeedEnvelope(fixture({ gradientPermille: -250 }))).toThrow('cannot guarantee a stop');
    expect(() => physicsSpeedEnvelope(fixture({
      consistMassKg: Number.MAX_SAFE_INTEGER, maximumTractiveEffortN: 1,
      davisA_N: 0, davisB_NPerMps: 0, davisC_NPerMpsSquared: 0, curveResistanceN: 0,
    }))).toThrow('unrepresentable acceleration duration');
  });

  it.each([
    { poweredMassKg: 20001 }, { brakedMassKg: 20001 }, { trackSpeedKmh: 0 }, { adhesionBps: 0 },
    { adhesionBps: 10001 }, { powerW: Infinity }, { davisC_NPerMpsSquared: -1 }, { gradientPermille: 0.1 },
    { curveResistanceN: undefined }, { grade: 1 },
  ])('rejects unsupported, missing or physically inconsistent source input %j', child => {
    expect(() => physicsSpeedEnvelope({ ...fixture(), ...child })).toThrow();
  });
});
