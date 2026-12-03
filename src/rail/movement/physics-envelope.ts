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

function directedGradeBounds(mass: bigint, grade: bigint, slopeSquared: bigint): [bigint, bigint] {
  const magnitude = grade < 0n ? -grade : grade;
  const [floor, ceil] = positiveSqrtRatioBounds(mass * G_NUM * magnitude, G_DEN, slopeSquared);
  return grade < 0n ? [-ceil, -floor] : [floor, ceil];
}

/** A pre-brake speed hold may use traction, never braking. A conservative
 * bound on natural resistance must be nonnegative even at zero speed. */
export function assertBrakeResponseHold(input: PhysicsSpeedEnvelopeInput) {
  const p = decodePhysicsSpeedEnvelopeInput(input);
  const grade = BigInt(p.gradientPermille);
  const [gradeLower] = directedGradeBounds(BigInt(p.consistMassKg), grade, 1000000n + grade * grade);
  if (BigInt(p.davisA_N) + BigInt(p.curveResistanceN) + gradeLower < 0n)
    fail('cannot hold speed without braking during response');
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
  const slopeSquared = 1000000n + grade * grade;
  const [gradeLower, gradeUpper] = directedGradeBounds(mass, grade, slopeSquared);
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

/** Fixed-point upper stopping-distance budget. The delay interval uses the
 * caller's explicitly bounded worst free acceleration (e.g. downgrade),
 * with no braking credited before full build-up. The supplied guaranteed
 * braking deceleration must hold through the resulting higher brake-entry
 * speed. This is a game input bound, not signalling certification. */
export function stoppingBudget(input: {
  approachMmPerS: number; reactionMs: number; buildUpMs: number;
  accelerationUpperMmPerS2: number; brakeLowerMmPerS2: number; marginMm: number;
}) {
  const v = BigInt(integer(input.approachMmPerS, 'approach mm/s'));
  const r = BigInt(integer(input.reactionMs, 'reaction ms'));
  const t = r + BigInt(integer(input.buildUpMs, 'build-up ms'));
  const a = BigInt(integer(input.accelerationUpperMmPerS2, 'upper acceleration mm/s²'));
  const b = BigInt(integer(input.brakeLowerMmPerS2, 'lower deceleration mm/s²', 1));
  const extra = BigInt(integer(input.marginMm, 'fixed margin mm'));
  const entryNumerator = v * 1000n + a * t;
  // All three distances expressed using common denominator 2 × 10^6 × b.
  const budgetNumerator = (2000n * v * t + a * t * t) * b +
    entryNumerator * entryNumerator + 2000000n * extra * b;
  return Object.freeze({
    stoppingDistanceCeilMm: ceilDiv(budgetNumerator, 2000000n * b),
    stoppingTimeCeilMs: t + ceilDiv(entryNumerator, b),
    brakeEntrySpeedCeilMmPerS: ceilDiv(entryNumerator, 1000n),
  });
}

/** Upper speed from a directed curve and a supplied effective cant ratio.
 * Uses v²/R ≤ permitted imbalance + g × tan(theta), without assigning
 * tolerances or inferring any railway geometry. Null radius is deliberately
 * not accepted. Cant sign is relative to inward curve normal. */
export function curveSpeedLimit(input: {
  radiusMm: number; cantRiseMm: number; cantRunMm: number;
  allowedUnbalancedMicromPerS2: number;
}) {
  const radius = BigInt(integer(input.radiusMm, 'curve radius mm', 1));
  const rise = BigInt(integer(input.cantRiseMm, 'directed cant rise mm', -MAX_INTEGER));
  const run = BigInt(integer(input.cantRunMm, 'effective cant run mm', 1));
  const allowed = BigInt(integer(input.allowedUnbalancedMicromPerS2, 'allowance μm/s²'));
  const budget = allowed * run + rise * G_NUM * (1000000n / G_DEN);
  if (budget <= 0n) fail('cant and imbalance admit no positive speed');
  const maximumMmPerS = intSqrt(radius * budget / (run * 1000n));
  return safePositive(maximumMmPerS, 'curve speed mm/s');
}
