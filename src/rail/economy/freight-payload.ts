import {planWagonLoad,wagonPolicy} from './freight-wagon-loading';
import { integer, kilograms } from '../../domain/units';
import { enumeration, id, object, record, sha256, version1 } from '../../domain/validation';

const positiveInteger = (value: unknown, path?: string) => integer(value, path, 1);

/** One homogeneous bulk payload for all freight claims on a trusted template.
 * Usable volume already excludes unusable voids/loading restrictions. This
 * schema does not assert the evidence digest is correct or approve a rate. */
const freightFields = {
  schemaVersion: version1,
  commodityId: id,
  usableVolumeL: positiveInteger,
  bulkDensityGPerM3: positiveInteger,
  evidence: object({ classification: enumeration(['CALIBRATED_GAME', 'REVIEWED_INPUT']), sourceSha256: sha256 }),
};
const homogeneous=object(freightFields),consist=object({...freightFields,wagons:wagonPolicy});
export const decodeFreightLoad=(input:unknown,p='cargo load'):ReturnType<typeof homogeneous>&{wagons?:ReturnType<typeof wagonPolicy>}=>Object.hasOwn(record(input,p),'wagons')?consist(input,p):homogeneous(input,p);


/** Both constraints apply independently; round down once to an authorized kg.
 * Litres → m³ and grams → kilograms each contribute a divisor of 1,000. */
export function freightPayloadLimitKg(catalogPayload: unknown, input: unknown) {
  const massKg = BigInt(kilograms(catalogPayload)), load = decodeFreightLoad(input);
  const byVolumeKg = BigInt(load.usableVolumeL) * BigInt(load.bulkDensityGPerM3) / 1_000_000n;
  // Clamp in BigInt before conversion; both inputs can be safe integers while
  // their product (or even the rounded volume-derived kg) is not.
  let limit=byVolumeKg < massKg ? byVolumeKg : massKg;
  if(load.wagons){
    const byAxle=BigInt(planWagonLoad(load.wagons,load.bulkDensityGPerM3).capacityKg);
    if(byAxle<limit)limit=byAxle;
  }
  return kilograms(Number(limit));
}
