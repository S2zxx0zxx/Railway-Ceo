import type {EventRequest} from '../scheduler';
import {applyIndustryEvent,decodeIndustryBook,findIndustryShipment,industryAvailable,industryPolicy,inspectIndustry,type IndustryBook} from '../economy/industry-chain';
import {planWagonLoad} from '../economy/freight-wagon-loading';
import {decodeFeederStorage,feederPolicy,findFeederSettlement,recordFeederSettlement,type FeederStorage} from '../economy/feeder-storage';
import {orderSeriesContenders,seriesBook,seriesDeparture,seriesRequest,seriesTick,type CommercialSeries} from './commercial-series';
import {PRIVATE_FLEET_PROGRESS,fleetProgress} from '../progression/fleet-progress';
import {PRIVATE_CAPEX_INDEX,regionalCapitalIndex,indexedCapexMinor} from '../economy/region-index';
import {DIVIDEND_POLICY,DIVIDEND_PERIOD_S,dividendLimit} from '../economy/equity';
import {PRIVATE_MARKET_VALUATION,privateOperatingMultiplier} from '../economy/private-market-valuation';
import {assessGameCreditRisk,GAME_CREDIT_RISK} from '../economy/game-credit-risk';
import {projectTripContribution} from '../economy/trip-contribution';
import {PRIVATE_WEAR_LINER,canFitWearLiner} from '../economy/reliability-refit';
import {beginRailwayProfile} from '../profiling';
import { appendTrustedArray,editTrustedArray,isTrustedFrozen, trustAndFreeze } from '../authenticated-state';
import { immutableReplayCache } from '../immutable-replay';
import { DOMAIN_MAX_LIST_SIZE } from '../domain-checkpoint';
import { integer, checkedAdd, minor, energyQuantity, basisPoints } from '../../domain/units';
import { object, list, distinct, id, sha256, text, version1, nullable, enumeration, record, type Decoder, type Registry } from '../../domain/validation';
import type { SimEvent } from '../../domain/models';
import type { RailGraph } from '../graph';
import type { RollingStockCatalog } from '../catalog';
import { canonicalRequest, digest, freezeResult } from '../routing';
import { validateRouteSnapshot, createTripQuote, validateTripQuote, type QuoteEnvelope } from '../quotes';
import type { prepareMovement, MovementBook } from '../movement';
import { decodeDispatchTimetable, projectDispatchTimetable } from '../movement/timetable';
import { createScheduler, type EventTransition, type SchedulerSnapshot } from '../scheduler';
import { decodeDemandBook, reserveDemand, closeDemand, closeDemandPartial, deliveredDemandQuantity, isRelocationService, findDemandTrip, findDemandBucket, isDemandWindowOpen, recurringPassengerCohort, recurringFreightCohort, materializeDemandCohorts, type DemandBook } from '../economy/demand';
import { decodeDispatchPricing, selectDispatchPricing, validateDispatchPricing, type PricingClaim } from '../economy/fare-candidates';
import { decodeRevenueBook, issueRevenueTerms, settleRevenue, calculateFare, calculateCargoRevenue, findRevenueRecord, type RevenueBook } from '../economy/revenue';
import { bookingLoadWearBps } from '../economy/booking-load-wear';
import {decodeFreightCompartments,prepareFreightCompartments} from '../economy/freight-compartments';
import { decodeFreightLoad, freightPayloadLimitKg } from '../economy/freight-payload';
import { decodeEnergyBook, estimateEnergy, applyEnergyEvent, inspectEnergyBook, findEnergyReserveEvent, findEnergyReservation, energyActiveReservationCount, TripEnergyPlan, decodeDieselBsfcPolicy, prepareBoundDieselModel, boundDieselRequirements, decodeContinuousElectricPolicy, prepareBoundElectricModel, boundElectricRequirements, boundEnergyProgress, type EnergyBook } from '../economy/energy';
import { decodeOperatingBook, inspectOperatingBook, inspectMaintenanceAvailability, applyOperatingEvent, appendDynamicTrain, findOperatingOpening, findOperatingTrain, findOperatingMaintenance, projectOperatingAssetAt, findOperatingDisposalReceipt, findOperatingDuty, selectRestedOperatingCrew, findTrainWearLiner, findOperatingOverheadReceipt, findOperatingTripEvent, findOperatingTripReceipt, hasOperatingShiftOverlap, operatingOverheadPeriods, type OperatingBook } from '../economy/operations';
import { decodeIncentiveBook, projectInspection, applyIncentiveEvent, type IncentiveBook } from '../economy/incentives';
import { decodeAccountingBook, inspectAccountingBook, allAccountingTransactions, accountingSnapshotHash, reportAccountingPeriod, findAccountingTransaction, hasAccountingAsset, type AccountingBook } from '../economy/accounting';
import { decodeGovernancePolicy, evaluateSolvency, applyGovernedAccountingCommand, applyRecoveryCommand } from '../economy/governance';
import {prepareOrdinaryBorrow, findLiquidityReservation, countActiveLiquidityReservations, inspectLoanDefaultsAt, inspectLoanPayoffsAt, inspectLoanServicingAt} from '../economy/liquidity';
import {valueCompany, decodeFictionalStockBook, inspectFictionalStockBook, type FictionalStockBook} from '../economy/company';
import {decodeFictionalEquityBook, inspectFictionalEquityBook, appendFictionalEquityEvent, decodeIpoEligibilityPolicy, evaluateIpoEligibility, type FictionalEquityBook} from '../economy/equity';
import { decodeEnergyMarket, inspectEnergyMarket, inspectEnergyMarketAvailabilityAt, applyMarketAction, prepareMarketProcurement, marketSnapshotHash, reserveMarketTrip, settleMarketTrip, type EnergyMarketBook } from '../economy/market';

import {decodeEventWindows,projectEventWindows,decodeRivalPolicy,projectRivalRankings} from '../progression';
import {decodeLicensedRouteBook,inspectLicensedRoutes,verifyLicensedRoutes,type LicensedRouteBook} from './route-book';
import {prepareRouteLicenceQuote,prepareRouteLicencePurchase,prepareRouteMutation} from './route-management';
import {prepareFleet,fleetCommand,fleetCompletion,fleetRecord,type FleetRecord,type FleetProjectionRow} from '../fleet';
import {isPrivateRecurringPassengerAnchor} from '../guest/private-route-economy-policy';

type Movement=Awaited<ReturnType<typeof prepareMovement>>;
const fail=(s:string):never=>{throw new Error('R34: '+s);};
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const freeze=freezeResult;
// The scheduler has already fully frozen this verified snapshot. Freeze only
// the new result metadata instead of rewalking every saved receipt on return.
function freezeDispatchResult<S, T extends object>(snapshot:S,result:T){
  return Object.freeze({snapshot,...freeze(result)});
}
const positive=(v:unknown,p='positive')=>integer(v,p,1);
const limit=(v:unknown,p='limit')=>integer(v,p,1,DOMAIN_MAX_LIST_SIZE);
const factor=(v:unknown,p='factor')=>integer(v,p,1,100000);
const raw=(v:unknown)=>v;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const weight=object({serviceId:id,weight:integer});
const fare=object({baseMinor:minor,rateMinorPerKm:minor,discountBps:basisPoints,capMinor:minor});
const passengerPrice=object({kind:enumeration(['passenger']),classId:id,policy:fare});
const cargoPrice=object({kind:enumeration(['freight']),rateMinorPerTonneKm:minor,serviceFactorBps:basisPoints});
const pricing=(v:unknown,p='pricing')=>record(v,p).kind==='passenger'?passengerPrice(v,p):cargoPrice(v,p);
const claim=object({bucketId:id,boardIndex:integer,alightIndex:integer,requested:positive,outsideWeight:positive,services:distinct(list(weight,1,10000),x=>x.serviceId),pricing});
const energyFactor=object({loadFactorBps:factor,gradeFactorBps:factor,idleQuantityPerHour:energyQuantity,auxQuantityPerHour:energyQuantity,requestedRegenWh:energyQuantity,maxRegenBps:basisPoints});
const risk=object({id,reason:text(240)});
const templateShape={id,movementPlanId:id,serviceId:id,request:raw,route:raw,claims:distinct(list(claim,0,128),x=>x.bucketId),energyFactors:list(energyFactor,1,100000),expectedCostMinor:minor,reserveMinor:minor,quoteTtlS:positive,delayRateMinorPerSecond:minor,delayCapMinor:minor,risks:distinct(list(risk,0,128),x=>x.id)};
const fixedTemplate=object(templateShape);
const compartmentsTemplate=object({...templateShape,freightCompartments:decodeFreightCompartments});
const volumeTemplate=object({...templateShape,freightLoad:decodeFreightLoad});
const pricedTemplate=object({...templateShape,dynamicPricing:decodeDispatchPricing});
const pricedVolumeTemplate=object({...templateShape,freightLoad:decodeFreightLoad,dynamicPricing:decodeDispatchPricing});
type DispatchTemplate=ReturnType<typeof fixedTemplate>&Partial<Pick<ReturnType<typeof pricedVolumeTemplate>,'freightLoad'|'dynamicPricing'>>&{timetable?:ReturnType<typeof decodeDispatchTimetable>;freightCompartments?:ReturnType<typeof decodeFreightCompartments>};
const template:Decoder<DispatchTemplate>=(v,p='dispatch template')=>{
  const r=record(v,p),hasFreight=Object.hasOwn(r,'freightLoad'),hasPricing=Object.hasOwn(r,'dynamicPricing');
  const hasCompartments=Object.hasOwn(r,'freightCompartments');
  const decode=hasCompartments?compartmentsTemplate:hasPricing?(hasFreight?pricedVolumeTemplate:pricedTemplate):(hasFreight?volumeTemplate:fixedTemplate);
  if(!Object.hasOwn(r,'timetable'))return decode(v,p);
  const {timetable,...base}=r;
  return {...decode(base,p),timetable:decodeDispatchTimetable(timetable,p+'.timetable')};
};
const config=object({schemaVersion:version1,governance:decodeGovernancePolicy,templates:distinct(list(template,1,10000),x=>x.id),maxPending:(v,p)=>integer(v,p,1,100000),maxQuotes:limit,maxReceipts:limit,maxBulk:limit});
const decodeRecurringPassenger=object({schemaVersion:version1,periodS:positive,anchors:distinct(list(object({bucketId:id,total:positive}),1,1000),x=>x.bucketId)});
const decodeRecurringFreight=object({schemaVersion:version1,anchorBucketIds:distinct(list(id,1,1000),x=>x)});
const commerceServiceDefaults=object({intervalS:positive,repairThresholdBps:basisPoints,restoreToBps:basisPoints,scheduledCostMinor:minor,repairMinorPerBps:minor,scheduledDurationS:positive,repairBaseDurationS:positive,repairSecondsPerBps:integer,usefulLifeS:positive});
const commerceFields={allowBuyTrain:enumeration(['yes','no']),allowSellTrain:enumeration(['yes','no']),allowExpandYard:enumeration(['yes','no']),yardExpandCostMinor:minor,yardStepCapacity:positive,maxYardCapacity:positive,resaleRecoveryBps:basisPoints,serviceDefaults:commerceServiceDefaults};
const legacyCommerce=object(commerceFields);
const offeredCommerce=object({...commerceFields,yardOffers:distinct(list(id,1,500),x=>x)});
const commercePolicyDecoder=(value:unknown):ReturnType<typeof legacyCommerce>&{yardOffers?:string[]} =>
  Object.hasOwn(record(value,'commerce'),'yardOffers')?offeredCommerce(value):legacyCommerce(value);
const procurementUnit=enumeration(['mL','Wh','g']);
const financePurchase=object({type:enumeration(['purchase']),unit:procurementUnit,quantity:energyQuantity,contractId:nullable(id)});
const financeContractFields={type:enumeration(['contract']),unit:procurementUnit,quantity:energyQuantity,expiresAtSimS:integer};
const financeLocalContract=object(financeContractFields),financeRemoteContract=object({...financeContractFields,supplierId:id});
const financeContract=(v:unknown,p='procurement contract'):ReturnType<typeof financeLocalContract>&{supplierId?:string}=>
 Object.hasOwn(record(v,p),'supplierId')?financeRemoteContract(v,p):financeLocalContract(v,p);
const financeRepay=object({type:enumeration(['repay']),loanId:id,amountMinor:minor});
const financeRepayFull=object({type:enumeration(['repay-full','repay-due']),loanId:id});
const financePayrollPayment=object({type:enumeration(['pay-payroll-arrears']),amountMinor:minor});
const financeRescueBase={type:enumeration(['rescue']),principalMinor:minor};
const financeRefinanceBase={type:enumeration(['refinance']),loanId:id,replacementPrincipalMinor:minor};
const financeRescue=object(financeRescueBase),financeRescueOffer=object({...financeRescueBase,offerId:id});
const financeRefinance=object(financeRefinanceBase),financeRefinanceOffer=object({...financeRefinanceBase,offerId:id});
const financeBorrow=object({type:enumeration(['borrow-offer']),offerId:id,principalMinor:minor});
const financeUpgrade=object({type:enumeration(['upgrade-capacity','hire-consultant']),unit:procurementUnit});
const financePrepaid=object({type:enumeration(['prepay-electricity']),quantity:energyQuantity,expiresAtSimS:integer});
const financeHire=object({type:enumeration(['hire-staff']),employeeId:id,roleId:id});
const financeFire=object({type:enumeration(['fire-staff']),employeeId:id});
const financeReward=object({type:enumeration(['claim-reward']),milestoneId:id});
const financeStock=object({type:enumeration(['liquidate-stock','restart'])});
const financeLiquidateTrain=object({type:enumeration(['liquidate-train']),trainId:id});
const financeBuyTrain=object({type:enumeration(['buy-train']),trainId:id,modelId:id,yardId:id});
const financeFitLiner=object({type:enumeration(['fit-wear-liner']),trainId:id});
const financeSellTrain=object({type:enumeration(['sell-train']),trainId:id});
const financeExpandYard=object({type:enumeration(['expand-yard','acquire-yard']),yardId:id});
const financeDividend=object({type:enumeration(['dividend']),amountMinor:minor});
const financeIpoIssue=object({type:enumeration(['ipo-issue']),buyerId:id,shares:positive});
const financeIpoTrade=object({type:enumeration(['ipo-trade']),buyerId:id,sellerId:id,shares:positive});
const financeAction=(v:unknown,p='finance action')=>{
  switch(record(v,p).type){
    case 'purchase':return financePurchase(v,p);case 'contract':return financeContract(v,p);
    case 'borrow-offer':return financeBorrow(v,p);case 'upgrade-capacity':case 'hire-consultant':return financeUpgrade(v,p);case 'prepay-electricity':return financePrepaid(v,p);case 'hire-staff':return financeHire(v,p);case 'fire-staff':return financeFire(v,p);case 'restart':case 'liquidate-stock':return financeStock(v,p);case 'liquidate-train':return financeLiquidateTrain(v,p);case 'claim-reward':return financeReward(v,p);
    case 'repay':return financeRepay(v,p);case 'repay-due':case 'repay-full':return financeRepayFull(v,p);case 'pay-payroll-arrears':return financePayrollPayment(v,p);
    case 'rescue':return Object.hasOwn(record(v,p),'offerId')?financeRescueOffer(v,p):financeRescue(v,p);
    case 'refinance':return Object.hasOwn(record(v,p),'offerId')?financeRefinanceOffer(v,p):financeRefinance(v,p);
    case 'buy-train':return financeBuyTrain(v,p);case 'sell-train':return financeSellTrain(v,p);case 'fit-wear-liner':return financeFitLiner(v,p);case 'acquire-yard':case 'expand-yard':return financeExpandYard(v,p);
    case 'dividend':return financeDividend(v,p);case 'ipo-issue':return financeIpoIssue(v,p);case 'ipo-trade':return financeIpoTrade(v,p);
    default:return fail('unsupported finance action');
  }
};
const financeCommand=object({commandId:id,action:financeAction});
const licensedPutBase={eventId:id,type:enumeration(['create','edit']),templateId:id,expectedRouteRevision:integer,name:text(80),color:text(7,/^#[0-9a-f]{6}$/)};
const licensedPutBaseDec=object(licensedPutBase);
const licensedPutWithFares=object({...licensedPutBase,fares:distinct(list(object({classId:id,policy:fare}),1,128),x=>x.classId)});
const licensedPut=(v:unknown,p='licensed put')=>Object.hasOwn(record(v,p),'fares')?licensedPutWithFares(v,p):licensedPutBaseDec(v,p);
const licensedDelete=object({eventId:id,type:enumeration(['delete']),routeId:id,routeVersion:positive,expectedRouteRevision:integer});
const licensedAssign=object({eventId:id,type:enumeration(['assign','unassign']),routeId:id,routeVersion:positive,expectedRouteRevision:integer,trainId:id});
const rerouteCommand=object({eventId:id,type:enumeration(['reroute']),trainId:id,routeId:id,routeVersion:positive,previousRouteId:id,expectedRouteRevision:integer});
const licensedCommand=(v:unknown,p='licensed route command')=>{
 switch(record(v,p).type){case 'create':case 'edit':return licensedPut(v,p);case 'delete':return licensedDelete(v,p);case 'assign':case 'unassign':return licensedAssign(v,p);default:return fail('unsupported licensed route command');}
};
const routeCommand=(v:unknown,p='route command')=>record(v,p).type==='reroute'?rerouteCommand(v,p):licensedCommand(v,p);
const quoteRequest={quoteId:id,trainId:id,templateId:id};
const immediateQuoteInput=object(quoteRequest),futureQuoteInput=object({...quoteRequest,plannedDepartureSimS:integer});
const quoteInput=(v:unknown,p='quote request'):ReturnType<typeof immediateQuoteInput>&{plannedDepartureSimS?:number}=>
  Object.hasOwn(record(v,p),'plannedDepartureSimS')?futureQuoteInput(v,p):immediateQuoteInput(v,p);
const command=object({commandId:id,quoteId:id});
const executeInput=object({commandId:id,templateId:id,quote:(v:unknown)=>record(v,'quote') as unknown as QuoteEnvelope,quoteSha256:sha256,allocationSha256:sha256,baseVersion:integer});
const receiptFields={commandId:id,quoteId:id,templateId:id,trainId:id,tripId:id,atSimS:integer,quote:(v:unknown)=>record(v,'quote') as unknown as QuoteEnvelope,quoteSha256:sha256,allocationSha256:sha256,accountingCommandId:id};
const legacyReceipt=object(receiptFields),loadedReceipt=object({...receiptFields,payloadKg:integer});
const segmentedReceipt=object({...receiptFields,payloadKg:integer,payloadSlotsKg:list(integer,2,12)});
type PayloadWitness={payloadKg?:number;payloadSlotsKg?:readonly number[]};
const receiptDecoder=(v:unknown,p='dispatch receipt'):ReturnType<typeof legacyReceipt>&PayloadWitness=>{
  const input=record(v,p);
  return Object.hasOwn(input,'payloadSlotsKg')?segmentedReceipt(v,p):Object.hasOwn(input,'payloadKg')?loadedReceipt(v,p):legacyReceipt(v,p);
};
export type DispatchReceipt=ReturnType<typeof receiptDecoder>;
const paidDeparture=(r:DispatchReceipt)=>r.quote.plannedDepartureSimS??r.atSimS;
const activity=enumeration(['departure','arrival','transit','handling']);
const settlementPolicy=object({templateId:id,trackClasses:list(id,1,100000),terminals:distinct(list(object({stopIndex:integer,activity}),0,128),x=>JSON.stringify([x.stopIndex,x.activity])),loadFactorBps:factor,inspectionMode:enumeration(['none','configured']),checkedBps:basisPoints,collectedBps:basisPoints,refunds:distinct(list(object({classId:id,minorPerPaid:minor}),0,1024),x=>x.classId),subsidyProgramId:nullable(id)});
const lifecycleShape={schemaVersion:version1,templates:distinct(list(settlementPolicy,1,10000),x=>x.templateId),crew:distinct(list(object({trainId:id,employeeIds:distinct(list(id,0,1000),x=>x)}),1,10000),x=>x.trainId)};
const speedBand=object({maxSpeedKmh:positive,speedFactorBps:factor});
const calibratedSegment=object({edgeId:id,maxLoadFactorBps:factor,gradeFactorBps:factor,speedBands:distinct(list(speedBand,1,128),b=>b.maxSpeedKmh),maxRunningS:integer,maxIdleS:integer,idleQuantityPerHour:energyQuantity,auxQuantityPerHour:energyQuantity,maxRegenBps:basisPoints});

const boundEnergyShape={templateId:id,calibrationId:id,segments:list(calibratedSegment,1,100000)};
const legacyEnergyConfig=object(boundEnergyShape),dieselEnergyConfig=object({...boundEnergyShape,dieselBsfc:decodeDieselBsfcPolicy});
const electricEnergyConfig=object({...boundEnergyShape,electricMotion:decodeContinuousElectricPolicy});
const boundEnergyConfig=(v:unknown,p='bound energy policy'):ReturnType<typeof legacyEnergyConfig>&{dieselBsfc?:ReturnType<typeof decodeDieselBsfcPolicy>;electricMotion?:ReturnType<typeof decodeContinuousElectricPolicy>}=>{
 const r=record(v,p);
 return Object.hasOwn(r,'dieselBsfc')?dieselEnergyConfig(v,p):Object.hasOwn(r,'electricMotion')?electricEnergyConfig(v,p):legacyEnergyConfig(v,p);
};
const actualSettlementShape={partialDelivery:enumeration(['reached-stations']),energyPlans:distinct(list(boundEnergyConfig,0,10000),x=>x.templateId)};
const legacyActualSettlement=object(actualSettlementShape);
export const LOCKED_PAID_REFUNDS='locked-paid-refunds-v1' as const;
export const SALE_DATE_VALUATION='sale-date-valuation-v1' as const;
export const BOOKING_LOAD_WEAR='booking-load-wear-v1' as const;
export const PRIVATE_FUTURE_RESERVATION='commercial-advance-reservation-v1' as const;
export const PRIVATE_SCOPED_ROUTE_ASSIGNMENTS='stationary-train-assignments-v1' as const;
export const PRIVATE_FAIR_TIMETABLE='commercial-fair-window-v1' as const;
export const PRIVATE_FEEDER_STORAGE='shared-feeder-game-v1' as const;
const actualSettlement=(v:unknown,p='actual settlement'):ReturnType<typeof legacyActualSettlement>&{
  passengerRefunds?:typeof LOCKED_PAID_REFUNDS;crewRestS?:number;wearLoad?:typeof BOOKING_LOAD_WEAR;wearLiner?:typeof PRIVATE_WEAR_LINER.id;saleValuation?:typeof SALE_DATE_VALUATION;stockValuation?:typeof PRIVATE_MARKET_VALUATION;dividends?:typeof DIVIDEND_POLICY;capexIndex?:typeof PRIVATE_CAPEX_INDEX;fleetProgress?:typeof PRIVATE_FLEET_PROGRESS;
}=>{
 const {passengerRefunds,crewRestS,wearLoad,wearLiner,saleValuation,stockValuation,dividends,capexIndex,fleetProgress,...base}=record(v,p);
 // Exact decode rejects any other keys; absent policy bytes are unchanged.
 return {...legacyActualSettlement(base,p),...(passengerRefunds===undefined?{}:{passengerRefunds:enumeration([LOCKED_PAID_REFUNDS])(passengerRefunds,p+'.passengerRefunds')}),
   ...(crewRestS===undefined?{}:{crewRestS:positive(crewRestS,p+'.crewRestS')}),
   ...(wearLoad===undefined?{}:{wearLoad:enumeration([BOOKING_LOAD_WEAR])(wearLoad,p+'.wearLoad')}),
   ...(fleetProgress===undefined?{}:{fleetProgress:enumeration([PRIVATE_FLEET_PROGRESS])(fleetProgress,p+'.fleetProgress')}),
   ...(capexIndex===undefined?{}:{capexIndex:enumeration([PRIVATE_CAPEX_INDEX])(capexIndex,p+'.capexIndex')}),
   ...(dividends===undefined?{}:{dividends:enumeration([DIVIDEND_POLICY])(dividends,p+'.dividends')}),
   ...(stockValuation===undefined?{}:{stockValuation:enumeration([PRIVATE_MARKET_VALUATION])(stockValuation,p+'.stockValuation')}),
   ...(saleValuation===undefined?{}:{saleValuation:enumeration([SALE_DATE_VALUATION])(saleValuation,p+'.saleValuation')}),
   ...(wearLiner===undefined?{}:{wearLiner:enumeration([PRIVATE_WEAR_LINER.id])(wearLiner,p+'.wearLiner')})};
};
const legacyLifecycle=object(lifecycleShape),extendedLifecycle=object({...lifecycleShape,actualSettlement});
type Life=ReturnType<typeof legacyLifecycle>&{actualSettlement?:ReturnType<typeof actualSettlement>};
const lifecycleConfig=(v:unknown):Life=>Object.hasOwn(record(v,'lifecycle'),'actualSettlement')?extendedLifecycle(v):legacyLifecycle(v);
const terminalCommand=object({commandId:id,tripId:id});
const terminalEvent=object({commandId:id,tripId:id,outcome:enumeration(['settled','cancelled']),cancelEventId:nullable(id)});
const terminalReceipt=object({commandId:id,tripId:id,outcome:enumeration(['settled','cancelled']),atSimS:integer,arrivalSimS:nullable(integer),nodeId:id,phaseIndex:(v,p)=>integer(v,p,-1),distanceM:integer,accountingCommandId:id});
export type TerminalReceipt=ReturnType<typeof terminalReceipt>;
type ExtraRosterEntry={trainId:string;catalogReference:{catalogId:string;catalogRevision:number;catalogSha256:string;modelId:string;modelRevision:number};yardId:string;nodeId:string};
type Opening={demand:DemandBook;revenue:RevenueBook;energy:EnergyBook;operations:OperatingBook;incentives:IncentiveBook;accounting:AccountingBook;market:EnergyMarketBook|null;routes?:LicensedRouteBook;equity?:FictionalEquityBook;stock?:FictionalStockBook};
export type DispatchState=Opening&{industry?:IndustryBook;commercialSeries?:CommercialSeries[];feederStorage?:FeederStorage;schemaVersion:1;revision:number;movement:MovementBook;receipts:DispatchReceipt[];closures:TerminalReceipt[];fleetHistory:FleetRecord[];extraTrains?:ExtraRosterEntry[];retiredTrains?:string[];yardExtras?:Record<string,number>};
export type Offer={templateId:string;quote:QuoteEnvelope;quoteSha256:string;allocationSha256:string};
export type DispatchSnapshot=SchedulerSnapshot<DispatchState>;
type Snapshot=DispatchSnapshot;
const persistedOffer=object({templateId:id,quote:(v:unknown)=>record(v,'quote') as unknown as QuoteEnvelope,quoteSha256:sha256,allocationSha256:sha256});
// Retired terms remain in the durable request journal/dispatch receipt. This
// compact authenticated identity prevents reissuing an old ID after expiry.
const retiredQuote=object({quoteId:id,templateId:id,trainId:id,stateVersion:integer,issuedAtSimS:integer,quoteSha256:sha256});
type RetiredQuote=ReturnType<typeof retiredQuote>;
const MAX_RETIRED_QUOTES=100000;
const versionMap=(s:Opening&{feederStorage?:FeederStorage})=>({demand:s.demand.revision,revenue:s.revenue.revision,energy:s.energy.revision,operations:s.operations.revision,incentives:s.incentives.revision,...(s.routes?{routes:s.routes.revision}:{}),...(s.market?.config.procurementPolicy?{market:s.market.revision}:{}),...(s.equity?{equity:s.equity.revision}:{}),...(s.feederStorage?.history.length?{grid:s.feederStorage.history.length}:{})});
const sortedIds=(xs:readonly string[])=>[...xs].sort(cmp);
const sameSortedIds=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const allocationKey=(claims:DemandBook['trips'][number]['claims'])=>claims.map(c=>({bucketId:c.bucketId,boardIndex:c.boardIndex,alightIndex:c.alightIndex,requested:c.requested,allocated:c.allocated,unmet:c.unmet}));
const allocationSeal=(claims:DemandBook['trips'][number]['claims'],terms?:RevenueBook['records'][number]['terms'])=>
  digest(terms?{claims:allocationKey(claims),passengers:terms.passengers,cargo:terms.cargo}:allocationKey(claims));

const reason=(e:unknown)=>e instanceof Error?e.message:String(e);

class CowIdxMap<V>{
  readonly count:number;
  private readonly parent:CowIdxMap<V>|null;
  private readonly base:Map<string,V>|null;
  private readonly key:string|undefined;
  private readonly val:V|undefined;
  private readonly hasDel:boolean;
  private readonly depth:number;
  private constructor(parent:CowIdxMap<V>|null,base:Map<string,V>|null,key:string|undefined,val:V|undefined,hasDel:boolean,depth:number,count:number){
    this.parent=parent;this.base=base;this.key=key;this.val=val;this.hasDel=hasDel;this.depth=depth;this.count=count;
  }
  static empty<V>():CowIdxMap<V>{return new CowIdxMap<V>(null,new Map(),undefined,undefined,false,0,0);}
  static fromMap<V>(m:Map<string,V>):CowIdxMap<V>{return new CowIdxMap<V>(null,m,undefined,undefined,false,0,m.size);}
  get(k:string):V|undefined{
    let cur:CowIdxMap<V>|null=this;
    while(cur){
      if(cur.base)return cur.base.get(k);
      if(cur.key===k)return cur.hasDel?undefined:cur.val;
      cur=cur.parent;
    }
    return undefined;
  }
  has(k:string):boolean{return this.get(k)!==undefined;}
  set(k:string,v:V):CowIdxMap<V>{
    const exists=this.has(k);
    if(this.depth>=255){const m=this.toMap();m.set(k,v);return new CowIdxMap<V>(null,m,undefined,undefined,false,0,exists?this.count:this.count+1);}
    return new CowIdxMap<V>(this,null,k,v,false,this.depth+1,exists?this.count:this.count+1);
  }
  del(k:string):CowIdxMap<V>{
    if(!this.has(k))return this;
    if(this.depth>=255){const m=this.toMap();m.delete(k);return new CowIdxMap<V>(null,m,undefined,undefined,false,0,this.count-1);}
    return new CowIdxMap<V>(this,null,k,undefined,true,this.depth+1,this.count-1);
  }
  toMap():Map<string,V>{
    const chain:CowIdxMap<V>[]=[];let cur:CowIdxMap<V>|null=this;
    while(cur&&!cur.base){chain.push(cur);cur=cur.parent;}
    const m=new Map<string,V>(cur?.base??[]);
    for(let i=chain.length-1;i>=0;i--){const n=chain[i];if(n.key!==undefined){if(n.hasDel)m.delete(n.key);else m.set(n.key,n.val!);}}
    return m;
  }
}

function insertSorted<T>(arr:readonly T[],item:T,cmpFn:(a:T,b:T)=>number):T[]{
  let lo=0,hi=arr.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(cmpFn(arr[mid],item)<0)lo=mid+1;else hi=mid;}
  return editTrustedArray(arr,lo,0,[item]);
}

const trustedMarketEnergyPairs=new WeakMap<object,WeakSet<object>>();

/** R34 is the local authoritative command instance. Its only event queue is R32.
 * Trusted scenario configuration supplies approved estimates, OD weights, fares,
 * energy coefficients and the R33 infrastructure. User commands carry IDs only.
 * The controller serializes commands and uses a snapshot checksum CAS. Durable
 * multi-process/tab CAS, authentication and quote registry persistence are R39. */
export async function prepareDispatch(graph:RailGraph,catalog:RollingStockCatalog,movement:Movement,configInput:unknown,lifecycleInput?:unknown,fleetInput?:unknown,ipoEligibilityInput?:unknown){
  const ipoEligibilityPolicy=ipoEligibilityInput===undefined?undefined:decodeIpoEligibilityPolicy(ipoEligibilityInput);
  const {progressionEvents,progressionRivals,commerce:rawCommerce,allowDynamicFares:rawDynamicFares,recurringFreight:rawRecurringFreight,recurringPassenger:rawRecurringPassenger,futureReservationMaxS:rawFutureReservationMaxS,feederStorage:rawFeederStorage,supplierPolicySha256:rawSupplierPolicySha256,industryPolicy:rawIndustryPolicy,fairTimetable:rawFairTimetable,scopedRouteAssignments:rawScopedRouteAssignments,...baseConfig}=record(configInput,'dispatch configuration');
  const commerce=rawCommerce===undefined?null:commercePolicyDecoder(rawCommerce);
  const supplierPolicySha256=rawSupplierPolicySha256===undefined?undefined:sha256(rawSupplierPolicySha256);
  const industry=rawIndustryPolicy===undefined?undefined:industryPolicy(rawIndustryPolicy);
  const scopedRouteAssignments=rawScopedRouteAssignments===undefined?undefined:enumeration([PRIVATE_SCOPED_ROUTE_ASSIGNMENTS])(rawScopedRouteAssignments);
  const fairTimetable=rawFairTimetable===undefined?undefined:enumeration([PRIVATE_FAIR_TIMETABLE])(rawFairTimetable);
  const feeder=rawFeederStorage===undefined?undefined:feederPolicy(rawFeederStorage);
  if(feeder&&feeder.regionId!==graph.regionId)fail('feeder does not cover the verified region');
  const futureReservationMaxS=rawFutureReservationMaxS===undefined?undefined:integer(rawFutureReservationMaxS,'commercial advance reservation seconds',1,3600);
  const allowDynamicFares=rawDynamicFares===true;
  const recurringFreight=rawRecurringFreight===undefined?null:decodeRecurringFreight(rawRecurringFreight);
  recurringFreight?.anchorBucketIds.sort(cmp);
  const freightAnchors=new Set(recurringFreight?.anchorBucketIds);
  const recurringPassenger=rawRecurringPassenger===undefined?null:decodeRecurringPassenger(rawRecurringPassenger);
  recurringPassenger?.anchors.sort((a,b)=>cmp(a.bucketId,b.bucketId));
  const passengerAnchors=new Map(recurringPassenger?.anchors.map(x=>[x.bucketId,x.total]));
  if(rawDynamicFares!==undefined&&typeof rawDynamicFares!=='boolean')fail('invalid allowDynamicFares flag');
  const eventWindows=progressionEvents===undefined?null:decodeEventWindows(progressionEvents);
  if(eventWindows)for(const e of eventWindows)for(const stationId of e.stationIds)graph.station(stationId);
  const rivals=progressionRivals===undefined?null:decodeRivalPolicy(progressionRivals);
  const cfg=config(baseConfig),life=lifecycleInput===undefined?null:lifecycleConfig(lifecycleInput);
  if(passengerAnchors.size){
    const validPassenger=new Set(cfg.templates.flatMap(t=>t.claims.filter(c=>c.pricing.kind==='passenger').map(c=>c.bucketId)));
    if([...passengerAnchors.keys()].some(k=>!validPassenger.has(k)||k.startsWith('pax-cohort:')))fail('invalid recurring passenger anchors');
  }
  if(freightAnchors.size){
    const validFreight=new Set(cfg.templates.flatMap(t=>t.claims.filter(c=>c.pricing.kind==='freight').map(c=>c.bucketId)));
    if([...freightAnchors].some(k=>!validFreight.has(k)||k.startsWith('freight-cohort:')))fail('invalid recurring freight anchors');
  }
  if(life){if(cfg.maxPending<2)fail('lifecycle requires queue capacity for boundary and command');life.templates.sort((a,b)=>cmp(a.templateId,b.templateId));life.crew.sort((a,b)=>cmp(a.trainId,b.trainId));for(const c of life.crew)c.employeeIds.sort(cmp);for(const t of life.templates){t.terminals.sort((a,b)=>a.stopIndex-b.stopIndex||cmp(a.activity,b.activity));t.refunds.sort((a,b)=>cmp(a.classId,b.classId));}freeze(life);}
  if(rivals)projectRivalRankings(rivals,cfg.governance.companyId,0,rivals.startSimS);
  const fleet=fleetInput===undefined?null:prepareFleet(graph,cfg.governance.companyId,fleetInput);
  const offeredYards=new Set(commerce?.yardOffers);
  for(const yardId of offeredYards){
    if(!fleet||!commerce||BigInt(commerce.yardExpandCostMinor)<=0n||
       fleet.config.opening.some(t=>t.yardId===yardId)||fleet.config.relocations.some(r=>r.yardId===yardId))
      throw Error('Invalid yard acquisition policy');
    fleet.yard(yardId);
  }
  // A paid, non-reversible journal entry is the ownership record, including after compaction.
  const ownershipCache=new WeakMap<object,ReadonlySet<string>>();
  function acquiredYards(s:DispatchState){
    const cached=ownershipCache.get(s.accounting);
    if(cached)return cached;
    const owned=new Set<string>();
    for(const {action,commandId} of allAccountingTransactions(s.accounting)){
      if(action.type==='yard-acquisition'){
        const yard=fleet?.yard(action.yardId)??fail('Missing acquisition yard');
        if(!commerce||!offeredYards.has(action.yardId)||owned.has(action.yardId)||commandId!==action.eventId||
           action.costMinor!==capitalPrice(commerce.yardExpandCostMinor,yard.base.stationId,action.atSimS).priceMinor)
          fail('Invalid yard acquisition receipt');
        owned.add(action.yardId);
      }else if(action.type==='yard-upgrade'&&offeredYards.has(action.yardId)&&!owned.has(action.yardId)){
        fail('Yard expansion before acquisition');
      }
    }
    ownershipCache.set(s.accounting,owned);
    return owned;
  }
  const hasYard=(s:DispatchState,id:string)=>!offeredYards.has(id)||acquiredYards(s).has(id);
  if(fleet&&!life)fail('fleet requires lifecycle configuration');
  const movementDecoder=fleet?movement.decodeFleetBook:movement.decodeBook;
  const verifiedSuppliers=new WeakSet<object>();
  async function requireSupplierPolicy(m:Opening['market']){
    const config=m?.config.supplierNetwork;
    if(!config&&!supplierPolicySha256)return;
    if(config&&verifiedSuppliers.has(config))return;
    if(!config||!supplierPolicySha256||await digest(config)!==supplierPolicySha256)return fail('trusted regional supplier policy mismatch');
    verifiedSuppliers.add(config);
  }
  const src=(s:Opening&{feederStorage?:FeederStorage})=>({catalog,demand:s.demand,revenue:s.revenue,energy:s.energy,operations:s.operations,incentives:s.incentives,...(s.routes?{routes:s.routes}:{}),...(s.market?.config.procurementPolicy?{market:s.market}:{}),...(s.equity?{equity:s.equity}:{}),...(feeder&&s.feederStorage?{feeder:{policy:feeder,book:s.feederStorage}}:{})});
  const refDecoder=object({catalogId:id,catalogRevision:positive,catalogSha256:sha256,modelId:id,modelRevision:positive});
  const extraTrainDec=object({trainId:id,catalogReference:refDecoder,yardId:id,nodeId:id});
  const yardExtraListDec=list(object({yardId:id,extra:positive}),0,10000);
  const openingShape={demand:decodeDemandBook,revenue:raw,energy:decodeEnergyBook,operations:(v:unknown)=>decodeOperatingBook(catalog,v),incentives:raw,accounting:(v:unknown)=>record(v,'accounting') as unknown as AccountingBook,market:nullable(decodeEnergyMarket)};
  const legacyOpening=object(openingShape),licensedOpening=object({...openingShape,routes:decodeLicensedRouteBook});
  const decodeOptOpening=(v:unknown,baseDec:typeof legacyOpening)=>{
    const r=record(v,'opening');
    const clean={...r};
    let equity:FictionalEquityBook|undefined,stock:FictionalStockBook|undefined;
    if(Object.hasOwn(clean,'equity')){equity=decodeFictionalEquityBook(clean.equity);delete clean.equity;}
    if(Object.hasOwn(clean,'stock')){stock=decodeFictionalStockBook(clean.stock);delete clean.stock;}
    const out=baseDec(clean);
    return {...out,...(equity?{equity}:{}),...(stock?{stock}:{})};
  };
  const openingDecoder=(v:unknown)=>decodeOptOpening(v,x=>Object.hasOwn(record(x,'opening'),'routes')?licensedOpening(x):legacyOpening(x));
  function checkMarketEnergyMatch(market:EnergyMarketBook|null,energy:EnergyBook){
    if(!market)return;
    if(isTrustedFrozen(market)&&isTrustedFrozen(energy)&&trustedMarketEnergyPairs.get(market)?.has(energy))return;
    if(!same(inspectEnergyMarket(market).energy,energy))fail('market energy projection mismatch');
    if(isTrustedFrozen(market)&&isTrustedFrozen(energy)){
      let s=trustedMarketEnergyPairs.get(market);if(!s){s=new WeakSet();trustedMarketEnergyPairs.set(market,s);}
      s.add(energy);
    }
  }
  function opening(v:unknown):Opening{
    const b=openingDecoder(v),revenue=decodeRevenueBook(b.revenue,b.demand),incentives=decodeIncentiveBook(b.incentives,b.demand,revenue);
    checkMarketEnergyMatch(b.market,b.energy);
    if(life?.actualSettlement?.stockValuation===PRIVATE_MARKET_VALUATION){
      if(b.stock?.policy.id!==PRIVATE_MARKET_VALUATION||b.stock.policy.companyId!==cfg.governance.companyId||b.equity?.policy.companyId!==cfg.governance.companyId)fail('private stock policy identity mismatch');
    }
    if(life?.actualSettlement?.dividends===DIVIDEND_POLICY&&b.equity?.policy.policyId!==DIVIDEND_POLICY)fail('private dividend policy identity mismatch');
    return {...b,revenue,incentives};
  }
  type ActiveCrewSlot={tripId:string;atSimS:number;endSimS:number};
  type StateIndex={
    receiptByCmd:CowIdxMap<DispatchReceipt>;
    receiptByQuote:CowIdxMap<DispatchReceipt>;
    receiptByTrip:CowIdxMap<DispatchReceipt>;
    receiptByTrain:CowIdxMap<DispatchReceipt>;
    activeReceiptsByTrip:CowIdxMap<DispatchReceipt>;
    closureByCmd:CowIdxMap<TerminalReceipt>;
    closureByTrip:CowIdxMap<TerminalReceipt>;
    fleetByCmd:CowIdxMap<FleetRecord>;
    movementByTrip:CowIdxMap<MovementBook['trips'][number]>;
    movementTrainCount:CowIdxMap<number>;
    activeCrew:CowIdxMap<readonly ActiveCrewSlot[]>;
  };
  type InternalTrans={
    prevState:DispatchState;
    kind:'execute'|'terminal'|'phase'|'other';
    receipt?:DispatchReceipt;
    closure?:TerminalReceipt;
    phaseTripId?:string;
  };
  type VerifiedMeta={activeCount:number;hasActiveService:boolean};
  const crewByTrain=life?new Map(life.crew.map(c=>[c.trainId,c])):null;
  const crewOf=(s:Pick<DispatchState,'operations'|'extraTrains'>,trainId:string)=>{
    const fixed=crewByTrain?.get(trainId);
    if(fixed)return fixed;
    if(!life||!s.extraTrains?.length)return undefined;
    const idxTrain=s.extraTrains.findIndex(t=>t.trainId===trainId);
    if(idxTrain<0)return undefined;
    const op=s.operations.policy;
    const pool=op.crew.length?op.crew.map(c=>c.employeeId):op.workforce?inspectOperatingBook(catalog,s.operations).workforce!.employees.filter(e=>e.firedAtSimS===null&&op.workforce!.roles.some(r=>r.roleId===e.roleId&&r.kind==='crew')).map(e=>e.employeeId):[];
    if(!pool.length)return undefined;
    return {trainId,employeeIds:[pool[(life.crew.length+idxTrain)%pool.length]]};
  };
  const crewForReceipt=(s:Pick<DispatchState,'operations'|'extraTrains'>,r:DispatchReceipt)=>{
    if(!s.operations.policy.workforce?.crewRestS)return crewOf(s,r.trainId);
    const duty=findOperatingDuty(catalog,s.operations,r.tripId)??fail('missing locked crew duty');
    return {trainId:r.trainId,employeeIds:duty.members.map(x=>x.employeeId)};
  };
  const terminalPolicyMap=life?new Map(life.templates.map(t=>[t.templateId,t])):null;
  const calibratedEnergyMap=life?.actualSettlement?new Map(life.actualSettlement.energyPlans.map(x=>[x.templateId,x])):null;
  const trustedStates=new WeakMap<object,StateIndex>();
  const internalTransitions=new WeakMap<object,InternalTrans>();
  const verifiedSnapshots=new WeakSet<object>();
  const verifiedStateMeta=new WeakMap<object,VerifiedMeta>();
  type FleetState={byTrain:CowIdxMap<FleetProjectionRow>;yardOcc:CowIdxMap<number>;baseOcc:CowIdxMap<number>;lastAtSimS:number;activeJobs:number;rows?:readonly FleetProjectionRow[]};
  const fleetStateCache=new WeakMap<object,FleetState>();
  const fleetParentLinks=new WeakMap<object,{prev:DispatchState;addFleet?:FleetRecord;addReceipt?:DispatchReceipt;addClosure?:TerminalReceipt}>();

  function buildIndex(receipts:readonly DispatchReceipt[],closures:readonly TerminalReceipt[],fleetHistory:readonly FleetRecord[],mTrips:MovementBook['trips'],s?:Pick<DispatchState,'operations'|'extraTrains'>):StateIndex{
    const rCmd=new Map<string,DispatchReceipt>(),rQuote=new Map<string,DispatchReceipt>(),rTrip=new Map<string,DispatchReceipt>(),rTrain=new Map<string,DispatchReceipt>(),active=new Map<string,DispatchReceipt>();
    const cCmd=new Map<string,TerminalReceipt>(),cTrip=new Map<string,TerminalReceipt>(),fCmd=new Map<string,FleetRecord>();
    const mMap=new Map<string,MovementBook['trips'][number]>(),mTrains=new Map<string,number>();
    const crewMap=new Map<string,ActiveCrewSlot[]>();
    for(const c of closures){cCmd.set(c.commandId,c);cTrip.set(c.tripId,c);}
    for(const r of receipts){
      rCmd.set(r.commandId,r);rQuote.set(r.quoteId,r);rTrip.set(r.tripId,r);rTrain.set(r.trainId,r);
      if(!cTrip.has(r.tripId)){
        active.set(r.tripId,r);
        if(crewByTrain){
          const crew=s?crewForReceipt(s,r):crewByTrain.get(r.trainId);
          if(crew){
            const end=checkedAdd(paidDeparture(r),receiptMotion(r).durationS);
            for(const empId of crew.employeeIds){
              const arr=crewMap.get(empId)??[];
              arr.push({tripId:r.tripId,atSimS:paidDeparture(r),endSimS:end});
              crewMap.set(empId,arr);
            }
          }
        }
      }
    }
    for(const h of fleetHistory)fCmd.set(h.commandId,h);
    for(const t of mTrips){mMap.set(t.tripId,t);mTrains.set(t.trainId,(mTrains.get(t.trainId)??0)+1);}
    return {
      receiptByCmd:CowIdxMap.fromMap(rCmd),receiptByQuote:CowIdxMap.fromMap(rQuote),receiptByTrip:CowIdxMap.fromMap(rTrip),
      receiptByTrain:CowIdxMap.fromMap(rTrain),activeReceiptsByTrip:CowIdxMap.fromMap(active),
      closureByCmd:CowIdxMap.fromMap(cCmd),closureByTrip:CowIdxMap.fromMap(cTrip),fleetByCmd:CowIdxMap.fromMap(fCmd),
      movementByTrip:CowIdxMap.fromMap(mMap),movementTrainCount:CowIdxMap.fromMap(mTrains),activeCrew:CowIdxMap.fromMap(crewMap),
    };
  }
  function getIdx(s:DispatchState):StateIndex{
    let idx=trustedStates.get(s);
    if(!idx){idx=buildIndex(s.receipts,s.closures,s.fleetHistory,s.movement.trips,s);trustedStates.set(s,idx);}
    return idx;
  }
  const stateShape={schemaVersion:version1,revision:integer,movement:movementDecoder,receipts:distinct(list(receiptDecoder,0,cfg.maxReceipts),r=>r.commandId),closures:distinct(list(terminalReceipt,0,cfg.maxReceipts),r=>r.tripId),fleetHistory:list(fleetRecord,0,fleet?.config.maxHistory??0),demand:raw,revenue:raw,energy:raw,operations:raw,incentives:raw,accounting:raw,market:raw};
  const legacyState=object(stateShape),licensedState=object({...stateShape,routes:decodeLicensedRouteBook});
  const delayedMovement={...stateShape,movement:raw};
  const legacyStateWithRoster=object(delayedMovement),licensedStateWithRoster=object({...delayedMovement,routes:decodeLicensedRouteBook});
  const stateRaw=(v:unknown)=>{
    const r=record(v,'state');
    const clean={...r};
    let equity:FictionalEquityBook|undefined,stock:FictionalStockBook|undefined,extraTrains:ExtraRosterEntry[]|undefined,retiredTrains:string[]|undefined,yardExtras:Record<string,number>|undefined;
    if(Object.hasOwn(clean,'equity')){equity=decodeFictionalEquityBook(clean.equity);delete clean.equity;}
    if(Object.hasOwn(clean,'stock')){stock=decodeFictionalStockBook(clean.stock);delete clean.stock;}
    if(Object.hasOwn(clean,'extraTrains')){extraTrains=list(extraTrainDec,0,10000)(clean.extraTrains);delete clean.extraTrains;}
    if(Object.hasOwn(clean,'retiredTrains')){retiredTrains=distinct(list(id,0,10000),x=>x)(clean.retiredTrains);delete clean.retiredTrains;}
    if(Object.hasOwn(clean,'yardExtras')){
      const ye=record(clean.yardExtras,'yardExtras');
      const entries=yardExtraListDec(Object.entries(ye).map(([yardId,extra])=>({yardId,extra})));
      yardExtras=Object.fromEntries(entries.map(x=>[x.yardId,x.extra]));
      delete clean.yardExtras;
    }
    const commercialSeries=Object.hasOwn(clean,'commercialSeries')?seriesBook(clean.commercialSeries):undefined;
    delete clean.commercialSeries;
    const industryBook=industry?decodeIndustryBook(clean.industry,industry):undefined;
    if(!industry&&Object.hasOwn(clean,'industry'))fail('unexpected industry on a legacy recipe');
    delete clean.industry;
    const feederStorage=feeder?decodeFeederStorage(clean.feederStorage,feeder):undefined;
    if(!feeder&&Object.hasOwn(clean,'feederStorage'))fail('unexpected feeder storage on a legacy recipe');
    delete clean.feederStorage;
    const hasRoutes=Object.hasOwn(clean,'routes');
    const withExtra=fleet&&extraTrains?.length?extraTrains:undefined;
    const base=withExtra?(hasRoutes?licensedStateWithRoster(clean):legacyStateWithRoster(clean)):
      (hasRoutes?licensedState(clean):legacyState(clean));
    const movementBook=withExtra?movement.decodeFleetBookWithRoster(base.movement,withExtra):base.movement as MovementBook;
    return {...base,movement:movementBook,...(industryBook?{industry:industryBook}:{}),...(feederStorage?{feederStorage}:{}),...(commercialSeries?{commercialSeries}:{}),...(equity?{equity}:{}),...(stock?{stock}:{}),...(extraTrains?{extraTrains}:{}),...(retiredTrains?{retiredTrains}:{}),...(yardExtras?{yardExtras}:{})};
  };
  const decodeState:Decoder<DispatchState>=v=>{
    if(v!==null&&typeof v==='object'&&trustedStates.has(v))return v as DispatchState;
    const b=stateRaw(v),{schemaVersion,revision,movement:m,receipts,closures,fleetHistory,extraTrains,retiredTrains,yardExtras,commercialSeries,feederStorage,industry:industryBook,...books}=b;
    if(new Set(receipts.map(r=>r.quoteId)).size!==receipts.length||new Set(receipts.map(r=>r.tripId)).size!==receipts.length||(!fleet&&new Set(receipts.map(r=>r.trainId)).size!==receipts.length))fail('duplicate dispatch receipt identity');
    if(!life&&closures.length)fail('lifecycle not configured');
    const commands=[...receipts.map(r=>r.commandId),...closures.map(r=>r.commandId)];
    if(new Set(commands).size!==commands.length)fail('duplicate aggregate command ID');
    const sortedR=receipts.sort((a,b)=>cmp(a.commandId,b.commandId)),sortedC=closures.sort((a,b)=>cmp(a.tripId,b.tripId));
    const out=trustAndFreeze({schemaVersion,revision,movement:m,receipts:sortedR,closures:sortedC,fleetHistory,...(industryBook?{industry:industryBook}:{}),...(feederStorage?{feederStorage}:{}),...(commercialSeries?{commercialSeries}:{}),...(extraTrains?{extraTrains}:{}),...(retiredTrains?{retiredTrains}:{}),...(yardExtras?{yardExtras}:{}),...opening(books)}) as DispatchState;
    trustedStates.set(out,buildIndex(out.receipts,out.closures,out.fleetHistory,out.movement.trips,out));
    return out;
  };
  function deriveState(
    prev:DispatchState,
    patch:Partial<DispatchState>,
    opts:{kind:InternalTrans['kind'];addReceipt?:DispatchReceipt;addClosure?:TerminalReceipt;addFleet?:FleetRecord;phaseTripId?:string;movePut?:MovementBook['trips'][number];moveRemoveTrip?:MovementBook['trips'][number]}
  ):DispatchState{
    const prevIdx=getIdx(prev);
    let receipts=prev.receipts,closures=prev.closures,fleetHistory=prev.fleetHistory;
    let {receiptByCmd,receiptByQuote,receiptByTrip,receiptByTrain,activeReceiptsByTrip,closureByCmd,closureByTrip,fleetByCmd,movementByTrip,movementTrainCount,activeCrew}=prevIdx;
    if(opts.addReceipt){
      const r=trustAndFreeze(opts.addReceipt);
      if(receipts.length>=cfg.maxReceipts||receiptByCmd.has(r.commandId)||receiptByQuote.has(r.quoteId)||receiptByTrip.has(r.tripId)||(!fleet&&receiptByTrain.has(r.trainId))||closureByCmd.has(r.commandId))fail('duplicate or receipt limit');
      receipts=insertSorted(receipts,r,(a,b)=>cmp(a.commandId,b.commandId));
      receiptByCmd=receiptByCmd.set(r.commandId,r);
      receiptByQuote=receiptByQuote.set(r.quoteId,r);
      receiptByTrip=receiptByTrip.set(r.tripId,r);
      receiptByTrain=receiptByTrain.set(r.trainId,r);
      activeReceiptsByTrip=activeReceiptsByTrip.set(r.tripId,r);
      if(crewByTrain){
        const crew=crewForReceipt({...prev,operations:patch.operations??prev.operations},r);
        if(crew){
          const end=checkedAdd(paidDeparture(r),receiptMotion(r).durationS);
          const slot={tripId:r.tripId,atSimS:paidDeparture(r),endSimS:end};
          for(const empId of crew.employeeIds){
            const cur=activeCrew.get(empId)??[];
            activeCrew=activeCrew.set(empId,[...cur,slot]);
          }
        }
      }
    }
    if(opts.addClosure){
      const c=trustAndFreeze(opts.addClosure);
      if(closures.length>=cfg.maxReceipts||closureByCmd.has(c.commandId)||closureByTrip.has(c.tripId)||receiptByCmd.has(c.commandId))fail('duplicate terminal receipt');
      closures=insertSorted(closures,c,(a,b)=>cmp(a.tripId,b.tripId));
      closureByCmd=closureByCmd.set(c.commandId,c);
      closureByTrip=closureByTrip.set(c.tripId,c);
      const orig=activeReceiptsByTrip.get(c.tripId);
      activeReceiptsByTrip=activeReceiptsByTrip.del(c.tripId);
      if(orig&&crewByTrain){
        const crew=crewForReceipt(prev,orig);
        if(crew){
          for(const empId of crew.employeeIds){
            const cur=activeCrew.get(empId);
            if(cur){
              const filtered=cur.filter(x=>x.tripId!==c.tripId);
              activeCrew=filtered.length?activeCrew.set(empId,filtered):activeCrew.del(empId);
            }
          }
        }
      }
    }
    if(opts.addFleet){
      const f=trustAndFreeze(opts.addFleet);
      if(fleetHistory.length>=(fleet?.config.maxHistory??0))fail('fleet history limit');
      fleetHistory=appendTrustedArray(fleetHistory,[f]) as FleetRecord[];
      fleetByCmd=fleetByCmd.set(f.commandId,f);
    }
    if(opts.movePut){
      const t=opts.movePut,existed=movementByTrip.has(t.tripId);
      movementByTrip=movementByTrip.set(t.tripId,t);
      if(!existed)movementTrainCount=movementTrainCount.set(t.trainId,(movementTrainCount.get(t.trainId)??0)+1);
    }
    if(opts.moveRemoveTrip){
      const t=opts.moveRemoveTrip;
      if(movementByTrip.has(t.tripId)){
        movementByTrip=movementByTrip.del(t.tripId);
        const cnt=movementTrainCount.get(t.trainId)??1;
        movementTrainCount=cnt<=1?movementTrainCount.del(t.trainId):movementTrainCount.set(t.trainId,cnt-1);
      }
    }
    const next=trustAndFreeze({
      ...prev,
      ...patch,
      receipts,closures,fleetHistory,
    }) as DispatchState;
    checkMarketEnergyMatch(next.market,next.energy);
    trustedStates.set(next,{receiptByCmd,receiptByQuote,receiptByTrip,receiptByTrain,activeReceiptsByTrip,closureByCmd,closureByTrip,fleetByCmd,movementByTrip,movementTrainCount,activeCrew});
    internalTransitions.set(next,{prevState:prev,kind:opts.kind,receipt:opts.addReceipt,closure:opts.addClosure,phaseTripId:opts.phaseTripId});
    if(fleet)fleetParentLinks.set(next,{prev,addFleet:opts.addFleet,addReceipt:opts.addReceipt,addClosure:opts.addClosure});
    return next;
  }
  const compartmentAuthorities=new Map<string,ReturnType<typeof prepareFreightCompartments>>();
  const movementById=new Map(movement.plans.map(p=>[p.id,p]));
  const plans=await Promise.all(cfg.templates.map(async t=>{
    const q=canonicalRequest(t.request),r=await validateRouteSnapshot(graph,q,t.route);
    const m=movementById.get(t.movementPlanId)??fail('unknown movement plan');
    if(m.routeId!==r.route.id||m.routeSha256!==await digest(r)||m.profileSha256!==q.trainProfileSha256||m.policySha256!==q.policySha256||m.catalogSha256!==catalog.sha256)fail('movement and route identity mismatch');
    const ref=catalog.reference(m.modelId),model=catalog.resolve(ref).model;
    if(BigInt(t.reserveMinor)<BigInt(t.expectedCostMinor))fail('configured reserve below expected cost');
    t.claims.sort((a,b)=>cmp(a.bucketId,b.bucketId));t.risks.sort((a,b)=>cmp(a.id,b.id));
    for(const c of t.claims)c.services.sort((a,b)=>cmp(a.serviceId,b.serviceId));
    if(t.energyFactors.length!==r.steps.length)fail('explicit energy factors required for every route edge');
    const segments:number[]=[];let distance=0,stop=1;
    for(const s of r.steps){distance=checkedAdd(distance,s.distanceM);if(s.to===r.stopAnchors[stop]){segments.push(distance);distance=0;stop++;}}
    if(distance!==0||segments.length!==r.route.stopIds.length-1)fail('route OD distance mismatch');
    let idle=0,step=0;
    const energyInputs=m.phases.flatMap(p=>{
      if(p.kind!=='MOVE'){idle=checkedAdd(idle,p.endS-p.startS);return [];}
      const s=r.steps[step],f=t.energyFactors[step++];
      if(!s||!f||s.edgeId!==p.edgeId||s.distanceM!==p.distanceM)fail('movement energy segment mismatch');
      const out={...f,mode:s.operating.mode,distanceM:p.distanceM,runningS:p.runningUs===undefined?p.endS-p.startS:Math.ceil(p.runningUs/1_000_000),idleS:idle,...(p.runningUs===undefined?{}:{runningUs:p.runningUs,speedFactorBps:10000})};idle=0;return [out];
    });
    if(idle||step!==r.steps.length)fail('incomplete energy path');
    const energyPolicy=calibratedEnergyMap?.get(t.id);
    const diesel=energyPolicy?.dieselBsfc?prepareBoundDieselModel(energyPolicy.dieselBsfc,terminalPolicyMap!.get(t.id)?.loadFactorBps??fail('missing diesel lifecycle policy'),movement.preciseWheelWork(m.id)):undefined;
    if(diesel&&(!energyPolicy||diesel.policy.modelId!==ref.modelId||energyPolicy.segments.length!==energyInputs.length||
      energyInputs.some((e,i)=>e.mode!=='diesel'||e.idleS>energyPolicy.segments[i].maxIdleS||
        e.runningS>energyPolicy.segments[i].maxRunningS||e.runningUs!==diesel.rows[i].runningUs)))fail('incompatible bound diesel timing or traction policy');
    const electric=energyPolicy?.electricMotion?prepareBoundElectricModel(energyPolicy.electricMotion,terminalPolicyMap!.get(t.id)?.loadFactorBps??fail('missing electric lifecycle policy'),movement.preciseWheelWork(m.id)):undefined;
    if(electric&&(!energyPolicy||electric.policy.modelId!==ref.modelId||energyPolicy.segments.length!==energyInputs.length||
      energyInputs.some((e,i)=>e.mode!=='electric'||e.idleS>energyPolicy.segments[i].maxIdleS||
        e.runningS>energyPolicy.segments[i].maxRunningS||e.runningUs!==electric.rows[i].runningUs||
        energyPolicy.segments[i].maxRegenBps!==0)))fail('incompatible bound electric timing or traction policy');
    const requirements=electric?boundElectricRequirements(electric,energyPolicy!.segments.map(s=>s.maxIdleS)):diesel?boundDieselRequirements(diesel,energyPolicy!.segments.map(s=>s.maxIdleS)):estimateEnergy(catalog,ref,energyInputs).energy;
    if(t.freightLoad&&!t.claims.some(c=>c.pricing.kind==='freight'))fail('freight load requires configured freight claims');
    const compartments=t.freightCompartments?prepareFreightCompartments(t.freightCompartments,model):undefined;
    if(compartments){
      if(m.payloadSegmentCount===undefined||t.claims.length!==t.freightCompartments!.assignments.length||
        t.claims.some(c=>c.pricing.kind!=='freight'||!t.freightCompartments!.assignments.some(a=>a.bucketId===c.bucketId)))
        fail('mixed freight requires exact segmented modelling and declared freight bookings');
      for(const part of t.freightCompartments!.assignments)for(const g of part.wagons.groups){
        const entry=catalog.entry(g.wagonModelId);
        if('energyPerKm' in entry||entry.model.capacitySeats!==0||entry.model.massKg!==g.tareKg||entry.model.cargoCapacityKg!==g.vehiclePayloadKg)
          fail('mixed freight wagon differs from authoritative rolling stock');
      }
      compartmentAuthorities.set(t.id,compartments);
    }
    const cargoCapacityKg=compartments?.capacityKg??(t.freightLoad?freightPayloadLimitKg(model.cargoCapacityKg,t.freightLoad):model.cargoCapacityKg);
    if(t.freightLoad?.wagons&&t.freightLoad.wagons.consistTareKg!==model.massKg)fail('wagon payload tare differs from the traction model');
    if(m.payloadCapacityKg!==undefined&&(!(diesel||electric)||m.payloadCapacityKg!==85*model.capacitySeats+cargoCapacityKg||
      (m.payloadSegmentCount===undefined?t.claims.some(c=>c.boardIndex!==0||c.alightIndex!==segments.length):
        m.payloadSegmentCount!==segments.length||t.claims.some(c=>c.boardIndex>=c.alightIndex||c.alightIndex>segments.length))))
      fail('loaded dispatch requires precise energy and an exact booking capacity');
    const {request:_,route:__,...settings}=t;
    return {settings,request:q,route:r,movement:m,reference:ref,capacitySeats:model.capacitySeats,cargoCapacityKg,segments,requirements,energyInputs,diesel,electric};
  }));
  const pricingClaims=(p:typeof plans[number],refunds:readonly {classId:string;minorPerPaid:string}[]=[]):PricingClaim[]=>p.settings.claims.map(c=>{
    const price=c.pricing;
    return {bucketId:c.bucketId,kind:price.kind,requested:c.requested,
      distanceM:p.segments.slice(c.boardIndex,c.alightIndex).reduce((n,x)=>checkedAdd(n,x),0),
      ...(price.kind==='passenger'?{configuredPassengerRefundMinor:refunds.find(x=>x.classId===price.classId)?.minorPerPaid}:{}),
    };
  });
  plans.sort((a,b)=>cmp(a.settings.id,b.settings.id));freeze(plans);
  const planMap=new Map(plans.map(p=>[p.settings.id,p]));
  const plan=(key:string)=>planMap.get(key)??fail('unknown dispatch template');
  function industrialMaterial(p:ReturnType<typeof plan>){
    if(!industry)return null;
    const line=p.route.route.id,freight=p.settings.freightLoad;
    const isMineral=line==='dhn-tata-coal',isSteel=line==='tata-bsp-steel';
    if(!isMineral&&!isSteel)return null;
    const stops=p.route.route.stopIds;
    if(freight?.commodityId!==(isMineral?'mineral-bulk':'steel-load')||
      stops[0]!==(isMineral?'s-dhn':'s-tata')||stops.at(-1)!==(isMineral?'s-tata':'s-bsp')||
      p.settings.claims.filter(c=>c.pricing.kind==='freight').length!==1)fail('invalid industry corridor mapping');
    return isMineral?'mineral' as const:'steel' as const;
  }
  function effectiveMovement(p:ReturnType<typeof plan>,{payloadKg,payloadSlotsKg}:PayloadWitness){
    if(p.movement.payloadCapacityKg===undefined){
      if(payloadKg!==undefined||payloadSlotsKg!==undefined)fail('unexpected locked movement payload');
      return p.movement;
    }
    if(payloadKg===undefined)return fail('missing locked movement payload');
    if(p.movement.payloadSegmentCount!==undefined){
      if(!payloadSlotsKg||payloadSlotsKg.length!==p.movement.payloadSegmentCount||Math.max(...payloadSlotsKg)!==payloadKg)
        return fail('missing or inconsistent station payload witness');
      return movement.segmentPayloadPlan(p.movement.id,payloadSlotsKg);
    }
    if(payloadSlotsKg!==undefined)return fail('unexpected station payload witness');
    return movement.payloadPlan(p.movement.id,payloadKg);
  }
  function receiptMotion(r:DispatchReceipt){
    return effectiveMovement(plan(r.templateId),r);
  }
  function bookedCompartmentLoads(p:ReturnType<typeof plan>,book:DemandBook,tripId:string,at:number){
    const compartments=compartmentAuthorities.get(p.settings.id);
    if(!compartments||!p.settings.freightCompartments)return null;
    const booked=findDemandTrip(book,tripId)??fail('missing mixed freight booking');
    const definitions=p.settings.freightCompartments.assignments.map(x=>({anchor:x.bucketId,bucketId:demandCohort(book,x.bucketId,at)?.row.bucket.id??x.bucketId}));
    for(const claim of booked.claims)if(!definitions.some(x=>x.bucketId===claim.bucketId))fail('booking has no authorized freight compartment');
    return definitions.map(x=>compartments.project(x.anchor,booked.claims.find(c=>c.bucketId===x.bucketId)?.allocated??0));
  }
  function actualBookedPayload(p:ReturnType<typeof plan>,book:DemandBook,tripId:string,at:number):PayloadWitness{
    if(p.movement.payloadCapacityKg===undefined)return {};
    const booked=findDemandTrip(book,tripId)??fail('missing movement payload booking');
    bookedCompartmentLoads(p,book,tripId,at);
    const count=p.movement.payloadSegmentCount??1;
    const cargo:bigint[]=Array(count).fill(0n),passenger:bigint[]=Array(count).fill(0n);
    for(const c of booked.claims){
      const row=findDemandBucket(book,c.bucketId)??fail('missing movement demand bucket');
      const slots=row.kind==='passenger'?passenger:cargo;
      const amount=BigInt(c.allocated)*(row.kind==='passenger'?85n:1n);
      const from=count===1?0:c.boardIndex,to=count===1?1:c.alightIndex;
      if(from>=to||to>count)fail('invalid locked OD load interval');
      for(let i=from;i<to;i++)slots[i]+=amount;
    }
    const load=p.settings.freightLoad;
    const slots=cargo.map((kg,i)=>{
      if(load?.wagons)planWagonLoad(load.wagons,load.bulkDensityGPerM3,integer(Number(kg),'booked cargo kg',0,p.cargoCapacityKg));
      return integer(Number(kg+passenger[i]),'booked total kg',0,p.movement.payloadCapacityKg);
    });
    return {payloadKg:Math.max(...slots),...(count>1?{payloadSlotsKg:slots}:{})};
  }
  function actualPlan(p:ReturnType<typeof plan>,witness:PayloadWitness){
    return witness.payloadKg===undefined&&witness.payloadSlotsKg===undefined?p:{...p,movement:effectiveMovement(p,witness)};
  }
  const terminalPolicy=(key:string)=>terminalPolicyMap?.get(key)??fail('missing lifecycle template');
  // Only timetable windows and passenger balances depend on the clock.
  // The remaining projected plan fields are immutable within one recipe.
  const describePlan=(p:typeof plans[number])=>freeze({id:p.settings.id,serviceId:p.settings.serviceId,modelId:p.reference.modelId,origin:p.movement.origin,destination:p.movement.destination,route:p.route.route,stations:p.route.route.stopIds.map(id=>({id,name:graph.station(id).name})),durationS:p.movement.durationS,
        dwellS:p.movement.phases.reduce((n,f)=>n+(f.kind==='DWELL'?f.endS-f.startS:0),0),
        runningS:p.movement.phases.reduce((n,f)=>n+(f.kind==='MOVE'?f.endS-f.startS:0),0),
        ...(p.request.policy.edgeSpeedCaps?.length?{operatingCapKmh:p.request.policy.edgeSpeedCaps[0].maxSpeedKmh}:{}),
        peakLimitKmh:p.movement.phases.reduce((n,f)=>Math.max(n,f.speedLimitKmh),0),
        relocationYardId:fleet?.destination(p.settings.id)??null,claims:p.settings.claims,...(p.settings.freightCompartments?{freightCompartments:p.settings.freightCompartments.assignments.map(({bucketId,commodityId})=>({bucketId,commodityId}))}:{}),requirements:p.requirements,risks:p.settings.risks,inferences:p.route.inferences,inspection:life?terminalPolicy(p.settings.id):null});
  let staticTemplates:ReturnType<typeof describePlan>[]|undefined;

  const locksPaidRefunds=life?.actualSettlement?.passengerRefunds===LOCKED_PAID_REFUNDS;
  function tripWearLoad(p:ReturnType<typeof plan>,ops:DispatchState['operations'],demand:DemandBook,tripId:string,distanceM:number){
    if(life?.actualSettlement?.wearLoad!==BOOKING_LOAD_WEAR)return terminalPolicy(p.settings.id).loadFactorBps;
    const booking=findDemandTrip(demand,tripId)??fail('missing wear booking');
    const max=ops.policy.wearRules.find(r=>r.modelId===p.reference.modelId)?.maxLoadFactorBps??fail('missing load wear rule');
    const claims=booking.claims.map(c=>{
      const row=findDemandBucket(demand,c.bucketId)??fail('missing wear demand bucket');
      return {boardIndex:c.boardIndex,alightIndex:c.alightIndex,kg:BigInt(c.allocated)*(row.kind==='passenger'?85n:1n)};
    });
    return bookingLoadWearBps({segmentsM:p.segments,traversedM:distanceM,claims,
      designKg:85n*BigInt(p.capacitySeats)+BigInt(p.cargoCapacityKg),maxLoadBps:max});
  }
  function lockedRefundPolicy(templateId:string,classId:string,quantity:number,lockedUnitFare:string){
    const rule=terminalPolicy(templateId).refunds.find(x=>x.classId===classId)??fail('missing refund policy');
    const fare=BigInt(lockedUnitFare),rate=BigInt(rule.minorPerPaid);
    return {refundBps:10000,capMinor:minor(String((fare<rate?fare:rate)*BigInt(quantity)))};
  }
  function lockedRefundAmount(term:{quantity:number;refundPolicy?:{refundBps:number;capMinor:string}},paid:number){
    const policy=term.refundPolicy??fail('missing locked refund terms');
    // Cap was locked per paid ticket times booked quantity, with no rounding
    // at booking. Undelivered and unpaid bookings have no realized refunds.
    const booked=BigInt(term.quantity),cap=BigInt(policy.capMinor);
    if(policy.refundBps!==10000||cap%booked!==0n)fail('invalid locked per-ticket refund');
    return minor(String((cap/booked)*BigInt(paid)));
  }
  if(life?.actualSettlement?.energyPlans.some(x=>!planMap.has(x.templateId)))fail('unknown calibrated energy template');
  if(life){
    if(life.templates.length!==plans.length)fail('lifecycle template coverage mismatch');
    for(const p of plans){
      const t=terminalPolicy(p.settings.id);
      if(t.trackClasses.length!==p.route.steps.length)fail('track class coverage mismatch');
      if(t.terminals.some(x=>x.stopIndex>=p.route.route.stopIds.length))fail('terminal stop outside route');
      if(t.inspectionMode==='none'&&(t.checkedBps!==0||t.collectedBps!==0))fail('inspection disabled but inspection fractions set');
      const classes=new Set(p.settings.claims.flatMap(c=>c.pricing.kind==='passenger'?[c.pricing.classId]:[]));
      if(t.refunds.length!==classes.size||t.refunds.some(x=>!classes.has(x.classId)))fail('explicit refund policy required per fare class');
    }
  }
  if(fleet){
    for(const x of fleet.config.relocations){
      const p=plan(x.templateId),tp=terminalPolicy(x.templateId);
      if(!isRelocationService(p.settings.serviceId)||p.settings.claims.length||p.movement.destination!==fleet.yard(x.yardId).nodeId||tp.subsidyProgramId!==null||tp.inspectionMode!=='none'||p.settings.delayRateMinorPerSecond!=='0'||p.settings.delayCapMinor!=='0')fail('invalid relocation template');
    }
  }
  for(const p of plans){
    const relocation=fleet?.destination(p.settings.id)??null;
    if(relocation===null?(isRelocationService(p.settings.serviceId)||!p.settings.claims.length):!isRelocationService(p.settings.serviceId))fail('invalid commercial or relocation demand policy');
  }
  function getFleetState(s:DispatchState):FleetState{
    if(!fleet)throw Error('R36: fleet not configured');
    const cached=fleetStateCache.get(s);
    if(cached)return cached;
    const parent=fleetParentLinks.get(s);
    if(parent&&s.extraTrains===parent.prev.extraTrains&&s.retiredTrains===parent.prev.retiredTrains){
      const pState=getFleetState(parent.prev);
      const e=parent.addFleet;
      if(!e){
        fleetStateCache.set(s,pState);
        fleetParentLinks.delete(s);
        return pState;
      }
      if(e.atSimS<pState.lastAtSimS||getIdx(parent.prev).fleetByCmd.has(e.commandId))throw Error('R36: fleet history order or duplicate command');
      const r=pState.byTrain.get(e.trainId);
      if(!r)throw Error('R36: unknown fleet train');
      let {byTrain,yardOcc,baseOcc,activeJobs}=pState;
      const incYard=(yardId:string)=>{
        const y=fleet.yard(yardId),yc=yardOcc.get(yardId)??0,bc=baseOcc.get(y.base.id)??0;
        const yCap=y.yard.capacity+(s.yardExtras?.[yardId]??0);
        let bExtra=0;if(s.yardExtras)for(const z of fleet.config.yards)if(z.baseId===y.base.id)bExtra+=s.yardExtras[z.id]??0;
        if(yc>=yCap)throw Error('R36: yard capacity exhausted');
        if(bc>=y.base.capacity+bExtra)throw Error('R36: base capacity exhausted');
        yardOcc=yardOcc.set(yardId,yc+1);baseOcc=baseOcc.set(y.base.id,bc+1);
        return y;
      };
      const decYard=(yardId:string|null)=>{
        if(yardId===null)return;
        const y=fleet.yard(yardId);
        yardOcc=yardOcc.set(yardId,(yardOcc.get(yardId)??1)-1);
        baseOcc=baseOcc.set(y.base.id,(baseOcc.get(y.base.id)??1)-1);
      };
      let nextRow:FleetProjectionRow;
      if(e.kind==='dispatch'){
        const t=parent.addReceipt;
        if(!t||t.commandId!==e.commandId||t.tripId!==e.tripId)throw Error('R36: missing dispatch evidence');
        const p=plan(t.templateId);
        if(t.trainId!==r.trainId||t.atSimS!==e.atSimS||p.movement.origin!==r.nodeId||r.tripId||r.jobId||!['IDLE','ASSIGNED'].includes(r.state)||r.yardId!==null||e.jobId!==null||e.yardId!==fleet.destination(t.templateId))throw Error('R36: invalid fleet dispatch');
        if(e.yardId!==null)incYard(e.yardId);
        nextRow={...r,inboundYardId:e.yardId,tripId:t.tripId,routeId:p.movement.routeId,state:'RESERVED'};
      }else if(e.kind==='close'){
        const c=parent.addClosure;
        if(!c||c.commandId!==e.commandId||c.tripId!==e.tripId)throw Error('R36: missing terminal evidence');
        if(r.tripId!==c.tripId||c.atSimS!==e.atSimS||e.jobId!==null)throw Error('R36: invalid terminal fleet transition');
        const dest=r.inboundYardId;
        if(e.yardId!==(c.outcome==='settled'?dest:null))throw Error('R36: terminal yard mismatch');
        if(e.yardId!==null&&fleet.yard(e.yardId).nodeId!==c.nodeId)throw Error('R36: relocation did not reach authorized base');
        if(e.yardId===null&&dest!==null)decYard(dest);
        nextRow={...r,nodeId:c.nodeId,state:e.yardId===null?'IDLE':'PARKED',yardId:e.yardId,inboundYardId:null,tripId:null,routeId:null};
      }else{
        if(r.tripId||r.inboundYardId||e.tripId!==null)throw Error('R36: train active or inbound');
        if(e.kind==='park'){
          if(!['IDLE','ASSIGNED'].includes(r.state)||r.yardId!==null||r.jobId||e.yardId===null||e.jobId!==null)throw Error('R36: invalid parking transition');
          const y=incYard(e.yardId);
          if(r.nodeId!==y.nodeId)throw Error('R36: parking requires actual base location');
          nextRow={...r,yardId:e.yardId,state:'PARKED',routeId:null};
        }else if(e.kind==='unpark'){
          if(r.state!=='PARKED'||r.yardId===null||r.jobId||e.yardId!==null||e.jobId!==null)throw Error('R36: invalid unpark transition');
          decYard(r.yardId);
          nextRow={...r,yardId:null,state:'IDLE',routeId:null};
        }else if(e.kind==='service'){
          const activeJob=findOperatingMaintenance(catalog,s.operations,e.trainId)?.activeJob;
          if(!activeJob||r.state!=='PARKED'||r.yardId===null||r.jobId||e.yardId!==r.yardId||activeJob.job.id!==e.jobId||activeJob.job.startS!==e.atSimS)throw Error('R36: invalid service transition');
          nextRow={...r,state:'SERVICE',jobId:e.jobId};
          activeJobs++;
        }else{
          const maint=findOperatingMaintenance(catalog,s.operations,e.trainId);
          if(!maint||maint.activeJob!==null||r.state!=='SERVICE'||r.jobId!==e.jobId||e.yardId!==r.yardId)throw Error('R36: invalid service completion');
          nextRow={...r,state:'PARKED',jobId:null};
          activeJobs=Math.max(0,activeJobs-1);
        }
      }
      byTrain=byTrain.set(r.trainId,nextRow);
      const nextState:FleetState={byTrain,yardOcc,baseOcc,lastAtSimS:e.atSimS,activeJobs};
      if(isTrustedFrozen(s)){fleetStateCache.set(s,nextState);fleetParentLinks.delete(s);}
      return nextState;
    }
    const fullRoster=s.extraTrains?.length?[...movement.roster,...s.extraTrains.map(e=>({trainId:e.trainId,nodeId:e.nodeId,reference:catalog.reference(e.catalogReference.modelId)}))]:movement.roster;
    if(s.operations.opening.length!==fullRoster.length)fail('fleet roster mismatch');
    const starts=fullRoster.map(r=>{
      const own=findOperatingOpening(catalog,s.operations,r.trainId)??fail('missing owned roster train');
      if(!same(own.catalogReference,r.reference)||own.train.companyId!==cfg.governance.companyId)fail('fleet opening model/company mismatch');
      return {trainId:r.trainId,nodeId:r.nodeId,state:own.train.state,baseId:own.train.baseId,routeId:own.train.routeId};
    });
    const op=inspectOperatingBook(catalog,s.operations);
    const completeByJob=new Map<string,number>();
    for(const y of op.receipts)if(y.type==='service-complete')completeByJob.set(y.jobId,y.completedAtSimS);
    const jobs=[];
    let activeJobs=0;
    for(const x of op.receipts)if(x.type==='service-start'){const done=completeByJob.get(x.job.id)??null;if(done===null)activeJobs++;jobs.push({jobId:x.job.id,trainId:x.job.trainId,startS:x.job.startS,endS:x.job.endS,completedAtSimS:done});}
    const liquidated=new Set<string>();
    if(s.retiredTrains?.length){
      const retired=new Set(s.retiredTrains),disposed=new Set<string>();
      for(const {commandId,action} of allAccountingTransactions(s.accounting)){
        if(action.type==='disposal'&&retired.has(action.trainId)){
          disposed.add(action.trainId);
          if(commandId.startsWith('r31:train:'))liquidated.add(action.trainId);
        }
      }
      if(disposed.size!==retired.size)fail('retired train missing disposal evidence');
    }
    const rows=fleet.project(starts,s.fleetHistory,s.receipts.map(r=>({...r,origin:plan(r.templateId).movement.origin,routeId:plan(r.templateId).movement.routeId})),s.closures,jobs,s.extraTrains||s.retiredTrains||s.yardExtras?{extra:s.extraTrains,retired:s.retiredTrains,liquidated,yardExtras:s.yardExtras}:undefined);
    const byTrainMap=new Map<string,FleetProjectionRow>();
    const yOcc=new Map<string,number>(),bOcc=new Map<string,number>();
    for(const row of rows){
      byTrainMap.set(row.trainId,row);
      if(row.state==='OUT_OF_SERVICE')continue;
      const held=row.yardId??row.inboundYardId;
      if(held!==null){
        yOcc.set(held,(yOcc.get(held)??0)+1);
        const y=fleet.yard(held);
        bOcc.set(y.base.id,(bOcc.get(y.base.id)??0)+1);
      }
    }
    const lastAtSimS=s.fleetHistory.length?s.fleetHistory[s.fleetHistory.length-1].atSimS:-1;
    const stateObj:FleetState={byTrain:CowIdxMap.fromMap(byTrainMap),yardOcc:CowIdxMap.fromMap(yOcc),baseOcc:CowIdxMap.fromMap(bOcc),lastAtSimS,activeJobs,rows};
    if(isTrustedFrozen(s))fleetStateCache.set(s,stateObj);
    return stateObj;
  }
  function projectFleet(s:DispatchState){
    const st=getFleetState(s);
    if(!st.rows){
      const rows=s.extraTrains?.length?[...movement.roster,...s.extraTrains].map(r=>st.byTrain.get(r.trainId)!):movement.roster.map(r=>st.byTrain.get(r.trainId)!);
      st.rows=freeze(rows);
    }
    return st.rows;
  }
  const fleetRow=(s:DispatchState,trainId:string)=>getFleetState(s).byTrain.get(trainId)??fail('unknown fleet train');
  const fleetCheckCapacity=(s:DispatchState,yardId:string)=>{
    if(!fleet)throw Error('R36: fleet not configured');
    if(!hasYard(s,yardId))fail('Acquire this yard first');
    const st=getFleetState(s),y=fleet.yard(yardId);
    const yCap=y.yard.capacity+(s.yardExtras?.[yardId]??0);
    let bExtra=0;if(s.yardExtras)for(const z of fleet.config.yards)if(z.baseId===y.base.id)bExtra+=s.yardExtras[z.id]??0;
    if((st.yardOcc.get(yardId)??0)>=yCap)throw Error('R36: yard capacity exhausted');
    if((st.baseOcc.get(y.base.id)??0)>=y.base.capacity+bExtra)throw Error('R36: base capacity exhausted');
    return y;
  };
  const fleetLog=(s:DispatchState,e:FleetRecord)=>fleet?[...s.fleetHistory,fleetRecord(e)]:s.fleetHistory;
  const dynamicPricingClaims=new Map<string,PricingClaim[]>();
  for(const p of plans){
    const policy=p.settings.dynamicPricing;
    if(!policy)continue;
    const priced=pricingClaims(p,life?terminalPolicy(p.settings.id).refunds:[]);
    validateDispatchPricing(policy,priced);
    dynamicPricingClaims.set(p.settings.id,priced);
  }
  const configurationSha256=await digest({schemaVersion:1,graphSha256:graph.graphSha256,catalogSha256:catalog.sha256,movementSha256:movement.scenarioSha256,governance:cfg.governance,plans,lifecycle:life,fleet:fleet?.config??null,...(eventWindows===null?{}:{progressionEvents:eventWindows}),...(rivals===null?{}:{progressionRivals:rivals}),...(commerce===null?{}:{commerce}),...(allowDynamicFares?{allowDynamicFares}:{}),...(futureReservationMaxS===undefined?{}:{futureReservationMaxS}),...(feeder?{feederStorage:feeder}:{}),...(supplierPolicySha256?{supplierPolicySha256}:{}),...(industry?{industryPolicy:industry}:{}),...(fairTimetable?{fairTimetable}:{}),...(scopedRouteAssignments?{scopedRouteAssignments}:{}),...(recurringFreight?{recurringFreight}:{}),...(recurringPassenger?{recurringPassenger}:{}),...(ipoEligibilityPolicy===undefined?{}:{ipoEligibilityPolicy}),limits:{maxPending:cfg.maxPending,maxQuotes:cfg.maxQuotes,maxReceipts:cfg.maxReceipts,maxBulk:cfg.maxBulk}});
  const tripId=async(quoteId:string)=>'r34:trip:'+await digest({configurationSha256,quoteId});
  const accountingId=async(commandId:string)=>'r34:dispatch:'+await digest({configurationSha256,commandId});
  // Only internal scheduler states are deeply frozen. Reuse a successful
  // projection for that exact state; a new command/restore has a new identity.
  const financialBoundaries=new WeakMap<DispatchState,ReturnType<typeof calculateFinancialBoundary>>();
  const financialBoundaryByBooks=immutableReplayCache<Awaited<ReturnType<typeof calculateFinancialBoundary>>>();
  async function financialBoundary(s:DispatchState){
    if(!Object.isFrozen(s))return calculateFinancialBoundary(s);
    const prior=financialBoundaries.get(s);if(prior)return prior;
    const p=isTrustedFrozen(s)
      ?financialBoundaryByBooks(catalog,[s.accounting,s.operations,s.market,s.demand,s.revenue,s.energy,s.incentives,s.routes],()=>calculateFinancialBoundary(s))
      :calculateFinancialBoundary(s);
    financialBoundaries.set(s,p);
    try{return await p;}catch(error){if(financialBoundaries.get(s)===p)financialBoundaries.delete(s);throw error;}
  }
  async function calculateFinancialBoundary(s:DispatchState){
    const [g,a]=await Promise.all([evaluateSolvency(s.accounting,src(s),cfg.governance),inspectAccountingBook(s.accounting,src(s))]);
    let due=g.nextActionDueSimS;
    for(const x of a.liquidityView.loans)if(x.status==='active')due=due===null?x.loan.maturityS:Math.min(due,x.loan.maturityS);
    let payroll:{periodIndex:number;at:number}|null=null;
    if(life){
      const now=Number(a.liquidityView.simTimeS);
      for(const x of a.liquidityView.loans)if(x.status==='active'){
        const origin=Number(x.loan.openedS),period=Number(s.accounting.policy.interestPeriodS);
        if(period<=0)fail('invalid interest period');
        const next=BigInt(origin)+(((BigInt(now)-BigInt(origin))/BigInt(period))+1n)*BigInt(period);
        const boundary=Number(next<BigInt(x.loan.maturityS)?next:BigInt(x.loan.maturityS));
        due=due===null?boundary:Math.min(due,boundary);
      }
      const p=s.operations.policy;
      if(p.staff.length||p.workforce?.roles.some(r=>r.kind==='staff')){
        const prior=operatingOverheadPeriods(catalog,s.operations);
        if(prior.some((v,i)=>v!==i))fail('payroll periods must be contiguous');
        const end=BigInt(p.payrollOriginSimS)+(BigInt(prior.length)+1n)*BigInt(p.payrollPeriodS);
        const at=integer(Number(end));payroll={periodIndex:prior.length,at};
        if(at<=now)fail('overdue unposted payroll period');
        due=due===null?at:Math.min(due,at);
      }
      if(s.market){const m=inspectEnergyMarket(s.market).nextUpdateSimS;if(m!==null)due=due===null?m:Math.min(due,m);}
    }
    return {g,a,due,payroll};
  }
  async function ready(s:DispatchState,at:number,trainId:string,p:ReturnType<typeof plan>){
    const idx=getIdx(s);
    if(fleet){
      const row=fleetRow(s,trainId);
      if(!['IDLE','ASSIGNED'].includes(row.state)||row.tripId||row.yardId||row.jobId)fail('train unavailable in fleet state');
      if(row.nodeId!==p.movement.origin)fail('train not at actual route origin');
      const dest=fleet.destination(p.settings.id);if(dest!==null)fleetCheckCapacity(s,dest);
    }else if(idx.receiptByTrain.has(trainId)||(idx.movementTrainCount.get(trainId)??0)>0)fail('train already dispatched or awaiting settlement');
    const own=findOperatingOpening(catalog,s.operations,trainId)??fail('unknown owned train');
    if(!same(own.catalogReference,p.reference)||(!fleet&&!['IDLE','ASSIGNED'].includes(own.train.state)))fail('train model or availability state mismatch');
    if(inspectMaintenanceAvailability(catalog,s.operations,trainId,at)!=='AVAILABLE')fail('train unavailable for maintenance');
    const runtime=findOperatingTrain(catalog,s.operations,trainId)??fail('unknown train state');
    if(runtime.conditionBps===0)fail('train has zero condition');
    const {g,a,due}=await financialBoundary(s);
    if(g.stage==='LIQUIDATION'||g.stage==='RESTART_AUTHORIZED')fail('company cannot dispatch during liquidation or after restart');
    if(a.liquidityView.simTimeS>at||(due!==null&&at>=due))fail('mandatory financial boundary must be processed before dispatch');
    if(a.pending.dividends?.length||a.pending.assets||a.pending.operations||a.pending.incentives||a.pending.energyLots.length||a.pending.energyReservations.length||a.pending.trips.length)fail('unreconciled accounting sources');
    if(!hasAccountingAsset(s.accounting,trainId))fail('train asset not booked');
    if(life){
      const crew=opportunityCrew(s,trainId,at,checkedAdd(at,p.movement.durationS));
      const tp=terminalPolicy(p.settings.id),op=s.operations.policy;
      if(!op.workforce&&crew.employeeIds.some(x=>!op.crew.some(c=>c.employeeId===x)))fail('unknown crew member');
      if(p.route.steps.some((x,i)=>!op.trackRates.some(r=>r.regionId===graph.regionId&&r.trackClass===tp.trackClasses[i])))fail('missing configured track rate');
      if(tp.terminals.some(x=>!op.terminalRates.some(r=>r.stationId===p.route.route.stopIds[x.stopIndex]&&r.activity===x.activity)))fail('missing configured terminal rate');
      const end=checkedAdd(at,p.movement.durationS);
      for(const empId of crew.employeeIds){
        const slots=idx.activeCrew.get(empId);
        if(slots)for(const slot of slots)if(at<slot.endSimS&&slot.atSimS<end)fail('crew already reserved');
      }
      if(hasOperatingShiftOverlap(catalog,s.operations,crew.employeeIds,at,end))fail('crew history overlap');
    }
  }
  function tripEnergyBindings(p:ReturnType<typeof plan>){
    const q=calibratedEnergyMap?.get(p.settings.id);if(!q)return null;
    let segments=q.segments,diesel=p.diesel,electric=p.electric;
    if(p.movement.payloadMassKg!==undefined){
      let steps=0,idleS=0;
      segments=p.movement.phases.flatMap(phase=>{
        if(phase.kind!=='MOVE'){idleS=checkedAdd(idleS,phase.endS-phase.startS);return [];}
        const row=q.segments[steps],edge=p.route.steps[steps++];
        if(!row||!edge||phase.edgeId!==row.edgeId||phase.runningUs===undefined)return fail('loaded energy edge mismatch');
        const result={...row,maxIdleS:idleS,maxRunningS:Math.max(edge.travelS,Math.ceil(phase.runningUs/1_000_000))};idleS=0;return [result];
      });
      if(steps!==q.segments.length||idleS!==0)fail('loaded energy phase coverage mismatch');
      const load=terminalPolicy(p.settings.id).loadFactorBps,work=movement.preciseWheelWork(p.movement.id);
      if(q.dieselBsfc)diesel=prepareBoundDieselModel(q.dieselBsfc,load,work);
      if(q.electricMotion)electric=prepareBoundElectricModel(q.electricMotion,load,work);
    }
    return {q,segments,diesel,electric};
  }
  async function boundEnergy(p:ReturnType<typeof plan>,tripId:string,trainId:string){
    const binding=tripEnergyBindings(p);if(!binding)return null;
    const {q,segments,diesel,electric}=binding;
    return TripEnergyPlan.prepare(catalog,graph,p.request,p.route,p.reference,{schemaVersion:1,tripId,trainId,calibrationId:q.calibrationId,segments,...(diesel?{diesel}:{}),...(electric?{electric}:{}),...(p.movement.phases.some(x=>x.runningUs!==undefined)?{timeBasis:'micros-v1'}:{})});
  }
  // Actual R33 phases, grouped by the existing R23 convention: dwell/turn
  // time belongs to the following edge. Safe cancellation only, no mid-edge
  // occupancy release. Zero regen is conservative until measured evidence exists.
  function feederPulse(tripId:string,at:number,measured:Awaited<ReturnType<TripEnergyPlan['measure']>>){
    const rows=measured.electricRecovery?.filter(row=>graph.edge(row.edgeId).voltageV?.some(v=>v===25000));
    if(!rows?.length)return null;
    const recoverable=rows.reduce((sum,row)=>sum+BigInt(row.potentialRecoveryMicroJ),0n);
    return {tripId,settledAtSimS:at,energyEvidenceSha256:measured.evidenceSha256,brakingInputWh:String(recoverable/3_600_000_000n)};
  }
  function energyEvidence(p:ReturnType<typeof plan>,elapsed:number,outcome:'settled'|'cancelled'){
    const segments=[];let idleS=0,index=0;
    for(const phase of p.movement.phases){
      const n=Math.max(0,Math.min(elapsed,phase.endS)-phase.startS);
      if(phase.kind!=='MOVE'){idleS=checkedAdd(idleS,n);continue;}
      const step=p.route.steps[index++];
      const crossed=phase.runningUs===undefined?n>0:elapsed>=phase.endS;
      if(!crossed&&idleS===0)break;
      if(n!==0&&n!==phase.endS-phase.startS)fail('energy evidence requires safe movement boundary');
      const runningUs=crossed?phase.runningUs:undefined;
      segments.push({edgeId:step.edgeId,mode:step.operating.mode,distanceM:crossed?phase.distanceM:0,runningS:runningUs===undefined?n:Math.ceil(runningUs/1_000_000),idleS,loadFactorBps:terminalPolicy(p.settings.id).loadFactorBps,requestedRegenWh:'0',...(runningUs===undefined?{}:{runningUs})});
      idleS=0;if(!crossed)break;
    }
    if(idleS)fail('unbound terminal idle evidence');
    return {outcome:outcome==='settled'?'completed':'cancelled',segments};
  }
  /** The energy book posts consumption atomically at settlement. For display,
   * meter the physically elapsed prefix of that same reservation, never a second debit. */
  function liveTripDraw(p:ReturnType<typeof plan>,elapsed:number,distanceM:number){
    if(elapsed<=0)return [];
    const binding=tripEnergyBindings(p);
    if(!binding?.diesel&&!binding?.electric&&binding)return null; // Unmetered third-party plan.
    if(!binding&&elapsed>=p.movement.durationS)return p.requirements;
    const idleTimes:number[]=[],inputs:typeof p.energyInputs=[];
    let idleS=0,completed=0,index=0,partial:Parameters<typeof boundEnergyProgress>[3];
    for(const phase of p.movement.phases){
      const duration=phase.endS-phase.startS;
      const n=Math.max(0,Math.min(duration,elapsed-phase.startS));
      if(phase.kind!=='MOVE'){idleS=checkedAdd(idleS,n);continue;}
      const input=p.energyInputs[index];
      idleTimes.push(idleS);
      if(elapsed>=phase.endS){completed++;inputs.push({...input,idleS});}
      else{
        if(phase.continuous&&(binding?.diesel||binding?.electric)){
          const prefix=Math.max(0,elapsed-phase.continuous.startS);
          if(prefix>0)partial={work:movement.precisePhaseWork(p.movement.id,phase,index).work,elapsedS:prefix};
        }else if(n||idleS){
          const {runningUs:_full,...base}=input;
          const us=input.runningUs===undefined?undefined:Math.min(input.runningUs,n*1_000_000);
          inputs.push({...base,distanceM:Math.max(0,distanceM-phase.distanceBeforeM),
            runningS:us===undefined?n:Math.ceil(us/1_000_000),idleS,requestedRegenWh:energyQuantity('0'),...(us?{runningUs:us}:{})});
        }
        break;
      }
      idleS=0;index++;
    }
    return binding?boundEnergyProgress(binding,idleTimes,completed,partial):inputs.length?estimateEnergy(catalog,p.reference,inputs).energy:[];
  }
  function opportunityCrew(s:DispatchState,trainId:string,start:number,end:number){
    return s.operations.policy.workforce?.crewRestS?
      {trainId,employeeIds:selectRestedOperatingCrew(catalog,s.operations,trainId,start,end)}:
      crewOf(s,trainId)??fail('missing explicit train crew assignment');
  }
  function dutyCandidate(s:DispatchState,p:ReturnType<typeof plan>,tripId:string,trainId:string,at:number,departure=at){
    if(!s.operations.policy.workforce)return s.operations;
    const crew=opportunityCrew(s,trainId,departure,checkedAdd(departure,p.movement.durationS));
    return applyOperatingEvent(catalog,s.operations,{expectedRevision:s.operations.revision,event:{type:'assign-duty',tripId,trainId,atSimS:at,startSimS:departure,endSimS:checkedAdd(departure,p.movement.durationS),members:crew.employeeIds.map((employeeId,i)=>({employeeId,shiftId:tripId+':crew:'+i}))}});
  }
  function demandCohort(source:DemandBook,bucketId:string,at:number){
    const row=findDemandBucket(source,bucketId);
    if(!row)return null;
    if(freightAnchors.has(bucketId))return recurringFreightCohort(source,row,at);
    if(passengerAnchors.has(bucketId))return recurringPassengerCohort(source,row,at);
    return allowDynamicFares&&isPrivateRecurringPassengerAnchor(graph.regionId,row.kind,row.bucket)
      ?recurringPassengerCohort(source,row,at):{row,existing:true as const};
  }
  /**
   * Project the same full-trip debit that the bound energy plan and operations
   * reducers will post. These are disposable immutable candidates: making a
   * quote never allocates stock, changes cash, or registers a crew shift.
   * Fixed company overhead is intentionally outside the per-trip quote.
   */
  async function scientificQuoteCost(s:DispatchState,p:ReturnType<typeof plan>,planEnergy:TripEnergyPlan,operations:DispatchState['operations'],demand:DemandBook,at:number,tripId:string,trainId:string){
    const policy=terminalPolicy(p.settings.id),duration=p.movement.durationS,end=checkedAdd(at,duration);
    const assigned=operations.policy.workforce?findOperatingDuty(catalog,operations,tripId)??fail('missing projected duty'):undefined;
    const crew=assigned?{employeeIds:assigned.members.map(x=>x.employeeId)}:crewOf(s,trainId)??fail('missing crew for scientific cost quote');
    const ops=applyOperatingEvent(catalog,operations,{expectedRevision:operations.revision,event:{type:'trip',trip:{
      tripId,trainId,departureSimS:at,arrivalSimS:end,settledAtSimS:end,stopIds:p.route.route.stopIds,distanceM:p.movement.distanceM,
      segments:p.route.steps.map((e,i)=>({edgeId:e.edgeId,regionId:graph.regionId,trackClass:policy.trackClasses[i],distanceM:e.distanceM})),
      terminals:policy.terminals,shifts:crew.employeeIds.map((employeeId,i)=>({shiftId:tripId+':crew:'+i,employeeId,startSimS:at,endSimS:end})),loadFactorBps:tripWearLoad(p,operations,demand,tripId,p.movement.distanceM),
    }}});
    const actualOps=findOperatingTripReceipt(catalog,ops,tripId)??fail('missing projected trip cost');
    const reserve=planEnergy.reserve(s.energy,{expectedRevision:s.energy.revision,planSha256:planEnergy.sha256});
    const projected=await planEnergy.settle(reserve,{expectedRevision:reserve.revision,planSha256:planEnergy.sha256},energyEvidence(p,duration,'settled'));
    const fuel=findEnergyReservation(projected,tripId)?.closed??fail('missing projected energy cost');
    return BigInt(actualOps.totalCostMinor)+BigInt(fuel.totalCostMinor);
  }
  async function preview(s:DispatchState,at:number,trainId:string,templateId:string,quoteId:string,future?:number){
    const p=plan(templateId),t=p.settings,departure=future??at;
    if(future!==undefined){
      if(futureReservationMaxS===undefined||!fleet||!s.routes||!s.operations.policy.workforce||!life||!t.claims.length||
        departure<=at||departure-at>futureReservationMaxS)fail('future commercial departure not supported or outside the reservation horizon');
    }
    await ready(s,at,trainId,p);
    if(future!==undefined){
      const {due}=await financialBoundary(s);
      if(due!==null&&due<=departure)fail('future departure crosses a mandatory financial boundary');
    }
    let overrideFares:Map<string,ReturnType<typeof fare>>|null=null;
    if(s.routes){
      const registry=inspectLicensedRoutes(s.routes),r=registry.routes.find(x=>x.routeId===p.route.route.id)??fail('route licence missing');
      if(!registry.assignments.some(x=>x.trainId===trainId&&x.routeId===r.routeId)||r.routeSha256!==p.movement.routeSha256||r.catalogReference.modelId!==p.reference.modelId||r.settings.serviceId!==t.serviceId)fail('registered route or assignment mismatch');
      const f=r.settings.fares;
      if(allowDynamicFares&&f.length>0){
        overrideFares=new Map(f.map(x=>[x.classId,x.policy]));
      }else if(t.claims.some(x=>x.pricing.kind==='passenger'&&!f.some(y=>x.pricing.kind==='passenger'&&y.classId===x.pricing.classId&&same(y.policy,x.pricing.policy))))fail('registered fare mismatch');
      const inspection=life?terminalPolicy(templateId):null;
      if(inspection?(inspection.inspectionMode!==r.settings.inspection.mode||inspection.checkedBps!==r.settings.inspection.checkedBps||inspection.collectedBps!==r.settings.inspection.collectedBps):r.settings.inspection.mode!=='none')fail('registered inspection mismatch');
      if(s.receipts.some(x=>{
        if(plan(x.templateId).route.route.id!==r.routeId||Math.abs(departure-paidDeparture(x))>=s.routes!.policy.minDepartureGapS)return false;
        const close=getIdx(s).closureByTrip.get(x.tripId);
        return !(x.quote.plannedDepartureSimS!==undefined&&close?.outcome==='cancelled'&&close.distanceM===0&&close.atSimS<paidDeparture(x));
      }))fail('minimum departure gap');
    }
    const tid=await tripId(quoteId);
    // A route owner's explicit manual fare takes precedence over simulation
    // candidates. The original authorization for editing licensed fares stays intact.
    const usesManualFare=t.claims.some(({pricing})=>pricing.kind==='passenger'&&overrideFares?.has(pricing.classId)&&
      !same(overrideFares.get(pricing.classId),pricing.policy));
    const missing:DemandBook['buckets'][number][]=[];
    const claims=t.claims.map(c=>{
      const found=demandCohort(s.demand,c.bucketId,at);
      if(future!==undefined&&(!found||found.row.bucket.intervalEndS<=departure))
        fail('future departure crosses an unreserved demand-stock boundary');
      if(!found)return c;
      if(!found.existing)missing.push(found.row);
      return found.row.bucket.id===c.bucketId?c:{...c,bucketId:found.row.bucket.id};
    });
    const source=materializeDemandCohorts(s.demand,missing),material=industrialMaterial(p);
    const producerStock=material?industryAvailable(s.industry!,industry!,at,material):null;
    if(producerStock===0)fail('industry cargo stock or receiver space insufficient');
    const anchorFor=new Map(claims.map((c,i)=>[c.bucketId,t.claims[i].bucketId]));
    const reserve=(responsive?:ReadonlyMap<string,number>)=>{
      const requestedClaims=claims.flatMap(({pricing,...claim})=>{
        const anchor=anchorFor.get(claim.bucketId)!;
        const desired=responsive?.get(anchor)??claim.requested,compartment=compartmentAuthorities.get(t.id);
        const proposed=compartment?Math.min(desired,compartment.limitKg(anchor)):desired;
        const requested=producerStock!==null&&pricing.kind==='freight'?Math.min(producerStock,proposed):proposed;
        return requested>0?[{...claim,requested}]:[];
      });
      return reserveDemand(source,{expectedRevision:source.revision,trip:{tripId:tid,serviceId:t.serviceId,dispatchSimS:departure,
        stopIds:p.route.route.stopIds,capacitySeats:p.capacitySeats,cargoCapacityKg:p.cargoCapacityKg,claims:requestedClaims}});
    };
    const selected=t.dynamicPricing&&!usesManualFare?selectDispatchPricing(t.dynamicPricing,dynamicPricingClaims.get(templateId)!,
      p.movement.durationS,requested=>{
        const book=reserve(requested),candidate=findDemandTrip(book,tid)??fail('missing pricing allocation');
        return {book,allocated:new Map(candidate.claims.map(c=>[anchorFor.get(c.bucketId)!,c.allocated]))};
      },{simTimeS:at,conditionBps:findOperatingTrain(catalog,s.operations,trainId)?.conditionBps??fail('missing pricing train condition')}):null;
    const demand=selected?.book??reserve();
    const allocated=findDemandTrip(demand,tid)??fail('missing candidate OD trip');
    const payload=actualBookedPayload(p,demand,tid,at),operating=actualPlan(p,payload);
    const energyPlan=await boundEnergy(operating,tid,trainId),operations=dutyCandidate(s,operating,tid,trainId,at,departure);
    const passengers:unknown[]=[],cargo:unknown[]=[];let expected=0n,refundCeiling=0n;
    for(const c of allocated.claims){
      const rule=claims.find(x=>x.bucketId===c.bucketId)??fail('unknown claim policy');
      const kind=findDemandBucket(demand,c.bucketId)?.kind;
      if(kind!==rule.pricing.kind)fail('OD pricing kind mismatch');
      if(!c.allocated)continue;
      const metres=p.segments.slice(c.boardIndex,c.alightIndex).reduce((n,x)=>checkedAdd(n,x),0);
      const candidate=selected?.prices.get(anchorFor.get(c.bucketId)!);
      if(rule.pricing.kind==='passenger'){
        const activePolicy=candidate?.kind==='passenger'?candidate.policy:overrideFares?.get(rule.pricing.classId)??rule.pricing.policy;
        const unitFare=calculateFare({distanceM:metres,policy:activePolicy});
        const refundPolicy=locksPaidRefunds?lockedRefundPolicy(templateId,rule.pricing.classId,c.allocated,unitFare):undefined;
        if(refundPolicy)refundCeiling+=BigInt(refundPolicy.capMinor);
        passengers.push({bucketId:c.bucketId,classId:rule.pricing.classId,quantity:c.allocated,policy:activePolicy,
          ...(refundPolicy?{refundPolicy}:{})});
        expected+=BigInt(c.allocated)*BigInt(unitFare);
      }else{
        const activePrice=candidate?.kind==='freight'?candidate:rule.pricing;
        const term={bucketId:c.bucketId,consignmentId:tid+':'+cargo.length,massKg:c.allocated,paidDistanceM:metres,rateMinorPerTonneKm:activePrice.rateMinorPerTonneKm,serviceFactorBps:activePrice.serviceFactorBps};
        cargo.push(term);expected+=BigInt(calculateCargoRevenue({deliveredKg:c.allocated,paidDistanceM:metres,rateMinorPerTonneKm:term.rateMinorPerTonneKm,serviceFactorBps:term.serviceFactorBps}));
      }
    }
    const industryKg=material?allocated.claims.reduce((n,c)=>findDemandBucket(demand,c.bucketId)?.kind==='freight'?checkedAdd(n,c.allocated):n,0):0;
    const industryBook=material&&industryKg>0?applyIndustryEvent(s.industry!,industry!,{kind:'reserve',tripId:tid,atSimS:at,material,kg:industryKg}):undefined;
    const revenue=issueRevenueTerms(s.revenue,demand,{expectedRevision:s.revenue.revision,expectedDemandRevision:demand.revision,terms:{tripId:tid,policySha256:configurationSha256,segmentDistancesM:p.segments,promisedDurationS:operating.movement.durationS,delayRateMinorPerSecond:t.delayRateMinorPerSecond,delayCapMinor:t.delayCapMinor,passengers,cargo}});
    const cost=energyPlan&&(p.diesel||p.electric)?await scientificQuoteCost(s,operating,energyPlan,operations,demand,departure,tid,trainId):null;
    // Estimate a worst case for ticket compensation (all booked seats paid).
    // It is not withheld as revenue and remains a quote estimate, not a debit.
    const estimatedCost=(cost??BigInt(t.expectedCostMinor))+refundCeiling;
    const estimated=minor(String(estimatedCost));
    const cashHold=estimatedCost>BigInt(t.reserveMinor)?estimated:t.reserveMinor;
    const terms={expectedRevenueMinor:minor(String(expected)),expectedCostMinor:estimated,reserveMinor:cashHold,energy:energyPlan?.snapshot.requirements??p.requirements,demandBucketIds:claims.map(c=>c.bucketId),risks:t.risks};
    if(selected&&selected.expectedGrossMinor!==terms.expectedRevenueMinor)fail('optimized prices differ from locked booking gross');
    const locked=(t.dynamicPricing||locksPaidRefunds)?(findRevenueRecord(revenue,tid)??fail('missing locked pricing terms')).terms:undefined;
    return {p:operating,payload,tid,demand,revenue,terms,energyPlan,operations,industryBook,allocationSha256:await allocationSeal(allocated.claims,locked)};
  }
  async function makeOffer(s:DispatchState,at:number,q:ReturnType<typeof quoteInput>):Promise<Offer>{
    const finishProfile=beginRailwayProfile('quote.makeOffer');
    try {
    const v=await preview(s,at,q.trainId,q.templateId,q.quoteId,q.plannedDepartureSimS);
    const envelope=await createTripQuote(graph,v.p.request,v.p.route,{id:q.quoteId,trainId:q.trainId,stateVersion:s.revision,issuedAtSimS:at,expiresAtSimS:checkedAdd(at,v.p.settings.quoteTtlS),configurationSha256,terms:v.terms,...(q.plannedDepartureSimS===undefined?{}:{plannedDepartureSimS:q.plannedDepartureSimS})});
    return freeze({templateId:q.templateId,quote:envelope,quoteSha256:envelope.quoteSha256,allocationSha256:v.allocationSha256});
    } finally { finishProfile(); }
  }
  const seriesCancel=object({seriesId:id});
  const seriesCancelPayload=object({seriesId:id,cancelEventId:id});
  const events:Registry=Object.freeze({...movement.events,'series.register':seriesRequest,'series.cancel':seriesCancelPayload,'series.tick':seriesTick,'fleet.command':fleetCommand,'fleet.complete':fleetCompletion,'dispatch.execute':executeInput,'dispatch.terminal':terminalEvent,'dispatch.financial-boundary':object({atSimS:integer}),'finance.command':financeCommand,'licensed-route.command':routeCommand});
  // Only immutable configured templates may be licensed here. New geometry,
  // fares, roster or movement plans still require authenticated config migration.
  async function runLicensedRoute(s:DispatchState,q:ReturnType<typeof licensedCommand>,at:number,seriesTrain?:string){
    const idx=getIdx(s),book=s.routes??fail('licensed route policy not configured'),ctx0=src(s);
    const v0=await inspectAccountingBook(s.accounting,ctx0),registry=inspectLicensedRoutes(book);
    if(book.revision!==q.expectedRouteRevision||v0.liquidityView.simTimeS>at)fail('stale route revision or accounting clock');
    if(book.events.some(e=>e.eventId===q.eventId)||findAccountingTransaction(s.accounting,q.eventId)||idx.receiptByCmd.has(q.eventId)||idx.closureByCmd.has(q.eventId)||idx.fleetByCmd.has(q.eventId))fail('route event ID already used');
    if(seriesTrain!==undefined){
      if(!('trainId' in q)||q.trainId!==seriesTrain||(q.type!=='assign'&&q.type!=='unassign')||
        projectFleet(s).some(t=>t.trainId===seriesTrain&&(t.tripId||t.inboundYardId||t.jobId)))fail('series train is not stationary');
    }
    const ownAssignment='trainId'in q&&scopedRouteAssignments&&!!fleet;
    if(ownAssignment){
      const own=projectFleet(s).find(t=>t.trainId===q.trainId);
      if(!own||own.tripId||own.inboundYardId||own.jobId||s.movement.trips.some(t=>t.trainId===q.trainId))
        fail('finish this train’s movement and service before route mutation');
    }else if(seriesTrain===undefined&&(s.movement.trips.length||projectFleet(s).some(t=>t.tripId||t.inboundYardId||t.jobId)))fail('finish movement and service before route mutation');
    let curAcc=s.accounting,v=v0;
    if(v0.liquidityView.simTimeS<at){
      curAcc=await post(s,{type:'advance',atSimS:at},'r33-sync:'+await digest(q));
      v=await inspectAccountingBook(curAcc,ctx0);
    }
    const curState=curAcc===s.accounting?s:{...s,accounting:curAcc};
    if(q.type==='create'||q.type==='edit'){
      const p=plan(q.templateId),inspection=life?terminalPolicy(q.templateId):null;
      const fares=p.settings.claims.flatMap(c=>c.pricing.kind==='passenger'?[{classId:c.pricing.classId,policy:c.pricing.policy}]:[]);
      const uniqueFares=[...new Map(fares.map(f=>[f.classId,f])).values()];
      if(fares.some(f=>!same(f.policy,uniqueFares.find(x=>x.classId===f.classId)?.policy)))fail('ambiguous configured fare class');
      const customFares=('fares' in q&&q.fares)?q.fares:null;
      if(customFares&&!allowDynamicFares)fail('dynamic fare editing requires scenario authorization');
      const chosenFares=customFares??uniqueFares;
      const quote=await prepareRouteLicenceQuote(graph,curAcc,ctx0,{quoteId:'c33:'+await digest(q),operation:q.type,expectedRouteRevision:book.revision,expectedAccountingRevision:v.revision,settings:{name:q.name,color:q.color,serviceId:p.settings.serviceId,fares:chosenFares,inspection:{mode:inspection?.inspectionMode??'none',checkedBps:inspection?.checkedBps??0,collectedBps:inspection?.collectedBps??0}},catalogReference:p.reference,request:p.request,route:p.route});
      const result=await prepareRouteLicencePurchase(graph,curAcc,ctx0,cfg.governance,{eventId:q.eventId,expectedQuoteSha256:quote.quoteSha256,quote});
      return {state:deriveState(s,{routes:result.routes,accounting:result.accounting,revision:checkedAdd(s.revision,1)},{kind:'other'}),feeMinor:result.feeMinor};
    }
    if(!('routeId' in q))return fail('invalid route mutation');
    const route=registry.routes.find(t=>t.routeId===q.routeId)??fail('unknown route');
    if(q.type==='assign'){
      const row=projectFleet(curState).find(t=>t.trainId===q.trainId)??fail('unknown train');
      if(!['IDLE','ASSIGNED','PARKED'].includes(row.state)||row.tripId||row.jobId)fail('train not stationary');
      if(!plans.some(p=>p.route.route.id===route.routeId&&p.movement.routeSha256===route.routeSha256))fail('route has no compatible configured movement plan');
    }
    const result=await prepareRouteMutation(graph,curAcc,ctx0,cfg.governance,{...q,expectedAccountingRevision:v.revision,expectedAccountingSha256:await accountingSnapshotHash(curAcc,ctx0)},ownAssignment?q.trainId:undefined);
    return {state:deriveState(s,{routes:result.routes,accounting:curAcc,revision:checkedAdd(s.revision,1)},{kind:'other'}),feeMinor:'0'};
  }
  async function post(s:DispatchState,action:unknown,commandId:string){
    return (await applyGovernedAccountingCommand(s.accounting,src(s),cfg.governance,{expectedRevision:s.accounting.revision,expectedSources:versionMap(s),commandId,action})).accounting;
  }
  const terminalId=async(commandId:string,kind:string)=>'r35:'+kind+':'+await digest({configurationSha256,commandId,kind});
  const financeId=async(q:string)=>'r44:'+await digest({configurationSha256,commandId:q});
  async function ipoBasis(s:DispatchState,a:Awaited<ReturnType<typeof inspectAccountingBook>>,g:Awaited<ReturnType<typeof evaluateSolvency>>,at:number){
    const loan=inspectLoanDefaultsAt(a.liquidity,at),eq=s.equity;
    const payoffEquityMinor=String(BigInt(a.equityMinor)+BigInt(a.liquidityView.totalDebtMinor)-BigInt(loan.totalPayoffMinor));
    const gameWindow=ipoEligibilityPolicy&&'classification' in ipoEligibilityPolicy&&at>s.accounting.startSimS
       ?await reportAccountingPeriod(s.accounting,src(s),{startSimS:Math.max(s.accounting.startSimS,at-7*86400),endSimS:at}):null;
    const recentOperatingMarginMinor=gameWindow?String(BigInt(gameWindow.revenueMinor)-BigInt(gameWindow.operatingCostsMinor)):null;
    return {...loan,payoffEquityMinor,recentOperatingMarginMinor,eligibility:evaluateIpoEligibility(ipoEligibilityPolicy,{
      simTimeS:at,companyOpenedSimS:eq?.policy.startSimS??null,completedTrips:g.completedTrips,governanceStage:g.stage,
      equityConfigured:!!eq,stockConfigured:!!s.stock,payoffEquityMinor,availableCashMinor:a.liquidityView.availableCashMinor,
      minPayoffEquityMinor:eq?.policy.minPayoffEquityMinor??null,minAvailableCashMinor:eq?.policy.minAvailableCashMinor??null,
      maturedUnpaidLoans:loan.maturedUnpaidLoans,overdueInstallments:loan.overdueInstallments,
      unpaidPayrollMinor:a.balanceSheet.payrollPayableMinor??'0',recentOperatingMarginMinor,
    })};
  }
  function stockMarket(s:DispatchState,a:Awaited<ReturnType<typeof inspectAccountingBook>>,recentOperatingMarginMinor:string|null){
    if(!s.stock||!s.equity)return null;
    const stock=inspectFictionalStockBook(s.stock),book=inspectFictionalEquityBook(s.equity),p=s.equity.policy;
    const dynamic=life?.actualSettlement?.stockValuation===PRIVATE_MARKET_VALUATION;
    const multiplierBps=dynamic?privateOperatingMultiplier(stock.multiplierBps,s.stock.policy.minMultiplierBps,
      s.stock.policy.maxMultiplierBps,recentOperatingMarginMinor??'0',a.balanceSheet.totalAssetsMinor):stock.multiplierBps;
    const equity=BigInt(a.equityMinor),shares=BigInt(book.shares.issued),net=equity>0n?equity:0n;
    const price=net*BigInt(multiplierBps)/(10000n*shares);
    const inBand=price>=BigInt(p.minTradePriceMinor)&&price<=BigInt(p.maxTradePriceMinor);
    const limits=book.npcBudgets.map(n=>{
      const held=book.shares.holdings.find(h=>h.ownerId===n.ownerId)?.shares??0;
      const sellers=book.shares.issued-p.founderShares-held;
      const affordable=price>0n?BigInt(n.availableMinor)/price:0n;
      return {ownerId:n.ownerId,availableMinor:n.availableMinor,heldShares:held,
        maxBuyShares:inBand?Number(affordable<BigInt(sellers)?affordable:BigInt(sellers)):0};
    });
    return {policyId:s.stock.policy.id,stockRevision:stock.revision,multiplierBps,bookPerShareMinor:String(equity/shares),
      indicativePriceMinor:String(price),tradePriceMinor:inBand?String(price):null,
      circulatingNpcShares:book.shares.issued-p.founderShares,limits};
  }
  function dividendEligibility(s:DispatchState,a:Awaited<ReturnType<typeof inspectAccountingBook>>,g:Awaited<ReturnType<typeof evaluateSolvency>>,at:number){
    const eq=s.equity;
    const policyEnabled=life?.actualSettlement?.dividends===DIVIDEND_POLICY&&eq?.policy.policyId===DIVIDEND_POLICY;
    if(!policyEnabled||!eq)return null;
    const view=inspectFictionalEquityBook(eq),loan=inspectLoanDefaultsAt(a.liquidity,at),nextDue=inspectLoanServicingAt(a.liquidity,at+Math.min(DIVIDEND_PERIOD_S,Number.MAX_SAFE_INTEGER-at));
    const reserve=nextDue.loans.reduce((n,l)=>n+BigInt(l.paymentDueMinor),BigInt(eq.policy.minAvailableCashMinor));
    const additionalInterest=BigInt(loan.totalPayoffMinor)-BigInt(a.liquidityView.totalDebtMinor);
    const last=view.dividends?.at(-1)?.atSimS;
    const reason=g.stage!=='HEALTHY'?'Company is not healthy.':!view.receipts.some(x=>x.type==='issue')?'Only listed game companies may distribute earnings.':
      loan.defaultedLoans||BigInt(a.balanceSheet.payrollPayableMinor??'0')>0n?'Clear debt and payroll arrears first.':
      last!==undefined&&at-last<DIVIDEND_PERIOD_S?'Next distribution window has not opened.':null;
    const payoffEquityMinor=String(BigInt(a.equityMinor)-additionalInterest);
    const cap=reason?'0':dividendLimit({availableMinor:a.liquidityView.availableCashMinor,reserveMinor:String(reserve),
      profitMinor:a.accountingProfitMinor,paidMinor:view.totalDividendsMinor??'0',payoffEquityMinor,unpostedInterestMinor:String(additionalInterest)});
    return {capMinor:cap,reserveMinor:String(reserve),pendingReason:reason??(cap==='0'?'No distributable retained profit or free cash.':null),payoffEquityMinor,overdueLoans:loan.defaultedLoans};
  }
  function capitalPrice(baseMinor:string,stationId:string,at:number){
    const index=life?.actualSettlement?.capexIndex===PRIVATE_CAPEX_INDEX?regionalCapitalIndex(stationId,at):null;
    return {priceMinor:index?indexedCapexMinor(baseMinor,index.indexBps):baseMinor,index};
  }
  function configuredFleetProgress(g:Awaited<ReturnType<typeof evaluateSolvency>>){
    if(life?.actualSettlement?.fleetProgress!==PRIVATE_FLEET_PROGRESS)return null;
    const progress=g.progression??fail('missing scenario progression policy');
    return fleetProgress(progress.difficulty,g.activeFleet,progress.earnedPoints,g.unlocks);
  }
  async function runFinance(s:DispatchState,q:ReturnType<typeof financeCommand>,at:number){
    if(!life)fail('financial lifecycle not configured');
    const {g,a,due}=await financialBoundary(s);
    if(a.liquidityView.simTimeS>at||(due!==null&&at>=due))fail('mandatory financial boundary first');
    if(g.stage==='RESTART_AUTHORIZED')fail('archived company');
    const aid=await financeId(q.commandId),action=q.action;
    if(findAccountingTransaction(s.accounting,aid))fail('finance command already used; replay via durable request ID');
    if(a.pending.dividends?.length||a.pending.assets||a.pending.operations||a.pending.incentives||a.pending.energyLots.length||a.pending.energyReservations.length||a.pending.trips.length)fail('unreconciled accounting sources');
    let next:DispatchState={...s};
    if(action.type==='borrow-offer'){
      if(g.stage!=='HEALTHY')fail('ordinary borrowing requires healthy company');
      const preview=prepareOrdinaryBorrow(a.liquidity,{offerId:action.offerId,loanId:aid,atSimS:at,principalMinor:action.principalMinor});
      next={...next,accounting:await post(next,preview.action,aid)};
    }else if(action.type==='hire-staff'||action.type==='fire-staff'){
      if(g.stage!=='HEALTHY')fail('employment mutation requires healthy company');
      const wf=s.operations.policy.workforce??fail('workforce policy not configured');
      const emp=inspectOperatingBook(catalog,s.operations).workforce?.employees.find(e=>e.employeeId===action.employeeId);
      const role=wf.roles.find(r=>r.roleId===(action.type==='hire-staff'?action.roleId:emp?.roleId));
      if(role?.kind!=='staff')fail('only non-crew staff supported; crew assignment migration required');
      const operations=applyOperatingEvent(catalog,s.operations,{expectedRevision:s.operations.revision,event:{...action,atSimS:at}});
      next={...next,operations};next={...next,accounting:await post(next,{type:'advance',atSimS:at},aid)};
    }else if(action.type==='upgrade-capacity'||action.type==='hire-consultant'||action.type==='prepay-electricity'){
      if(g.stage!=='HEALTHY')fail('procurement requires healthy company');
      let market=s.market??fail('energy market not configured');
      if(!market.config.procurementPolicy)fail('procurement policy not configured');
      if(inspectEnergyMarket(market).simTimeS<at)market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'advance',targetSimS:at}});
      const intent=action.type==='prepay-electricity'?{...action,contractId:aid,lotId:aid}:action.type==='upgrade-capacity'?{...action,upgradeId:aid}:{...action,consultantId:aid};
      const result=await prepareMarketProcurement(market,{availableCashMinor:a.liquidityView.availableCashMinor,ledgerRevision:s.accounting.revision},{expectedRevision:market.revision,expectedMarketSha256:await marketSnapshotHash(market),intents:[intent]});
      market=result.market;
      next={...next,market,energy:inspectEnergyMarket(market).energy};
      next={...next,accounting:await post(next,action.type==='prepay-electricity'?{type:'buy-energy',atSimS:at,lotId:aid}:{type:'market-fee',atSimS:at,feeId:aid,kind:action.type==='upgrade-capacity'?'capacity':'consultant'},aid)};
    }else if(action.type==='purchase'||action.type==='contract'){
      if(g.stage!=='HEALTHY')fail('energy procurement requires healthy company');
      let market=s.market??fail('energy market not configured');
      if(action.quantity==='0')fail('positive energy quantity required');
      if(inspectEnergyMarket(market).simTimeS<at)market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'advance',targetSimS:at}});
      if(action.type==='purchase'){
        market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'purchase',unit:action.unit,quantity:action.quantity,contractId:action.contractId,lotId:aid,availableCashMinor:a.liquidityView.availableCashMinor}});
        next={...next,market,energy:inspectEnergyMarket(market).energy};
        next={...next,accounting:await post(next,{type:'buy-energy',atSimS:at,lotId:aid},aid)};
      }else{
        market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'contract',contractId:aid,unit:action.unit,quantity:action.quantity,expiresAtSimS:action.expiresAtSimS,...(action.supplierId?{supplierId:action.supplierId}:{})}});
        next={...next,market,energy:inspectEnergyMarket(market).energy};
        next={...next,accounting:await post(next,{type:'advance',atSimS:at},aid)};
      }
    }else if(action.type==='pay-payroll-arrears'){
      next={...next,accounting:await post(next,{...action,atSimS:at},aid)};
    }else if(action.type==='repay'||action.type==='repay-full'||action.type==='repay-due'){
      const amountMinor=action.type==='repay'?action.amountMinor:
        action.type==='repay-due'
          ?inspectLoanServicingAt(a.liquidity,at).loans.find(l=>l.loanId===action.loanId)?.paymentDueMinor??fail('unknown or repaid loan')
          :inspectLoanPayoffsAt(a.liquidity,at).loans.find(l=>l.loanId===action.loanId)?.payoffMinor??fail('unknown or repaid loan');
      if(action.type==='repay-due'&&amountMinor==='0')fail('no installment currently due');
      next={...next,accounting:await post(next,{type:'repay',atSimS:at,loanId:action.loanId,amountMinor},aid)};
    }else if(action.type==='buy-train'){
      const cm=commerce;
      if(!cm||cm.allowBuyTrain!=='yes')return fail('train purchase disabled');
      if(g.stage!=='HEALTHY')fail('acquisition requires healthy company');
      if(configuredFleetProgress(g)?.availableSlots===0)fail('fleet progression limit reached');
      const entry=catalog.entry(action.modelId);
      if(!('energyPerKm' in entry))return fail('powered rolling stock model required');
      const y=fleetCheckCapacity(next,action.yardId);
      if(offeredYards.size&&!plans.some(p=>p.reference.modelId===entry.model.id&&p.movement.origin===y.nodeId&&
        p.movement.distanceM<=entry.model.rangeM&&p.settings.claims.length&&!fleet!.destination(p.settings.id)))
        fail('No commercial service for this model at this yard');
      if(y.base.companyId!==cfg.governance.companyId)fail('unowned yard');
      const {priceMinor}=capitalPrice(entry.model.purchasePriceMinor,y.base.stationId,at);
      if(BigInt(priceMinor)>BigInt(a.liquidityView.availableCashMinor))fail('insufficient available cash');
      const ref=catalog.reference(entry.model.id),{usefulLifeS,...serviceRule}=cm.serviceDefaults;
      const operations=await appendDynamicTrain(catalog,next.operations,{train:{id:action.trainId,companyId:cfg.governance.companyId,modelId:entry.model.id,state:'PARKED',conditionBps:10000,baseId:y.base.id,routeId:null},catalogReference:ref,acquiredAtSimS:at,ageAtAcquisitionS:0,odometerM:0},{type:'configure-maintenance',trainId:action.trainId,atSimS:at,service:serviceRule,asset:{purchaseMinor:priceMinor,residualMinor:String(BigInt(priceMinor)/10n),usefulLifeS}});
      const extraTrains=[...(next.extraTrains??[]),{trainId:action.trainId,catalogReference:ref,yardId:action.yardId,nodeId:y.nodeId}];
      movement.syncRoster(extraTrains);
      if(crewByTrain&&s.operations.policy.crew.length){
        const fallbackCrew=s.operations.policy.crew[0]?.employeeId;
        if(fallbackCrew)crewByTrain.set(action.trainId,{trainId:action.trainId,employeeIds:[fallbackCrew]});
      }
      next={...next,operations,extraTrains};
      next={...next,accounting:await post(next,{type:'acquire-asset',atSimS:at,trainId:action.trainId},aid)};
    }else if(action.type==='fit-wear-liner'){
      if(!life?.actualSettlement?.wearLiner||g.stage!=='HEALTHY')fail('wear liner unavailable in this company');
      const row=fleetRow(s,action.trainId);
      if(row.state!=='PARKED'||!row.yardId||row.tripId||row.jobId||fleet!.yard(row.yardId).base.companyId!==cfg.governance.companyId)
        fail('park in an owned yard before fitting the wear liner');
      if(BigInt(a.liquidityView.availableCashMinor)<BigInt(PRIVATE_WEAR_LINER.expenseMinor))fail('insufficient available cash for wear liner');
      const operations=applyOperatingEvent(catalog,s.operations,{expectedRevision:s.operations.revision,
        event:{type:'fit-wear-liner',trainId:action.trainId,installId:aid,atSimS:at}});
      next={...next,operations};
      next={...next,accounting:await post(next,{type:'fit-wear-liner',trainId:action.trainId,installId:aid,atSimS:at},aid)};
    }else if(action.type==='sell-train'){
      const cm=commerce;
      if(!cm||cm.allowSellTrain!=='yes')return fail('train sale disabled');
      if(g.stage!=='HEALTHY')fail('train sale requires healthy company');
      const row=fleetRow(next,action.trainId);
      if(row.state!=='PARKED'||row.yardId===null||row.tripId||row.jobId||fleet!.yard(row.yardId).base.companyId!==cfg.governance.companyId)fail('park unassigned train at owned yard before sale');
      if(next.routes&&inspectLicensedRoutes(next.routes).assignments.some(x=>x.trainId===action.trainId))fail('unassign train route before sale');
      const maintAsset=findOperatingMaintenance(catalog,next.operations,action.trainId)?.asset;
      if(!maintAsset||maintAsset.disposedAtSimS!==null)return fail('missing or already disposed train asset');
      const bv=BigInt(life?.actualSettlement?.saleValuation===SALE_DATE_VALUATION
        ?projectOperatingAssetAt(catalog,next.operations,action.trainId,at).bookValueMinor:maintAsset.bookValueMinor);
      const proceeds=minor(String((bv>0n?bv:0n)*BigInt(cm.resaleRecoveryBps)/10000n));
      const operations=applyOperatingEvent(catalog,next.operations,{expectedRevision:next.operations.revision,event:{type:'dispose',trainId:action.trainId,atSimS:at,proceedsMinor:proceeds}});
      const retiredTrains=[...(next.retiredTrains??[]),action.trainId];
      next={...next,operations,retiredTrains};
      next={...next,accounting:await post(next,{type:'disposal',atSimS:at,trainId:action.trainId},aid)};
    }else if(action.type==='acquire-yard'){
      if(!commerce||!fleet||!offeredYards.has(action.yardId))return fail('Yard is not for sale');
      if(g.stage!=='HEALTHY')fail('Yard acquisition requires healthy company');
      if(hasYard(next,action.yardId))fail('Yard already owned');
      const y=fleet.yard(action.yardId);
      const {priceMinor}=capitalPrice(commerce.yardExpandCostMinor,y.base.stationId,at);
      if(BigInt(priceMinor)>BigInt(a.liquidityView.availableCashMinor))fail('insufficient available cash');
      next={...next,accounting:await post(next,{type:'yard-acquisition',atSimS:at,eventId:aid,yardId:action.yardId,costMinor:priceMinor},aid)};
    }else if(action.type==='expand-yard'){
      const cm=commerce;
      if(!cm||cm.allowExpandYard!=='yes')return fail('yard expansion disabled');
      if(g.stage!=='HEALTHY')fail('yard expansion requires healthy company');
      const y=fleet!.yard(action.yardId);
      if(y.base.companyId!==cfg.governance.companyId)fail('unowned yard');
      if(!hasYard(next,action.yardId))fail('Acquire this yard first');
      const curExtra=next.yardExtras?.[action.yardId]??0;
      if(y.yard.capacity+curExtra+cm.yardStepCapacity>cm.maxYardCapacity)fail('yard at maximum configured capacity');
      const {priceMinor}=capitalPrice(cm.yardExpandCostMinor,y.base.stationId,at);
      if(BigInt(priceMinor)>BigInt(a.liquidityView.availableCashMinor))fail('insufficient available cash');
      const yardExtras={...(next.yardExtras??{}),[action.yardId]:curExtra+cm.yardStepCapacity};
      next={...next,yardExtras,accounting:await post(next,{type:'yard-upgrade',atSimS:at,eventId:aid,yardId:action.yardId,costMinor:priceMinor},aid)};
    }else if(action.type==='dividend'){
      const d=dividendEligibility(s,a,g,at)??fail('game dividends not configured');
      if(d.pendingReason)fail(d.pendingReason);
      if(action.amountMinor==='0'||BigInt(action.amountMinor)>BigInt(d.capMinor))fail('invalid dividend amount');
      const eq=s.equity??fail('missing equity book'),hash=await accountingSnapshotHash(s.accounting,src(s));
      const stock=s.stock?inspectFictionalStockBook(s.stock):null;
      const equity=appendFictionalEquityEvent(eq,eq.revision,{type:'dividend',eventId:aid,atSimS:at,amountMinor:action.amountMinor,
        basis:{accountingRevision:s.accounting.revision,accountingSha256:hash,bookEquityMinor:a.equityMinor,payoffEquityMinor:d.payoffEquityMinor,
          availableCashMinor:a.liquidityView.availableCashMinor,overdueLoans:d.overdueLoans,stockRevision:stock?.revision??0,multiplierBps:stock?.multiplierBps??10000}});
      next={...next,equity};
      next={...next,accounting:await post(next,{type:'equity-distribution',atSimS:at,eventId:aid,reserveMinor:d.reserveMinor},aid)};
    }else if(action.type==='ipo-issue'||action.type==='ipo-trade'){
      const basis=await ipoBasis(s,a,g,at);
      if(action.type==='ipo-issue'&&!basis.eligibility.eligible)fail(basis.eligibility.code+': '+basis.eligibility.reason);
      if(g.stage!=='HEALTHY')fail('equity action requires healthy company');
      const eqBook=next.equity??fail('fictional equity not configured');
      const marketMargin=life?.actualSettlement?.stockValuation===PRIVATE_MARKET_VALUATION&&basis.recentOperatingMarginMinor===null&&at>s.accounting.startSimS
        ?await reportAccountingPeriod(s.accounting,src(s),{startSimS:Math.max(s.accounting.startSimS,at-7*86400),endSimS:at}):null;
      const stockBook=stockMarket(next,a,marketMargin?String(BigInt(marketMargin.revenueMinor)-BigInt(marketMargin.operatingCostsMinor)):basis.recentOperatingMarginMinor);
      const acctHash=await accountingSnapshotHash(next.accounting,src(next));
      const equityBasis={accountingRevision:next.accounting.revision,accountingSha256:acctHash,bookEquityMinor:a.equityMinor,payoffEquityMinor:basis.payoffEquityMinor,availableCashMinor:a.liquidityView.availableCashMinor,overdueLoans:basis.defaultedLoans,stockRevision:stockBook?.stockRevision??0,multiplierBps:stockBook?.multiplierBps??10000};
      const eqEvent=action.type==='ipo-issue'?{type:'issue' as const,eventId:aid,atSimS:at,buyerId:action.buyerId,shares:action.shares,basis:equityBasis}:{type:'trade' as const,eventId:aid,atSimS:at,buyerId:action.buyerId,sellerId:action.sellerId,shares:action.shares,basis:equityBasis};
      const equity=appendFictionalEquityEvent(eqBook,eqBook.revision,eqEvent);
      next={...next,equity};
      next={...next,accounting:await post(next,action.type==='ipo-issue'?{type:'equity-issue',atSimS:at,eventId:aid}:{type:'advance',atSimS:at},aid)};
    }else{
      // R31 owns recovery terms. Advance the same accounting clock first,
      // never grant a loan or alter fleet/stock liquidation from the UI.
      next={...next,accounting:await post(next,{type:'advance',atSimS:at},aid)};
      let market=next.market;
      if(market&&inspectEnergyMarket(market).simTimeS<at)market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'advance',targetSimS:at}});
      next={...next,market,energy:market?inspectEnergyMarket(market).energy:next.energy};
      if(action.type==='liquidate-train'){
        const row=fleetRow(s,action.trainId);
        if(row.tripId||row.jobId||row.inboundYardId||row.state==='OUT_OF_SERVICE')fail('train must be inactive and owned for liquidation');
      }
      const recovered=await applyRecoveryCommand(next.accounting,src(next),cfg.governance,{id:aid.slice('r44:'.length),expectedAccountingRevision:next.accounting.revision,expectedSources:versionMap(next),action},market??undefined);
      next={...next,accounting:recovered.accounting,operations:recovered.operations,energy:recovered.energy,market:recovered.market,...(action.type==='liquidate-train'?{retiredTrains:[...(s.retiredTrains??[]),action.trainId]}:{})};
    }
    return deriveState(s,{...next,revision:checkedAdd(s.revision,1)},{kind:'other'});
  }
  async function runBoundary(s:DispatchState,at:number){
    if(!life)throw new Error('R35: lifecycle not configured');
    const b=await financialBoundary(s);
    if(b.due!==at)fail('stale financial boundary event');
    // R31 assesses grace expiry before any ordinary same-time event. Payroll,
    // interest and market are all posted against the same canonical timestamp.
    let next:DispatchState={...s,accounting:await post(s,{type:'advance',atSimS:at},await terminalId(String(at),'boundary'))};
    if(b.payroll?.at===at){
      const periodIndex=b.payroll.periodIndex;
      const operations=applyOperatingEvent(catalog,next.operations,{expectedRevision:next.operations.revision,event:{type:'overhead',period:{periodIndex,settledAtSimS:at}}});
      const receipt=findOperatingOverheadReceipt(catalog,operations,periodIndex);
      if(!receipt||receipt.type!=='overhead')return fail('canonical payroll receipt missing');
      const type=BigInt(receipt.totalCostMinor)<=BigInt(b.a.liquidityView.availableCashMinor)?'overhead':'accrue-payroll-arrears';
      next={...next,operations};next={...next,accounting:await post(next,{type,atSimS:at,periodIndex},await terminalId(String(periodIndex),'payroll'))};
    }
    if(next.market&&inspectEnergyMarket(next.market).simTimeS<at){
      const market=applyMarketAction(next.market,{expectedRevision:next.market.revision,action:{type:'advance',targetSimS:at}});
      next={...next,market,energy:inspectEnergyMarket(market).energy};
    }
    return deriveState(s,{...next,revision:checkedAdd(s.revision,1)},{kind:'other'});
  }
  /** Terminal evidence derives from canonical movement, not user-supplied
   * arrival, passenger counts, consumption, rates or costs. */
  async function closeTrip(s:DispatchState,q:ReturnType<typeof terminalEvent>,at:number):Promise<EventTransition<DispatchState>>{
    if(!life)throw new Error('R35: lifecycle not configured');
    const idx=getIdx(s);
    if(idx.receiptByCmd.has(q.commandId)||idx.closureByCmd.has(q.commandId)||idx.closureByTrip.has(q.tripId))fail('duplicate terminal command or trip');
    const r=idx.receiptByTrip.get(q.tripId)??fail('unknown dispatch receipt'),p=actualPlan(plan(r.templateId),r),tp=terminalPolicy(r.templateId);
    const m=movement.findTrip(s.movement,q.tripId)??fail('missing movement trip');
    const elapsed=at-m.departureSimS,phases=p.movement.phases,arrived=m.phaseIndex===phases.length;
    const arrival=checkedAdd(m.departureSimS,p.movement.durationS);
    if(q.outcome==='settled'&&(!arrived||at<arrival||q.cancelEventId!==null))fail('settlement requires actual arrival');
    if(q.outcome==='cancelled'&&(arrived||(elapsed<0&&r.quote.plannedDepartureSimS===undefined)||q.cancelEventId===null))fail('cannot cancel arrived or missing active trip');
    let node=p.movement.destination,distance=p.movement.distanceM,stopIndex=p.route.route.stopIds.length-1,actualAt=arrival;
    const completed=phases.filter(x=>x.kind==='MOVE'&&x.endS<=elapsed);
    if(q.outcome==='cancelled'){
      actualAt=at;
      if(m.phaseIndex<0){node=p.movement.origin;distance=0;stopIndex=0;}
      else{
        const phase=phases[m.phaseIndex];if(!phase||phase.kind==='MOVE'&&elapsed!==phase.startS)fail('cancel only at a safe station boundary');
        node=phase.from;distance=phase.distanceBeforeM;
        // Match stop occurrence by cumulative path distance, not node alone.
        let total=0;stopIndex=node===p.route.stopAnchors[0]&&distance===0?0:-1;
        for(let i=0;i<p.segments.length;i++){total=checkedAdd(total,p.segments[i]);if(total===distance&&p.route.stopAnchors[i+1]===node)stopIndex=i+1;}
        if(stopIndex<0)fail('cancel only at a scheduled station');
      }
      const d=findDemandTrip(s.demand,q.tripId)!;
      if(!life.actualSettlement&&d.claims.some(c=>c.allocated>0&&c.alightIndex<=stopIndex))fail('partial delivered OD requires explicit partial-delivery contract');
      if(distance===0&&elapsed>0)fail('unmodeled origin idle cancellation cost');
    }
    const term=findRevenueRecord(s.revenue,q.tripId)??fail('missing locked revenue');
    const trip=findDemandTrip(s.demand,q.tripId)??fail('missing reserved demand');
    const claimByBucket=new Map(trip.claims.map(c=>[c.bucketId,c]));
    const reached=(bucketId:string)=>claimByBucket.get(bucketId)!.alightIndex<=stopIndex;
    const partial=q.outcome==='cancelled'&&!!life.actualSettlement&&trip.claims.some(c=>c.allocated>0&&reached(c.bucketId));
    const demand=partial?closeDemandPartial(s.demand,{expectedRevision:s.demand.revision,tripId:q.tripId,delivery:{stopIndex,quantities:trip.claims.map(c=>({bucketId:c.bucketId,delivered:reached(c.bucketId)?c.allocated:0}))}}):closeDemand(s.demand,{expectedRevision:s.demand.revision,tripId:q.tripId,outcome:q.outcome==='settled'?'served':'released'});
    const delivered=(x:{bucketId:string;quantity:number})=>reached(x.bucketId)?x.quantity:0;
    const realized=q.outcome==='settled'||partial;
    const inspection=realized&&tp.inspectionMode==='configured'&&term.terms.passengers.length>0;
    if(partial&&inspection&&!s.incentives.config.settlementRules)fail('partial inspection requires explicit incentive policy');
    const projected=inspection?projectInspection(s.incentives,demand,s.revenue,q.tripId,term.terms.passengers.map(x=>({bucketId:x.bucketId,classId:x.classId,checked:Number(BigInt(delivered(x))*BigInt(tp.checkedBps)/10000n),...(partial?{delivered:delivered(x)}:{})}))):[];
    const passengers=realized?term.terms.passengers.map(x=>{
      const row=projected.find(y=>y.bucketId===x.bucketId&&y.classId===x.classId),paid=row?.paid??delivered(x),unpaid=row?.unpaid??0;
      const refund=tp.refunds.find(y=>y.classId===x.classId)??fail('missing refund policy');
      if(partial&&!locksPaidRefunds&&refund.minorPerPaid!=='0')fail('partial refund requires locked cancellation policy');
      const refundMinor=locksPaidRefunds?lockedRefundAmount(x,paid):minor(String(BigInt(paid)*BigInt(refund.minorPerPaid)));
      return {bucketId:x.bucketId,classId:x.classId,paid,unpaid,refundMinor};
    }):[];
    const cargo=realized?term.terms.cargo.map(x=>({consignmentId:x.consignmentId,deliveredKg:reached(x.bucketId)?x.massKg:0,finalDestinationId:findDemandBucket(s.demand,x.bucketId)!.bucket.destination})):[];
    const revenue=settleRevenue(s.revenue,demand,{expectedRevision:s.revenue.revision,expectedDemandRevision:demand.revision,tripId:q.tripId,evidence:{arrivalSimS:realized?actualAt:null,passengers,cargo}});
    const motion=await movement.actualJourney(s.movement,at,q.tripId);
    if(motion.distanceM!==distance||motion.elapsedS!==Math.max(0,actualAt-paidDeparture(r)))fail('authoritative movement prefix mismatch');
    const energyPlan=await boundEnergy(p,q.tripId,r.trainId),observed=energyPlan?energyEvidence(p,motion.elapsedS,q.outcome):null;
    let requirements:unknown=p.requirements;
    if(q.outcome==='cancelled'&&!energyPlan){
      const inputs=p.energyInputs.slice(0,completed.length);
      const next=p.energyInputs[completed.length],last=completed.at(-1)?.endS??0,wait=elapsed-last;
      if(wait>0&&next){
        const {runningUs:_runningUs,...stationary}=next;
        inputs.push({...stationary,distanceM:0,runningS:0,idleS:wait,requestedRegenWh:energyQuantity('0'),maxRegenBps:basisPoints(0)});
      }
      requirements=inputs.length?estimateEnergy(catalog,p.reference,inputs).energy:[];
    }
    const energyEvent={type:'close',reservationId:q.tripId,outcome:q.outcome==='cancelled'&&distance===0?'released':'consumed',actual:requirements};
    let market=s.market,energy:EnergyBook;
    if(market){if(inspectEnergyMarket(market).simTimeS<at)market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'advance',targetSimS:at}});
      market=energyPlan?await settleMarketTrip(market,energyPlan,{expectedRevision:market.revision,planSha256:energyPlan.sha256},observed):applyMarketAction(market,{expectedRevision:market.revision,action:energyEvent});energy=inspectEnergyMarket(market).energy;
    }else energy=energyPlan?await energyPlan.settle(s.energy,{expectedRevision:s.energy.revision,planSha256:energyPlan.sha256},observed):applyEnergyEvent(s.energy,{expectedRevision:s.energy.revision,event:energyEvent});
    let operations=s.operations,incentives=s.incentives;
    if(distance===0&&operations.policy.workforce)operations=applyOperatingEvent(catalog,operations,{expectedRevision:operations.revision,event:{type:'cancel-duty',tripId:q.tripId,atSimS:at}});
    if(distance>0){
      const segments=p.route.steps.slice(0,completed.length).map((x,i)=>({edgeId:x.edgeId,regionId:graph.regionId,trackClass:tp.trackClasses[i],distanceM:x.distanceM}));
      const crew=crewForReceipt(s,r)??fail('missing crew assignment');
      const terminals=tp.terminals.filter(x=>q.outcome==='settled'||x.stopIndex<=stopIndex&&x.activity!=='arrival');
      operations=applyOperatingEvent(catalog,operations,{expectedRevision:operations.revision,event:{type:'trip',trip:{tripId:q.tripId,trainId:r.trainId,departureSimS:paidDeparture(r),arrivalSimS:actualAt,settledAtSimS:at,stopIds:p.route.route.stopIds,distanceM:distance,segments,terminals,shifts:crew.employeeIds.map((employeeId,i)=>({shiftId:q.tripId+':crew:'+i,employeeId,startSimS:paidDeparture(r),endSimS:actualAt})),loadFactorBps:tripWearLoad(p,operations,demand,q.tripId,distance)}}});
    }
    let next:DispatchState={...s,demand,revenue,energy,market,operations,incentives};
    if(industry&&findIndustryShipment(s.industry!,industry,q.tripId)){
      const deliveredKg=cargo.reduce((n,c)=>checkedAdd(n,c.deliveredKg),0);
      next={...next,industry:applyIndustryEvent(s.industry!,industry,{kind:'settle',tripId:q.tripId,atSimS:at,deliveredKg,returnUndelivered:distance===0})};
    }
    if(feeder&&energyPlan&&observed&&distance>0){
      const pulse=feederPulse(q.tripId,at,await energyPlan.measure(observed));
      if(pulse)next={...next,feederStorage:recordFeederSettlement(next.feederStorage,feeder,pulse)};
    }
    const aid=await terminalId(q.commandId,'close');
    next={...next,accounting:await post(next,{type:'settle-trip',atSimS:at,tripId:q.tripId},aid)};
    if(inspection){
      incentives=applyIncentiveEvent(next.incentives,demand,revenue,{expectedRevision:next.incentives.revision,expectedDemandRevision:demand.revision,expectedRevenueRevision:revenue.revision,event:{type:'inspection',tripId:q.tripId,atSimS:at,classes:projected.map(x=>({bucketId:x.bucketId,classId:x.classId,checked:x.checked,collected:Number(BigInt(x.detected)*BigInt(tp.collectedBps)/10000n)}))}});
      next={...next,incentives};next={...next,accounting:await post(next,{type:'fine',atSimS:at,tripId:q.tripId},await terminalId(q.commandId,'fine'))};
    }
    if(realized&&tp.subsidyProgramId!==null){
      const program=next.incentives.config.programs.find(x=>x.program.id===tp.subsidyProgramId)??fail('unknown subsidy program');
      if((!partial||next.incentives.config.settlementRules?.allowPartialUnitGrants==='yes'&&program.unit!=='trip')&&program.serviceId===p.settings.serviceId&&same(program.stopIds,p.route.route.stopIds)&&paidDeparture(r)>=program.program.startS&&actualAt<program.program.endS&&at<program.program.endS){
        incentives=applyIncentiveEvent(next.incentives,demand,revenue,{expectedRevision:next.incentives.revision,expectedDemandRevision:demand.revision,expectedRevenueRevision:revenue.revision,event:{type:'subsidy',tripId:q.tripId,programId:tp.subsidyProgramId,atSimS:at}});
        next={...next,incentives};next={...next,accounting:await post(next,{type:'subsidy',atSimS:at,tripId:q.tripId},await terminalId(q.commandId,'subsidy'))};
      }
    }
    const asset=findOperatingMaintenance(catalog,next.operations,r.trainId)?.asset;
    if(asset&&asset.disposedAtSimS===null&&asset.depreciatedThroughSimS<at){
      operations=applyOperatingEvent(catalog,next.operations,{expectedRevision:next.operations.revision,event:{type:'depreciate',trainId:r.trainId,atSimS:at}});
      next={...next,operations};next={...next,accounting:await post(next,{type:'depreciation',atSimS:at,trainId:r.trainId,throughSimS:at},await terminalId(q.commandId,'depreciation'))};
    }
    const closure=terminalReceipt({commandId:q.commandId,tripId:q.tripId,outcome:q.outcome,atSimS:at,arrivalSimS:q.outcome==='settled'?arrival:null,nodeId:node,phaseIndex:m.phaseIndex,distanceM:distance,accountingCommandId:aid});
    const removeMove=fleet||q.outcome==='cancelled';
    const movementBook=removeMove?movement.removeTrip(next.movement,q.tripId,Boolean(fleet)):next.movement;
    const fleetEntry=fleet?fleetRecord({commandId:q.commandId,trainId:r.trainId,kind:'close',atSimS:at,tripId:q.tripId,yardId:q.outcome==='settled'?fleet.destination(r.templateId)??null:null,jobId:null}):undefined;
    return {state:deriveState(s,{...next,movement:movementBook,revision:checkedAdd(s.revision,1)},{kind:'terminal',addClosure:closure,addFleet:fleetEntry,moveRemoveTrip:removeMove?m:undefined}),cancel:q.cancelEventId?[q.cancelEventId]:[]};
  }
  const fleetId=async(commandId:string,kind:string)=>'r36:'+kind+':'+await digest({configurationSha256,commandId,kind});
  async function fleetAction(s:DispatchState,event:Readonly<SimEvent>,at:number):Promise<EventTransition<DispatchState>>{
    if(!fleet)throw Error('R36: fleet not configured');
    const done=event.kind==='fleet.complete',idx=getIdx(s);
    if(done){
      const q=fleetCompletion(event.payload),r=fleetRow(s,q.trainId);
      const job=findOperatingMaintenance(catalog,s.operations,q.trainId)?.activeJob;
      if(r.state!=='SERVICE'||r.jobId!==q.jobId||!job||job.job.id!==q.jobId||job.job.endS!==at)fail('invalid service completion time or identity');
      const operations=applyOperatingEvent(catalog,s.operations,{expectedRevision:s.operations.revision,event:{type:'service-complete',trainId:q.trainId,jobId:q.jobId,atSimS:at}});
      const commandId=await fleetId(q.jobId,'complete');
      const candidate={...s,operations};
      const accounting=await post(candidate,{type:'advance',atSimS:at},await fleetId(q.jobId,'completion-clock'));
      const item=fleetRecord({commandId,trainId:q.trainId,kind:'complete',atSimS:at,tripId:null,yardId:r.yardId,jobId:q.jobId});
      const next=deriveState(s,{...candidate,accounting,revision:checkedAdd(s.revision,1)},{kind:'other',addFleet:item});
      projectFleet(next);return {state:next};
    }
    const q=fleetCommand(event.payload),row=fleetRow(s,q.trainId);
    if(q.commandId.startsWith('r36:')||idx.fleetByCmd.has(q.commandId)||idx.receiptByCmd.has(q.commandId)||idx.closureByCmd.has(q.commandId))fail('duplicate or reserved fleet command ID');
    if(row.tripId||row.inboundYardId||row.jobId)fail('train active or in service');
    const {g,a,due}=await financialBoundary(s);
    if(due!==null&&at>=due)fail('mandatory financial boundary must run first');
    if(g.stage==='RESTART_AUTHORIZED')fail('company archived');
    const av=inspectMaintenanceAvailability(catalog,s.operations,q.trainId,at);
    if(av==='DISPOSED'||av==='UNCONFIGURED'||av==='SERVICE')fail('invalid asset availability');
    let next=s;
    let jobId:string|null=null;
    let schedule:EventTransition<DispatchState>['schedule']=[];
    if(q.action==='service'){
      if(q.yardId!==null||row.state!=='PARKED'||row.yardId===null||g.stage==='LIQUIDATION')fail('service requires owned parked train and active company');
      if(av!=='REPAIR_DUE'&&av!=='SERVICE_DUE')fail('service not due');
      jobId=await fleetId(q.commandId,'job');
      const operations=applyOperatingEvent(catalog,s.operations,{expectedRevision:s.operations.revision,event:{type:'service-start',trainId:q.trainId,jobId,atSimS:at,availableCashMinor:a.liquidityView.availableCashMinor}});
      const active=findOperatingMaintenance(catalog,operations,q.trainId)?.activeJob??fail('missing active service');
      next={...s,operations};next={...next,accounting:await post(next,{type:'maintenance',atSimS:at,jobId},await fleetId(q.commandId,'maintenance'))};
      schedule=[{kind:'fleet.complete',simTimeS:active.job.endS,payload:{trainId:q.trainId,jobId}}];
    }else if(q.action==='park'){
      if(q.yardId===null)fail('yard required');
      if(!['IDLE','ASSIGNED'].includes(row.state))fail('invalid parking transition');
      const target=fleetCheckCapacity(s,q.yardId??fail('yard required'));if(target.nodeId!==row.nodeId)fail('parking requires actual base location');
    }else {
      if(q.yardId!==null||row.state!=='PARKED')fail('invalid unpark transition');
      if(av!=='AVAILABLE')fail('train requires service before unpark');
      if(g.stage==='LIQUIDATION')fail('company cannot unpark during liquidation');
    }
    const item=fleetRecord({commandId:q.commandId,trainId:q.trainId,kind:q.action,atSimS:at,tripId:null,yardId:q.action==='service'?row.yardId:q.yardId,jobId});
    const out=deriveState(s,{...next,revision:checkedAdd(s.revision,1)},{kind:'other',addFleet:item});
    projectFleet(out);return {state:out,schedule};
  }
  const autoSeriesKey=(seriesId:string,index:number)=>digest({domain:'railway-commercial-series-v1',configurationSha256,seriesId,index});
  const tickFor=(x:CommercialSeries)=>({kind:'series.tick',simTimeS:seriesDeparture(x,x.attempts.length)-x.leadS,payload:{seriesId:x.seriesId,index:x.attempts.length}});
  function replaceSeries(s:DispatchState,x:CommercialSeries){
    const commercialSeries=seriesBook([...(s.commercialSeries??[]).filter(y=>y.seriesId!==x.seriesId),x].sort((a,b)=>cmp(a.seriesId,b.seriesId)));
    return deriveState(s,{...s,commercialSeries,revision:checkedAdd(s.revision,1)},{kind:'other'});
  }
  function verifySeriesPlan(s:DispatchState,q:ReturnType<typeof seriesRequest>){
    if(futureReservationMaxS===undefined||!s.routes||!fleet)fail('commercial series unavailable');
    const a=plan(q.outboundTemplateId),b=plan(q.inboundTemplateId);
    if(a===b||a.movement.origin!==b.movement.destination||a.movement.destination!==b.movement.origin||
      a.reference.modelId!==b.reference.modelId||!a.settings.claims.length||!b.settings.claims.length)
      fail('series requires distinct reciprocal commercial routes for the same train model');
    const routeBook=s.routes??fail('missing route registry');
    const routes=inspectLicensedRoutes(routeBook).routes;
    if(!routes.some(r=>r.routeId===a.route.route.id)||!routes.some(r=>r.routeId===b.route.route.id))fail('series route licence missing');
    const owner=findOperatingOpening(catalog,s.operations,q.trainId);
    if(owner?.catalogReference.modelId!==a.reference.modelId)fail('series train model mismatch');
    const leadS=Math.min(60,futureReservationMaxS??0);
    const min=checkedAdd(Math.max(a.movement.durationS,b.movement.durationS),checkedAdd(routeBook.policy.minDepartureGapS,leadS));
    if(q.intervalS<min||q.count>routeBook.policy.maxRepeatCount)fail('series interval or count outside safe bounds');
    seriesDeparture(q,q.count-1);
    return {a,b,leadS};
  }
  async function runOneSeriesTick(s:DispatchState,event:Readonly<SimEvent>):Promise<EventTransition<DispatchState>>{
    const at=event.simTimeS,q=seriesTick(event.payload),x=(s.commercialSeries??[]).find(y=>y.seriesId===q.seriesId);
    if(!x)return fail('unknown commercial series tick');
    if(x.status!=='running'||x.attempts.length!==q.index||tickFor(x).simTimeS!==at)return fail('invalid commercial series tick');
    const depart=seriesDeparture(x,q.index),key=await autoSeriesKey(x.seriesId,q.index);
    let next=s,move:EventTransition<DispatchState>|null=null,tripId:string|null=null,error:string|null=null,rebooked:number|undefined;
    try{
      const {a,b}=verifySeriesPlan(s,x);
      const row=fleetRow(s,x.trainId);
      const p=row.nodeId===a.movement.origin?a:row.nodeId===b.movement.origin?b:fail('series train not at a licensed terminus');
      let registry=inspectLicensedRoutes(next.routes!);
      const target=registry.routes.find(r=>r.routeId===p.route.route.id)??fail('series route licence missing');
      const current=registry.assignments.find(r=>r.trainId===x.trainId);
      if(current&&current.routeId!==target.routeId){
        const old=registry.routes.find(r=>r.routeId===current.routeId)??fail('series prior licence missing');
        next=(await runLicensedRoute(next,{type:'unassign',eventId:'series-unassign:'+key,routeId:old.routeId,routeVersion:old.version,
          expectedRouteRevision:registry.revision,trainId:x.trainId},at,x.trainId)).state;
        registry=inspectLicensedRoutes(next.routes!);
      }
      if(!registry.assignments.some(r=>r.trainId===x.trainId&&r.routeId===target.routeId))
        next=(await runLicensedRoute(next,{type:'assign',eventId:'series-assign:'+key,routeId:target.routeId,routeVersion:target.version,
          expectedRouteRevision:registry.revision,trainId:x.trainId},at,x.trainId)).state;
      const step=fairTimetable?Math.max(60,next.routes!.policy.minDepartureGapS):0;
      const candidates=[depart];
      if(step){
        const upper=BigInt(at)+BigInt(futureReservationMaxS??0);
        const free=BigInt(x.intervalS)-BigInt(p.movement.durationS)-BigInt(x.leadS);
        for(let offset=step;offset<=2*step&&BigInt(offset)<free&&BigInt(depart)+BigInt(offset)<=upper;offset+=step)candidates.push(checkedAdd(depart,offset));
      }
      const commandId='series-depart:'+key;
      for(const [i,candidate] of candidates.entries()){
        try{
          const offer=await makeOffer(next,at,{quoteId:'series-quote:'+key,trainId:x.trainId,templateId:p.settings.id,plannedDepartureSimS:candidate});
          move=await reduce(next,{...event,kind:'dispatch.execute',payload:{...offer,commandId,baseVersion:next.revision}});
          const receipt=getIdx(move.state as DispatchState).receiptByCmd.get(commandId)??fail('missing scheduled departure receipt');
          tripId=receipt.tripId;
          next=move.state as DispatchState;
          if(candidate!==depart)rebooked=candidate;
          break;
        }catch(e){if(i===candidates.length-1||!/(departure gap|TIMETABLE_CLOSED|capacity (?:conflict|exhausted)|occupancy)/i.test(reason(e)))throw e;}
      }
    }catch(e){
      const why=reason(e);
      if(!/(not stationary|not at|unavailable|mandatory financial|boundary|headway|departure gap|closed|occup|capacity (?:conflict|exhausted)|insufficient|cash|crew|route licence missing|route or assignment|maintenance|workforce|minimum rest)/i.test(why))throw e;
      next=s;move=null;error=why.slice(0,240);
    }
    const attempts=[...x.attempts,{departureSimS:depart,tripId,reason:error,...(rebooked===undefined?{}:{rescheduledDepartureSimS:rebooked})}];
    const updated:CommercialSeries={...x,attempts,status:attempts.length===x.count?'completed':'running'};
    return {state:replaceSeries(next,updated),schedule:[...(move?.schedule??[]),...(updated.status==='running'?[tickFor(updated)]:[])],cancel:move?.cancel};
  }
  async function runSeriesTick(s:DispatchState,event:Readonly<SimEvent>):Promise<EventTransition<DispatchState>>{
    if(!fairTimetable)return runOneSeriesTick(s,event);
    const at=event.simTimeS,q=seriesTick(event.payload),carrier=(s.commercialSeries??[]).find(x=>x.seriesId===q.seriesId);
    if(!carrier)return fail('unknown fair-series event');
    const finished=carrier.attempts[q.index];
    if(finished&&finished.departureSimS-carrier.leadS===at)return {state:s};
    if(carrier.status!=='running'||carrier.attempts.length!==q.index||tickFor(carrier).simTimeS!==at)return fail('invalid fair-series event');
    const chosen=orderSeriesContenders((s.commercialSeries??[]).filter(x=>x.status==='running'&&tickFor(x).simTimeS===at),at).slice(0,8);
    const schedule:EventRequest[]=[],cancel:string[]=[];
    let state=s;
    for(const x of chosen){
      const r=await runOneSeriesTick(state,{...event,payload:tickFor(x).payload});
      state=r.state as DispatchState;
      schedule.push(...(r.schedule??[]));cancel.push(...(r.cancel??[]));
    }
    // Deferred carrier still needs a real event. Other contenders retain
    // their original canonical queue entries and are not inserted twice.
    if(!chosen.some(v=>v.seriesId===carrier.seriesId))schedule.push(tickFor(carrier));
    return {state,schedule,cancel};
  }
  async function reduce(input:Readonly<DispatchState>,event:Readonly<SimEvent>):Promise<EventTransition<DispatchState>>{
    const s=decodeState(input),at=integer(event.simTimeS),idx=getIdx(s);
    if(event.kind==='fleet.command'||event.kind==='fleet.complete')return fleetAction(s,event,at);
    if(event.kind==='dispatch.financial-boundary'){if(object({atSimS:integer})(event.payload).atSimS!==at)fail('boundary time mismatch');return {state:await runBoundary(s,at)};}
    if(event.kind==='finance.command')return {state:await runFinance(s,financeCommand(event.payload),at)};
    if(event.kind==='series.tick')return runSeriesTick(s,event);
    if(event.kind==='series.register'){
      const q=seriesRequest(event.payload),{leadS}=verifySeriesPlan(s,q);
      if(q.firstDepartureSimS-at<=leadS||(s.commercialSeries??[]).some(x=>x.seriesId===q.seriesId||x.trainId===q.trainId&&x.status==='running'))
        fail('duplicate commercial series or first occurrence too soon');
      const x:CommercialSeries={...q,leadS,registeredAtSimS:at,status:'running',attempts:[]};
      return {state:replaceSeries(s,x),schedule:[tickFor(x)]};
    }
    if(event.kind==='series.cancel'){
      const q=seriesCancelPayload(event.payload),x=(s.commercialSeries??[]).find(i=>i.seriesId===q.seriesId);
      if(!x||x.status!=='running')return fail('commercial series not active');
      return {state:replaceSeries(s,{...x,status:'cancelled'}),cancel:[q.cancelEventId]};
    }
    if(event.kind==='licensed-route.command'){
      const q=routeCommand(event.payload);
      if(q.type!=='reroute')return {state:(await runLicensedRoute(s,q,at)).state};
      // Both changes share a scheduler event and a durable CAS. A failed assignment
      // never commits an intermediate train without its old route.
      const registry=inspectLicensedRoutes(s.routes??fail('missing licence registry'));
      const old=registry.routes.find(r=>r.routeId===q.previousRouteId)??fail('Previous route missing');
      const train=fleetRow(s,q.trainId);
      if(q.routeId===old.routeId||!registry.assignments.some(a=>a.trainId===q.trainId&&a.routeId===old.routeId))
        fail('Stale previous route');
      if(s.commercialSeries?.some(x=>x.trainId===q.trainId&&x.status==='running'))fail('Cancel recurring service before rerouting');
      if(!plans.some(p=>p.route.route.id===q.routeId&&p.movement.origin===train.nodeId))
        fail('Reroute must start at the current station');
      const detached=await runLicensedRoute(s,{type:'unassign',trainId:q.trainId,eventId:'detach:'+await digest(q),
        routeId:old.routeId,routeVersion:old.version,expectedRouteRevision:q.expectedRouteRevision},at);
      return {state:(await runLicensedRoute(detached.state,{type:'assign',trainId:q.trainId,eventId:q.eventId,
        routeId:q.routeId,routeVersion:q.routeVersion,expectedRouteRevision:detached.state.routes!.revision},at)).state};
    }
    if(event.kind==='dispatch.terminal'){const end=beginRailwayProfile('dispatch.closeTrip');try{return await closeTrip(s,terminalEvent(event.payload),at);}finally{end();}}
    if(event.kind==='movement.phase'){
      const end=beginRailwayProfile('dispatch.phase');
      try{
      const out=fleet?movement.reduceFleet(s.movement,event):movement.reduce(s.movement,event);
      const pid=record(event.payload,'phase').tripId as string;
      const moved=movement.findTrip(out.state,pid);
      return {state:deriveState(s,{movement:out.state,revision:checkedAdd(s.revision,1)},{kind:'phase',phaseTripId:pid,movePut:moved}),schedule:out.schedule,cancel:out.cancel};
      }finally{end();}
    }
    if(event.kind!=='dispatch.execute')return fail('unknown aggregate event');
    const endExec=beginRailwayProfile('dispatch.execute');
    try{
    const q=executeInput(event.payload),p=plan(q.templateId),offer=q.quote,departure=offer.plannedDepartureSimS??at;
    if(p.settings.timetable){
      const window=projectDispatchTimetable(p.settings.timetable,departure);
      if(!window.open)fail('TIMETABLE_CLOSED nextOpenSimS='+String(window.nextOpenSimS));
    }
    if(q.baseVersion>s.revision||offer.quote.stateVersion!==q.baseVersion)fail('stale quote revision');
    if(s.receipts.length>=cfg.maxReceipts||idx.receiptByCmd.has(q.commandId)||idx.receiptByQuote.has(offer.quote.id)||idx.closureByCmd.has(q.commandId)||idx.fleetByCmd.has(q.commandId))fail('duplicate dispatch or receipt limit');
    await validateTripQuote(graph,p.request,offer,{quoteSha256:q.quoteSha256,trainId:offer.quote.trainId,stateVersion:q.baseVersion,simTimeS:at,configurationSha256});
    const v=await preview(s,at,offer.quote.trainId,q.templateId,offer.quote.id,offer.plannedDepartureSimS);
    if(v.allocationSha256!==q.allocationSha256)fail('quoted demand allocation changed');
    const recalculated=await createTripQuote(graph,p.request,p.route,{id:offer.quote.id,trainId:offer.quote.trainId,stateVersion:q.baseVersion,issuedAtSimS:offer.issuedAtSimS,expiresAtSimS:offer.quote.expiresAtSimS,configurationSha256,terms:v.terms,...(offer.plannedDepartureSimS===undefined?{}:{plannedDepartureSimS:offer.plannedDepartureSimS})});
    if(recalculated.quoteSha256!==q.quoteSha256)fail('quoted terms changed');
    // All following calls are pure candidates. No assignment to committed state
    // until R32 and the controller validate the entire resulting snapshot.
    const moveEvent={...event,kind:'movement.reserve',payload:{tripId:v.tid,trainId:offer.quote.trainId,planId:v.p.movement.id,departureSimS:departure}};
    const m=fleet?movement.reduceFleet(s.movement,moveEvent,fleetRow(s,offer.quote.trainId).nodeId):movement.reduce(s.movement,moveEvent);
    let market=s.market,energy:EnergyBook;
    if(market){
      const mv=inspectEnergyMarket(market);
      if(mv.simTimeS>at)fail('market clock ahead of simulation');
      if(mv.simTimeS<at)market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'advance',targetSimS:at}});
      market=v.energyPlan?reserveMarketTrip(market,v.energyPlan,{expectedRevision:market.revision,planSha256:v.energyPlan.sha256}):applyMarketAction(market,{expectedRevision:market.revision,action:{type:'reserve',reservationId:v.tid,requirements:p.requirements}});
      energy=inspectEnergyMarket(market).energy;
    }else energy=v.energyPlan?v.energyPlan.reserve(s.energy,{expectedRevision:s.energy.revision,planSha256:v.energyPlan.sha256}):applyEnergyEvent(s.energy,{expectedRevision:s.energy.revision,event:{type:'reserve',reservationId:v.tid,requirements:p.requirements}});
    const books={...s,demand:v.demand,revenue:v.revenue,energy,market,operations:v.operations,...(v.industryBook?{industry:v.industryBook}:{})};
    const aid=await accountingId(q.commandId);
    if(findAccountingTransaction(s.accounting,aid))fail('accounting command identity already used');
    const accounting=(await applyGovernedAccountingCommand(s.accounting,src(books),cfg.governance,{expectedRevision:s.accounting.revision,expectedSources:versionMap(books),commandId:aid,action:{type:'reserve-trip',atSimS:at,tripId:v.tid,amountMinor:offer.quote.reserveMinor,...(offer.plannedDepartureSimS===undefined?{}:{plannedDepartureSimS:departure})}})).accounting;
    const receipt=receiptDecoder({commandId:q.commandId,quoteId:offer.quote.id,templateId:q.templateId,trainId:offer.quote.trainId,tripId:v.tid,atSimS:at,quote:offer,quoteSha256:q.quoteSha256,allocationSha256:q.allocationSha256,accountingCommandId:aid,...v.payload});
    const moveReserved=movement.findTrip(m.state,v.tid);
    const fleetEntry=fleet?fleetRecord({commandId:q.commandId,trainId:offer.quote.trainId,kind:'dispatch',atSimS:at,tripId:v.tid,yardId:fleet.destination(q.templateId)??null,jobId:null}):undefined;
    return {state:deriveState(s,{...books,accounting,movement:m.state,revision:checkedAdd(s.revision,1)},{kind:'execute',addReceipt:receipt,addFleet:fleetEntry,movePut:moveReserved}),schedule:m.schedule,cancel:m.cancel};
    }finally{endExec();}
  }
  const scheduler=createScheduler<DispatchState>({policySha256:configurationSha256,graphSha256s:[graph.graphSha256],maxPending:cfg.maxPending,decodeState,events,reduce,nextBoundary:async s=>{
    const {due}=await financialBoundary(s);return due===null?null:{simTimeS:due,kind:'dispatch.financial-boundary'};
  }});
  function parsePhasePayload(payload:unknown):{tripId:string;phaseIndex:number}{
    if(payload!==null&&typeof payload==='object'){
      const p=payload as Record<string,unknown>;
      if(typeof p.tripId==='string'&&typeof p.phaseIndex==='number'&&Number.isSafeInteger(p.phaseIndex)&&isTrustedFrozen(payload))return {tripId:p.tripId,phaseIndex:p.phaseIndex};
    }
    return object({tripId:id,phaseIndex:integer})(payload);
  }
  async function verifyReceiptAndClosure(
    r:DispatchReceipt,
    s:Snapshot,
    b:DispatchState,
    closure:TerminalReceipt|undefined,
    m:MovementBook['trips'][number]|undefined,
    er:ReturnType<typeof findEnergyReservation>|undefined,
    cash:ReturnType<typeof findLiquidityReservation>|undefined,
  ){
    const base=plan(r.templateId);
    const booked=actualBookedPayload(base,b.demand,r.tripId,r.atSimS);
    if(booked.payloadKg!==r.payloadKg||booked.payloadSlotsKg?.length!==r.payloadSlotsKg?.length||
      booked.payloadSlotsKg?.some((kg,i)=>kg!==r.payloadSlotsKg?.[i]))fail('locked movement payload differs from booked manifest');
    const p=actualPlan(base,r),d=findDemandTrip(b.demand,r.tripId)!,rev=findRevenueRecord(b.revenue,r.tripId)!;
    if(base.movement.payloadCapacityKg!==undefined&&rev?.terms.promisedDurationS!==p.movement.durationS)fail('loaded movement differs from promised term');
    const bound=await boundEnergy(p,r.tripId,r.trainId);
    if(bound){const reserved=findEnergyReserveEvent(b.energy,r.tripId);if(!reserved||reserved.type!=='reserve'||reserved.planSha256!==bound.sha256)fail('bound trip reservation mismatch');if(closure){
      const measured=await bound.verifySettlement(b.energy,energyEvidence(p,Math.max(0,(closure.arrivalSimS??closure.atSimS)-paidDeparture(r)),closure.outcome));
      if(feeder){
        const pulse=closure.distanceM>0?feederPulse(r.tripId,closure.atSimS,measured):null;
        const metered=findFeederSettlement(b.feederStorage!,r.tripId);
        if(pulse?(metered?.energyEvidenceSha256!==pulse.energyEvidenceSha256||metered.brakingInputWh!==pulse.brakingInputWh||metered.settledAtSimS!==pulse.settledAtSimS):!!metered)
          fail('shared feeder receipt differs from terminal traction evidence');
      }
    }}
    if(b.operations.policy.workforce){const duty=findOperatingDuty(catalog,b.operations,r.tripId);if(!duty||duty.trainId!==r.trainId||duty.status!==(closure?(closure.distanceM?'settled':'cancelled'):'assigned'))fail('trip duty history mismatch');}
    if(!d||!rev||!er||!cash)return fail('missing dispatch source history');
    if((p.settings.freightLoad||p.settings.freightCompartments)&&d.cargoCapacityKg!==p.cargoCapacityKg)fail('dispatch freight capacity mismatch');
    if(r.atSimS>s.simTimeS||r.tripId!==await tripId(r.quoteId)||r.accountingCommandId!==await accountingId(r.commandId)||(!closure||(!fleet&&closure.outcome==='settled'))&&(!m||m.trainId!==r.trainId||m.planId!==p.movement.id||m.departureSimS!==paidDeparture(r))||d.dispatchSimS!==paidDeparture(r)||rev.terms.policySha256!==configurationSha256||r.quote.quote.id!==r.quoteId||r.quote.quote.stateVersion>=b.revision||cash.amountMinor!==r.quote.quote.reserveMinor||await allocationSeal(d.claims,(p.settings.dynamicPricing||locksPaidRefunds)?rev.terms:undefined)!==r.allocationSha256)fail('dispatch receipt binding mismatch');
    if(industry){
      const mapped=industrialMaterial(base),shipment=findIndustryShipment(b.industry!,industry,r.tripId);
      const kg=rev.terms.cargo.reduce((n,c)=>n+BigInt(c.massKg),0n);
      if(mapped&&kg>0n){
        if(!shipment||shipment.material!==mapped||shipment.kg!==kg||shipment.at!==r.atSimS||!!shipment.settled!==!!closure)
          return fail('industrial reservation differs from actual freight manifest');
        if(closure&&(!rev.closed||shipment.settled?.at!==closure.atSimS||
          shipment.settled.deliveredKg!==rev.closed.evidence.cargo.reduce((n,c)=>n+BigInt(c.deliveredKg),0n)||
          shipment.settled.returnUndelivered!==(closure.distanceM===0)))fail('industrial delivery differs from terminal evidence');
      }else if(shipment)fail('unmapped industry shipment');
    }
    if(locksPaidRefunds)for(const passenger of rev.terms.passengers){
      const claim=d.claims.find(c=>c.bucketId===passenger.bucketId)??fail('missing locked REFUND claim');
      const distanceM=p.segments.slice(claim.boardIndex,claim.alightIndex).reduce((total,metres)=>checkedAdd(total,metres),0);
      const fare=calculateFare({distanceM,policy:passenger.policy});
      if(!same(passenger.refundPolicy,lockedRefundPolicy(r.templateId,passenger.classId,passenger.quantity,fare)))fail('refund terms differ from configured fare class');
      if(rev.closed&&d.status!=='released'){
        const paid=rev.closed.evidence.passengers.find(x=>x.bucketId===passenger.bucketId&&x.classId===passenger.classId)??fail('missing refund receipt');
        if(paid.refundMinor!==lockedRefundAmount(passenger,paid.paid))fail('refund differs from locked paid tickets');
      }
    }
    if(p.settings.timetable&&!projectDispatchTimetable(p.settings.timetable,paidDeparture(r)).open)fail('receipt outside timetable');
    await validateTripQuote(graph,p.request,r.quote,{quoteSha256:r.quoteSha256,trainId:r.trainId,stateVersion:r.quote.quote.stateVersion,simTimeS:r.atSimS,configurationSha256});
    const tx=findAccountingTransaction(b.accounting,r.accountingCommandId);
    if(!tx||tx.action.type!=='reserve-trip'||tx.action.tripId!==r.tripId||tx.action.atSimS!==r.atSimS||tx.action.amountMinor!==cash.amountMinor||tx.action.plannedDepartureSimS!==r.quote.plannedDepartureSimS)fail('missing accounting reservation transaction');
    const sums=new Map<string,bigint>();for(const x of er.allocations)sums.set(x.unit,(sums.get(x.unit)??0n)+BigInt(x.quantity));
    if(!same([...sums].sort((x,y)=>cmp(x[0],y[0])).map(([unit,n])=>({unit,quantity:String(n)})),r.quote.quote.energy.map(x=>({unit:x.unit,quantity:x.quantity})).sort((x,y)=>cmp(x.unit,y.unit))))fail('locked energy quantities mismatch');
    if(closure){
      const closeTx=findAccountingTransaction(b.accounting,closure.accountingCommandId);
      if(closure.accountingCommandId!==await terminalId(closure.commandId,'close')||closure.atSimS<r.atSimS||closure.atSimS>s.simTimeS||!closeTx||closeTx.action.type!=='settle-trip'||closeTx.action.tripId!==r.tripId||closeTx.action.atSimS!==closure.atSimS||!rev.closed||!er.closed||!cash.closed)fail('terminal receipt binding mismatch');
      const op=findOperatingTripEvent(catalog,b.operations,r.tripId);
      if(life?.actualSettlement?.wearLoad===BOOKING_LOAD_WEAR&&closure.distanceM>0&&
        (!op||op.type!=='trip'||op.trip.loadFactorBps!==tripWearLoad(p,b.operations,b.demand,r.tripId,closure.distanceM)))
        fail('terminal wear differs from locked payload and traveled distance');
      if(closure.outcome==='settled'){
        if(d.status!=='served'||er.closed?.outcome!=='consumed'||(!fleet&&(!m||m.phaseIndex!==p.movement.phases.length))||(fleet&&!!m)||closure.phaseIndex!==p.movement.phases.length||closure.nodeId!==p.movement.destination||closure.distanceM!==p.movement.distanceM||closure.arrivalSimS!==checkedAdd(paidDeparture(r),p.movement.durationS)||rev.closed?.evidence.arrivalSimS!==closure.arrivalSimS||!op||op.type!=='trip'||op.trip.distanceM!==closure.distanceM||op.trip.arrivalSimS!==closure.arrivalSimS)fail('settled trip evidence mismatch');
      }else if(m||(d.status!=='released'&&!(life?.actualSettlement&&d.status==='partial'))||closure.arrivalSimS!==null||rev.closed?.evidence.arrivalSimS!==(d.status==='partial'?closure.atSimS:null)||closure.distanceM>=p.movement.distanceM||(closure.distanceM===0?(er.closed?.outcome!=='released'||!!op||closure.nodeId!==p.movement.origin||closure.atSimS>paidDeparture(r)):(er.closed?.outcome!=='consumed'||!op||op.type!=='trip'||op.trip.distanceM!==closure.distanceM||op.trip.arrivalSimS!==closure.atSimS)))fail('cancelled trip evidence mismatch');
      if(closure.outcome==='cancelled'){
        const elapsed=closure.atSimS-paidDeparture(r),phases=p.movement.phases;
        if(closure.phaseIndex===-1){
          if(elapsed>0||closure.distanceM!==0||closure.nodeId!==p.movement.origin)fail('invalid predeparture cancellation position');
        }else{
          const phase=phases[closure.phaseIndex];
          if(!phase||elapsed<phase.startS||elapsed>=phase.endS||phase.kind==='MOVE'&&elapsed!==phase.startS||phase.from!==closure.nodeId||phase.distanceBeforeM!==closure.distanceM)fail('cancelled position does not match actual phase');
          let distance=0,stopIndex=closure.nodeId===p.route.stopAnchors[0]&&closure.distanceM===0?0:-1;
          for(let i=0;i<p.segments.length;i++){distance=checkedAdd(distance,p.segments[i]);if(distance===closure.distanceM&&p.route.stopAnchors[i+1]===closure.nodeId)stopIndex=i+1;}
          if(stopIndex<0||d.status==='partial'&&d.delivery?.stopIndex!==stopIndex||d.claims.some(c=>deliveredDemandQuantity(d,c.bucketId)!==(c.alightIndex<=stopIndex?c.allocated:0)))fail('cancelled station or partial-delivery mismatch');
        }
      }
      return null;
    }
    const phase=m!.phaseIndex+1,phases=p.movement.phases;
    if(m!.phaseIndex>=0){const t=checkedAdd(m!.departureSimS,m!.phaseIndex===phases.length?p.movement.durationS:phases[m!.phaseIndex].startS);if(t>s.simTimeS)fail('movement phase in future');}
    if(phase<=phases.length){const t=checkedAdd(m!.departureSimS,phase===phases.length?p.movement.durationS:phases[phase].startS);if(t<s.simTimeS)fail('overdue movement phase');return {phaseIndex:phase,simTimeS:t};}
    return null;
  }
  async function verify(input:unknown):Promise<Snapshot>{
    const finishProfile=beginRailwayProfile('aggregate.verify');
    try {
    if(input!==null&&typeof input==='object'&&verifiedSnapshots.has(input))return input as Snapshot;
    const s=await scheduler.restore(input),b=s.state,idx=getIdx(b);
    await requireSupplierPolicy(b.market);
    if(verifiedSnapshots.has(s))return s;
    if(offeredYards.size){
      const paid=acquiredYards(b);
      const locked=(id:string|null)=>id!==null&&offeredYards.has(id)&&!paid.has(id);
      if(b.extraTrains?.some(t=>locked(t.yardId))||b.fleetHistory.some(e=>locked(e.yardId))||
         Object.keys(b.yardExtras??{}).some(locked))fail('Unpaid yard in fleet history');
    }
    if(b.extraTrains?.length){
      for(const r of b.extraTrains){
        const own=findOperatingOpening(catalog,b.operations,r.trainId)??fail('missing purchased train in operating roster');
        if(!same(own.catalogReference,r.catalogReference)||own.train.companyId!==cfg.governance.companyId||
            !fleet||fleet.yard(r.yardId).nodeId!==r.nodeId||fleet.yard(r.yardId).base.id!==own.train.baseId)
          fail('purchased train roster disagrees with ownership or yard');
      }
      movement.syncRoster(b.extraTrains);
    }
    if(b.operations.policy.workforce?.crewRestS!==life?.actualSettlement?.crewRestS)fail('crew rest policy differs from authoritative lifecycle');
    if(recurringPassenger){
      for(const [id,total] of passengerAnchors){
        const {kind,bucket}=findDemandBucket(b.demand,id)??fail('missing opening gravity passenger anchor');
        if(kind!=='passenger'||bucket.intervalStartS!==0||bucket.intervalEndS!==recurringPassenger.periodS||bucket.total!==total)fail('invalid gravity passenger anchor');
      }
      for(const row of b.demand.buckets){
        const bucketId=row.bucket.id;
        if(!bucketId.startsWith('pax-cohort:'))continue;
        const anchorId=bucketId.slice('pax-cohort:'.length,bucketId.lastIndexOf(':'));
        const anchor=findDemandBucket(b.demand,anchorId);
        if(!passengerAnchors.has(anchorId)||!anchor||row.bucket.intervalStartS>s.simTimeS)return fail('untrusted gravity passenger cohort');
        const expected=recurringPassengerCohort(b.demand,anchor,row.bucket.intervalStartS);
        if(!expected.existing||expected.row.bucket.id!==bucketId)fail('gravity passenger cohort identity mismatch');
      }
    }
    if(freightAnchors.size){
      for(const id of freightAnchors){
        const anchor=findDemandBucket(b.demand,id);
        if(!anchor||anchor.kind!=='freight'||anchor.bucket.intervalStartS!==0)fail('missing opening freight anchor');
      }
      for(const row of b.demand.buckets){
        const bucketId=row.bucket.id;
        if(!bucketId.startsWith('freight-cohort:'))continue;
        const anchorId=bucketId.slice('freight-cohort:'.length,bucketId.lastIndexOf(':'));
        const anchor=findDemandBucket(b.demand,anchorId);
        if(!freightAnchors.has(anchorId)||!anchor||row.bucket.intervalStartS>s.simTimeS)return fail('untrusted freight cohort');
        const expected=recurringFreightCohort(b.demand,anchor,row.bucket.intervalStartS);
        if(!expected.existing||expected.row.bucket.id!==bucketId)fail('freight cohort identity mismatch');
      }
    }
    if(b.routes){await verifyLicensedRoutes(graph,catalog,b.routes);if(b.routes.policy.companyId!==cfg.governance.companyId||inspectLicensedRoutes(b.routes).simTimeS>s.simTimeS)fail('route registry company or clock mismatch');}
    await decodeAccountingBook(b.accounting,src(b));
    const a=await inspectAccountingBook(b.accounting,src(b)),energy=inspectEnergyBook(b.energy);
    if(a.pending.dividends?.length||a.pending.routeFees?.length||a.pending.marketFees?.length)fail('unrecognized route licence or market fees');
    const {due}=await financialBoundary(b);
    if(a.liquidityView.simTimeS>s.simTimeS||(due!==null&&(life?s.simTimeS>due:s.simTimeS>=due)))fail('unreconciled financial clock');
    if(b.market&&inspectEnergyMarket(b.market).simTimeS>s.simTimeS)fail('market clock ahead of simulation');

    // Incremental fast-verify path for internal steps whose ancestor already passed full verify.
    if(b.receipts.length>0){
      const chain:InternalTrans[]=[];
      let curState:DispatchState|undefined=b,ancMeta:VerifiedMeta|undefined;
      while(curState&&chain.length<=8192){
        ancMeta=verifiedStateMeta.get(curState);
        if(ancMeta)break;
        const tr=internalTransitions.get(curState);
        if(!tr)break;
        chain.push(tr);curState=tr.prevState;
      }
      if(ancMeta&&chain.length>0&&chain.every(t=>t.kind!=='other')&&(!fleet||!ancMeta.hasActiveService)){
        if(fleet){
          getFleetState(b);
          for(const tr of chain){if(tr.kind==='execute'||tr.kind==='terminal'){const cid=tr.receipt?.commandId??tr.closure?.commandId;const h=cid?idx.fleetByCmd.get(cid):undefined;if(h&&h.atSimS>s.simTimeS)fail('future fleet record');}}
        }
        const touchedTrips=new Set<string>(),newReceipts:DispatchReceipt[]=[],newClosures:TerminalReceipt[]=[];
        for(const tr of chain){
          if(tr.receipt){newReceipts.push(tr.receipt);touchedTrips.add(tr.receipt.tripId);}
          if(tr.closure){newClosures.push(tr.closure);touchedTrips.add(tr.closure.tripId);}
          if(tr.phaseTripId)touchedTrips.add(tr.phaseTripId);
        }
        for(const r of newReceipts){
          const closure=idx.closureByTrip.get(r.tripId);
          await verifyReceiptAndClosure(r,s,b,closure,movement.findTrip(b.movement,r.tripId),findEnergyReservation(b.energy,r.tripId),findLiquidityReservation(a.liquidity,r.tripId));
        }
        for(const cl of newClosures){
          const r=idx.receiptByTrip.get(cl.tripId)??fail('orphan terminal receipt');
          await verifyReceiptAndClosure(r,s,b,cl,movement.findTrip(b.movement,cl.tripId),findEnergyReservation(b.energy,cl.tripId),findLiquidityReservation(a.liquidity,cl.tripId));
        }
        for(const tid of touchedTrips){
          const r=idx.receiptByTrip.get(tid);if(!r)continue;
          if(idx.closureByTrip.has(tid))continue;
          const p=actualPlan(plan(r.templateId),r),m=movement.findTrip(b.movement,tid);
          if(!m||m.trainId!==r.trainId||m.planId!==p.movement.id)return fail('movement phase consistency mismatch');
          const phases=p.movement.phases,phase=m.phaseIndex+1;
          if(m.phaseIndex>=0){const t=checkedAdd(m.departureSimS,m.phaseIndex===phases.length?p.movement.durationS:phases[m.phaseIndex].startS);if(t>s.simTimeS)fail('movement phase in future');}
          if(phase<=phases.length){const t=checkedAdd(m.departureSimS,phase===phases.length?p.movement.durationS:phases[phase].startS);if(t<s.simTimeS)fail('overdue movement phase');}
        }
        const activeCount=idx.activeReceiptsByTrip.count;
        if(countActiveLiquidityReservations(a.liquidity)!==activeCount||energyActiveReservationCount(b.energy)!==activeCount)fail('orphan or missing active reservation');
        if(life){
          if(due===null){if(s.pendingEvents.length>0&&s.pendingEvents[0].kind==='dispatch.financial-boundary')fail('invalid mandatory boundary queue');}
          else{
            let lo=0,hi=s.pendingEvents.length;
            while(lo<hi){const mid=(lo+hi)>>>1;if(s.pendingEvents[mid].simTimeS<due)lo=mid+1;else hi=mid;}
            const first=s.pendingEvents[lo];
            if(!first||first.simTimeS!==due||first.kind!=='dispatch.financial-boundary')fail('invalid mandatory boundary queue');
          }
        }
        verifiedSnapshots.add(s);
        verifiedStateMeta.set(b,{activeCount,hasActiveService:ancMeta.hasActiveService});
        internalTransitions.delete(b);
        return s;
      }
    }

    if(fleet){
      projectFleet(b);
      for(const h of b.fleetHistory){
        if(h.atSimS>s.simTimeS)fail('future fleet record');
        if(h.kind==='service'){
          if(h.jobId!==await fleetId(h.commandId,'job'))fail('service job identity mismatch');
          const aid=await fleetId(h.commandId,'maintenance'),tx=findAccountingTransaction(b.accounting,aid);
          if(!tx||tx.action.type!=='maintenance'||tx.action.jobId!==h.jobId||tx.action.atSimS!==h.atSimS)fail('service accounting mismatch');
        }
        if(h.kind==='complete'){
          if(h.commandId!==await fleetId(h.jobId!,'complete'))fail('service completion identity mismatch');
          const aid=await fleetId(h.jobId!,'completion-clock'),tx=findAccountingTransaction(b.accounting,aid);
          if(!tx||tx.action.type!=='advance'||tx.action.atSimS!==h.atSimS)fail('service completion accounting clock mismatch');
        }
      }
    }
    const ids=sortedIds(b.receipts.filter(r=>!idx.closureByTrip.has(r.tripId)).map(r=>r.tripId));
    for(const actual of [b.movement.trips.filter(t=>!idx.closureByTrip.has(t.tripId)).map(t=>t.tripId),b.demand.trips.filter(t=>t.status==='reserved').map(t=>t.tripId),b.revenue.records.filter(r=>!r.closed).map(r=>r.terms.tripId),energy.reservations.filter(r=>!r.closed).map(r=>r.id),a.liquidityView.reservations.filter(r=>!r.closed).map(r=>r.id)])if(!sameSortedIds(ids,sortedIds(actual)))fail('orphan or missing active reservation');
    const erById=new Map(energy.reservations.map(r=>[r.id,r]));
    const cashById=new Map(a.liquidityView.reservations.map(r=>[r.id,r]));
    const expected=new Map<string,{phaseIndex:number;simTimeS:number}>();
    for(const r of b.receipts){
      const closure=idx.closureByTrip.get(r.tripId),m=movement.findTrip(b.movement,r.tripId);
      const exp=await verifyReceiptAndClosure(r,s,b,closure,m,erById.get(r.tripId),cashById.get(r.tripId));
      if(exp)expected.set(r.tripId,exp);
    }
    const servicePending=new Map<string,{trainId:string;at:number}>();
    if(fleet)for(const x of inspectOperatingBook(catalog,b.operations).maintenance)if(x.activeJob){
      if(x.activeJob.job.endS<s.simTimeS)fail('overdue service completion');
      servicePending.set(x.activeJob.job.id,{trainId:x.trainId,at:x.activeJob.job.endS});
    }
    if(b.industry?.entries.some(e=>!idx.receiptByTrip.has(e.tripId)||e.atSimS>s.simTimeS))fail('orphan or future industry event');
    if(b.closures.some(c=>!idx.receiptByTrip.has(c.tripId)))fail('orphan terminal receipt');
    if(b.feederStorage){
      const metered=new Set(b.feederStorage.history.map(r=>r.tripId)),order=b.market?.actions.flatMap(a=>a.type==='close'&&metered.has(a.reservationId)?[a.reservationId]:[])??[];
      if(!same(order,b.feederStorage.history.map(r=>r.tripId))||b.feederStorage.history.some(r=>!idx.closureByTrip.has(r.tripId)||!plan(idx.receiptByTrip.get(r.tripId)!.templateId).electric))
        fail('orphan or reordered feeder meter receipt');
    }
    const boundary=s.pendingEvents.filter(e=>e.kind==='dispatch.financial-boundary');
    if(life){
      if(due===null?boundary.length!==0:boundary.length!==1||boundary[0].simTimeS!==due||s.pendingEvents.some(e=>e.simTimeS===due&&e.sequence<boundary[0].sequence))fail('invalid mandatory boundary queue');
    }else if(boundary.length)fail('unexpected financial boundary');
    const seriesPending=new Map((b.commercialSeries??[]).filter(x=>x.status==='running').map(x=>[x.seriesId,x]));
    const consumedCohortTicks=new Set<string>();
    for(const x of b.commercialSeries??[]){
      if(futureReservationMaxS===undefined||x.leadS!==Math.min(60,futureReservationMaxS)||x.attempts.length>x.count||
        (x.status==='completed')!==(x.attempts.length===x.count))fail('invalid commercial series state');
      for(const [i,a] of x.attempts.entries()){
        if(a.departureSimS!==seriesDeparture(x,i)||a.departureSimS-x.leadS>s.simTimeS||((a.tripId===null)===(a.reason===null)))fail('invalid commercial series attempt');
        const scheduled=a.rescheduledDepartureSimS??a.departureSimS;
        if(a.rescheduledDepartureSimS!==undefined&&(!fairTimetable||!a.tripId||scheduled<=a.departureSimS||scheduled-(a.departureSimS-x.leadS)>(futureReservationMaxS??0)))
          fail('invalid revised timetable term');
        if(a.tripId){
          const k=await autoSeriesKey(x.seriesId,i),r=idx.receiptByCmd.get('series-depart:'+k);
          if(!r||r.tripId!==a.tripId||r.trainId!==x.trainId||r.quote.plannedDepartureSimS!==scheduled)fail('commercial series departure evidence mismatch');
        }
      }
    }
    for(const e of s.pendingEvents){
      if(e.kind==='dispatch.financial-boundary')continue;
      if(e.kind==='series.tick'){
        const p=seriesTick(e.payload);
        const occurred=fairTimetable?(b.commercialSeries??[]).find(x=>x.seriesId===p.seriesId):undefined;
        if(occurred&&occurred.attempts[p.index]&&e.simTimeS===s.simTimeS&&occurred.attempts[p.index].departureSimS-occurred.leadS===e.simTimeS){
          const key=JSON.stringify([p.seriesId,p.index]);
          if(consumedCohortTicks.has(key))fail('duplicate already processed fair-group tick');
          consumedCohortTicks.add(key);continue;
        }
        const x=seriesPending.get(p.seriesId);
        if(!x||p.index!==x.attempts.length||e.simTimeS!==tickFor(x).simTimeS)fail('invalid or duplicate commercial series tick');
        seriesPending.delete(p.seriesId);continue;
      }
      if(e.kind==='fleet.complete'){const q=fleetCompletion(e.payload),j=servicePending.get(q.jobId);if(!j||j.trainId!==q.trainId||j.at!==e.simTimeS)fail('invalid service completion queue');servicePending.delete(q.jobId);continue;}
      if(e.kind!=='movement.phase')fail('unexpected pending aggregate event');
      const p=parsePhasePayload(e.payload),x=expected.get(p.tripId);
      if(!x||x.phaseIndex!==p.phaseIndex||x.simTimeS!==e.simTimeS)fail('invalid or duplicate pending phase');
      expected.delete(p.tripId);
    }
    if(seriesPending.size)fail('missing commercial series tick');
    if(expected.size||servicePending.size)fail('missing movement or service phase');
    verifiedSnapshots.add(s);
    verifiedStateMeta.set(b,{activeCount:idx.activeReceiptsByTrip.count,hasActiveService:servicePending.size>0});
    internalTransitions.delete(b);
    return s;
    } finally { finishProfile(); }
  }
  const syncedBoundaries=new WeakMap<object,number|null>();
  // Keep exactly one next mandatory event in the single R32 queue. Explicit
  // resequencing of same-time ordinary events guarantees boundary first without
  // adding a hidden comparator priority or partition-dependent idle timestamps.
  async function syncBoundary(s:Snapshot,prevBoundaryHint?:Snapshot):Promise<Snapshot>{
    if(!life)return s;
    const endSync=beginRailwayProfile('dispatch.syncBoundary');
    try{
    const {due}=await financialBoundary(s.state);
    if(due!==null&&due<s.simTimeS)fail('overdue financial boundary');
    if(prevBoundaryHint&&syncedBoundaries.has(prevBoundaryHint)&&syncedBoundaries.get(prevBoundaryHint)===due&&s.pendingEvents.length>256){
      if(due===null){syncedBoundaries.set(s,null);return s;}
      let lo=0,hi=s.pendingEvents.length;
      while(lo<hi){const mid=(lo+hi)>>>1;if(s.pendingEvents[mid].simTimeS<due)lo=mid+1;else hi=mid;}
      const first=s.pendingEvents[lo];
      if(first&&first.simTimeS===due&&first.kind==='dispatch.financial-boundary'){syncedBoundaries.set(s,due);return s;}
    }
    const old=s.pendingEvents.filter(e=>e.kind==='dispatch.financial-boundary');
    if(due===null){
      const out=old.length?await scheduler.cancel(s,old.map(e=>e.id)):s;
      syncedBoundaries.set(out,null);return out;
    }
    const ordinary=s.pendingEvents.filter(e=>e.kind!=='dispatch.financial-boundary'&&e.simTimeS===due);
    if(old.length===1&&old[0].simTimeS===due&&ordinary.every(e=>e.sequence>old[0].sequence)){syncedBoundaries.set(s,due);return s;}
    const remove=[...old,...ordinary];let out=remove.length?await scheduler.cancel(s,remove.map(e=>e.id)):s;
    const res=await scheduler.enqueue(out,[{kind:'dispatch.financial-boundary',simTimeS:due,payload:{atSimS:due}},...ordinary.map(e=>({kind:e.kind,simTimeS:e.simTimeS,payload:e.payload}))]);
    syncedBoundaries.set(res,due);return res;
    }finally{endSync();}
  }
  function controller(initial:Snapshot,restored:Offer[]=[],retiredInput:RetiredQuote[]=[]){
    let current=initial,tail:Promise<unknown>=Promise.resolve();
    const issued=new Map<string,Offer>(restored.map(o=>[o.quote.quote.id,o]));
    const retired=new Map(retiredInput.map(r=>[r.quoteId,r]));
    function maintainQuotes(){
      const idx=getIdx(current.state);
      for(const [key,o] of issued){
        if(idx.receiptByQuote.has(key)){issued.delete(key);continue;}
        if(o.quote.quote.stateVersion!==current.state.revision||o.quote.quote.expiresAtSimS<=current.simTimeS){
          if(!retired.has(key)&&retired.size>=MAX_RETIRED_QUOTES)fail('retired quote identity limit; preserve history');
          retired.set(key,retiredQuote({quoteId:key,templateId:o.templateId,trainId:o.quote.quote.trainId,stateVersion:o.quote.quote.stateVersion,issuedAtSimS:o.quote.issuedAtSimS,quoteSha256:o.quoteSha256}));issued.delete(key);
        }
      }
    }
    function serial<T>(fn:()=>Promise<T>):Promise<T>{const run=tail.then(fn);tail=run.then(()=>undefined,()=>undefined);return run;}
    function cas(value:unknown){if(sha256(value)!==current.checksum)fail('STALE_SNAPSHOT');}
    /** Read-only current-window advice; not a quote, grant, or promise about a future snapshot. */
    async function previewDispatchReservation(input:unknown,expectedChecksum:unknown){
      const q=quoteInput(input),expected=sha256(expectedChecksum);
      if(q.quoteId.startsWith('series-quote:'))fail('reserved recurring quote identity');
      return serial(async()=>{
        cas(expected);
        const {state,simTimeS,pendingEvents}=current,p=plan(q.templateId);
        if(pendingEvents.length&&pendingEvents[0].simTimeS<=simTimeS)fail('process due movement events first');
        await ready(state,simTimeS,q.trainId,p);
        const timetable=p.settings.timetable?projectDispatchTimetable(p.settings.timetable,q.plannedDepartureSimS??simTimeS):null;
        if(timetable&&!timetable.open)return freeze({available:false as const,timetable});
        const projection=p.movement.payloadCapacityKg===undefined&&q.plannedDepartureSimS===undefined?null:await preview(state,simTimeS,q.trainId,q.templateId,q.quoteId,q.plannedDepartureSimS);
        const slot=movement.previewAggregateReservation(state.movement,{
          tripId:projection?.tid??await tripId(q.quoteId),trainId:q.trainId,planId:(projection?.p??p).movement.id,departureSimS:q.plannedDepartureSimS??simTimeS,
        },simTimeS,fleet!==null,fleet?fleetRow(state,q.trainId).nodeId:undefined);
        return timetable?freeze({...slot,timetable}):slot;
      });
    }
    async function quoteTrip(input:unknown,expectedChecksum:unknown){
      const q=quoteInput(input),expected=sha256(expectedChecksum);
      if(q.quoteId.startsWith('series-quote:'))fail('reserved recurring quote identity');
      return serial(async()=>{
        cas(expected);maintainQuotes();const idx=getIdx(current.state),used=idx.receiptByQuote.get(q.quoteId);
        if(used){if(used.templateId!==q.templateId||used.trainId!==q.trainId||used.quote.plannedDepartureSimS!==q.plannedDepartureSimS)fail('quote ID conflict');return freeze({templateId:used.templateId,quote:used.quote,quoteSha256:used.quoteSha256,allocationSha256:used.allocationSha256});}
        if(retired.has(q.quoteId))fail('quote ID retired; request a new identity');
        const old=issued.get(q.quoteId);
        if(old){if(old.templateId!==q.templateId||old.quote.quote.trainId!==q.trainId||old.quote.plannedDepartureSimS!==q.plannedDepartureSimS)fail('quote ID conflict');return old;}
        if(issued.size>=cfg.maxQuotes)fail('quote ID used or registry limit');
        const offer=await makeOffer(current.state,current.simTimeS,q);issued.set(q.quoteId,offer);return offer;
      });
    }
    function prior(s:Snapshot,q:ReturnType<typeof command>){
      const r=getIdx(s.state).receiptByCmd.get(q.commandId);
      if(r&&r.quoteId!==q.quoteId)fail('command ID conflict');return r;
    }
    async function run(s:Snapshot,q:ReturnType<typeof command>,base:Snapshot){
      if(q.commandId.startsWith('series-depart:')||q.quoteId.startsWith('series-quote:'))fail('reserved recurring dispatch identity');
      const old=prior(s,q);if(old)return {snapshot:s,receipt:old,replayed:true};
      const idx=getIdx(s.state);
      if(idx.receiptByQuote.has(q.quoteId))fail('quote already used');
      if(retired.has(q.quoteId))fail('expired or stale quote; request a new identity');
      const offer=issued.get(q.quoteId)??fail('unknown trusted quote');
      const p=plan(offer.templateId);
      await validateTripQuote(graph,p.request,offer.quote,{quoteSha256:offer.quoteSha256,trainId:offer.quote.quote.trainId,stateVersion:base.state.revision,simTimeS:s.simTimeS,configurationSha256});
      if(s.pendingEvents.length>0&&s.pendingEvents[0].simTimeS<=s.simTimeS)fail('process due movement events first');
      const out=await scheduler.enqueueAndAdvance(s,[{kind:'dispatch.execute',simTimeS:s.simTimeS,payload:{commandId:q.commandId,...offer,baseVersion:base.state.revision}}],s.simTimeS,2);
      if(!out.complete)fail('dispatch event budget exhausted');
      const synced=await syncBoundary(out.snapshot,s);
      const snapshot=await verify(synced),receipt=prior(snapshot,q)??fail('missing dispatch receipt');
      return {snapshot,receipt,replayed:false};
    }
    async function dispatch(input:unknown,expectedChecksum:unknown){
      const q=command(input),expected=sha256(expectedChecksum);
      return serial(async()=>{
        const old=prior(current,q);if(old)return freezeDispatchResult(current,{receipt:old,replayed:true});
        cas(expected);const out=await run(current,q,current);current=out.snapshot;return freezeDispatchResult(out.snapshot,{receipt:out.receipt,replayed:out.replayed});
      });
    }
    async function bulkDispatch(input:unknown,expectedChecksum:unknown){
      const finishProfile=beginRailwayProfile('dispatch.bulk');
      try {
      const qs=distinct(list(command,1,cfg.maxBulk),q=>q.commandId)(input),expected=sha256(expectedChecksum);
      return await serial(async()=>{
        cas(expected);const base=current,baseIdx=getIdx(base.state);
        const train=(q:typeof qs[number])=>baseIdx.receiptByCmd.get(q.commandId)?.trainId??issued.get(q.quoteId)?.quote.quote.trainId??'~';
        qs.sort((a,b)=>cmp(train(a),train(b))||cmp(a.commandId,b.commandId));
        const results=[];
        for(const q of qs){try{const out=await run(current,q,base);current=out.snapshot;results.push({commandId:q.commandId,ok:true as const,receipt:out.receipt,replayed:out.replayed});}catch(e){results.push({commandId:q.commandId,ok:false as const,reason:reason(e)});}}
        return freezeDispatchResult(current,{results});
      });
      } finally { finishProfile(); }
    }
    async function terminal(input:unknown,expectedChecksum:unknown,outcome:'settled'|'cancelled'){
      const q=terminalCommand(input),expected=sha256(expectedChecksum);
      return serial(async()=>{
        if(!life)throw new Error('R35: lifecycle not configured');
        const idx=getIdx(current.state),prior=idx.closureByCmd.get(q.commandId);
        if(prior){if(prior.tripId!==q.tripId||prior.outcome!==outcome)fail('terminal command ID conflict');return freezeDispatchResult(current,{receipt:prior,replayed:true});}
        cas(expected);
        if(idx.closureByTrip.has(q.tripId))fail('trip already closed');
        if(current.pendingEvents.length>0&&current.pendingEvents[0].simTimeS<=current.simTimeS)fail('process due events before terminal command');
        const pending=outcome==='cancelled'?current.pendingEvents.find(e=>e.kind==='movement.phase'&&record(e.payload,'phase').tripId===q.tripId):undefined;
        const out=await scheduler.enqueueAndAdvance(current,[{kind:'dispatch.terminal',simTimeS:current.simTimeS,payload:{...q,outcome,cancelEventId:outcome==='cancelled'?pending?.id??null:null}}],current.simTimeS,1);
        if(!out.complete)fail('terminal event budget exhausted');
        const synced=await syncBoundary(out.snapshot,current);
        const snapshot=await verify(synced),receipt=getIdx(snapshot.state).closureByCmd.get(q.commandId)??fail('missing terminal receipt');
        current=snapshot;return freezeDispatchResult(snapshot,{receipt,replayed:false});
      });
    }
    async function fleetCommandRun(input:unknown,expectedChecksum:unknown){
      const q=fleetCommand(input),expected=sha256(expectedChecksum);
      return serial(async()=>{
        if(!fleet)fail('fleet not configured');
        const idx=getIdx(current.state),prior=idx.fleetByCmd.get(q.commandId);
        if(prior){
          if(prior.kind!==q.action||prior.trainId!==q.trainId||(q.action==='service'?q.yardId!==null:prior.yardId!==q.yardId))fail('fleet command ID conflict');
          return freezeDispatchResult(current,{receipt:prior,replayed:true});
        }
        cas(expected);
        if(current.pendingEvents.length>0&&current.pendingEvents[0].simTimeS<=current.simTimeS)fail('process due events before fleet command');
        const queued=await scheduler.enqueue(current,[{kind:'fleet.command',simTimeS:current.simTimeS,payload:q}]);
        const out=await scheduler.advance(queued,current.simTimeS,1);
        if(!out.complete)fail('fleet command event budget exhausted');
        const snapshot=await verify(await syncBoundary(out.snapshot));
        const receipt=getIdx(snapshot.state).fleetByCmd.get(q.commandId)??fail('missing fleet receipt');
        current=snapshot;return freezeDispatchResult(snapshot,{receipt,replayed:false});
      });
    }
    function inspectFleet(){
      const rows=projectFleet(current.state);
      return freeze(rows.map(r=>{
        const m=r.tripId?movement.findTrip(current.state.movement,r.tripId):undefined;
        if(!m)return r;
        const p=movement.inspectPlan(m.planId);
        return {...r,nodeId:m.phaseIndex===p.phases.length?p.destination:m.phaseIndex<0?p.origin:p.phases[m.phaseIndex].kind==='MOVE'?null:p.phases[m.phaseIndex].from,state:m.phaseIndex===p.phases.length?'ARRIVED':m.phaseIndex<0?'RESERVED':p.phases[m.phaseIndex].kind==='MOVE'?'RUNNING':'DWELL'};
      }));
    }
    async function finance(input:unknown,expectedChecksum:unknown){
      const q=financeCommand(input),expected=sha256(expectedChecksum);
      return serial(async()=>{
        cas(expected);if(current.pendingEvents.length>0&&current.pendingEvents[0].simTimeS<=current.simTimeS)fail('process due events before finance command');
        const before=await inspectAccountingBook(current.state.accounting,src(current.state)),aid=await financeId(q.commandId);
        const queued=await scheduler.enqueue(current,[{kind:'finance.command',simTimeS:current.simTimeS,payload:q}]);
        const out=await scheduler.advance(queued,current.simTimeS,1);if(!out.complete)fail('finance event budget exhausted');
        const snapshot=await verify(await syncBoundary(out.snapshot)),s=snapshot.state;
        const after=await inspectAccountingBook(s.accounting,src(s)),market=s.market?inspectEnergyMarket(s.market):null;
        const equityReceipt=q.action.type==='ipo-issue'||q.action.type==='ipo-trade'
          ?(s.equity&&inspectFictionalEquityBook(s.equity).receipts.find(r=>r.eventId===aid))??fail('missing equity receipt'):undefined;
        const dividendReceipt=q.action.type==='dividend'?(s.equity&&inspectFictionalEquityBook(s.equity).dividends?.find(r=>r.eventId===aid))??fail('missing dividend receipt'):undefined;
        const capitalAction=q.action.type==='buy-train'||q.action.type==='expand-yard'||q.action.type==='acquire-yard'?q.action:undefined;
        const capex=capitalAction?capitalPrice(capitalAction.type==='buy-train'?catalog.entry(capitalAction.modelId).model.purchasePriceMinor:commerce!.yardExpandCostMinor,
          fleet!.yard(capitalAction.yardId).base.stationId,snapshot.simTimeS):undefined;
        const result=freeze({commandId:q.commandId,...(capex?.index?{capex}:{}),accountingCommandId:aid,action:q.action,...(equityReceipt?{equityReceipt}:{}),...(dividendReceipt?{dividendReceipt}:{}),atSimS:snapshot.simTimeS,cashBeforeMinor:before.liquidityView.cashMinor,cashAfterMinor:after.liquidityView.cashMinor,availableAfterMinor:after.liquidityView.availableCashMinor,...(q.action.type==='sell-train'||q.action.type==='liquidate-train'?{sale:findOperatingDisposalReceipt(catalog,s.operations,q.action.trainId)??fail('missing sale receipt')}:{}),debtBeforeMinor:q.action.type==='repay-full'||q.action.type==='repay-due'?inspectLoanPayoffsAt(before.liquidity,snapshot.simTimeS).totalPayoffMinor:before.liquidityView.totalPayoffMinor,debtAfterMinor:after.liquidityView.totalPayoffMinor,lot:market?.inventory.lots.find(x=>x.lot.id===aid)??null,contract:market?.contracts.find(x=>x.id===aid)??null,governance:await evaluateSolvency(s.accounting,src(s),cfg.governance),journal:after.journal.slice(before.journal.length)});
        current=snapshot;return freeze({snapshot,result});
      });
    }
    async function licensedRoute(input:unknown,expectedChecksum:unknown){
      const q=routeCommand(input),expected=sha256(expectedChecksum);
      if(q.eventId.startsWith('series-'))fail('reserved recurring route event identity');
      return serial(async()=>{
        cas(expected);if(current.pendingEvents.length>0&&current.pendingEvents[0].simTimeS<=current.simTimeS)fail('process due events before licensed route command');
        const queued=await scheduler.enqueue(current,[{kind:'licensed-route.command',simTimeS:current.simTimeS,payload:q}]);
        const out=await scheduler.advance(queued,current.simTimeS,1);if(!out.complete)fail('route event budget exhausted');
        const snapshot=await verify(await syncBoundary(out.snapshot)),book=snapshot.state.routes??fail('missing route registry');
        const event=book.events.find(e=>e.eventId===q.eventId)??fail('missing licensed route receipt');
        const result=freeze({eventId:q.eventId,event,feeMinor:event.type==='put'?event.quote.feeMinor:'0',routeRevision:book.revision,registry:inspectLicensedRoutes(book)});
        current=snapshot;return freeze({snapshot,result});
      });
    }
    async function commercialSeries(input:unknown,expectedChecksum:unknown){
      const a=record(input,'commercial series command'),{type,...payload}=a;
      const command=type==='register'?seriesRequest(payload):type==='cancel'?seriesCancel(payload):fail('unknown commercial series command');
      return serial(async()=>{
        cas(expectedChecksum);
        if(current.pendingEvents.some(e=>e.simTimeS<=current.simTimeS))fail('process due events before commercial series command');
        const cancelEventId=type==='cancel'?current.pendingEvents.find(e=>e.kind==='series.tick'&&seriesTick(e.payload).seriesId===command.seriesId)?.id:undefined;
        if(type==='cancel'&&!cancelEventId)fail('commercial series not active');
        const queued=await scheduler.enqueue(current,[{kind:type==='register'?'series.register':'series.cancel',simTimeS:current.simTimeS,payload:{...command,...(cancelEventId?{cancelEventId}:{})}}]);
        const out=await scheduler.advance(queued,current.simTimeS,1);
        if(!out.complete)fail('commercial series event budget exhausted');
        const snapshot=await verify(await syncBoundary(out.snapshot));
        current=snapshot;
        return freeze({snapshot,result:snapshot.state.commercialSeries?.find(x=>x.seriesId===command.seriesId)??null});
      });
    }
    async function inspectFinance(){return serial(async()=>{
      const s=current.state,accounting=await inspectAccountingBook(s.accounting,src(s)),governance=await evaluateSolvency(s.accounting,src(s),cfg.governance);
      // Accounting replay time advances only on postings. The scheduler owns
      // the clock: its verified snapshot covers all seconds before its cursor,
      // including quiet seconds with no journal activity.
      const end=current.simTimeS,start=Number(s.accounting.startSimS);
      const ledgerPeriod=end>start?await reportAccountingPeriod(s.accounting,src(s),{startSimS:Math.max(start,end-7*86400),endSimS:end}):null;
      const period=ledgerPeriod?{...ledgerPeriod,asOfSimS:end,complete:true}:null;
      const loanPayoff=inspectLoanPayoffsAt(accounting.liquidity,end);
      const loanServicing=inspectLoanServicingAt(accounting.liquidity,end);
      const dueAt=(v:typeof loanServicing)=>v.loans.reduce((total,l)=>total+BigInt(l.paymentDueMinor),0n);
      const creditRisk=assessGameCreditRisk({observedS:period?end-period.startSimS:0,
        completedTrips:period?s.closures.filter(x=>x.outcome==='settled'&&x.atSimS>=period.startSimS&&x.atSimS<end).length:0,
        availableCashMinor:accounting.liquidityView.availableCashMinor,assetMinor:accounting.balanceSheet.totalAssetsMinor,
        payoffMinor:loanPayoff.totalPayoffMinor,otherLiabilitiesMinor:accounting.balanceSheet.payrollPayableMinor??'0',
        payrollArrearsMinor:accounting.balanceSheet.payrollPayableMinor??'0',currentDebtServiceMinor:String(dueAt(loanServicing)),
        nearDebtServiceMinor:String(dueAt(inspectLoanServicingAt(accounting.liquidity,end+Math.min(GAME_CREDIT_RISK.windowS,Number.MAX_SAFE_INTEGER-end)))),
        revenueMinor:period?.revenueMinor??'0',operatingCostsMinor:period?.operatingCostsMinor??'0'});
      const eqView=s.equity?inspectFictionalEquityBook(s.equity):null;
      const liquidationAssets=governance.stage==='LIQUIDATION'&&fleet?projectFleet(s).filter(r=>r.state!=='OUT_OF_SERVICE'&&!r.tripId&&!r.jobId&&!r.inboundYardId).map(r=>({trainId:r.trainId,location:r.nodeId})):null;
      const stock=stockMarket(s,accounting,period?String(BigInt(period.revenueMinor)-BigInt(period.operatingCostsMinor)):null);
      let valuation:Awaited<ReturnType<typeof valueCompany>>|null=null,valuationError:string|null=null;
      try{valuation=await valueCompany(s.accounting,src(s),{companyId:cfg.governance.companyId,shares:eqView?.shares??null,stock:s.stock??null});}catch(e){valuationError=reason(e);}
      return freeze({companyId:cfg.governance.companyId,simTimeS:current.simTimeS,accounting,loanPayoff,loanServicing,creditRisk,stock,gridMeter:feeder?{policy:feeder,latest:s.feederStorage?.history.at(-1)??null}:null,liquidationAssets,fleetProgress:configuredFleetProgress(governance),dividendEligibility:dividendEligibility(s,accounting,governance,end),governance,valuation,valuationError,period,policy:s.accounting.policy,governancePolicy:cfg.governance,progressionEvents:projectEventWindows(eventWindows??[],current.simTimeS),rivalRankings:rivals?projectRivalRankings(rivals,cfg.governance.companyId,governance.completedTrips,current.simTimeS):null,market:s.market?inspectEnergyMarketAvailabilityAt(s.market,current.simTimeS):null,marketPolicy:s.market?.config??null,energy:inspectEnergyBook(s.energy),staffPolicy:s.operations.policy,workforce:inspectOperatingBook(catalog,s.operations).workforce,payroll:inspectOperatingBook(catalog,s.operations).receipts.filter(x=>x.type==='overhead'),supportsFinance:life!==null,equity:eqView,equityPolicy:s.equity?.policy??null,ipoEligibility:(await ipoBasis(s,accounting,governance,end)).eligibility,ipoEligibilityPolicy:ipoEligibilityPolicy??null,commerce});
    });}
    async function inspectManagement(){return serial(async()=>{
      const s=current.state,idx=getIdx(s),energyView=inspectEnergyBook(s.energy),op=inspectOperatingBook(catalog,s.operations),accounting=await inspectAccountingBook(s.accounting,src(s)),governance=await evaluateSolvency(s.accounting,src(s),cfg.governance);
      const motion=movement.projectFleet(s.movement,current.simTimeS);
      const opTrainMap=new Map(op.trains.map(t=>[t.trainId,t]));
      const opMaintMap=new Map(op.maintenance.map(t=>[t.trainId,t]));
      const motionTripMap=new Map(motion.trips.map(t=>[t.tripId,t]));
      const erResMap=new Map(energyView.reservations.map(t=>[t.id,t]));
      const journalByCmd=new Map<string,typeof accounting.journal[number]['postings'][number][]>();
      for(const j of accounting.journal){const list=journalByCmd.get(j.commandId)??[];for(const pt of j.postings)list.push(pt);journalByCmd.set(j.commandId,list);}
      const inTransitDraw=new Map<string,bigint>();
      const rows=inspectFleet().map(r=>{
        const own=findOperatingOpening(catalog,s.operations,r.trainId)??fail('missing owned train');
        const model=catalog.resolve(own.catalogReference),condition=opTrainMap.get(r.trainId)??fail('missing condition');
        const maintenance=opMaintMap.get(r.trainId)??fail('missing maintenance');
        const trip=r.tripId?movement.findTrip(s.movement,r.tripId):undefined;
        const motionPlan=trip?movement.inspectPlan(trip.planId):undefined;
        const projection=trip?motionTripMap.get(trip.tripId):undefined;
        const receipt=trip?idx.receiptByTrip.get(trip.tripId):undefined;
        const reservation=trip?erResMap.get(trip.tripId):undefined;
        let energyUsed:ReturnType<typeof liveTripDraw>=null;
        if(trip&&projection&&receipt&&reservation&&!reservation.closed){
          const measured=liveTripDraw(actualPlan(plan(receipt.templateId),receipt),current.simTimeS-trip.departureSimS,projection.distanceM);
          if(measured){
            const bounds=new Map<string,bigint>();
            for(const a of reservation.allocations)bounds.set(a.unit,(bounds.get(a.unit)??0n)+BigInt(a.quantity));
            energyUsed=measured.map(a=>{
              const cap=bounds.get(a.unit)??0n,n=BigInt(a.quantity),used=n<cap?n:cap;
              inTransitDraw.set(a.unit,(inTransitDraw.get(a.unit)??0n)+used);
              return {...a,quantity:energyQuantity(String(used))};
            });
          }
        }
        return {...r,model,condition,refit:life?.actualSettlement?.wearLiner&&canFitWearLiner(model.model.id)?{policy:PRIVATE_WEAR_LINER,installed:findTrainWearLiner(catalog,s.operations,r.trainId)}:null,maintenance:{...maintenance,availability:inspectMaintenanceAvailability(catalog,s.operations,r.trainId,current.simTimeS)},location:r.nodeId===null?null:graph.stationsAt(r.nodeId).map(t=>({id:t.id,name:t.name})),trip:trip&&motionPlan?{departureSimS:trip.departureSimS,expectedArrivalSimS:checkedAdd(trip.departureSimS,motionPlan.durationS),phaseIndex:trip.phaseIndex,distanceM:motionPlan.distanceM,motion:projection??null,energyUsed}:null};
      });
      const fixed=staticTemplates??=plans.map(describePlan);
      const templates=fixed.map((t,i):typeof t&{timetable?:ReturnType<typeof projectDispatchTimetable>}=>{
        const timetable=plans[i].settings.timetable;
        return timetable?Object.freeze({...t,timetable:projectDispatchTimetable(timetable,current.simTimeS)}):t;
      });
      // Live unreserved passenger demand for each exact configured service;
      // the quantity is a bucket balance, not a guessed daily rate.
      const freeByBucket=new Map<string,number>();
      const passengerDemand=Object.fromEntries((allowDynamicFares?templates:[]).flatMap(t=>{
        const claimIds=t.claims.filter(c=>c.pricing.kind==='passenger').map(c=>c.bucketId);
        if(!claimIds.length)return [];
        let available=0;
        for(const id of claimIds){
          let free=freeByBucket.get(id);
          if(free===undefined){
            const row=demandCohort(s.demand,id,current.simTimeS)?.row;
            if(!row||row.kind!=='passenger')return [];
            free=isDemandWindowOpen(row.bucket,current.simTimeS)?row.bucket.available:0;
            freeByBucket.set(id,free);
          }
          available=checkedAdd(available,free);
        }
        return [[t.id,available]];
      })) as Readonly<Record<string,number|undefined>>;
      const yards=(fleet?.config.yards??[]).map(y=>{
        const rawBase=fleet!.config.bases.find(b=>b.id===y.baseId)!,nodeId=fleet!.config.anchors.find(a=>a.baseId===rawBase.id)!.nodeId;
        const yExtra=s.yardExtras?.[y.id]??0;
        let bExtra=0;if(s.yardExtras)for(const z of fleet!.config.yards)if(z.baseId===rawBase.id)bExtra+=s.yardExtras[z.id]??0;
        const base={...rawBase,capacity:rawBase.capacity+bExtra};
        const occupied=rows.filter(r=>r.state!=='OUT_OF_SERVICE'&&(r.yardId===y.id||r.inboundYardId===y.id)).length;
        const baseOccupied=rows.filter(r=>r.state!=='OUT_OF_SERVICE'&&fleet!.config.yards.some(z=>z.baseId===rawBase.id&&(z.id===r.yardId||z.id===r.inboundYardId))).length;
        return {...y,capacity:y.capacity+yExtra,base,nodeId,stationName:graph.station(rawBase.stationId).name,owned:rawBase.companyId===cfg.governance.companyId&&hasYard(s,y.id),...(offeredYards.has(y.id)&&!hasYard(s,y.id)?{forSale:true}:{}),occupied,baseOccupied};
      });
      const incentivesByTrip=new Map<string,typeof accounting.journal[number]['postings'][number][]>();
      for(const {action,commandId} of allAccountingTransactions(s.accounting)){
        if(action.type!=='fine'&&action.type!=='subsidy')continue;
        const related=incentivesByTrip.get(action.tripId)??[];
        for(const posting of journalByCmd.get(commandId)??[])related.push(posting);
        incentivesByTrip.set(action.tripId,related);
      }
      const trips=s.receipts.map(r=>{
        const closure=idx.closureByTrip.get(r.tripId)??null;
        const terms=findRevenueRecord(s.revenue,r.tripId);
        const revenue=terms?.closed?.totals??null;
        const bookedPlan=plan(r.templateId), freight=bookedPlan.settings.freightLoad;
        const commodityBanks=bookedCompartmentLoads(bookedPlan,s.demand,r.tripId,r.atSimS);
        const wagons=freight?.wagons?planWagonLoad(freight.wagons,freight.bulkDensityGPerM3,
          (terms?.terms.cargo??[]).reduce((n,c)=>checkedAdd(n,c.massKg),0)):null;
        const energy=erResMap.get(r.tripId)??null;
        const postings=closure?(journalByCmd.get(closure.accountingCommandId)??[]):[];
        const contribution=closure?projectTripContribution({base:postings,incentives:incentivesByTrip.get(r.tripId)??[],
          quotedCostMinor:r.quote.quote.expectedCostMinor,quotedSalesMinor:r.quote.quote.expectedRevenueMinor}):null;
        const feederSettlement=closure&&s.feederStorage?findFeederSettlement(s.feederStorage,r.tripId):undefined;
        return {receipt:r,closure,revenue,energy,postings,contribution,wagons,...(commodityBanks?{commodityBanks}:{}),...(feederSettlement?{feederSettlement}:{})};
      });
      const routesWithLiveFares=s.routes?inspectLicensedRoutes(s.routes):null;
      const live=freeze({companyId:cfg.governance.companyId,simTimeS:current.simTimeS,stateRevision:s.revision,licensedRoutes:routesWithLiveFares,maxBulk:cfg.maxBulk,maxQuotes:cfg.maxQuotes,rows,passengerDemand,yards,trips,models:catalog.snapshot().entries,catalogIdentity:{catalogId:catalog.snapshot().id,catalogRevision:catalog.snapshot().revision,catalogSha256:catalog.sha256},quotes:[...issued.values()],governance,fleetProgress:configuredFleetProgress(governance),liquidity:accounting.liquidityView,inventory:energyView.inventory.map(i=>{const spent=inTransitDraw.get(i.unit)??0n;return {...i,inTransitUsed:String(spent),liveOnHand:String(BigInt(i.onHand)-spent)};}),capexIndexByYard:life?.actualSettlement?.capexIndex===PRIVATE_CAPEX_INDEX?Object.fromEntries(yards.map(y=>[y.id,regionalCapitalIndex(y.base.stationId,current.simTimeS)])):null,commerce,allowDynamicFares,futureReservationMaxS:futureReservationMaxS??null,commercialSeries:s.commercialSeries??[],industry:industry?inspectIndustry(s.industry!,industry,current.simTimeS):null});
      // Fixed entries and projected timetable windows are already immutable.
      return Object.freeze({...live,templates:Object.freeze(templates)});
    });}
    async function advance(target:unknown,budget:unknown,expectedChecksum:unknown){
      const t=integer(target),n=limit(budget),expected=sha256(expectedChecksum);
      return serial(async()=>{
        cas(expected);
        if(!life){const out=await scheduler.advance(current,t,n);const s=await verify(out.snapshot);current=s;return freezeDispatchResult(s,{processed:out.processed,complete:out.complete,nextDueSimS:out.nextDueSimS});}
        if(t<current.simTimeS)fail('clock rollback');
        let s=current;const processed:string[]=[];
        while(processed.length<n){
          const head=s.pendingEvents[0];
          if(!head||head.simTimeS>t){const out=await scheduler.advance(s,t,1);s=out.snapshot;break;}
          if(head.kind!=='dispatch.financial-boundary'&&head.kind!=='fleet.complete'){
            const {due}=await financialBoundary(s.state);
            let nextFleetAt=Infinity;
            for(const ev of s.pendingEvents){if(ev.kind==='fleet.complete'){nextFleetAt=ev.simTimeS;break;}}
            const cap=Math.min(t,due!==null?due-1:Infinity,nextFleetAt-1);
            if(head.simTimeS<=cap&&n-processed.length>1){
              const out=await scheduler.advance(s,cap,n-processed.length);
              processed.push(...out.processed);
              s=await syncBoundary(out.snapshot,s);
              continue;
            }
          }
          const out=await scheduler.advance(s,head.simTimeS,1);processed.push(...out.processed);s=await syncBoundary(out.snapshot);
        }
        const next=s.pendingEvents[0],complete=!next||next.simTimeS>t;
        if(complete&&s.simTimeS<t){const out=await scheduler.advance(s,t,1);s=out.snapshot;}
        s=await verify(s);current=s;return freezeDispatchResult(s,{processed,complete,nextDueSimS:next?.simTimeS??null});
      });
    }
    const inspectMovement=()=>serial(async()=>movement.projectFleet(current.state.movement,current.simTimeS));
    const inspectJourney=(tripId:unknown)=>serial(async()=>movement.actualJourney(current.state.movement,current.simTimeS,tripId));
    const persistedQuotes=()=>{maintainQuotes();return freeze({schemaVersion:2 as const,active:[...issued.values()],retired:[...retired.values()].sort((a,b)=>cmp(a.quoteId,b.quoteId))});};
    return Object.freeze({inspectMovement,inspectJourney,snapshot:()=>current,arrivedTripIds:()=>{const idx=getIdx(current.state);return freeze(current.state.movement.trips.filter(t=>!idx.closureByTrip.has(t.tripId)&&t.phaseIndex===movement.inspectPlan(t.planId).phases.length).map(t=>t.tripId).sort(cmp));},issuedQuotes:()=>freeze([...issued.values()]),persistedQuotes,previewDispatchReservation,quoteTrip,dispatch,bulkDispatch,advance,fleetCommand:fleetCommandRun,inspectFleet,inspectManagement,inspectFinance,finance,licensedRoute,commercialSeries,settle:(q:unknown,c:unknown)=>terminal(q,c,'settled'),cancel:(q:unknown,c:unknown)=>terminal(q,c,'cancelled')});
  }
  async function initialize(start:unknown,seed:unknown,input:unknown){
    const b=opening(input);
    await requireSupplierPolicy(b.market);
    if(feeder&&!b.market)fail('shared feeder requires the chronological market settlement record');
    const a=await inspectAccountingBook(b.accounting,src(b));
    if(a.liquidityView.simTimeS!==integer(start))fail('opening accounting clock mismatch');
    const s=await scheduler.initialize(start,seed,{...b,...(industry?{industry:decodeIndustryBook({schemaVersion:1,entries:[]},industry)}:{}),...(feeder?{feederStorage:decodeFeederStorage({schemaVersion:1,history:[]},feeder)}:{}),schemaVersion:1,revision:0,movement:{schemaVersion:1,trips:[]},receipts:[],closures:[],fleetHistory:[]});
    return controller(await verify(await syncBoundary(s)));
  }
  async function open(input:unknown){return controller(await verify(input));}
  // R39 calls this ONLY after verifying the authenticated local save envelope.
  // The caller must never pass untrusted imported quote digests as authority.
  async function openPersisted(input:unknown,quotes:unknown){
    const finishProfile=beginRailwayProfile('aggregate.openPersisted');
    try {
    const s=await verify(input),idx=getIdx(s.state),offerList=distinct(list(persistedOffer,0,cfg.maxQuotes),o=>id(o.quote.quote.id));
    const registry=Array.isArray(quotes)?{active:offerList(quotes),retired:[] as RetiredQuote[]}:object({schemaVersion:(v:unknown)=>v===2?2 as const:fail('unsupported quote registry'),active:offerList,retired:distinct(list(retiredQuote,0,MAX_RETIRED_QUOTES),r=>r.quoteId)})(quotes);
    const offers=registry.active,activeIds=new Set(offers.map(o=>o.quote.quote.id));
    const rosterTrains=new Set([...movement.roster.map(x=>x.trainId),...(s.state.extraTrains?.map(x=>x.trainId)??[])]);
    for(const r of registry.retired){
      plan(r.templateId);
      if(activeIds.has(r.quoteId)||r.stateVersion>s.state.revision||r.issuedAtSimS>s.simTimeS||!rosterTrains.has(r.trainId))fail('invalid retired quote identity');
      const used=idx.receiptByQuote.get(r.quoteId);
      if(used&&(used.quoteSha256!==r.quoteSha256||used.trainId!==r.trainId||used.templateId!==r.templateId))fail('retired consumed quote mismatch');
    }
    for(const o of offers){
      const p=plan(o.templateId),q=o.quote.quote;
      if(o.quote.issuedAtSimS>s.simTimeS||q.stateVersion>s.state.revision)fail('future persisted quote');
      await validateTripQuote(graph,p.request,o.quote,{quoteSha256:o.quoteSha256,trainId:q.trainId,stateVersion:q.stateVersion,simTimeS:o.quote.issuedAtSimS,configurationSha256});
      const used=idx.receiptByQuote.get(q.id);
      if(used){
        if(used.templateId!==o.templateId||used.quoteSha256!==o.quoteSha256||used.allocationSha256!==o.allocationSha256)fail('persisted consumed quote mismatch');
      }else if(q.stateVersion===s.state.revision){
        const regenerated=await makeOffer(s.state,o.quote.issuedAtSimS,{quoteId:q.id,trainId:q.trainId,templateId:o.templateId,...(o.quote.plannedDepartureSimS===undefined?{}:{plannedDepartureSimS:o.quote.plannedDepartureSimS})});
        if(!same(o,regenerated))fail('persisted live quote differs from trusted terms');
      }
    }
    return controller(s,offers,registry.retired);
    } finally { finishProfile(); }
  }
  // Movement already produces a deep-frozen, detached recipe. Preserve that
  // copy rather than cloning all validated edges and traction plans twice.
  const workerData=freeze(structuredClone({graph:graph.snapshot(),catalog:catalog.snapshot(),reviewedEvidence:catalog.reviewedEvidence(),movement:null,config:{...cfg,...(eventWindows===null?{}:{progressionEvents:eventWindows}),...(rivals===null?{}:{progressionRivals:rivals}),...(commerce===null?{}:{commerce}),...(allowDynamicFares?{allowDynamicFares}:{}),...(futureReservationMaxS===undefined?{}:{futureReservationMaxS}),...(feeder?{feederStorage:feeder}:{}),...(supplierPolicySha256?{supplierPolicySha256}:{}),...(industry?{industryPolicy:industry}:{}),...(fairTimetable?{fairTimetable}:{}),...(scopedRouteAssignments?{scopedRouteAssignments}:{}),...(recurringFreight?{recurringFreight}:{}),...(recurringPassenger?{recurringPassenger}:{})},lifecycle:life,fleet:fleet?.config??null,...(ipoEligibilityPolicy===undefined?{}:{ipoEligibilityPolicy})}));
  const workerRecipe=Object.freeze({...workerData,movement:movement.workerRecipe});
  return Object.freeze({graph,catalog,workerRecipe,configurationSha256,companyId:cfg.governance.companyId,supportsLifecycle:life!==null,initialize,open,openPersisted,verify,events,decodeState,reduce});
}
