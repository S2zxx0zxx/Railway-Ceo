import {describe,it,expect} from 'vitest';
import {createAccountingBook,applyAccountingCommand,inspectAccountingBook,type AccountingBook,type AccountingSources} from '../src/rail/economy/accounting';
import {createDemandBook,reserveDemand,closeDemand,type DemandBook} from '../src/rail/economy/demand';
import {createRevenueBook,issueRevenueTerms,settleRevenue,type RevenueBook} from '../src/rail/economy/revenue';
import {createEnergyBook,applyEnergyEvent,type EnergyBook} from '../src/rail/economy/energy';
import {createOperatingBook,applyOperatingEvent,type OperatingBook} from '../src/rail/economy/operations';
import {createIncentiveBook,applyIncentiveEvent,type IncentiveBook} from '../src/rail/economy/incentives';
import {RollingStockCatalog,type CatalogField} from '../src/rail/catalog';
type Context=AccountingSources&{demand:DemandBook;revenue:RevenueBook;energy:EnergyBook;operations:OperatingBook;incentives:IncentiveBook};
const fields:CatalogField[]=['name','kind','traction','gaugesMm','voltagesV','frequenciesHz','maxSpeedKmh','rangeM','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg','energyPerKm'];
const catalog=()=>RollingStockCatalog.prepare({schemaVersion:1,id:'r29-synthetic',revision:1,currency:'INR',entries:[{name:'Fictional engine',kind:'mixed-train',identity:'fictional',modelRevision:1,model:{id:'engine',traction:'diesel',gaugesMm:[1676],voltagesV:[],frequenciesHz:[],maxSpeedKmh:72,rangeM:100000,massKg:1000,capacitySeats:20,cargoCapacityKg:100,purchasePriceMinor:'1000',provenance:{sourceUrl:'urn:railway:r29-fixture',sourceId:'fictional',sourceVersion:'1',license:'original-fixture',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']}},energyPerKm:[],fieldOrigins:fields.map(field=>({field,classification:'game-balanced',evidenceId:null}))}]});
const policy={creditLimitMinor:'100000',maxInterestBps:1000,interestPeriodS:100,maxTermS:1000};
const bucket=(id:string,kind:string)=>({kind,bucket:{id,origin:'a',destination:'b',intervalStartS:0,intervalEndS:1000,total:100,available:100,reserved:0,served:0}});
const claim=(bucketId:string,requested:number)=>({bucketId,boardIndex:0,alightIndex:1,requested,outsideWeight:1,services:[{serviceId:'svc',weight:9999}]});
const opsPolicy={id:'op',trackRates:[{regionId:'r',trackClass:'main',minorPerKm:'100'}],terminalRates:[{stationId:'a',activity:'departure',chargeMinor:'10'},{stationId:'b',activity:'arrival',chargeMinor:'20'}],crewRates:[{roleId:'driver',minorPerHour:'3600'}],crew:[{employeeId:'e1',roleId:'driver'}],staff:[{employeeId:'s1',minorPerPeriod:'50'}],payrollOriginSimS:0,payrollPeriodS:100,wearRules:[{modelId:'engine',maintenanceIntervalM:1000000,agePeriodS:1000,ageIncrementBps:0,maxAgeFactorBps:10000,maxLoadFactorBps:10000,maxWornFactorBps:10000}]};
const service={intervalS:100,repairThresholdBps:3000,restoreToBps:9000,scheduledCostMinor:'100',repairMinorPerBps:'2',scheduledDurationS:20,repairBaseDurationS:10,repairSecondsPerBps:1};
const asset={purchaseMinor:'1000',residualMinor:'100',usefulLifeS:300};
const cfg=(evade=false)=>({seed:123,programs:[{program:{id:'g1',budgetMinor:'300',remainingMinor:'300',startS:0,endS:1000},serviceId:'svc',stopIds:['a','b'],unit:'passenger',rateMinor:'10'}],inspectionPolicies:[{serviceId:'svc',classId:'std',evasionBps:evade?10000:0,deterrenceBps:0,detectionBps:10000,fineMinor:'50',fineCapMinor:'30'}],marketing:{budgetMinor:'1000',halfSaturationMinor:'100',maxLiftBps:5000}});
const op=(c:Context,event:unknown):Context=>({...c,operations:applyOperatingEvent(c.catalog,c.operations,{expectedRevision:c.operations.revision,event})});
const en=(c:Context,event:unknown):Context=>({...c,energy:applyEnergyEvent(c.energy,{expectedRevision:c.energy.revision,event})});
const inc=(c:Context,event:unknown):Context=>({...c,incentives:applyIncentiveEvent(c.incentives,c.demand,c.revenue,{expectedRevision:c.incentives.revision,expectedDemandRevision:c.demand.revision,expectedRevenueRevision:c.revenue.revision,event})});
const conf={type:'configure-maintenance',trainId:'train',atSimS:0,service,asset};
const purchase={type:'purchase',lotId:'lot',energy:{unit:'mL',quantity:'100'},source:{kind:'spot',contractId:null,priceMinor:'200',priceQuantity:'100'},availableCashMinor:'10000'};
async function initial(evade=false):Promise<Context>{
 const cat=await catalog(),d=createDemandBook([bucket('p','passenger'),bucket('f','freight')]),r=createRevenueBook(),e=createEnergyBook([{unit:'mL',quantity:'1000'}]);
 const o=createOperatingBook(cat,'co',opsPolicy,[{train:{id:'train',companyId:'co',modelId:'engine',state:'IDLE',conditionBps:10000,baseId:null,routeId:null},catalogReference:cat.reference('engine'),acquiredAtSimS:0,ageAtAcquisitionS:0,odometerM:0}]);
 return en(op({catalog:cat,demand:d,revenue:r,energy:e,operations:o,incentives:createIncentiveBook(cfg(evade),d,r)},conf),purchase);
}
const versions=(c:Context)=>({demand:c.demand.revision,revenue:c.revenue.revision,energy:c.energy.revision,operations:c.operations.revision,incentives:c.incentives.revision});
const apply=(b:AccountingBook,c:Context,action:unknown,commandId='cmd'+b.revision,expectedRevision=b.revision,expectedSources=versions(c))=>applyAccountingCommand(b,c,{expectedRevision,expectedSources,commandId,action});
const view=inspectAccountingBook;
const timed=(type:string,atSimS:number,extra:Record<string,unknown>={})=>({type,atSimS,...extra});
const create=(c:Context,cash='10000')=>createAccountingBook(cash,0,policy,c);
const copy=(x:unknown):any=>JSON.parse(JSON.stringify(x));
function dispatch(c:Context,baseMinor='100'):Context{
 const d=reserveDemand(c.demand,{expectedRevision:c.demand.revision,trip:{tripId:'trip',serviceId:'svc',dispatchSimS:10,stopIds:['a','b'],capacitySeats:20,cargoCapacityKg:10,claims:[claim('p',20),claim('f',10)]}});
 const r=issueRevenueTerms(c.revenue,d,{expectedRevision:c.revenue.revision,expectedDemandRevision:d.revision,terms:{tripId:'trip',policySha256:'a'.repeat(64),segmentDistancesM:[1000],promisedDurationS:10,delayRateMinorPerSecond:'2',delayCapMinor:'15',passengers:[{bucketId:'p',classId:'std',quantity:20,policy:{baseMinor,rateMinorPerKm:'0',discountBps:0,capMinor:'1000'}}],cargo:[{bucketId:'f',consignmentId:'cargo',massKg:10,paidDistanceM:1000,rateMinorPerTonneKm:'100000',serviceFactorBps:10000}]}});
 return en({...c,demand:d,revenue:r},{type:'reserve',reservationId:'trip',requirements:[{unit:'mL',quantity:'60'}]});
}
function finish(c:Context,evade=false,released=false):Context{
 const d=closeDemand(c.demand,{expectedRevision:c.demand.revision,tripId:'trip',outcome:released?'released':'served'});
 const r=settleRevenue(c.revenue,d,{expectedRevision:c.revenue.revision,expectedDemandRevision:d.revision,tripId:'trip',evidence:released?{arrivalSimS:null,passengers:[],cargo:[]}:{arrivalSimS:30,passengers:[{bucketId:'p',classId:'std',paid:evade?0:20,unpaid:evade?20:0,refundMinor:evade?'0':'100'}],cargo:[{consignmentId:'cargo',deliveredKg:10,finalDestinationId:'b'}]}});
 const e=en({...c,demand:d,revenue:r},{type:'close',reservationId:'trip',outcome:released?'released':'consumed',actual:released?[]:[{unit:'mL',quantity:'40'}]});
 if(released)return e;
 return op(e,{type:'trip',trip:{tripId:'trip',trainId:'train',departureSimS:10,arrivalSimS:30,settledAtSimS:30,stopIds:['a','b'],distanceM:1000,segments:[{edgeId:'ab',regionId:'r',trackClass:'main',distanceM:1000}],terminals:[{stopIndex:0,activity:'departure'},{stopIndex:1,activity:'arrival'}],shifts:[{shiftId:'s',employeeId:'e1',startSimS:10,endSimS:20}],loadFactorBps:10000}});
}
const acquired=async(evade=false,cash='10000')=>{
 const c=await initial(evade);let b=await create(c,cash);
 b=await apply(b,c,timed('acquire-asset',0,{trainId:'train'}));
 b=await apply(b,c,timed('buy-energy',0,{lotId:'lot'}));
 return {c,b};
};
const reserved=async(evade=false)=>{
 const {c,b}=await acquired(evade),d=dispatch(c);
 return {c:d,b:await apply(b,d,timed('reserve-trip',10,{tripId:'trip',amountMinor:'300'}))};
};
const settled=async(evade=false)=>{
 const a=await reserved(evade),c=finish(a.c,evade);
 return {c,b:await apply(a.b,c,timed('settle-trip',30,{tripId:'trip'}))};
};

import {createInflationBook,applyInflationEvent,prepareAcquisitionQuote,resolveLockedPrice,evaluateLockedExpansion,createFictionalStockBook,createFictionalEquityBook,inspectFictionalEquityBook,decodeFictionalEquityBook,prepareCompanyEquity,valueCompany} from '../src/rail/economy/company';
import {accountingSnapshotHash,decodeAccountingBook} from '../src/rail/economy/accounting';
import {digest} from '../src/rail/routing';
const regional=()=>createInflationBook({id:'synthetic-v1',startSimS:0,periodS:100,regions:[{regionId:'east',initialIndexBps:11000,minIndexBps:8000,maxIndexBps:12000,minChangeBps:-1000,maxChangeBps:1000}]});
const equityPolicy={policyId:'fictional',companyId:'co',startSimS:0,founderId:'founder',founderShares:100,maxIssued:200,minFounderBps:5000,maxIssueDilutionBps:2500,minPayoffEquityMinor:'1000',minAvailableCashMinor:'1000',subscriptionPriceMinor:'100',minTradePriceMinor:'1',maxTradePriceMinor:'1000',npcs:[{ownerId:'npc-a',openingBudgetMinor:'3000'},{ownerId:'npc-b',openingBudgetMinor:'3000'}]};
const stock=()=>createFictionalStockBook({companyId:'co',id:'stock-fixture',startSimS:0,initialMultiplierBps:10000,minMultiplierBps:5000,maxMultiplierBps:15000,maxEventImpactBps:2000});
async function setup(p:unknown=equityPolicy){const {c,b}=await acquired();return {c:{...c,equity:createFictionalEquityBook(p)},b};}
type EqContext=Awaited<ReturnType<typeof setup>>['c'];
async function equityAction(b:AccountingBook,c:EqContext,extra:Record<string,unknown>={},st=stock()){
 return prepareCompanyEquity(b,c,st,{type:'issue',expectedRevision:c.equity.revision,expectedAccountingRevision:b.revision,expectedAccountingSha256:await accountingSnapshotHash(b,c),expectedEquitySha256:await digest(c.equity),expectedStockSha256:await digest(st),eventId:'issue1',atSimS:0,buyerId:'npc-a',shares:20,...extra});
}
describe('C21 immutable inflation acquisition and ROI candidate',()=>{
 it('catalogue base price and regional index bind exact quote; later index does not reprice',async()=>{const {c}=await acquired(),a=regional(),r=await prepareAcquisitionQuote(a,c.catalog,c.catalog.reference('engine'),{expectedRevision:0,commandId:'q',contractId:'contract',regionId:'east',atSimS:0,expiresAtSimS:300,expectedIndexVersion:0,rounding:'ceil'});expect(r.quote.locked.priceMinor).toBe('1100');expect(r.quote.catalogReference).toEqual(c.catalog.reference('engine'));const b=applyInflationEvent(r.inflation,{expectedRevision:1,commandId:'tick',event:{type:'advance',atSimS:100,changes:[{regionId:'east',changeBps:1000}]}});expect(resolveLockedPrice(b,'contract',100).priceMinor).toBe('1100');expect(()=>resolveLockedPrice(b,'contract',300)).toThrow('active window');await expect(prepareAcquisitionQuote(a,c.catalog,{...c.catalog.reference('engine'),modelRevision:2},{expectedRevision:0,commandId:'q',contractId:'contract',regionId:'east',atSimS:0,expiresAtSimS:300,expectedIndexVersion:0,rounding:'ceil'})).rejects.toThrow('stale model');});
 it('ROI uses locked capex, exact negative margin and rejects expired/duplicate locks',async()=>{const {c,b}=await acquired(),a=await prepareAcquisitionQuote(regional(),c.catalog,c.catalog.reference('engine'),{expectedRevision:0,commandId:'q',contractId:'contract',regionId:'east',atSimS:0,expiresAtSimS:100,expectedIndexVersion:0,rounding:'ceil'});const req={scenarioId:'scenario',atSimS:0,contractIds:['contract'],periods:[{durationS:100,passengerRevenueMinor:'50',freightRevenueMinor:'0',subsidyRevenueMinor:'0',operatingCashCostMinor:'100',depreciationMinor:'10'}]};const x=await evaluateLockedExpansion(b,c,a.inflation,req);expect(x.projection.scenario).toMatchObject({capexMinor:'1100',netReturnMinor:'-1150',paybackS:null});await expect(evaluateLockedExpansion(b,c,a.inflation,{...req,contractIds:['contract','contract']})).rejects.toThrow();});
});
describe('C21 source-backed fictional ownership',()=>{
 it('issuance transfers bounded NPC budget to R29 capital, not profit or revenue',async()=>{const {c,b}=await setup(),r=await equityAction(b,c),ctx={...c,equity:r.equity},v=await view(r.accounting,ctx),e=inspectFictionalEquityBook(r.equity);expect(e.shares).toMatchObject({issued:120,holdings:[{ownerId:'founder',shares:100},{ownerId:'npc-a',shares:20}]});expect(e.npcBudgets[0].availableMinor).toBe('1000');expect(v).toMatchObject({equityMinor:'12000',accountingProfitMinor:'0',revenueMinor:'0',pending:{equityIssues:[]}});expect(v.liquidityView.cashMinor).toBe('10800');expect(v.cashFlow[2].cashInMinor).toBe('2000');expect(v.balances.find(x=>x.accountId==='issued-equity')?.debitBalanceMinor).toBe('-2000');expect((await valueCompany(r.accounting,ctx,{companyId:'co',shares:null,stock:stock()})).stock?.pricePerShareMinor).toBe('100');expect(await decodeAccountingBook(copy(r.accounting),ctx)).toEqual(r.accounting);});
 it('insufficient eligibility, budget, dilution and stale basis fail closed',async()=>{const {c,b}=await setup();for(const extra of [{shares:34},{shares:31},{expectedRevision:1},{expectedStockSha256:'0'.repeat(64)},{buyerId:'missing'},{atSimS:1}])await expect(equityAction(b,c,extra)).rejects.toThrow();const x=await setup({...equityPolicy,minAvailableCashMinor:'9000'});await expect(equityAction(x.b,x.c)).rejects.toThrow('eligibility');expect(inspectFictionalEquityBook(c.equity).shares.issued).toBe(100);});
 it('secondary trade transfers shares and simulated NPC budgets, not company cash',async()=>{const {c,b}=await setup(),r=await equityAction(b,c),ctx={...c,equity:r.equity},t=await equityAction(r.accounting,ctx,{type:'trade',eventId:'trade1',buyerId:'npc-b',sellerId:'npc-a',shares:5});expect(t.accounting).toEqual(r.accounting);expect(inspectFictionalEquityBook(t.equity)).toMatchObject({shares:{issued:120,holdings:[{ownerId:'founder',shares:100},{ownerId:'npc-a',shares:15},{ownerId:'npc-b',shares:5}]},npcBudgets:[{ownerId:'npc-a',availableMinor:'1500'},{ownerId:'npc-b',availableMinor:'2500'}],companyContributionsMinor:'2000'});await expect(equityAction(r.accounting,ctx,{type:'trade',eventId:'trade2',buyerId:'npc-b',sellerId:'npc-a',shares:21})).rejects.toThrow('seller shares');});
 it('rejects duplicate issuance, missing source and historical basis mutation',async()=>{const {c,b}=await setup(),r=await equityAction(b,c),ctx={...c,equity:r.equity};await expect(equityAction(r.accounting,ctx,{shares:1})).rejects.toThrow();await expect(decodeAccountingBook(r.accounting,c)).rejects.toThrow();const bad=copy(r.equity);bad.events[0].basis.availableCashMinor='9999';await expect(decodeAccountingBook(r.accounting,{...c,equity:bad})).rejects.toThrow('basis mismatch');expect(decodeFictionalEquityBook(copy(r.equity))).toEqual(r.equity);});
 it('source revisions and authoritative share override reject forged ownership',async()=>{const {c,b}=await setup(),r=await equityAction(b,c),ctx={...c,equity:r.equity};await expect(valueCompany(r.accounting,ctx,{companyId:'co',shares:{companyId:'co',issued:1,holdings:[{ownerId:'fake',shares:1}]},stock:stock()})).rejects.toThrow('authoritative equity');await expect(applyAccountingCommand(r.accounting,ctx,{expectedRevision:r.accounting.revision,expectedSources:versions(ctx),commandId:'stale',action:{type:'advance',atSimS:0}})).rejects.toThrow('STALE');});
});
