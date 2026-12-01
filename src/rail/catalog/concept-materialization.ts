import {object,record,list,distinct,id,text,enumeration,nullable} from '../../domain/validation';
import {integer} from '../../domain/units';
import {RollingStockCatalog,type CatalogField} from './index';
const powered=enumeration(['diesel','electric','steam','dual']);
const stockKind=enumeration(['locomotive','passenger-train','freight-train','mixed-train','passenger-coach','freight-wagon']);
const concept=object({modelId:id,name:text(160),kind:stockKind,traction:nullable(powered)});
const supplied=object({modelId:id,modelRevision:(v,p)=>integer(v,p,1),specification:(v,p='specification')=>record(v,p)});
const identity=object({catalogId:id,revision:(v,p)=>integer(v,p,1),reviewId:id});
const baseFields:CatalogField[]=['name','kind','gaugesMm','maxSpeedKmh','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg'];
const powerFields:CatalogField[]=[...baseFields,'traction','voltagesV','frequenciesHz','rangeM','energyPerKm'];
function fail(reason:string):never{throw new TypeError('C10 materialization: '+reason);}
const exact=(keys:string[],expected:string[])=>keys.length===expected.length&&expected.every(k=>keys.includes(k));
/** Materializes a complete fictional candidate from explicit external model parameters.
 * No defaults, no production approval, no facts/rights claims or acquisition authority.
 * All identifiers, prices, specifications and energy must be supplied, and the caller
 * must retain the actual independent review evidence. R12 remains the sole catalogue authority. */
export async function materializeFictionalRoster(conceptInput:unknown,specInput:unknown,identityInput:unknown){
 const concepts=distinct(list(concept,15,20),c=>c.modelId)(conceptInput);
 const rows=distinct(list(supplied,15,20),s=>s.modelId)(specInput),meta=identity(identityInput);
 const byId=new Map(rows.map(r=>[r.modelId,r]));
 if(rows.length!==concepts.length||concepts.some(c=>!byId.has(c.modelId)))fail('exact concept/specification ID set required');
 const names=new Set<string>();
 const entries=concepts.map(c=>{
  const name=c.name.normalize('NFKC').toLowerCase();if(names.has(name))fail('duplicate concept name');names.add(name);
  const car=c.kind==='passenger-coach'||c.kind==='freight-wagon';
  if(car!==(c.traction===null))fail('kind/traction mismatch: '+c.modelId);
  const row=byId.get(c.modelId)!,s=row.specification;
  const common=['gaugesMm','maxSpeedKmh','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg'];
  const expected=car?common:[...common,'voltagesV','frequenciesHz','rangeM','energyPerKm'];
  if(!exact(Object.keys(s),expected))fail('missing or extra specification fields: '+c.modelId);
  const {energyPerKm,...values}=s;
  const provenance={sourceUrl:'urn:railway:c10-fictional-proposal',sourceId:meta.reviewId,sourceVersion:String(row.modelRevision),license:'owner-review-pending',qualityFlags:['FICTIONAL_CANDIDATE','NOT_PRODUCTION_APPROVED']};
  const fieldOrigins=(car?baseFields:powerFields).map(field=>({field,classification:'game-balanced',evidenceId:null}));
  const shared={name:c.name,kind:c.kind,identity:'fictional',modelRevision:row.modelRevision,fieldOrigins};
  const model={...values,id:c.modelId,provenance};
  return car?{...shared,model}:{...shared,model:{...model,traction:c.traction},energyPerKm};
 });
 const catalog=await RollingStockCatalog.prepare({schemaVersion:1,id:meta.catalogId,revision:meta.revision,currency:'INR',entries});
 for(const e of catalog.snapshot().entries)if('energyPerKm' in e){
  const modes=e.model.traction==='dual'?['diesel','electric']:[e.model.traction];
  if(modes.some(mode=>!e.energyPerKm.some(rate=>rate.mode===mode)))fail('missing nominal consumption: '+e.model.id);
 }
 return Object.freeze({catalog,reviewId:meta.reviewId,productionAccepted:false as const});
}
