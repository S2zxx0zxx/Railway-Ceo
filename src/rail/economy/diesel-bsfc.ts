// RC-15: an opt-in engine model, not an estimate for any particular locomotive.
import { energyQuantity, integer } from '../../domain/units';
import { enumeration, list, object, record } from '../../domain/validation';

const positive = (value: unknown, path = 'positive integer') => integer(value, path, 1);
const knot = object({
  loadBps: (value, path) => integer(value, path, 1, 10000),
  bsfcMgPerKWh: positive,
});
const running = object({
  state: enumeration(['loaded']),
  durationS: positive,
  shaftOutputPowerW: positive,
});
const stationary = object({
  state: enumeration(['idle', 'off']),
  durationS: positive,
});
const interval = (value: unknown, path = 'diesel interval') =>
  record(value, path).state === 'loaded' ? running(value, path) : stationary(value, path);
const decode = object({
  ratedShaftPowerW: positive,
  densityMgPerMl: positive,
  idleMassMgPerHour: positive,
  bsfcCurve: list(knot, 2, 32),
  intervals: list(interval, 1, 100000),
});

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) { const remainder = a % b; a = b; b = remainder; }
  return a;
}

/**
 * Brake specific fuel consumption is fuel mass per mechanical output energy;
 * see https://www.epa.gov/sites/default/files/2020-10/documents/b03s03.pdf#page=61.
 * Each loaded interval is constant-power shaft work, W·s / 3,600,000 = kWh.
 * Supply calibrated points for the permitted load range of this engine/power
 * setting; the helper interpolates on load, never extrapolates or assumes
 * drivetrain, thermal or transient behavior. Required shaft loads (traction
 * loss, auxiliaries, etc.) must be supplied upstream, not counted here twice.
 * Idle is independently specified mass/hour, and engine-off uses no fuel.
 * Exact mass fractions are combined before rounding volume up once to whole
 * mL. Keep a single call for a complete set of intervals to avoid overcharging
 * due to separately rounding different calls.
 */
export function estimateDieselFuel(input: unknown) {
  const data = decode(input);
  const rated = BigInt(data.ratedShaftPowerW);
  const curve = data.bsfcCurve.map((row, i) => {
    if (i > 0 && row.loadBps <= data.bsfcCurve[i - 1].loadBps)
      throw new RangeError('RC-15: BSFC load knots must be strictly increasing');
    return { loadNumerator: BigInt(row.loadBps) * rated, bsfc: BigInt(row.bsfcMgPerKWh) };
  });
  const brackets = curve.slice(1).map((upper, i) => ({
    width: upper.loadNumerator - curve[i].loadNumerator,
    weightedWork: 0n,
  }));
  let idleSeconds = 0n;

  for (const part of data.intervals) {
    const duration = BigInt(part.durationS);
    if (part.state === 'idle') { idleSeconds += duration; continue; }
    if (!('shaftOutputPowerW' in part)) continue;
    const power = BigInt(part.shaftOutputPowerW);
    const loadNumerator = power * 10000n; // actual load in basis points = numerator/rated
    if (loadNumerator < curve[0].loadNumerator || loadNumerator > curve[curve.length - 1].loadNumerator)
      throw new RangeError('RC-15: shaft load outside calibrated BSFC range');
    let lo = 1, hi = curve.length - 1;
    while (lo < hi) {
      const mid = lo + ((hi - lo) >> 1);
      if (loadNumerator > curve[mid].loadNumerator) lo = mid + 1; else hi = mid;
    }
    const lower = curve[lo - 1], upper = curve[lo];
    const interpolated = lower.bsfc * (upper.loadNumerator - loadNumerator)
      + upper.bsfc * (loadNumerator - lower.loadNumerator);
    brackets[lo - 1].weightedWork += power * duration * interpolated;
  }

  // Keep denominators exact, reducing each addition. At most 31 bracket
  // additions per call, independent of the count of running intervals.
  let massNumerator = idleSeconds * BigInt(data.idleMassMgPerHour);
  let massDenominator = 3600n;
  for (const bracket of brackets) {
    if (bracket.weightedWork === 0n) continue;
    const denominator = 3600000n * bracket.width;
    const shared = gcd(massDenominator, denominator);
    massNumerator = massNumerator * (denominator / shared) + bracket.weightedWork * (massDenominator / shared);
    massDenominator *= denominator / shared;
    const factor = gcd(massNumerator, massDenominator);
    massNumerator /= factor;
    massDenominator /= factor;
  }
  const factor = gcd(massNumerator, massDenominator);
  massNumerator /= factor;
  massDenominator /= factor;

  const volumeDenominator = massDenominator * BigInt(data.densityMgPerMl);
  const consumedMillilitres = (massNumerator + volumeDenominator - 1n) / volumeDenominator;
  return Object.freeze({
    unit: 'mL' as const,
    quantity: energyQuantity(String(consumedMillilitres)),
    massMgNumerator: String(massNumerator),
    massMgDenominator: String(massDenominator),
  });
}
