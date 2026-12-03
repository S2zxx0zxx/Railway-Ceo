// RC-16: explicit, opt-in line-side and braking energy accounting; no calibrated data.
import { basisPoints, energyQuantity, integer } from '../../domain/units';
import { enumeration, list, object, record } from '../../domain/validation';

const positive = (value: unknown, path = 'positive integer') => integer(value, path, 1);
const common = { durationS: positive, auxiliaryPowerW: integer };
const motor = object({ ...common, state: enumeration(['motor']), wheelWorkJ: positive });
const brake = object({
  ...common, state: enumeration(['brake']), brakingWheelWorkJ: positive,
  gridReceptiveLimitJ: integer, storageReceptiveLimitJ: integer,
});
const unpowered = object({ ...common, state: enumeration(['coast', 'stationary']) });
const interval = (value: unknown, path = 'electrical interval') => {
  const state = record(value, path).state;
  return state === 'motor' ? motor(value, path) : state === 'brake' ? brake(value, path) : unpowered(value, path);
};
const decode = object({
  tractionEfficiencyBps: (value, path) => integer(value, path, 1, 10000),
  regenerationEfficiencyBps: basisPoints,
  maximumRegenerativeElectricalPowerW: integer,
  storageHeadroomJ: integer,
  sinkPriority: enumeration(['grid-first', 'storage-first']),
  intervals: list(interval, 1, 100000),
});
const SCALE = 10000n;
const min = (left: bigint, right: bigint) => left < right ? left : right;
function ratio(numerator: bigint, denominator = 1n) {
  let a = numerator, b = denominator;
  while (b !== 0n) { const remainder = a % b; a = b; b = remainder; }
  return Object.freeze({ numerator: String(numerator / a), denominator: String(denominator / a) });
}

/**
 * Mechanical wheel work and line-side electrical work are joules. Supply
 * wheel work from the enabled movement model; inputs here don't infer grade
 * or actual rolling-stock efficiency. Draw is wheel work / traction
 * efficiency, plus line-side auxiliaries (power in W times duration in s).
 *
 * Braking limits electrical recovery by conversion efficiency, the explicit
 * generator power envelope, interval receptivity and total remaining storage
 * headroom. The available wheel-braking input is mechanical work at the
 * wheels, not a requested financial credit or a dispatch estimate. Explicit
 * sink order is a scenario input. No shared receptivity is inferred: limits
 * must be authoritative allocations for this train and interval upstream.
 * The model does not discharge storage, offset auxiliaries with regen, or
 * sell exported energy. Accepted grid and storage amounts are separate from
 * gross grid draw, with no second deduction or negative bill.
 *
 * See FRA, Technical Descriptions of Advanced Braking Concepts, p. 2-5:
 * https://railroads.dot.gov/sites/fra.dot.gov/files/fra_net/17016/Safety_of_High_Speed_Ground_Transportation_Systems_Technical_Descriptions_of_Advanced_Braking_Concepts_for_High_Speed_Ground_Transportation-Sys.pdf#page=19
 */
export function estimateElectricEnergy(input: unknown) {
  const data = decode(input);
  const tractionEfficiency = BigInt(data.tractionEfficiencyBps);
  const regenEfficiency = BigInt(data.regenerationEfficiencyBps);
  const maxRegenPower = BigInt(data.maximumRegenerativeElectricalPowerW);
  let storageAvailable = BigInt(data.storageHeadroomJ) * SCALE;
  let wheelWork = 0n, movingAux = 0n, stationaryAux = 0n, brakeWork = 0n;
  let potential = 0n, gridAccepted = 0n, storageAccepted = 0n;

  for (const part of data.intervals) {
    const duration = BigInt(part.durationS);
    const auxiliary = duration * BigInt(part.auxiliaryPowerW);
    if (part.state === 'stationary') stationaryAux += auxiliary; else movingAux += auxiliary;
    if ('wheelWorkJ' in part) wheelWork += BigInt(part.wheelWorkJ);
    if (!('brakingWheelWorkJ' in part)) continue;

    const braking = BigInt(part.brakingWheelWorkJ);
    brakeWork += braking;
    const recoverable = min(braking * regenEfficiency, maxRegenPower * duration * SCALE);
    potential += recoverable;
    let remaining = recoverable;
    const gridLimit = BigInt(part.gridReceptiveLimitJ) * SCALE;
    const storageLimit = min(storageAvailable, BigInt(part.storageReceptiveLimitJ) * SCALE);
    const toGrid = () => { const accepted = min(remaining, gridLimit); gridAccepted += accepted; remaining -= accepted; };
    const toStorage = () => {
      const accepted = min(remaining, storageLimit);
      storageAccepted += accepted;
      storageAvailable -= accepted;
      remaining -= accepted;
    };
    if (data.sinkPriority === 'grid-first') { toGrid(); toStorage(); } else { toStorage(); toGrid(); }
  }

  const tractionNumerator = wheelWork * SCALE;
  const grossDrawNumerator = tractionNumerator + (movingAux + stationaryAux) * tractionEfficiency;
  const inventoryDenominator = tractionEfficiency * 3600n;
  // Exact positive import invoiced once in whole Wh. Export/storage are not netted.
  const importWh = (grossDrawNumerator + inventoryDenominator - 1n) / inventoryDenominator;
  const accepted = gridAccepted + storageAccepted;
  // If no electrical energy was accepted, no mechanical work was converted;
  // rejected potential remains mechanical braking work for other systems.
  const recoveryDenominator = regenEfficiency || 1n;
  return Object.freeze({
    unit: 'Wh' as const,
    quantity: energyQuantity(String(importWh)),
    wheelMotoringJ: ratio(wheelWork),
    tractionLineDrawJ: ratio(tractionNumerator, tractionEfficiency),
    tractionConversionLossJ: ratio(tractionNumerator - wheelWork * tractionEfficiency, tractionEfficiency),
    movingAuxiliaryJ: ratio(movingAux),
    stationaryAuxiliaryJ: ratio(stationaryAux),
    grossGridDrawJ: ratio(grossDrawNumerator, tractionEfficiency),
    brakingWheelWorkJ: ratio(brakeWork),
    potentialRecoveryJ: ratio(potential, SCALE),
    acceptedRecoveryJ: ratio(accepted, SCALE),
    gridExportJ: ratio(gridAccepted, SCALE),
    storageAcceptedJ: ratio(storageAccepted, SCALE),
    rejectedPotentialJ: ratio(potential - accepted, SCALE),
    regenerativeConversionLossJ: ratio(accepted * (SCALE - regenEfficiency), SCALE * recoveryDenominator),
    nonRegenerativeWheelWorkJ: ratio(brakeWork * recoveryDenominator - accepted, recoveryDenominator),
  });
}
