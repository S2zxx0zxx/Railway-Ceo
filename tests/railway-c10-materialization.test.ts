import {describe,it,expect} from 'vitest';
import {materializeFictionalRoster} from '../src/rail/catalog/concept-materialization';
import {RollingStockCatalog} from '../src/rail/catalog';
import {readFileSync} from 'node:fs';
// Exact concept identities from the source register; numerical inputs below are synthetic tests ONLY.
const registered=JSON.parse(readFileSync(new URL('../docs/railway/C10_MODEL_CONCEPTS.json',import.meta.url),'utf8')) as {models:{modelId:string;name:string;kind:string;traction:string|null}[]};
const concepts=registered.models.map(({modelId,name,kind,traction})=>({modelId,name,kind,traction}));
const meta={catalogId:'fictional-fixture',revision:1,reviewId:'synthetic-test-only'};
function specs(){
 return concepts.map(c=>{
  const passenger=c.kind==='passenger-train'||c.kind==='passenger-coach'||c.kind==='mixed-train';
  const freight=c.kind==='freight-train'||c.kind==='freight-wagon'||c.kind==='mixed-train';
  const common={gaugesMm:[1676],maxSpeedKmh:72,capacitySeats:passenger?40:0,cargoCapacityKg:freight?1000:0,purchasePriceMinor:'1000',massKg:1000};
  const electrical=c.traction==='electric'||c.traction==='dual';
  const energyPerKm=[...(c.traction==='diesel'||c.traction==='dual'?[{mode:'diesel',unit:'mL',quantityPerKm:'10'}]:[]),...(electrical?[{mode:'electric',unit:'Wh',quantityPerKm:'100'}]:[]),...(c.traction==='steam'?[{mode:'steam',unit:'g',quantityPerKm:'1000'}]:[])];
  return {modelId:c.modelId,modelRevision:1,specification: c.traction===null?common:{...common,rangeM:10000,voltagesV:electrical?[25000]:[],frequenciesHz:electrical?[50]:[],energyPerKm}};
 });
}
describe('C10 complete candidate materialization',()=>{
 it('materializes all 18 concept identities and all six stock kinds via R12',async()=>{
  const r=await materializeFictionalRoster(concepts,specs(),meta);
  expect(r.productionAccepted).toBe(false);
  expect(r.catalog.snapshot().entries.length).toBe(18);
  expect(new Set(r.catalog.snapshot().entries.map(e=>e.kind)).size).toBe(6);
  expect(r.catalog.snapshot().entries.every(e=>e.identity==='fictional'&&e.fieldOrigins.every(o=>o.classification==='game-balanced'&&o.evidenceId===null))).toBe(true);
  expect((await RollingStockCatalog.open(r.catalog.snapshot(),r.catalog.sha256)).sha256).toBe(r.catalog.sha256);
 });
 it('has deterministic identity across reordered concept/spec rows',async()=>{
  const a=await materializeFictionalRoster(concepts,specs(),meta);
  const b=await materializeFictionalRoster([...concepts].reverse(),specs().reverse(),meta);
  expect(a.catalog.sha256).toBe(b.catalog.sha256);
 });
 it('rejects absent, duplicate or foreign specification identities',async()=>{
  const s=specs();await expect(materializeFictionalRoster(concepts,s.slice(1),meta)).rejects.toThrow();
  await expect(materializeFictionalRoster(concepts,[...s.slice(1),s[1]],meta)).rejects.toThrow();
  await expect(materializeFictionalRoster(concepts,[...s.slice(1),{...s[0],modelId:'foreign'}],meta)).rejects.toThrow('ID set');
 });
 it('rejects missing fields, extra identity override and wrong types',async()=>{
  const s=specs();const {purchasePriceMinor,...missing}=s[0].specification;
  await expect(materializeFictionalRoster(concepts,[{...s[0],specification:missing},...s.slice(1)],meta)).rejects.toThrow('specification fields');
  await expect(materializeFictionalRoster(concepts,[{...s[0],specification:{...s[0].specification,id:'override'}},...s.slice(1)],meta)).rejects.toThrow('specification fields');
  await expect(materializeFictionalRoster(concepts,[{...s[0],specification:{...s[0].specification,purchasePriceMinor:123}},...s.slice(1)],meta)).rejects.toThrow();
 });
 it('rejects missing nominal energy and mismatched traction',async()=>{
  const s=specs();await expect(materializeFictionalRoster(concepts,[{...s[0],specification:{...s[0].specification,energyPerKm:[]}},...s.slice(1)],meta)).rejects.toThrow('missing nominal consumption');
  await expect(materializeFictionalRoster([{...concepts[0],traction:null},...concepts.slice(1)],s,meta)).rejects.toThrow('kind/traction mismatch');
 });
 it('rejects duplicate normalized names and retains immutable snapshot',async()=>{
  const s=specs();await expect(materializeFictionalRoster([{...concepts[0],name:concepts[1].name.toUpperCase()},...concepts.slice(1)],s,meta)).rejects.toThrow('duplicate concept name');
  const r=await materializeFictionalRoster(concepts,s,meta);s[0].specification.massKg=2000;
  expect(r.catalog.entry(concepts[0].modelId).model.massKg).toBe(1000);
  expect(Object.isFrozen(r.catalog.snapshot())).toBe(true);
 });
});
