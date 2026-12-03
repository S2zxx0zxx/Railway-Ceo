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
  /** Explicitly calibrated response. Omitting mode retains the established hold. */
  readonly brakeResponse?: Readonly<{reactionMs:number;buildUpMs:number;mode?:'linear-force-v1'}>;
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

type BrakeDistanceInput={mass:bigint;brake:bigint;delayMs:bigint;rampMs:bigint;distance:bigint};
const twiceMm = 2000000n;
const mmMsPerMetre = 1000000n;

/**
 * Tests exact reaction + braking distance against remaining/denominator metres.
 * For a progressive ramp acceleration is -b*t/T. If reaching the exit during
 * that ramp, compare squared distances to avoid a rounded square root.
 */
function brakeDistanceFits(e: BrakeDistanceInput, v: bigint, exit: bigint, remaining: bigint, denominator: bigint) {
  if (remaining < 0n) return false;
  if (v <= exit) return true;
  const left = remaining * mmMsPerMetre - v * e.delayMs * denominator;
  if (left < 0n) return false;
  const den = denominator * mmMsPerMetre;
  const B = e.brake, M = e.mass, T = e.rampMs;
  if (T === 0n) return left * twiceMm * B >= den * (v*v-exit*exit)*M;
  const dv = v-exit;
  if (2n * dv * M <= B * T) {
    // t² = 2 T (v-u) / b, s = t(2v+u)/3 in SI.
    return left*left * 9n * mmMsPerMetre**2n * B >= den*den * (2n*v+exit)**2n * 2n*T*dv*M;
  }
  const postRamp = 2n*v*M-B*T; // speed in mm/s × 2M, never rounded
  // T(v-bT/6) plus post-ramp constant-deceleration distance.
  const budget = 24n*B*M*T*v - 4n*(B*T)**2n + 3n*(postRamp**2n - (2n*exit*M)**2n);
  return left * 24n * mmMsPerMetre * B * M >= den * budget;
}

type Ramp = Readonly<{durationS:number;exitMmPerS:number;distanceM:number}>;
function progressiveBrake(e: BrakeDistanceInput,v: bigint,exit: bigint) {
  const from = Number(v)/1000, to = Number(exit)/1000, B = Number(e.brake)/Number(e.mass);
  const T = Number(e.rampMs)/1000;
  const partial = 2n*(v-exit)*e.mass <= e.brake*e.rampMs;
  const rampS = partial ? Math.sqrt(2*T*Number(v-exit)/(1000*B)) : T;
  const rampExit = partial ? to : from - B*T/2;
  const rampM = rampS*(2*from+rampExit)/3;
  const tailS = partial ? 0 : Number(2n*(v-exit)*e.mass-e.brake*e.rampMs)/Number(2000n*e.brake);
  const tailM = tailS*(rampExit+to)/2;
  const ramp: Ramp = Object.freeze({durationS:rampS,exitMmPerS:rampExit*1000,distanceM:rampM});
  return {brakeM:rampM+tailM,brakeS:rampS+tailS,ramp};
}

function brakeEntryLimit(edge: BrakeDistanceInput, upper: bigint, exit: bigint) {
  const slope = twiceMm * edge.brake;
  const instant = min(upper, sqrtFloor(exit ** 2n + edge.distance * slope / edge.mass));
  if ((!edge.delayMs && !edge.rampMs) || instant <= exit) return instant;
  return greatestFeasible(exit, instant, entry => brakeDistanceFits(edge,entry,exit,edge.distance,1n));
}

/**
 * Conservative point-mass game envelope. Source: FRA DOT/FRA/ORD-77/48 (train
 * performance) and ERA Introduction to ETCS Braking Curves (distinct brake
 * response timing, not adopted railway limits). A response may conservatively
 * reserve a hold or explicitly model linear force build-up after reaction. This is not an operational safety model.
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
    if (response?.mode !== undefined && response.mode !== 'linear-force-v1') throw new RangeError('RC-11 invalid brake response mode');
    const progressive = response?.mode === 'linear-force-v1';
    const responseMs = BigInt(reactionMs) + BigInt(buildUpMs);
    const delayMs = progressive ? BigInt(reactionMs) : responseMs, rampMs = progressive ? BigInt(buildUpMs) : 0n;
    if (responseMs > BigInt(MAX_INTEGER)) throw new RangeError('RC-11 unrepresentable brake response');
    if (responseMs > 0n) assertBrakeResponseHold(edge.physics);
    const mass = BigInt(edge.physics.consistMassKg) + BigInt(edge.rotatingMassKg ?? 0);
    const mechanicalCap = BigInt(force.speedLimitKmh) * 2500n / 9n;
    const cap = edge.curve === undefined ? mechanicalCap : min(mechanicalCap, BigInt(curveSpeedLimit(edge.curve)));
    // Delta(v_mm/s²) = 2 F/m × distance_m × 10^6.
    return { distance, mass, cap, accel: force.acceleratingForceLowerN, brake: force.brakingForceLowerN, delayMs, rampMs, reactionMs, buildUpMs, progressive };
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
    const fits = (velocity: bigint) => brakeDistanceFits(e,velocity,exit,
      e.distance*a2-(velocity**2n-u2)*e.mass,a2);
    const timed = e.delayMs > 0n || e.rampMs > 0n;
    if (timed && (instant < minPeak || !fits(minPeak))) throw new RangeError('RC-11 brake response cannot fit edge');
    const peak = timed ? greatestFeasible(minPeak, instant, fits) : instant;
    if (peak === 0n || peak < entry || peak < exit) throw new RangeError('RC-11 speed profile not representable');
    const dAccelNum = (peak ** 2n - u2) * e.mass;
    const dBrakeNum = (peak ** 2n - w2) * e.mass;
    const cruiseNum = e.distance * a2 * b2 - dAccelNum * b2 - dBrakeNum * a2;
    const accelM = Number(dAccelNum) / Number(a2);
    const progressive = e.rampMs && peak > exit ? progressiveBrake(e,peak,exit) : undefined;
    const brakeM = progressive?.brakeM ?? Number(dBrakeNum) / Number(b2);
    const cruiseM = progressive ? Math.max(0,Number(e.distance)-accelM-brakeM) : Number(cruiseNum) / Number(a2*b2);
    const accelS = Number((peak - entry) * e.mass) / Number(e.accel * 1000n);
    const brakeS = progressive?.brakeS ?? Number((peak - exit) * e.mass) / Number(e.brake * 1000n);
    const cruiseS = cruiseM * 1000 / Number(peak);
    return Object.freeze({
      distanceM: Number(e.distance), entryMmPerS: Number(entry), exitMmPerS: Number(exit), peakMmPerS: Number(peak),
      accelM, cruiseM, brakeM, accelS, cruiseS, brakeS,
      durationS: accelS + cruiseS + brakeS,
      ...(timed && peak > exit ? {brakeResponse: Object.freeze({
        reactionMs: e.reactionMs, buildUpMs: e.buildUpMs, holdS: Number(e.delayMs) / 1000,
        ...(e.progressive ? {mode:'linear-force-v1' as const} : {}),
      })} : {}),
      ...(progressive ? {brakeRamp:progressive.ramp} : {}),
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
  if (edge.brakeRamp) {
    const ramp=edge.brakeRamp, rampElapsedS=edge.brakeS-remainingS;
    if (rampElapsedS <= ramp.durationS) {
      const x = Math.max(0,rampElapsedS/ramp.durationS), drop = (peak-ramp.exitMmPerS)*x*x;
      return {distanceM: Math.min(distanceM,edge.accelM+edge.cruiseM+(peak-drop/3)*Math.max(0,rampElapsedS)/1000),
        speedMmPerS:peak-drop};
    }
    const tailS=edge.brakeS-ramp.durationS;
    const speedMmPerS=edge.exitMmPerS+(ramp.exitMmPerS-edge.exitMmPerS)*Math.min(1,remainingS/tailS);
    return {distanceM:distanceM-(edge.exitMmPerS+speedMmPerS)*remainingS/2000,speedMmPerS};
  }
  const speedMmPerS = edge.exitMmPerS + (peak - edge.exitMmPerS) * Math.min(1, remainingS / edge.brakeS);
  return {distanceM: distanceM - (edge.exitMmPerS + speedMmPerS) * remainingS / 2000, speedMmPerS};
}
