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
const bal=(v:Awaited<ReturnType<typeof view>>,accountId:string)=>v.balances.find(x=>x.accountId===accountId)?.debitBalanceMinor;

import {decodeGovernancePolicy,evaluateSolvency,evaluateUnlock,applyRecoveryCommand,applyGovernedAccountingCommand} from '../src/rail/economy/governance';
import {inspectAccountingTimeline} from '../src/rail/economy/accounting';
import {createEnergyMarket,applyMarketAction,inspectEnergyMarket} from '../src/rail/economy/market';
const gp=(x:Record<string,unknown>={})=>({id:'governance-v1',companyId:'co',startSimS:0,reviewPeriodS:100,gracePeriodS:20,minOperatingCashMinor:'0',minPayoffEquityMinor:'0',rescueBudgetMinor:'1000',maxRescues:2,rescueTermS:300,rescueInterestBps:0,liquidationRecoveryBps:5000,milestones:[{id:'first',metric:'completed-trips',target:1},{id:'service',metric:'service-completions',target:1},{id:'grant',metric:'subsidy-claims',target:1}],unlocks:[{id:'expansion',minCompletedTrips:1,minReliabilityBps:0,minAvailableCashMinor:'1000',minEquityMinor:'1000',requiredMilestones:['first'],fleetLimit:2}],...x});
const distress=()=>gp({minOperatingCashMinor:'9000'});
const gov=evaluateSolvency;
const recover=(b:AccountingBook,c:Context,p:unknown,action:unknown,id='recover',rev=b.revision,sourceVersions=versions(c),market?:unknown)=>applyRecoveryCommand(b,c,p,{id,expectedAccountingRevision:rev,expectedSources:sourceVersions,action},market);
const governed=(b:AccountingBook,c:Context,p:unknown,action:unknown,commandId='gov'+b.revision)=>applyGovernedAccountingCommand(b,c,p,{expectedRevision:b.revision,expectedSources:versions(c),commandId,action});
const clock=(atSimS:number)=>timed('advance',atSimS);
const loan=(principalMinor='1000',atSimS=0,maturityS=10,loanId='old',interestBps=0)=>timed('borrow',atSimS,{loanId,principalMinor,maturityS,interestBps});
const repayLoan=(amountMinor:string,atSimS:number,loanId='old')=>timed('repay',atSimS,{loanId,amountMinor});
const rescue=(principalMinor='200')=>({type:'rescue',principalMinor});
const refinance=(replacementPrincipalMinor='1000')=>({type:'refinance',loanId:'old',replacementPrincipalMinor});
const sale={type:'liquidate-train',trainId:'train'},writeoff={type:'liquidate-stock'},restart={type:'restart'};

const extension={difficulty:'easy',scenarioPolicySha256:'b'.repeat(64),rewards:[{milestoneId:'first',points:10}],recoveryOfferIds:[]};
const ext=(extra:Record<string,unknown>={})=>gp({progression:extension,...extra});
describe('C22 progression and bounded recovery compatibility',()=>{
 it('earned-only reward survives replay with no cash or profit change',async()=>{const {c,b}=await settled(),p=ext(),a=await recover(b,c,p,{type:'claim-reward',milestoneId:'first'});expect(a.governance.progression).toMatchObject({difficulty:'easy',earnedPoints:10,claimedMilestones:['first']});expect((await view(a.accounting,c)).liquidityView.cashMinor).toBe((await view(b,c)).liquidityView.cashMinor);expect(await gov(copy(a.accounting),c,p)).toEqual(a.governance);await expect(recover(a.accounting,c,p,{type:'claim-reward',milestoneId:'first'},'again')).rejects.toThrow();});
 it('unearned milestone and unknown reward fail closed',async()=>{const {c,b}=await acquired();await expect(recover(b,c,ext(),{type:'claim-reward',milestoneId:'first'})).rejects.toThrow('not earned');await expect(recover(b,c,ext(),{type:'claim-reward',milestoneId:'service'})).rejects.toThrow();});
 it('difficulty cannot be silently switched after policy binding',async()=>{const {c,b}=await settled(),a=await recover(b,c,ext(),{type:'claim-reward',milestoneId:'first'});await expect(gov(a.accounting,c,ext({progression:{...extension,difficulty:'realism'}}))).rejects.toThrow('policy binding');});
 it('ordinary offer recovery requires explicit designated offer and preserves R28 limits',async()=>{const c=await initial(),offer={offerId:'rescue',lenderId:'npc-bank',validFromSimS:0,expiresAtSimS:100,minPrincipalMinor:'100',maxPrincipalMinor:'1000',interestBps:0,termS:300,installmentPeriodS:100,earlyRepayment:'allowed',minAvailableCashMinor:'0'};let b=await createAccountingBook('10000',0,{...policy,ordinary:{offers:[offer],maxActiveLoans:2,maxReservationOverrunMinor:'100'}},c);b=await apply(b,c,timed('acquire-asset',0,{trainId:'train'}));b=await apply(b,c,timed('buy-energy',0,{lotId:'lot'}));const p=ext({minOperatingCashMinor:'9000',progression:{...extension,recoveryOfferIds:['rescue']}});await expect(recover(b,c,p,rescue())).rejects.toThrow('designated lender offer');const a=await recover(b,c,p,{...rescue(),offerId:'rescue'});expect(a.governance.stage).toBe('HEALTHY');expect(a.governance.rescueUsedMinor).toBe('200');expect((await view(a.accounting,c)).liquidityView.principalOutstandingMinor).toBe('200');});
 it('designated offer cannot be spent as ordinary finance even in healthy company',async()=>{const c=await initial(),offer={offerId:'rescue',lenderId:'npc-bank',validFromSimS:0,expiresAtSimS:100,minPrincipalMinor:'100',maxPrincipalMinor:'1000',interestBps:0,termS:300,installmentPeriodS:100,earlyRepayment:'allowed',minAvailableCashMinor:'0'};let b=await createAccountingBook('10000',0,{...policy,ordinary:{offers:[offer],maxActiveLoans:2,maxReservationOverrunMinor:'100'}},c);b=await apply(b,c,timed('acquire-asset',0,{trainId:'train'}));b=await apply(b,c,timed('buy-energy',0,{lotId:'lot'}));const p=ext({progression:{...extension,recoveryOfferIds:['rescue']}});await expect(governed(b,c,p,{...loan('200',0,300,'ordinary'),offerId:'rescue'})).rejects.toThrow('cannot be used ordinarily');});
 it('grace prohibits reward even with previously earned milestone',async()=>{const {c,b}=await settled(true),p=ext({minOperatingCashMinor:'9700',gracePeriodS:100});expect((await gov(b,c,p)).stage).toBe('GRACE');await expect(recover(b,c,p,{type:'claim-reward',milestoneId:'first'})).rejects.toThrow('reward not eligible');});
});
