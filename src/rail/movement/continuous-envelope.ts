import { integer, MAX_INTEGER } from '../../domain/units';
import { assertBrakeResponseHold, curveSpeedLimit, physicsSpeedEnvelope, type PhysicsSpeedEnvelopeInput } from './physics-envelope';

export interface ContinuousEdge {
  readonly distanceM: number;
  readonly physics: PhysicsSpeedEnvelopeInput;
  /** Adds inertia, not axle load or weight. */
  readonly rotatingMassKg?: number;
  /** Supply known, directed curve geometry; omission does not certify a straight edge. */
  readonly curve?: Parameters<typeof curveSpeedLimit>[0];
  /** Even when dwell is zero, a declared operational stop requires zero speed. */
  readonly stopAfter?: boolean;
  /** Explicitly calibrated delay. Credit zero braking until both times expire. */
  readonly brakeResponse?: Readonly<{reactionMs:number;buildUpMs:number}>;
}

const min = (a: bigint, b: bigint) => a < b ? a : b;
function sqrtFloor(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/** Find the greatest feasible whole mm/s. Exact distance predicates below are monotone. */
function greatestFeasible(low: bigint, high: bigint, fits: (v: bigint)=>boolean) {
  while (low < high) {
    const mid = (low + high + 1n) / 2n;
    if (fits(mid)) low = mid;
    else high = mid - 1n;
  }
  return low;
}

type BrakeDistanceInput={mass:bigint;brake:bigint;delayMs:bigint;distance:bigint};
const twiceMm = 2000000n;
const mmMsPerMetre = 1000000n;
const responseTravel = (velocity: bigint, exit: bigint, delayMs: bigint) => velocity > exit ? velocity * delayMs : 0n;

function brakeEntryLimit(edge: BrakeDistanceInput, upper: bigint, exit: bigint) {
  const slope = twiceMm * edge.brake;
  const instant = min(upper, sqrtFloor(exit ** 2n + edge.distance * slope / edge.mass));
  if (!edge.delayMs || instant <= exit) return instant;
  return greatestFeasible(exit, instant, entry => {
    const delay = responseTravel(entry, exit, edge.delayMs);
    const braking = (entry ** 2n - exit ** 2n) * edge.mass;
    return braking * mmMsPerMetre + delay * slope <= edge.distance * slope * mmMsPerMetre;
  });
}

/**
 * Conservative point-mass game envelope. Source: FRA DOT/FRA/ORD-77/48 (train
 * performance) and ERA Introduction to ETCS Braking Curves (distinct brake
 * response timing, not adopted railway limits). A supplied response window
 * admits no braking before full service engagement, and station/edge budgets
 * constrain speed accordingly. This is not an operational safety model.
 *
 * Solve in integer mm/s at boundaries with BigInt squared speeds and exact
 * Newtonian force/mass ratios. Force lower bounds hold over the entire admitted
 * velocity interval. Acceleration and braking can change between intervals but
 * boundary velocity is shared. Output timing is SI seconds, not scheduler ticks;
 * a consumer must preserve fractional time across edges until scheduling.
 */
export function continuousSpeedEnvelope(edges: readonly ContinuousEdge[]) {
  if (edges.length === 0 || edges.length > 100000) throw new RangeError('RC-11 invalid route size');
  const bounds = edges.map(edge => {
    if (edge.stopAfter !== undefined && typeof edge.stopAfter !== 'boolean') throw new RangeError('RC-11 invalid stop marker');
    const distance = BigInt(integer(edge.distanceM, 'edge metres', 1));
    const force = physicsSpeedEnvelope(edge.physics, edge.rotatingMassKg);
    const response = edge.brakeResponse;
    const reactionMs = response === undefined ? 0 : integer(response.reactionMs, 'brake reaction ms');
    const buildUpMs = response === undefined ? 0 : integer(response.buildUpMs, 'service brake build-up ms');
    const delayMs = BigInt(reactionMs) + BigInt(buildUpMs);
    if (delayMs > BigInt(MAX_INTEGER)) throw new RangeError('RC-11 unrepresentable brake response');
    if (delayMs > 0n) assertBrakeResponseHold(edge.physics);
    const mass = BigInt(edge.physics.consistMassKg) + BigInt(edge.rotatingMassKg ?? 0);
    const mechanicalCap = BigInt(force.speedLimitKmh) * 2500n / 9n;
    const cap = edge.curve === undefined ? mechanicalCap : min(mechanicalCap, BigInt(curveSpeedLimit(edge.curve)));
    // Delta(v_mm/s²) = 2 F/m × distance_m × 10^6.
    return { distance, mass, cap, accel: force.acceleratingForceLowerN, brake: force.brakingForceLowerN, delayMs, reactionMs, buildUpMs };
  });
  const v = Array<bigint>(edges.length + 1).fill(0n);
  for (let i = 1; i < edges.length; i++) {
    v[i] = edges[i - 1].stopAfter ? 0n : min(bounds[i - 1].cap, bounds[i].cap);
  }
  for (let i = 0; i < bounds.length; i++) {
    const e = bounds[i];
    v[i + 1] = min(v[i + 1], sqrtFloor(v[i] ** 2n + 2000000n * e.distance * e.accel / e.mass));
  }
  for (let i = bounds.length - 1; i >= 0; i--) {
    const e = bounds[i];
    v[i] = brakeEntryLimit(e, v[i], v[i + 1]);
  }
  return Object.freeze(bounds.map((e, i) => {
    const entry = v[i], exit = v[i + 1], u2 = entry ** 2n, w2 = exit ** 2n;
    const a2 = e.accel * 2000000n, b2 = e.brake * 2000000n;
    // Ramp distances sum to (p²-u²)m/a2 + (p²-w²)m/b2.
    const peakSquared = (e.distance * a2 * b2 + e.mass * (b2 * u2 + a2 * w2)) /
      (e.mass * (a2 + b2));
    const instant = min(e.cap, sqrtFloor(peakSquared)), minPeak = entry > exit ? entry : exit;
    const fits = (velocity: bigint) => (
      ((velocity ** 2n - u2) * e.mass * b2 + (velocity ** 2n - w2) * e.mass * a2) * mmMsPerMetre
      + responseTravel(velocity, exit, e.delayMs) * a2 * b2
    ) <= e.distance * a2 * b2 * mmMsPerMetre;
    if (e.delayMs && (instant < minPeak || !fits(minPeak))) throw new RangeError('RC-11 brake response cannot fit edge');
    const peak = e.delayMs ? greatestFeasible(minPeak, instant, fits) : instant;
    if (peak === 0n || peak < entry || peak < exit) throw new RangeError('RC-11 speed profile not representable');
    const dAccelNum = (peak ** 2n - u2) * e.mass;
    const dBrakeNum = (peak ** 2n - w2) * e.mass;
    const cruiseNum = e.distance * a2 * b2 - dAccelNum * b2 - dBrakeNum * a2;
    const accelM = Number(dAccelNum) / Number(a2);
    const brakeM = Number(dBrakeNum) / Number(b2);
    const cruiseM = Number(cruiseNum) / Number(a2 * b2);
    const accelS = Number((peak - entry) * e.mass) / Number(e.accel * 1000n);
    const brakeS = Number((peak - exit) * e.mass) / Number(e.brake * 1000n);
    const cruiseS = cruiseM * 1000 / Number(peak);
    return Object.freeze({
      distanceM: Number(e.distance), entryMmPerS: Number(entry), exitMmPerS: Number(exit), peakMmPerS: Number(peak),
      accelM, cruiseM, brakeM, accelS, cruiseS, brakeS,
      durationS: accelS + cruiseS + brakeS,
      ...(e.delayMs && peak > exit ? {brakeResponse: Object.freeze({
        reactionMs: e.reactionMs, buildUpMs: e.buildUpMs, holdS: Number(e.delayMs) / 1000,
      })} : {}),
    });
  }));
}

/** Sample the same analytic profile used to obtain duration, without advancing
 * a clock. Distance and speed stay continuous; exact endpoints snap to the
 * already-computed values, not a separate ETA or interpolation. */
export function sampleContinuousEdge(edge: ReturnType<typeof continuousSpeedEnvelope>[number], elapsedS: number) {
  if (!Number.isFinite(elapsedS) || elapsedS < 0 || elapsedS > edge.durationS) {
    throw new RangeError('RC-11 invalid elapsed profile time');
  }
  const distanceM = edge.distanceM;
  if (elapsedS === edge.durationS) return { distanceM, speedMmPerS: edge.exitMmPerS };
  const peak = edge.peakMmPerS;
  if (elapsedS < edge.accelS) {
    const speedMmPerS = edge.entryMmPerS + (peak - edge.entryMmPerS) * elapsedS / edge.accelS;
    return {distanceM: (edge.entryMmPerS + speedMmPerS) * elapsedS / 2000, speedMmPerS};
  }
  const afterAccel = elapsedS - edge.accelS;
  if (edge.brakeS === 0 || afterAccel <= edge.cruiseS) {
    return {distanceM: Math.min(distanceM, edge.accelM + peak * afterAccel / 1000), speedMmPerS: peak};
  }
  const remainingS = edge.durationS - elapsedS;
  const speedMmPerS = edge.exitMmPerS + (peak - edge.exitMmPerS) * Math.min(1, remainingS / edge.brakeS);
  return {distanceM: distanceM - (edge.exitMmPerS + speedMmPerS) * remainingS / 2000, speedMmPerS};
}
