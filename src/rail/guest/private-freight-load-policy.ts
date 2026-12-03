import { decodeFreightLoad } from '../economy/freight-payload';
import { digest } from '../routing';

/** This revision stays immutable: old private saves reconstruct their original recipe. */
export const PRIVATE_FREIGHT_LOAD_REVISION = 'bulk-v1' as const;
export const PRIVATE_FREIGHT_COHORT_REVISION = 'industrial-cohorts-v1' as const;

const volumeByModelId = Object.freeze({
  'rc-fl-01': 2_100_000,
  'rc-fl-02': 2_600_000,
  'rc-du-01': 550_000,
});
const mineral = Object.freeze({commodityId:'mineral-bulk',bulkDensityGPerM3: 1_200_000});
const steel = Object.freeze({commodityId:'steel-load',bulkDensityGPerM3: 2_100_000});
const container = Object.freeze({commodityId:'container-load',bulkDensityGPerM3: 550_000});
const parcels = Object.freeze({commodityId:'express-parcels',bulkDensityGPerM3: 320_000});
const cargoByCorridor = Object.freeze({
  'dhn-tata-coal':mineral,
  'tata-bsp-steel':steel,
  'csmt-ngp-freight':container,
  'ngp-sbc-freight':container,
});
export const PRIVATE_FREIGHT_LOAD_POLICY_V1 = Object.freeze({
  id:'railway.private-homogeneous-freight.v1',
  classification:'CALIBRATED_GAME' as const,
  volumeUnit:'litres',
  densityUnit:'grams-per-cubic-metre',
  volumeByModelId, cargoByCorridor, parcels,
});

export async function preparePrivateFreightLoads() {
  const sourceSha256 = await digest(PRIVATE_FREIGHT_LOAD_POLICY_V1);
  return (modelId:string, corridorId:string, dedicatedFreight:boolean) => {
    if (!Object.hasOwn(volumeByModelId, modelId)) throw Error('Missing trusted freight volume for model ' + modelId);
    if (dedicatedFreight && !Object.hasOwn(cargoByCorridor,corridorId)) throw Error('Missing trusted freight commodity for corridor ' + corridorId);
    const load = dedicatedFreight ? cargoByCorridor[corridorId as keyof typeof cargoByCorridor] : parcels;
    return decodeFreightLoad({
      schemaVersion:1, ...load, usableVolumeL:volumeByModelId[modelId as keyof typeof volumeByModelId],
      evidence:{classification:PRIVATE_FREIGHT_LOAD_POLICY_V1.classification,sourceSha256},
    });
  };
}
