import type {RollingStockCatalog} from '../catalog';
import { decodeFreightLoad } from '../economy/freight-payload';
import { digest } from '../routing';

/** This revision stays immutable: old private saves reconstruct their original recipe. */
export const PRIVATE_FREIGHT_LOAD_REVISION = 'bulk-v1' as const;
export const PRIVATE_SHARED_FREIGHT_LOAD_REVISION = 'bulk-od-v2' as const;
export type PrivateFreightLoadRevision=typeof PRIVATE_FREIGHT_LOAD_REVISION|typeof PRIVATE_SHARED_FREIGHT_LOAD_REVISION;
export const isPrivateFreightLoadRevision=(revision:unknown):revision is PrivateFreightLoadRevision=>
  revision===PRIVATE_FREIGHT_LOAD_REVISION||revision===PRIVATE_SHARED_FREIGHT_LOAD_REVISION;
export const PRIVATE_FREIGHT_COHORT_REVISION = 'industrial-cohorts-v1' as const;
export const PRIVATE_FREIGHT_RETURN_REVISION = 'container-returns-v1' as const;
export const PRIVATE_WAGON_LOADING_REVISION='balanced-cart-axles-v1' as const;

const volumeByModelId = Object.freeze({
  'rc-fl-01': 2_100_000,
  'rc-fl-02': 2_600_000,
  'rc-du-01': 550_000,
});
const mineral = Object.freeze({commodityId:'mineral-bulk',bulkDensityGPerM3: 1_200_000});
const steel = Object.freeze({commodityId:'steel-load',bulkDensityGPerM3: 2_100_000});
const container = Object.freeze({commodityId:'container-load',bulkDensityGPerM3: 550_000});
export const PRIVATE_BALLAST_COMMODITY = Object.freeze({commodityId:'dry-ballast',bulkDensityGPerM3:1_240_000});
const parcels = Object.freeze({commodityId:'express-parcels',bulkDensityGPerM3: 320_000});
const cargoByCorridor = Object.freeze({
  'dhn-tata-coal':mineral,
  'tata-bsp-steel':steel,
  'csmt-ngp-freight':container,
  'ngp-sbc-freight':container,
});
// Separate registry: never mutate the existing bulk-v1 policy seal.
const returnCargoByCorridor = Object.freeze({
  'ngp-csmt-freight':container,
  'sbc-ngp-freight':container,
  'hwh-rou-mixed':PRIVATE_BALLAST_COMMODITY,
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


/** One authoritative commodity for one directed OD stock. An overlapping
 * passenger/freight service hauls the very same commodity, using its own
 * vehicle volume, not a lighter substitute to which the stock was never
 * calibrated. Inputs are the trusted, authored dedicated corridor registry. */
export async function prepareSharedPrivateFreightLoads(
  corridors:readonly Readonly<{id:string;origin:string;destination:string;gameCargo?:'container'}>[],
  catalogForWagons?:RollingStockCatalog,
){
  const authorities=corridors.map(c=>{
    const cargo=Object.hasOwn(cargoByCorridor,c.id)?cargoByCorridor[c.id as keyof typeof cargoByCorridor]:
      Object.hasOwn(returnCargoByCorridor,c.id)?returnCargoByCorridor[c.id as keyof typeof returnCargoByCorridor]:
      c.gameCargo==='container'&&c.id.startsWith('b01-')?container:null;
    if(!cargo)throw Error('Missing trusted freight commodity for corridor '+c.id);
    if(c.origin===c.destination)throw Error('Industrial freight origin and destination match');
    return {...c,...cargo};
  }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const byRoute=new Map<string,typeof authorities[number]>(),byOD=new Map<string,typeof authorities[number]>();
  const key=(origin:string,destination:string)=>JSON.stringify([origin,destination]);
  for(const row of authorities){
    if(byRoute.has(row.id))throw Error('Duplicate industrial corridor '+row.id);
    const od=key(row.origin,row.destination),other=byOD.get(od);
    if(other&&(row.commodityId!==other.commodityId||row.bulkDensityGPerM3!==other.bulkDensityGPerM3))
      throw Error('Conflicting industrial commodity authorities for directed OD '+od);
    byRoute.set(row.id,row);
    byOD.set(od,row);
  }
  const sourceSha256=await digest({id:'railway.private-shared-od-freight.v2',authorities,
    prior:PRIVATE_FREIGHT_LOAD_POLICY_V1});
  return (modelId:string,corridorId:string,dedicatedFreight:boolean,origin:string,destination:string)=>{
    if(!Object.hasOwn(volumeByModelId,modelId))throw Error('Missing trusted freight volume for model '+modelId);
    const od=key(origin,destination),configured=byRoute.get(corridorId);
    if(dedicatedFreight&&(!configured||key(configured.origin,configured.destination)!==od))
      throw Error('Industrial route does not match trusted directed OD '+corridorId);
    const {commodityId,bulkDensityGPerM3}=byOD.get(od)??parcels;
    const usableVolumeL=volumeByModelId[modelId as keyof typeof volumeByModelId];
    let wagons:unknown;
    if(catalogForWagons&&dedicatedFreight&&(modelId==='rc-fl-01'||modelId==='rc-fl-02')){
      const parts=modelId==='rc-fl-01'?[['rc-fw-01',12],['rc-fw-02',6]] as const:[['rc-fw-01',10],['rc-fw-02',10]] as const;
      const volumePerWagonL=Math.floor(usableVolumeL/parts.reduce((n,[,count])=>n+count,0));
      const groups=parts.map(([wagonModelId,count])=>{
        const car=catalogForWagons.entry(wagonModelId),stock=car.model;
        if('energyPerKm' in car||stock.capacitySeats!==0||stock.cargoCapacityKg===0)
          throw Error('Private axle policy needs the materialized freight wagon entry');
        return {wagonModelId,count,tareKg:stock.massKg,vehiclePayloadKg:stock.cargoCapacityKg,usableVolumePerWagonL:volumePerWagonL,axlesPerWagon:4};
      });
      // Fictional corridor class, not a surveyed or statutory axle limit.
      wagons={schemaVersion:1,consistTareKg:catalogForWagons.entry(modelId).model.massKg,groups,
        axleLimitKg:corridorId==='tata-bsp-steel'?21000:22500};
    }
    return decodeFreightLoad({
      schemaVersion:1,commodityId,bulkDensityGPerM3,usableVolumeL,...(wagons?{wagons}:{}),
      evidence:{classification:PRIVATE_FREIGHT_LOAD_POLICY_V1.classification,sourceSha256},
    });
  };
}
