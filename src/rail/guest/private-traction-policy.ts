import {digest, type RouteSuccess} from '../routing';

export const PRIVATE_TRACTION_REVISION='calibrated-traction-v1' as const;
export const PRIVATE_LOADED_TRACTION_REVISION='calibrated-traction-loaded-v2' as const;
export type PrivateTractionRevision=typeof PRIVATE_TRACTION_REVISION|typeof PRIVATE_LOADED_TRACTION_REVISION;
export const isPrivateTractionRevision=(v:unknown):v is PrivateTractionRevision=>v===PRIVATE_TRACTION_REVISION||v===PRIVATE_LOADED_TRACTION_REVISION;

// Fictional operating envelopes, not identities or observed test data of real
// locomotives. Integer ratings are fixed by this revision; see the calibration
// note for the unit conversion and comparison envelopes.
const families={
 'rc-dp-01':{powerW:3_100_000,efficiencyBps:8300,effortN:255_000,drivenKg:128_000,auxW:65_000},
 'rc-dp-02':{powerW:3_400_000,efficiencyBps:8400,effortN:275_000,drivenKg:140_000,auxW:75_000},
 'rc-dp-03':{powerW:3_800_000,efficiencyBps:8500,effortN:300_000,drivenKg:150_000,auxW:90_000},
 'rc-ep-01':{powerW:3_600_000,efficiencyBps:9000,effortN:265_000,drivenKg:128_000,auxW:85_000},
 'rc-ep-02':{powerW:4_150_000,efficiencyBps:9100,effortN:295_000,drivenKg:142_000,auxW:105_000},
 'rc-ep-03':{powerW:4_500_000,efficiencyBps:9200,effortN:320_000,drivenKg:158_000,auxW:125_000},
 'rc-fl-01':{powerW:3_400_000,efficiencyBps:8500,effortN:400_000,drivenKg:180_000,auxW:45_000},
 'rc-fl-02':{powerW:5_200_000,efficiencyBps:9200,effortN:465_000,drivenKg:212_000,auxW:60_000},
} as const;
/** The exact rated inputs used by the movement solver, not borrowed train specs. */
export function privateTractionRatings(modelId:string,mode:string){
 if(!Object.hasOwn(families,modelId)||(mode!=='diesel'&&mode!=='electric'))return undefined;
 const family=families[modelId as keyof typeof families];
 return {
  wheelPowerW:mode==='diesel'?Math.floor((family.powerW-family.auxW)*family.efficiencyBps/10_000):family.powerW,
  maxTractiveEffortN:family.effortN,
 };
}
const densityMgPerMl=840;
const bsfcCurve=[
 {loadBps:0,bsfcMgPerKWh:272_000},{loadBps:2500,bsfcMgPerKWh:242_000},
 {loadBps:6500,bsfcMgPerKWh:216_000},{loadBps:10000,bsfcMgPerKWh:224_000},
];
type ProfileInput={id:string;traction:string;massKg:number;maxSpeedKmh:number;capacitySeats:number;cargoCapacityKg:number};
export async function buildPrivateTraction(model:ProfileInput,steps:RouteSuccess['steps'],nominal:string,maxCargoKg:number,trackReceptive:(id:string)=>boolean){
 if(!Object.hasOwn(families,model.id)||!steps.length)return undefined;
 const family=families[model.id as keyof typeof families];
 const diesel=model.traction==='diesel',mode=diesel?'diesel':'electric';
 // Current evidence is a single declared traction mode, not a dual-mode
 // inventory adapter. Do not fabricate a fuel or grid transition.
 if(model.traction!==mode||steps.some(s=>s.operating.mode!==mode))return undefined;
 const isFreight=model.capacitySeats===0;
 const consistMassKg=model.massKg+85*model.capacitySeats+maxCargoKg;
 const referenceKmh=Math.min(model.maxSpeedKmh, isFreight?65:90), v=referenceKmh/3.6;
 const referenceWattHoursPerKm=diesel?Number(nominal)*densityMgPerMl/216_000*1000:Number(nominal);
 const forceTarget=(referenceWattHoursPerKm*referenceKmh-family.auxW)*(family.efficiencyBps/10_000)/v;
 if(!Number.isFinite(forceTarget)||forceTarget<=0)throw RangeError('private traction design needs positive reference resistance');
 const {wheelPowerW:powerW,maxTractiveEffortN}=privateTractionRatings(model.id,mode)!;
 const calibration={
  revision:PRIVATE_TRACTION_REVISION,modelId:model.id,nominal,referenceKmh,consistMassKg,
  family,mode,densityMgPerMl,bsfcCurve,networkAssumption:'provisional-flat-not-surveyed',
  method:'inverse-steady-state-reference-target-70-15-15',
  loadAssumption:'maximum homogeneous payload plus 85kg per seat; not observed loading',
  sources:['RDSO/2017/EL/SPEC/0128 Rev 1 May 2025','RDSO WDP4D pamphlet','USDOT/TSC TPS DOT/FRA/ORD-77/48','US EPA Port Emissions Inventory Guidance 8.5.1.2'],
 };
 const sourceSha256=await digest(calibration);
 const edges=[...new Set(steps.map(s=>s.edgeId))].map(edgeId=>({
  edgeId,mode,sourceSha256,adhesionBps:2200,
  poweredMassKg:Math.min(consistMassKg,family.drivenKg),brakedMassKg:consistMassKg,consistMassKg,powerW,
  maximumTractiveEffortN:maxTractiveEffortN,maximumServiceBrakeN:Math.floor(consistMassKg*(isFreight?0.45:0.65)),
  davisA_N:Math.floor(forceTarget*0.70),davisB_NPerMps:Math.floor(forceTarget*0.15/v),
  davisC_NPerMpsSquared:Math.floor(forceTarget*0.15/(v*v)),curveResistanceN:0,gradientPermille:0,
  brakeResponse:{mode:'linear-force-v1',reactionMs:isFreight?2000:1200,buildUpMs:isFreight?3000:1800},
 }));
 const physics={schemaVersion:1,solver:'continuous-v2',classification:'CALIBRATED_GAME',edges};
 const energy=diesel?{dieselBsfc:{
  schemaVersion:1,modelId:model.id,classification:'CALIBRATED_GAME',sourceSha256,
  tractionEfficiencyBps:family.efficiencyBps,auxiliaryShaftPowerW:family.auxW,ratedShaftPowerW:family.powerW,
  densityMgPerMl,zeroShaftMode:'idle',dwellMode:'idle',idleMassMgPerHour:isFreight?15_000_000:12_000_000,bsfcCurve,
 }}:{electricMotion:{
  schemaVersion:1,modelId:model.id,classification:'CALIBRATED_GAME',sourceSha256,
  tractionEfficiencyBps:family.efficiencyBps,regenerationEfficiencyBps:7200,maximumRegenerativeElectricalPowerW:Math.floor(powerW*0.6),
  movingAuxiliaryPowerW:family.auxW,stationaryAuxiliaryPowerW:Math.floor(family.auxW*0.55),
  storageHeadroomJ:0,sinkPriority:'grid-first',
  // Advisory export capability for the fictional feeder only. No resale,
  // reduction of purchased inventory, or persistent battery is introduced.
  edgeAllocations:steps.map(s=>({edgeId:s.edgeId,gridPowerW:trackReceptive(s.edgeId)?600_000:0,storagePowerW:0})),
 }};
 return {physics,energy};
}

export function privateEnergyEnvelope(templateId:string,steps:RouteSuccess['steps'],phases:readonly {
 kind:string;edgeId:string|null;startS:number;endS:number;runningUs?:number;
}[],policy:NonNullable<Awaited<ReturnType<typeof buildPrivateTraction>>>['energy']){
 let idleS=0,i=0;
 const segments=phases.flatMap(p=>{
  if(p.kind!=='MOVE'){idleS+=p.endS-p.startS;return [];}
  const s=steps[i++];
  if(s?.edgeId!==p.edgeId||p.runningUs===undefined)throw RangeError('private energy phase binding');
  const row={edgeId:s.edgeId,maxLoadFactorBps:10000,gradeFactorBps:10000,speedBands:[{maxSpeedKmh:500,speedFactorBps:10000}],
   maxRunningS:Math.max(s.travelS,Math.ceil(p.runningUs/1_000_000)),maxIdleS:idleS,idleQuantityPerHour:'0',auxQuantityPerHour:'0',maxRegenBps:0};
  idleS=0;
  return [row];
 });
 if(i!==steps.length||idleS!==0)throw RangeError('private energy route binding');
 return {templateId,calibrationId:PRIVATE_TRACTION_REVISION,segments,...policy};
}
