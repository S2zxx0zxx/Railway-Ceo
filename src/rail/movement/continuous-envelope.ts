import { integer } from '../../domain/units';
import { physicsSpeedEnvelope, type PhysicsSpeedEnvelopeInput } from './physics-envelope';

export interface ContinuousEdge {
  readonly distanceM: number;
  readonly physics: PhysicsSpeedEnvelopeInput;
  /** Adds inertia, not axle load or weight. */
  readonly rotatingMassKg?: number;
  /** Even when dwell is zero, a declared operational stop requires zero speed. */
  readonly stopAfter?: boolean;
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

/**
 * Conservative point-mass game envelope. Source: FRA DOT/FRA/ORD-77/48 (train
 * performance) and ERA Introduction to ETCS Braking Curves (distinct brake
 * response timing, not adopted railway limits). This implementation assumes
 * fully established service braking; it is not an operational safety model.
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
    const mass = BigInt(edge.physics.consistMassKg) + BigInt(edge.rotatingMassKg ?? 0);
    const cap = BigInt(force.speedLimitKmh) * 2500n / 9n;
    // Delta(v_mm/s²) = 2 F/m × distance_m × 10^6.
    return { distance, mass, cap, accel: force.acceleratingForceLowerN, brake: force.brakingForceLowerN };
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
    v[i] = min(v[i], sqrtFloor(v[i + 1] ** 2n + 2000000n * e.distance * e.brake / e.mass));
  }
  return Object.freeze(bounds.map((e, i) => {
    const entry = v[i], exit = v[i + 1], u2 = entry ** 2n, w2 = exit ** 2n;
    const a2 = e.accel * 2000000n, b2 = e.brake * 2000000n;
    // Ramp distances sum to (p²-u²)m/a2 + (p²-w²)m/b2.
    const peakSquared = (e.distance * a2 * b2 + e.mass * (b2 * u2 + a2 * w2)) /
      (e.mass * (a2 + b2));
    const peak = min(e.cap, sqrtFloor(peakSquared));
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
      entryMmPerS: Number(entry), exitMmPerS: Number(exit), peakMmPerS: Number(peak),
      accelM, cruiseM, brakeM, accelS, cruiseS, brakeS,
      durationS: accelS + cruiseS + brakeS,
    });
  }));
}
