import {describe,it,expect} from 'vitest';
import {createAccountingBook,applyAccountingCommand,decodeAccountingBook,inspectAccountingBook,reportAccountingPeriod,prepareAccountingBatch,accountingSnapshotHash,type AccountingBook,type AccountingSources} from '../src/rail/economy/accounting';
import {createDemandBook,reserveDemand,closeDemand,closeDemandPartial,type DemandBook} from '../src/rail/economy/demand';
import {createRevenueBook,issueRevenueTerms,settleRevenue,type RevenueBook} from '../src/rail/economy/revenue';
import {createEnergyBook,applyEnergyEvent,type EnergyBook} from '../src/rail/economy/energy';
import {createOperatingBook,applyOperatingEvent,type OperatingBook} from '../src/rail/economy/operations';
import {createIncentiveBook,applyIncentiveEvent,type IncentiveBook} from '../src/rail/economy/incentives';
import {RollingStockCatalog,type CatalogField} from '../src/rail/catalog';
import {decodeJournalEntry} from '../src/domain/models';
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
const bal=(v:Awaited<ReturnType<typeof view>>,accountId:string)=>v.balances.find(x=>x.accountId===accountId)?.debitBalanceMinor;

import {createEnergyMarket,inspectEnergyMarket,prepareMarketProcurement,marketSnapshotHash} from '../src/rail/economy/market';
// C20 fictional source fixtures only; not approved recognition/tax policy.
async function partial(){
 const {c,b}=await reserved();
 const d=closeDemandPartial(c.demand,{expectedRevision:c.demand.revision,tripId:'trip',delivery:{stopIndex:1,quantities:[{bucketId:'p',delivered:12},{bucketId:'f',delivered:5}]}});
 const r=settleRevenue(c.revenue,d,{expectedRevision:c.revenue.revision,expectedDemandRevision:d.revision,tripId:'trip',evidence:{arrivalSimS:30,passengers:[{bucketId:'p',classId:'std',paid:12,unpaid:0,refundMinor:'0'}],cargo:[{consignmentId:'cargo',deliveredKg:5,finalDestinationId:'b'}]}});
 const next=op(en({...c,demand:d,revenue:r},{type:'close',reservationId:'trip',outcome:'consumed',actual:[{unit:'mL',quantity:'40'}]}),{type:'trip',trip:{tripId:'trip',trainId:'train',departureSimS:10,arrivalSimS:30,settledAtSimS:30,stopIds:['a','b'],distanceM:1000,segments:[{edgeId:'ab',regionId:'r',trackClass:'main',distanceM:1000}],terminals:[{stopIndex:0,activity:'departure'},{stopIndex:1,activity:'arrival'}],shifts:[{shiftId:'s',employeeId:'e1',startSimS:10,endSimS:20}],loadFactorBps:10000}});
 return {c:next,b};
}
const marketRule={unit:'Wh',priceQuantity:'100',minPriceMinor:'50',meanPriceMinor:'100',maxPriceMinor:'200',initialPriceMinor:'200',reversionBps:5000,shockAmplitudeMinor:'0',contractDiscountBps:1000};
async function marketContext(){
 const c=await initial(),m=createEnergyMarket({startSimS:0,periodS:10,seed:1,maxContractDurationS:100,rules:[marketRule],procurementPolicy:{policyId:'test-only',revision:1,electricityMode:'prepaid-stock',capacityUpgrades:[{unit:'Wh',increment:'1000',maxCapacity:'3000',costMinor:'500'}],consultants:[{unit:'Wh',feeMinor:'50',durationS:20,extraDiscountBps:2000}]}},[{unit:'Wh',quantity:'1000'}]);
 const base={...c,market:m,energy:inspectEnergyMarket(m).energy},b=await create(base);
 const p=await prepareMarketProcurement(m,{availableCashMinor:'10000',ledgerRevision:b.revision},{expectedRevision:m.revision,expectedMarketSha256:await marketSnapshotHash(m),intents:[{type:'upgrade-capacity',upgradeId:'u',unit:'Wh'},{type:'hire-consultant',consultantId:'h',unit:'Wh'},{type:'prepay-electricity',contractId:'p',lotId:'wh',quantity:'100',expiresAtSimS:80}]});
 const next={...base,market:p.market,energy:p.energy};
 return {c:next,b,p};
}
const batch=async(b:AccountingBook,c:Context&{market?:{revision:number}},actions:{commandId:string;action:unknown}[])=>prepareAccountingBatch(b,c,{expectedRevision:b.revision,expectedSources:{...versions(c),...(c.market?{market:c.market.revision}:{})},openingSha256:await accountingSnapshotHash(b,c),actions});
const feeActions=[{commandId:'fee-u',action:timed('market-fee',0,{feeId:'u',kind:'capacity'})},{commandId:'fee-h',action:timed('market-fee',0,{feeId:'h',kind:'consultant'})},{commandId:'lot-wh',action:timed('buy-energy',0,{lotId:'wh'})}];
describe('C20 partial delivery and integrated financial statements',()=>{
 it('recognizes actual partial fare/cargo, actual costs and inventory once',async()=>{const {c,b}=await partial(),next=await apply(b,c,timed('settle-trip',30,{tripId:'trip'})),v=await view(next,c);expect(v.revenueMinor).toBe('1700');expect(v.operatingCostsMinor).toBe('235');expect(v.accountingProfitMinor).toBe('1465');expect(v.liquidityView.reservedCashMinor).toBe('0');expect(v.balanceSheet.totalAssetsMinor).toBe(v.balanceSheet.totalLiabilitiesAndEquityMinor);expect(v.pending.trips).toEqual([]);expect(await decodeAccountingBook(copy(next),c)).toEqual(next);await expect(apply(next,c,timed('settle-trip',30,{tripId:'trip'}))).rejects.toThrow('already recognized');});
 it('rejects a delivered claim beyond actual operating distance',async()=>{const {c,b}=await partial();const raw=copy(c.operations);const last=raw.events[raw.events.length-1];last.trip.distanceM=500;last.trip.segments[0].distanceM=500;const altered={...c,operations:raw};await expect(apply(b,altered,timed('settle-trip',30,{tripId:'trip'}))).rejects.toThrow('partial delivery exceeds');});
 it('balance sheet debt does not inflate earned profit',async()=>{const c=await initial(),b=await create(c),n=await apply(b,c,timed('borrow',0,{loanId:'loan',principalMinor:'1000',maturityS:300,interestBps:100})),v=await view(n,c);expect(v.balanceSheet).toMatchObject({cashMinor:'11000',totalAssetsMinor:'11000',totalLiabilitiesMinor:'1000',equityMinor:'10000',totalLiabilitiesAndEquityMinor:'11000'});expect(v.accountingProfitMinor).toBe('0');});
});
describe('C20 market-backed procurement batch',()=>{
 it('posts prepaid stock and two expenses once with exact trusted cash reconciliation',async()=>{const {c,b,p}=await marketContext(),n=await batch(b,c,feeActions),v=await view(n.accounting,c);expect(v.liquidityView.cashMinor).toBe(p.remainingCashMinor);expect(v.balanceSheet.energyInventoryMinor).toBe('140');expect(bal(v,'capacity-expense')).toBe('500');expect(bal(v,'consultant-expense')).toBe('50');expect(v.accountingProfitMinor).toBe('-550');expect(v.pending.marketFees).toEqual([]);expect(v.pending.energyLots).toEqual([]);expect(v.balanceSheet.totalAssetsMinor).toBe(v.balanceSheet.totalLiabilitiesAndEquityMinor);expect(await batch(b,c,feeActions)).toEqual(n);});
 it('rejects missing source and market/energy projection mismatch',async()=>{const {c,b}=await marketContext();const {market:_,...noMarket}=c;await expect(view(b,noMarket)).rejects.toThrow('market source');await expect(view(b,{...c,energy:createEnergyBook([{unit:'Wh',quantity:'1000'}])})).rejects.toThrow('projection mismatch');});
 it('requires market revision and rejects missing fee, duplicate source and changed command',async()=>{const {c,b}=await marketContext();await expect(apply(b,c,feeActions[0].action)).rejects.toThrow('STALE');await expect(batch(b,c,[{commandId:'bad',action:timed('market-fee',0,{feeId:'bad',kind:'capacity'})}])).rejects.toThrow('missing market fee');const n=await batch(b,c,feeActions);await expect(batch(n.accounting,c,[{commandId:'other',action:feeActions[0].action}])).rejects.toThrow('already recognized');await expect(batch(n.accounting,c,feeActions)).rejects.toThrow('duplicate batch');});
 it('failed last command leaves opening ledger unchanged',async()=>{const {c,b}=await marketContext();await expect(batch(b,c,[...feeActions,{commandId:'bad',action:timed('buy-energy',0,{lotId:'missing'})}])).rejects.toThrow('unknown energy lot');expect(b.revision).toBe(0);expect((await view(b,c)).liquidityView.cashMinor).toBe('10000');});
 it('restores immutable journal and rejects retroactive fee mutation',async()=>{const {c,b}=await marketContext(),n=await batch(b,c,feeActions);expect(await decodeAccountingBook(copy(n.accounting),c)).toEqual(n.accounting);const raw=copy(c.market);raw.config.procurementPolicy.capacityUpgrades[0].costMinor='501';const altered={...c,market:raw,energy:inspectEnergyMarket(raw).energy};await expect(view(n.accounting,altered)).rejects.toThrow('historical transaction evidence changed');});
});
