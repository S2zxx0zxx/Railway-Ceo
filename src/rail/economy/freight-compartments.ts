import {integer,kilograms} from '../../domain/units';
import {distinct,enumeration,id,list,object,sha256,version1} from '../../domain/validation';
import {planWagonLoad,wagonPolicy} from './freight-wagon-loading';

const positive=(v:unknown,p?:string)=>integer(v,p,1);
const compartment=object({
  bucketId:id,commodityId:id,grossDensityGPerM3:positive,declaredCapacityKg:positive,
  wagons:wagonPolicy,
});
export const decodeFreightCompartments=object({
  schemaVersion:version1,assignments:distinct(list(compartment,2,8),r=>r.bucketId),
  evidence:object({classification:enumeration(['CALIBRATED_GAME','REVIEWED_INPUT']),sourceSha256:sha256}),
});
type Policy=ReturnType<typeof decodeFreightCompartments>;

/**
 * Each sealed commodity owns a disjoint bank of wagons. The model's nominal
 * tare includes those wagon banks once, plus a positive locomotive tare.
 * Dense loads do not consume the volume of another bank and spare capacity
 * in one bank cannot waive the axle or volume limit of a different bank.
 */
export function prepareFreightCompartments(input:unknown,model:{massKg:number;cargoCapacityKg:number}){
  const policy=decodeFreightCompartments(input);
  const banks=new Map<string,{definition:Policy['assignments'][number];capacityKg:number}>();
  const assignedWagonModels=new Set<string>(),commodities=new Set<string>();
  const axleLimit=policy.assignments[0].wagons.axleLimitKg;
  let tare=0n,totalCapacity=0n;
  for(const definition of policy.assignments){
    const {wagons,grossDensityGPerM3,declaredCapacityKg}=definition;
    if(wagons.consistTareKg!==model.massKg||wagons.axleLimitKg!==axleLimit)throw Error('Inconsistent compartment consist authority');
    for(const group of wagons.groups){
      if(assignedWagonModels.has(group.wagonModelId))throw Error('A wagon bank cannot be assigned to two commodity stocks');
      assignedWagonModels.add(group.wagonModelId);tare+=BigInt(group.tareKg)*BigInt(group.count);
    }
    commodities.add(definition.commodityId);
    const limit=planWagonLoad(wagons,grossDensityGPerM3).capacityKg;
    const capacityKg=Math.min(limit,declaredCapacityKg);
    if(capacityKg<=0)throw Error('No usable compartment capacity');
    banks.set(definition.bucketId,{definition,capacityKg});
    totalCapacity+=BigInt(capacityKg);
  }
  if(commodities.size!==banks.size||tare>=BigInt(kilograms(model.massKg))||totalCapacity>BigInt(kilograms(model.cargoCapacityKg)))
    throw Error('Compartments exceed or duplicate the rated consist authority');
  const bank=(bucketId:string)=>{const found=banks.get(bucketId);if(!found)throw Error('Unregistered cargo compartment');return found;};
  return Object.freeze({
    capacityKg:kilograms(Number(totalCapacity)),
    limitKg:(bucketId:string)=>bank(bucketId).capacityKg,
    project(bucketId:string,bookedKg:number){
      const {definition,capacityKg}=bank(bucketId);
      const amount=integer(bookedKg,'compartment booked kg',0,capacityKg);
      return {bucketId,commodityId:definition.commodityId,capacityKg,bookedKg:amount,
        groups:planWagonLoad(definition.wagons,definition.grossDensityGPerM3,amount).groups};
    },
  });
}
