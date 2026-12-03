import { integer } from '../../domain/units';
import { object } from '../../domain/validation';

/** Search uses simulation seconds on the authority's existing timeline. All
 * numbers are configured scheduling policy, never inferred railway headways. */
export const decodeTimetablePattern = object({
  anchorSimS: (v, p) => integer(v, p),
  intervalS: (v, p) => integer(v, p, 1),
  earliestSimS: (v, p) => integer(v, p),
  latestSimS: (v, p) => integer(v, p),
  maxProbes: (v, p) => integer(v, p, 1, 4096),
});

export type TimetableConflict = Readonly<{
  resourceId: string; phaseIndex: number; startSimS: number; endSimS: number;
}>;
type Availability = Readonly<{available: true}> | Readonly<{available: false; conflict: TimetableConflict}>;
type Terminal = Readonly<{status:'FOUND'; departureSimS:number; probes:number}>
  | Readonly<{status:'NO_SLOT'; probes:number; lastConflict:TimetableConflict|null}>
  | Readonly<{status:'PROBE_LIMIT'; probes:number; nextSimS:number; lastConflict:TimetableConflict}>;

/**
 * Return the earliest available recurring slot anchor + n*interval (n >= 0).
 * The canonical movement allocator supplies availability on one authenticated
 * snapshot. Never jump to a rejected candidate's end: it is the candidate's
 * window, not a verified conflicting reservation's release. The caller must
 * revalidate against the current snapshot before committing.
 */
export async function findTimetableDeparture(
  input: unknown, preview: (at: number) => Availability | Promise<Availability>,
): Promise<Terminal> {
  const r = decodeTimetablePattern(input, 'timetable');
  if (r.latestSimS < r.earliestSimS) throw new RangeError('timetable: reversed search window');
  const first = BigInt(Math.max(r.anchorSimS,r.earliestSimS));
  const anchor = BigInt(r.anchorSimS), interval = BigInt(r.intervalS);
  const latest = BigInt(r.latestSimS);
  let slot = anchor + ((first - anchor + interval - 1n) / interval) * interval;
  let probes = 0, lastConflict:TimetableConflict|null = null;
  while (slot <= latest && probes < r.maxProbes) {
    const departureSimS = Number(slot); // bounded by a validated safe integer
    const answer = await preview(departureSimS);
    probes++;
    if (answer.available) return Object.freeze({status:'FOUND', departureSimS, probes});
    lastConflict = Object.freeze({...answer.conflict});
    slot += interval;
  }
  if (slot <= latest && lastConflict) {
    return Object.freeze({status:'PROBE_LIMIT', probes, nextSimS:Number(slot), lastConflict});
  }
  return Object.freeze({status:'NO_SLOT', probes, lastConflict});
}
