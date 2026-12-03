import { integer } from '../../domain/units';
import { continuousSpeedEnvelope, sampleContinuousEdge, type ContinuousEdge } from './continuous-envelope';

/**
 * RC-11/13 boundary contract. Profile seconds remain fractional throughout a
 * contiguous running block; only an existing whole-second scheduler gets the
 * outward occupancy bounds. Those bounds are half-open and may overlap for
 * adjacent edges of the same train. A future reservation consumer must union
 * overlapping windows on a shared resource, never treat them as other trains.
 * Dwell/turn delays and the actual dispatch scheduler are external to this
 * calculation, and must not derive a second physics timeline.
 */
export function continuousRunningTimeline(edges: readonly ContinuousEdge[]) {
  const profiles = continuousSpeedEnvelope(edges);
  let endS = 0, compensation = 0, distanceM = 0;
  const crossings = profiles.map((profile, index) => {
    const startS = endS;
    const corrected = profile.durationS - compensation;
    endS = startS + corrected;
    compensation = (endS - startS) - corrected;
    const distanceBeforeM = distanceM;
    distanceM = integer(distanceM + profile.distanceM, 'continuous route metres', 1);
    // Protect against an unrepresentable crossing or unsafe whole-second bound.
    if (endS <= startS) throw new RangeError('RC-13 unrepresentable edge passage time');
    return Object.freeze({
      index, startS, endS, profile, distanceBeforeM,
      occupyFromS: integer(Math.floor(startS), 'occupancy start'),
      occupyUntilS: integer(Math.ceil(endS), 'occupancy end', 1),
    });
  });
  return Object.freeze({durationS: endS, arrivalTickS: Math.ceil(endS), distanceM, crossings: Object.freeze(crossings)});
}

type Timeline = ReturnType<typeof continuousRunningTimeline>;

/** Projection only. Pass elapsed simulation seconds from the authoritative clock.
 * Binary search selects the outgoing edge at an interior exact crossing. */
export function sampleContinuousTimeline(plan: Timeline, elapsedS: number) {
  if (!Number.isFinite(elapsedS) || elapsedS < 0 || elapsedS > plan.arrivalTickS) {
    throw new RangeError('RC-13 invalid elapsed journey time');
  }
  if (elapsedS >= plan.durationS) {
    return {edgeIndex: null, edgeDistanceM: 0, distanceM: plan.distanceM, speedMmPerS: 0};
  }
  let lo = 0, hi = plan.crossings.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (elapsedS < plan.crossings[mid].endS) hi = mid;
    else lo = mid + 1;
  }
  const entry = plan.crossings[lo];
  // Compensated cumulative time and a subtraction can differ by a last digit.
  const localS = Math.min(entry.profile.durationS, elapsedS - entry.startS);
  const p = sampleContinuousEdge(entry.profile, localS);
  return {edgeIndex: entry.index, edgeDistanceM: p.distanceM, distanceM: entry.distanceBeforeM + p.distanceM, speedMmPerS: p.speedMmPerS};
}
