import { integer, MAX_INTEGER } from '../../domain/units';
import { object, type Decoded } from '../../domain/validation';

const positive = (value: unknown, path = 'positive integer') => integer(value, path, 1);
export const decodePhysicsSpeedEnvelopeInput = object({
  adhesionBps: (value, path) => integer(value, path, 1, 10000),
  poweredMassKg: positive,
  brakedMassKg: positive,
  consistMassKg: positive,
  powerW: positive,
  maximumTractiveEffortN: positive,
  maximumServiceBrakeN: positive,
  davisA_N: integer,
  davisB_NPerMps: integer,
  davisC_NPerMpsSquared: integer,
  curveResistanceN: integer,
  gradientPermille: (value, path) => integer(value, path, -MAX_INTEGER),
  trackSpeedKmh: positive,
});
export type PhysicsSpeedEnvelopeInput = Decoded<typeof decodePhysicsSpeedEnvelopeInput>;

/** Exact conventional standard gravity, 9.80665 m/s², not a calibrated local value. */
const G_NUM = 980665n;
const G_DEN = 100000n;

function fail(reason: string): never {
  throw new RangeError('RC-09 force envelope: ' + reason);
}

function intSqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const next = (x + n / x) / 2n;
    if (next >= x) return x;
    x = next;
  }
}

function ceilDiv(n: bigint, d: bigint): bigint { return (n + d - 1n) / d; }
function min(a: bigint, b: bigint): bigint { return a < b ? a : b; }
function safePositive(value: bigint, name: string): number {
  if (value < 1n || value > BigInt(MAX_INTEGER)) fail('unrepresentable ' + name);
  return Number(value);
}

/** Directed grade and normal force use sin(theta)=grade/sqrt(1000²+grade²)
 * and cos(theta)=1000/sqrt(1000²+grade²); no small-angle assumption is required. */
function positiveSqrtRatioBounds(numerator: bigint, denominator: bigint, radicand: bigint): [bigint, bigint] {
  const ns = numerator ** 2n, ds = denominator ** 2n * radicand;
  const floor = intSqrt(ns / ds);
  return [floor, floor * floor * ds === ns ? floor : floor + 1n];
}

/**
 * Stop-to-stop force feasibility for a constant-grade, constant-curvature-resistance
 * edge. This is a conservative envelope for an existing trapezoid, not a train
 * calibration, a rollout/downhill coasting model or a signalling/stopping authority.
 *
 * Inputs are explicit whole SI values for the loaded consist. Davis A [N],
 * B [N/(m/s)], C [N/(m/s)²] and curve resistance [N] are nonnegative. Gradient
 * is rise/run in permille, positive uphill. Adhesion applies to driven/braked
 * mass separately. The supplied positive mechanical wheel power, traction and
 * fully applied service brake limits must be available throughout the relevant
 * speed range; this function cannot establish that empirical assumption.
 *
 * Newton/grade: https://openstax.org/books/university-physics-volume-1/pages/5-6-common-forces
 * Power = force × speed: https://openstax.org/books/university-physics-volume-1/pages/7-4-power
 * Davis SI units: https://railroads.dot.gov/sites/fra.dot.gov/files/2024-05/Arup%20Aero-A%20Revision.pdf#page=303
 * Brake-force accounting: https://railroads.dot.gov/sites/fra.dot.gov/files/fra_net/3328/Appendix%20F_%20TO%20242%20PTC%20Braking%20Algorithm_final.pdf#page=37
 */
export function physicsSpeedEnvelope(input: unknown, rotatingMassKgInput: unknown = 0) {
  const rotatingMassKg = BigInt(integer(rotatingMassKgInput, 'equivalent rotating mass in kg'));
  const p = decodePhysicsSpeedEnvelopeInput(input);
  if (p.poweredMassKg > p.consistMassKg || p.brakedMassKg > p.consistMassKg) fail('axle mass exceeds loaded consist mass');

  const mass = BigInt(p.consistMassKg);
  const effectiveMass = mass + rotatingMassKg;
  const grade = BigInt(p.gradientPermille);
  const gradeMagnitude = grade < 0n ? -grade : grade;
  const slopeSquared = 1000000n + gradeMagnitude * gradeMagnitude;
  const [gradeMagnitudeFloor, gradeMagnitudeCeil] = positiveSqrtRatioBounds(mass * G_NUM * gradeMagnitude, G_DEN, slopeSquared);
  const [gradeLower, gradeUpper] = grade < 0n
    ? [-gradeMagnitudeCeil, -gradeMagnitudeFloor] : [gradeMagnitudeFloor, gradeMagnitudeCeil];
  const adhere = (massOnAxlesKg: number) => positiveSqrtRatioBounds(
    BigInt(massOnAxlesKg) * G_NUM * 1000n * BigInt(p.adhesionBps), G_DEN * 10000n, slopeSquared,
  )[0];
  const tractionCeiling = min(BigInt(p.maximumTractiveEffortN), adhere(p.poweredMassKg));
  const serviceBrakeCeiling = min(BigInt(p.maximumServiceBrakeN), adhere(p.brakedMassKg));
  const rollingStationary = BigInt(p.davisA_N) + BigInt(p.curveResistanceN);

  // Davis increases monotonically across positive speeds; constant braking
  // capability minus the worst grade force has its minimum at zero speed.
  const brakingForceLowerN = serviceBrakeCeiling + rollingStationary + gradeLower;
  if (brakingForceLowerN <= 0n) fail('service brake cannot guarantee a stop');

  const power = BigInt(p.powerW), b = BigInt(p.davisB_NPerMps), c = BigInt(p.davisC_NPerMpsSquared);
  const acceleratingForceAt = (kmh: bigint) => {
    const vNum = 5n * kmh; // v = 5/18 × km/h in m/s
    const resistance = rollingStationary + ceilDiv(b * vNum * 18n + c * vNum * vNum, 324n);
    return min(tractionCeiling, power * 18n / vNum) - resistance - gradeUpper;
  };

  // The conservative accelerating force is nonincreasing with velocity.
  // Require strictly positive force even at the cap so the trapezoid's
  // effective acceleration bound is valid over the complete ramp.
  let lo = 1n, hi = BigInt(p.trackSpeedKmh);
  if (acceleratingForceAt(lo) <= 0n) fail('traction cannot guarantee acceleration at 1 km/h');
  while (lo < hi) {
    const mid = (lo + hi + 1n) / 2n;
    if (acceleratingForceAt(mid) > 0n) lo = mid;
    else hi = mid - 1n;
  }
  const acceleratingForceLowerN = acceleratingForceAt(lo);
  const velocityNum = 5n * lo;
  const accelerationS = safePositive(ceilDiv(velocityNum * effectiveMass, 18n * acceleratingForceLowerN), 'acceleration duration');
  const brakingS = safePositive(ceilDiv(velocityNum * effectiveMass, 18n * brakingForceLowerN), 'braking duration');

  return Object.freeze({
    speedLimitKmh: Number(lo),
    accelerationS,
    brakingS,
    acceleratingForceLowerN,
    brakingForceLowerN,
    // v² / (2a) with immediate constant conservative service braking, rounded
    // up. No reaction/build-up time or safety margin; not a signalling distance.
    serviceStoppingDistanceCeilM: ceilDiv(velocityNum * velocityNum * effectiveMass, 648n * brakingForceLowerN),
  });
}
