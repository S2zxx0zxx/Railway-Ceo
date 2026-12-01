import {describe,it,expect} from 'vitest';
import {RollingStockCatalog,type CatalogField} from '../src/rail/catalog';
import {reviewLaunchRoster} from '../src/rail/catalog/launch-review';
import {RailGraph} from '../src/rail/graph';
import {policyHash} from '../src/rail/routing';
import {pack,edge,policy,diesel,ac} from './fixtures/railway-synthetic';
// Entirely fictional test records; not a source for production model values.
const fields:CatalogField[]=['name','kind','traction','gaugesMm','voltagesV','frequenciesHz','maxSpeedKmh','rangeM','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg','energyPerKm'];
const entries=(count=15)=>Array.from({length:count},(_,i)=>({name:'Synthetic review model '+i,kind:'passenger-train',identity:'fictional',modelRevision:1,model:{id:'test-'+i,traction:i===1?'electric':'diesel',gaugesMm:[1676],voltagesV:i===1?[25000]:[],frequenciesHz:i===1?[50]:[],maxSpeedKmh:72,rangeM:10000,capacitySeats:40,cargoCapacityKg:0,purchasePriceMinor:'1000',massKg:1000,provenance:{sourceUrl:'urn:railway:c10-fixture',sourceId:'synthetic-test-only',sourceVersion:'1',license:'original-test-fixture',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']}},energyPerKm:[i===1?{mode:'electric',unit:'Wh',quantityPerKm:'100'}:{mode:'diesel',unit:'mL',quantityPerKm:'10'}],fieldOrigins:fields.map(field=>({field,classification:'game-balanced',evidenceId:null}))}));
async function setup(e=entries(),graph=new RailGraph(pack({a:[0,0],b:[0.01,0]},[edge('ab','a','b')]))){
 const catalog=await RollingStockCatalog.prepare({schemaVersion:1,id:'test-roster',revision:1,currency:'INR',entries:e}),p=policy();
 const review={schemaVersion:1,decisionId:'test-review-only',scope:'candidate-review',catalogSha256:catalog.sha256,graphSha256:graph.graphSha256,policySha256:await policyHash(p),regionId:graph.regionId,startingBudgetMinor:'2000',minimumCashAfterPurchaseMinor:'1000',starters:[{modelId:'test-0',baseStationId:'s-a',destinationStationId:'s-b',operating:diesel},{modelId:'test-1',baseStationId:'s-a',destinationStationId:'s-b',operating:ac}],maxLabels:1000,maxWork:10000};
 return {catalog,graph,p,review,run:(r:unknown=review)=>reviewLaunchRoster(catalog,graph,p,r)};
}
describe('C10 bounded launch roster review',()=>{
 it('uses R12 identities and actual R09 route results without asserting production',async()=>{const f=await setup(),r=await f.run();expect(r.productionAccepted).toBe(false);expect(r.modelCount).toBe(15);expect(r.checks.map(x=>x.route.edgeIds)).toEqual([['ab'],['ab']]);expect(Object.isFrozen(r.checks)).toBe(true);expect(r.checks[0].reference.catalogSha256).toBe(f.catalog.sha256);});
 it('rejects roster outside approved proposal size bounds',async()=>{for(const n of [14,21])await expect((await setup(entries(n))).run()).rejects.toThrow('15–20');});
 it('accepts upper size boundary',async()=>{expect((await (await setup(entries(20))).run()).modelCount).toBe(20);});
 it('rejects duplicate normalized names',async()=>{const e=entries();e[2].name=e[0].name.toUpperCase();await expect((await setup(e)).run()).rejects.toThrow('duplicate model name');});
 it('rejects absent nominal consumption, never defaults to zero',async()=>{const e=entries();e[2].energyPerKm=[];await expect((await setup(e)).run()).rejects.toThrow('missing nominal consumption');});
 it('rejects stale review bindings',async()=>{const f=await setup();for(const k of ['catalogSha256','graphSha256','policySha256'])await expect(f.run({...f.review,[k]:'0'.repeat(64)})).rejects.toThrow('mismatched review basis');await expect(f.run({...f.review,regionId:'other'})).rejects.toThrow('mismatched review basis');});
 it('requires explicit reserve and does not mint cash',async()=>{const f=await setup();await expect(f.run({...f.review,startingBudgetMinor:'1999'})).rejects.toThrow('budget/reserve');await expect(f.run({...f.review,startingBudgetMinor:'-1'})).rejects.toThrow();});
 it('rejects unapproved or invalid starter operating modes',async()=>{const f=await setup();await expect(f.run({...f.review,starters:[f.review.starters[0],{...f.review.starters[1],operating:diesel}]})).rejects.toThrow('traction mismatch');});
 it('requires actual route compatibility including electrification',async()=>{const graph=new RailGraph(pack({a:[0,0],b:[0.01,0]},[edge('ab','a','b',1000,36,{electrification:'no',voltageV:null,frequencyHz:null})]));await expect((await setup(entries(),graph)).run()).rejects.toThrow('starter route rejected');});
 it('rejects missing station and same-station shortcut',async()=>{const f=await setup();for(const [dest,match] of [['missing','starter route rejected'],['s-a','distinct stations']])await expect(f.run({...f.review,starters:[{...f.review.starters[0],destinationStationId:dest},f.review.starters[1]]})).rejects.toThrow(match);});
 it('does not accept duplicate or one-mode starter choices',async()=>{const f=await setup();await expect(f.run({...f.review,starters:[f.review.starters[0],f.review.starters[0]]})).rejects.toThrow();await expect(f.run({...f.review,starters:[f.review.starters[0],{...f.review.starters[0],modelId:'test-2'}]})).rejects.toThrow('diesel and electric');});
});
