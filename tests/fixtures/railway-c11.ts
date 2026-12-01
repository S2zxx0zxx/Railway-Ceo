import {RollingStockCatalog,type CatalogField} from '../../src/rail/catalog';
import {RailGraph} from '../../src/rail/graph';
import {pack,edge,turn,policy,diesel} from './railway-synthetic';
const fields:CatalogField[]=['name','kind','traction','gaugesMm','voltagesV','frequenciesHz','maxSpeedKmh','rangeM','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg','energyPerKm'];
export async function c11Fixture(){
 const graph=new RailGraph(pack({a:[0,0],b:[1,0],c:[1,1],d:[2,0],x:[3,0]},[edge('ab','a','b',100,10),edge('bd','b','d',100,10),edge('ac','a','c',150,100),edge('cd','c','d',150,100)],[turn('ab','bd'),turn('ac','cd')]));
 const catalog=await RollingStockCatalog.prepare({schemaVersion:1,id:'c11-test-catalog',revision:1,currency:'INR',entries:[{name:'Fictional QA model',kind:'passenger-train',identity:'fictional',modelRevision:1,model:{id:'c11-fixture',traction:'diesel',gaugesMm:[1676],voltagesV:[],frequenciesHz:[],maxSpeedKmh:100,rangeM:1000,capacitySeats:40,cargoCapacityKg:0,purchasePriceMinor:'1000',massKg:1000,provenance:{sourceUrl:'urn:railway:c11-fixture',sourceId:'synthetic-only',sourceVersion:'1',license:'original-test-fixture',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']}},energyPerKm:[{mode:'diesel',unit:'mL',quantityPerKm:'10'}],fieldOrigins:fields.map(field=>({field,classification:'game-balanced',evidenceId:null}))}]});
 const draft={routeId:'c11-draft',graphSha256:graph.graphSha256,catalog:catalog.reference('c11-fixture'),stopIds:['s-a','s-d'],objective:'distance',initialOperating:diesel,maxLabels:10000,maxWork:100000,alternativeCount:2};
 const issuance={id:'quote1',trainId:'test-train',stateVersion:3,issuedAtSimS:10,expiresAtSimS:20,configurationSha256:'b'.repeat(64),terms:{expectedRevenueMinor:'100',expectedCostMinor:'10',reserveMinor:'20',energy:[{unit:'mL',quantity:'3'}],demandBucketIds:['od2','od1'],risks:[{id:'a',reason:'Synthetic warning'}]}};
 return {graph,catalog,policy:policy(),draft,issuance};
}
