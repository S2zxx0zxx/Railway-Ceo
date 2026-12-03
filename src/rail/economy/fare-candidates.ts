import { basisPoints, integer, metres, minor, signedMinor } from '../../domain/units';
import { list, object, record } from '../../domain/validation';
import { estimateDemand } from './demand';
import { calculateFare } from './revenue';

const pricing = object({ baseMinor: minor, rateMinorPerKm: minor, discountBps: basisPoints, capMinor: minor });
const decode = object({
  distanceM: metres, demandFactors: (v:unknown,p='demand factors')=>record(v,p), outstandingDemand: integer, remainingSeats: integer,
  floorMinor: minor, ceilingMinor: minor, costPerBoardedMinor: minor, tripVariableCostMinor: minor,
  candidates: list(pricing, 1, 64),
});

/**
 * Bounded advisory for a single passenger OD/service. Apply existing fare
 * and generalized demand rules once per supplied policy: this is not a
 * booking, locked quote, funding decision, or guarantee of actual demand.
 * Cost per passenger and other avoidable trip costs belong to disjoint
 * inputs. Period costs and realized net profit are intentionally not assumed.
 */
export function comparePassengerFareCandidates(input: unknown) {
  const q = decode(input);
  if (Object.hasOwn(q.demandFactors, 'fareMinor')) throw new RangeError('RC-20 fare must come from the candidate policy');
  if (BigInt(q.floorMinor) > BigInt(q.ceilingMinor)) throw new RangeError('RC-20 fare limits reversed');
  const estimates = q.candidates.map((policy, index) => {
    const fareMinor = calculateFare({distanceM:q.distanceM, policy});
    if (BigInt(fareMinor) < BigInt(q.floorMinor) || BigInt(fareMinor) > BigInt(q.ceilingMinor)) {
      throw new RangeError('RC-20 candidate fare outside permitted bounds');
    }
    const responsiveDemand = estimateDemand({...q.demandFactors, fareMinor});
    const expectedBoarded = Math.min(responsiveDemand, q.outstandingDemand, q.remainingSeats);
    const gross = BigInt(fareMinor) * BigInt(expectedBoarded);
    const cost = BigInt(q.tripVariableCostMinor) + BigInt(q.costPerBoardedMinor) * BigInt(expectedBoarded);
    return Object.freeze({index, fareMinor, responsiveDemand, expectedBoarded,
      grossMinor:minor(String(gross)), variableCostMinor:minor(String(cost)),
      contributionMinor:signedMinor(String(gross-cost))});
  });
  // Lexicographic policy: best eligible contribution, lower fare on ties,
  // then original stable candidate position. No dispatch if none clear zero.
  let best = estimates[0];
  for (const next of estimates.slice(1)) {
    if (BigInt(next.contributionMinor) > BigInt(best.contributionMinor) ||
        next.contributionMinor === best.contributionMinor && BigInt(next.fareMinor) < BigInt(best.fareMinor)) best = next;
  }
  return Object.freeze({estimates:Object.freeze(estimates),
    recommendedCandidateIndex:BigInt(best.contributionMinor)>0n && best.expectedBoarded>0?best.index:null});
}
