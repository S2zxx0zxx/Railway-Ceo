import { describe, expect, it } from 'vitest';
import { continuousDieselConsumption, continuousMovementWork, dieselShaftWork } from '../src/rail/movement/continuous-work';
import { continuousRunningTimeline } from '../src/rail/movement/continuous-timeline';
import type { ContinuousEdge } from '../src/rail/movement/continuous-envelope';

const flat: ContinuousEdge = {
  distanceM: 1000,
  physics: {
    adhesionBps: 10000, poweredMassKg: 1000, brakedMassKg: 1000, consistMassKg: 1000,
    powerW: 100000, maximumTractiveEffortN: 1000, maximumServiceBrakeN: 1000,
    davisA_N: 0, davisB_NPerMps: 0, davisC_NPerMpsSquared: 0, curveResistanceN: 0,
    gradientPermille: 0, trackSpeedKmh: 36,
  },
};

describe('continuous mechanical energy evidence', () => {
  it('matches the actual movement solver and the 1/2*m*v² analytical fixture', () => {
    const [w] = continuousMovementWork([flat]);
    expect(w.profile).toEqual(continuousRunningTimeline([flat]).crossings[0].profile);
    expect(w.parts.map(p => [p.durationS, p.tractionJ, p.brakingJ]))
      .toEqual([[10, 50000, 0], [90, 0, 0], [10, 0, 50000]]);
    expect(w.tractionJ).toBe(50000);
    expect(w.brakingJ).toBe(50000);
    expect(w.parts.reduce((t, p) => t + p.distanceM, 0)).toBe(1000);
    const shaft = dieselShaftWork(w, {tractionEfficiencyBps: 8000, auxiliaryShaftPowerW: 500});
    expect(shaft.shaftWorkJ).toBe(117500);
    expect(shaft.parts[0]).toMatchObject({
      shaftTractionJ:62500, shaftAuxiliaryJ:5000, shaftPowerLowerW:500, shaftPowerUpperW:13000,
    });
    expect(shaft.parts[2]).toMatchObject({shaftTractionJ:0, shaftAuxiliaryJ:5000});
  });

  it('does not double-count kinetic energy across an ordinary track boundary', () => {
    const edges = [{...flat, distanceM: 499}, {...flat, distanceM: 501, rotatingMassKg: 0}];
    const [a,b] = continuousMovementWork(edges);
    expect(a.profile.exitMmPerS).toBe(10000);
    expect(b.profile.entryMmPerS).toBe(a.profile.exitMmPerS);
    expect(a.tractionJ + b.tractionJ).toBe(50000);
    expect(a.brakingJ + b.brakingJ).toBe(50000);
  });

  it('derives resistance and signed grade from the loaded consist, not inertia mass', () => {
    const hill: ContinuousEdge = {...flat, rotatingMassKg: 200, physics: {...flat.physics,
      davisA_N:20, curveResistanceN:5, gradientPermille:10}};
    const [w] = continuousMovementWork([hill]);
    const gradeN = 1000 * 9.80665 * 10 / Math.sqrt(1000 ** 2 + 10 ** 2);
    expect(w.tractionJ - w.brakingJ).toBeCloseTo((25 + gradeN) * 1000, 8);
    expect(w.parts.reduce((a, p) => a + p.distanceM, 0)).toBeCloseTo(1000, 9);
  });

  it('keeps separate traction and braking where downgrade and Davis force cross inside a ramp', () => {
    const grade: ContinuousEdge = {...flat, physics:{...flat.physics,
      gradientPermille:-70, davisB_NPerMps:250, maximumTractiveEffortN:4000,
      poweredMassKg:1000, maximumServiceBrakeN:1000}};
    const [w] = continuousMovementWork([grade]);
    const work = w.parts.filter(p => p.phase === 'brake');
    expect(work).toHaveLength(2);
    expect(work[0].tractionJ).toBeGreaterThan(0);
    expect(work[1].brakingJ).toBeGreaterThan(0);
    expect(work[0].exitMps).toBeCloseTo(work[1].entryMps, 10);
    const gradeN = 1000 * 9.80665 * (-70 / Math.hypot(1000,70));
    const p = w.profile, peak = p.peakMmPerS / 1000;
    const expected = gradeN * p.distanceM + 250 * peak ** 2 * ((p.accelS + p.brakeS)/3 + p.cruiseS);
    expect(w.tractionJ - w.brakingJ).toBeCloseTo(expected, 7);
  });

  it('rejects invalid drivetrain data rather than silently guessing', () => {
    const [w] = continuousMovementWork([flat]);
    expect(() => dieselShaftWork(w, {tractionEfficiencyBps:0, auxiliaryShaftPowerW:500})).toThrow('traction efficiency');
    expect(() => dieselShaftWork(w, {tractionEfficiencyBps:8000, auxiliaryShaftPowerW:-1})).toThrow('auxiliary shaft');
  });
});

describe('continuous variable-load BSFC', () => {
  const diesel = {
    ratedShaftPowerW: 12500, tractionEfficiencyBps: 8000,
    auxiliaryShaftPowerW: 0, zeroShaftMode: 'idle' as const,
    idleMassMgPerHour: 36000, densityMgPerMl: 830,
    bsfcCurve: [
      {loadBps: 0, bsfcMgPerKWh: 300000},
      {loadBps: 5000, bsfcMgPerKWh: 200000},
      {loadBps: 10000, bsfcMgPerKWh: 240000},
    ],
  };

  it('integrates two crossed BSFC knots and adds idle mass separately', () => {
    const result = continuousDieselConsumption(continuousMovementWork([flat]), diesel);
    // Analytic integral for two linear functions over each 5s ramp section.
    const expected = (a:number,b:number,c:number,d:number) => 5*(2*a*c+a*d+b*c+2*b*d)/6/3600000;
    const expectedMass = expected(0,6250,300000,200000) + expected(6250,12500,200000,240000);
    expect(result.massMg).toBeCloseTo(expectedMass + 1000, 9);
    expect(result.volumeMl).toBeCloseTo((expectedMass + 1000)/830, 10);
    expect(result).toMatchObject({loadedS:10,idleS:100,offS:0});
  });

  it('counts constant auxiliaries during braking and coasting, with no regeneration credit', () => {
    const policy = {...diesel, ratedShaftPowerW:20000, auxiliaryShaftPowerW:500,
      bsfcCurve:[{loadBps:0,bsfcMgPerKWh:200000},{loadBps:10000,bsfcMgPerKWh:200000}]};
    const result = continuousDieselConsumption(continuousMovementWork([flat]), policy);
    expect(result).toMatchObject({loadedS:110,idleS:0,offS:0});
    expect(result.massMg).toBeCloseTo((50000/0.8+500*110)*200000/3600000, 9);
  });

  it('does not drop physical fuel work on a sub-second edge', () => {
    const fast: ContinuousEdge = {...flat,distanceM:1,physics:{...flat.physics,
      maximumTractiveEffortN:100000,maximumServiceBrakeN:100000,powerW:1000000}};
    const wheel = continuousMovementWork([fast]);
    expect(wheel[0].profile.durationS).toBeLessThan(1);
    const policy = {...diesel,ratedShaftPowerW:1000000,zeroShaftMode:'off' as const,
      bsfcCurve:[{loadBps:0,bsfcMgPerKWh:200000},{loadBps:10000,bsfcMgPerKWh:200000}]};
    const result = continuousDieselConsumption(wheel, policy);
    expect(result.massMg).toBeGreaterThan(0);
    expect(result.massMg).toBeCloseTo(wheel[0].tractionJ/0.8*200000/3600000, 9);
  });

  it('refuses extrapolation or rating overflow instead of inventing consumption', () => {
    const wheel = continuousMovementWork([flat]);
    expect(() => continuousDieselConsumption(wheel, {...diesel,ratedShaftPowerW:12499})).toThrow('outside calibrated');
    expect(() => continuousDieselConsumption(wheel, {...diesel,bsfcCurve:diesel.bsfcCurve.slice(1)})).toThrow('outside calibrated');
    expect(() => continuousDieselConsumption(wheel, {...diesel,bsfcCurve:[diesel.bsfcCurve[1],diesel.bsfcCurve[0]]})).toThrow('non-increasing');
  });
});
