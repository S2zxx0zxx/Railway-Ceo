import {describe,it,expect} from 'vitest';
import {prepareDispatch} from '../src/rail/dispatch';
import {prepareMovement} from '../src/rail/movement';
import {RailGraph} from '../src/rail/graph';
import {RollingStockCatalog,type CatalogField} from '../src/rail/catalog';
import {findRoute,profileHash,policyHash} from '../src/rail/routing';
import {pack,edge,turn,policy,diesel} from './fixtures/railway-synthetic';
import {createDemandBook} from '../src/rail/economy/demand';
import {createRevenueBook} from '../src/rail/economy/revenue';
import {createEnergyBook,applyEnergyEvent,inspectEnergyBook} from '../src/rail/economy/energy';
import {createOperatingBook,applyOperatingEvent,inspectOperatingBook} from '../src/rail/economy/operations';
import {createIncentiveBook,inspectIncentiveBook} from '../src/rail/economy/incentives';
import {createAccountingBook,applyAccountingCommand,inspectAccountingBook,reportAccountingPeriod,type AccountingSources} from '../src/rail/economy/accounting';
import {createEnergyMarket,applyMarketAction,inspectEnergyMarket,type EnergyMarketBook} from '../src/rail/economy/market';

const fields:CatalogField[]=['name','kind','traction','gaugesMm','voltagesV','frequenciesHz','maxSpeedKmh','rangeM','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg','energyPerKm'];
const prov={sourceUrl:'urn:railway:r34-fixture',sourceId:'fictional',sourceVersion:'1',license:'original-fixture',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']};
const cat=()=>RollingStockCatalog.prepare({schemaVersion:1,id:'fictional-r34',revision:1,currency:'INR',entries:[{name:'Fictional engine',kind:'mixed-train',identity:'fictional',modelRevision:1,model:{id:'engine',traction:'diesel',gaugesMm:[1676],voltagesV:[],frequenciesHz:[],maxSpeedKmh:72,rangeM:10000,capacitySeats:20,cargoCapacityKg:100,purchasePriceMinor:'1000',massKg:1000,provenance:prov},energyPerKm:[{mode:'diesel',unit:'mL',quantityPerKm:'60'}],fieldOrigins:fields.map(field=>({field,classification:'game-balanced',evidenceId:null}))}]});
const finance={creditLimitMinor:'100000',maxInterestBps:1000,interestPeriodS:100,maxTermS:1000};
const opsPolicy={id:'ops',trackRates:[{regionId:'synthetic-r11',trackClass:'main',minorPerKm:'100'}],terminalRates:[],crewRates:[],crew:[],staff:[],payrollOriginSimS:0,payrollPeriodS:100,wearRules:[{modelId:'engine',maintenanceIntervalM:1000000,agePeriodS:1000,ageIncrementBps:0,maxAgeFactorBps:10000,maxLoadFactorBps:10000,maxWornFactorBps:10000}]};
const service={intervalS:1000,repairThresholdBps:3000,restoreToBps:9000,scheduledCostMinor:'100',repairMinorPerBps:'2',scheduledDurationS:20,repairBaseDurationS:10,repairSecondsPerBps:1};
const asset={purchaseMinor:'1000',residualMinor:'100',usefulLifeS:3000};
const gov=(extra:Record<string,unknown>={})=>({id:'gov',companyId:'co',startSimS:0,reviewPeriodS:1000,gracePeriodS:20,minOperatingCashMinor:'0',minPayoffEquityMinor:'0',rescueBudgetMinor:'1000',maxRescues:2,rescueTermS:300,rescueInterestBps:0,liquidationRecoveryBps:5000,milestones:[],unlocks:[],...extra});
const factor={loadFactorBps:10000,gradeFactorBps:10000,idleQuantityPerHour:'0',auxQuantityPerHour:'0',requestedRegenWh:'0',maxRegenBps:0};
const fare={baseMinor:'100',rateMinorPerKm:'0',discountBps:0,capMinor:'1000'};
const claim=(bucketId:string,kind:string)=>({bucketId,boardIndex:0,alightIndex:1,requested:kind==='passenger'?20:10,outsideWeight:1,services:[{serviceId:'svc',weight:9999}],pricing:kind==='passenger'?{kind,classId:'std',policy:fare}:{kind,rateMinorPerTonneKm:'100000',serviceFactorBps:10000}});
const bucket=(id:string,kind:string,total:number)=>({kind,bucket:{id,origin:'s-a',destination:'s-b',intervalStartS:0,intervalEndS:1000,total,available:total,reserved:0,served:0}});
const copy=(v:unknown):any=>JSON.parse(JSON.stringify(v));
type Options={bound?:boolean;yardCapacity?:number;baseCapacity?:number;repair?:boolean;parked?:boolean;foreign?:boolean;invalidAnchor?:boolean;relocation?:boolean;capacity?:number;passengers?:number;energy?:string;cash?:string;reserve?:string;ttl?:number;maxPending?:number;maxBulk?:number;maxQuotes?:number;maxReceipts?:number;blocked?:boolean;serviceJob?:boolean;market?:boolean;governance?:Record<string,unknown>;template?:Record<string,unknown>;loan?:boolean;multi?:boolean;earlyDelivery?:boolean;inspection?:boolean;subsidy?:boolean;refund?:string;staff?:string;crew?:boolean;sharedCrew?:boolean;loanMaturity?:number;interestBps?:number;rate?:string;life?:Record<string,unknown>;noLifecycle?:boolean};
async function fixture(o:Options={}){
 const catalog=await cat(),g=new RailGraph(o.multi?pack({a:[0,0],b:[1,0],c:[2,0]},[edge('ab','a','b'),edge('bc','b','c')],[turn('ab','bc',5)]):pack({a:[0,0],b:[1,0]},[edge('ab','a','b'),edge('ba','b','a')]));
 const stops=o.multi?['s-a','s-b','s-c']:['s-a','s-b'],destination=o.multi&&!o.earlyDelivery?'s-c':'s-b';
 const reference=catalog.reference('engine'),profile=catalog.profile(reference),pol=policy();
 const request={routeId:'route',graphSha256:g.graphSha256,trainProfileSha256:await profileHash(profile),policySha256:await policyHash(pol),profile,policy:pol,stopIds:stops,objective:'time',initialOperating:diesel,maxLabels:1000,maxWork:10000};
 const route=await findRoute(g,request);if(!route.ok)throw Error(route.reason);
 const backRequest={...request,routeId:'back',stopIds:['s-b','s-a']};const back=await findRoute(g,backRequest);if(!back.ok)throw Error(back.reason);
 const roster=['t1','t2','t3'].map(trainId=>({trainId,catalogReference:reference,nodeId:'a'}));
 const movement=await prepareMovement(g,catalog,{schemaVersion:1,resources:[{id:'block',capacity:o.capacity??2},...(o.multi?[{id:'block2',capacity:2},{id:'station',capacity:2}]:[])],edges:[{edgeId:'ab',resourceId:'block'},{edgeId:'ba',resourceId:'block'},...(o.multi?[{edgeId:'bc',resourceId:'block2'}]:[])],nodes:o.multi?[{nodeId:'b',resourceId:'station'}]:[]},[{id:'move',catalogReference:reference,request,route,dynamics:{accelerationS:10,brakingS:10,dwellS:o.multi?[20]:[]}},{id:'back',catalogReference:reference,request:backRequest,route:back,dynamics:{accelerationS:10,brakingS:10,dwellS:[]}}],roster,{maxTrips:10,maxPending:20});
 const demand=createDemandBook([bucket('p','passenger',o.passengers??100),bucket('f','freight',100)].map(b=>({...b,bucket:{...b.bucket,destination}}))),revenue=createRevenueBook();
 const cap=[{unit:'mL',quantity:'1000'}],qty=o.energy??'300';
 let market:EnergyMarketBook|null=null,energy=createEnergyBook(cap);
 if(o.market){
  market=createEnergyMarket({startSimS:0,periodS:100,seed:123,maxContractDurationS:100,rules:[{unit:'mL',priceQuantity:'100',minPriceMinor:'200',meanPriceMinor:'200',maxPriceMinor:'200',initialPriceMinor:'200',reversionBps:0,shockAmplitudeMinor:'0',contractDiscountBps:0}]},cap);
  market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'purchase',lotId:'lot',unit:'mL',quantity:qty,contractId:null,availableCashMinor:'10000'}});energy=inspectEnergyMarket(market).energy;
 }else energy=applyEnergyEvent(energy,{expectedRevision:energy.revision,event:{type:'purchase',lotId:'lot',energy:{unit:'mL',quantity:qty},source:{kind:'spot',contractId:null,priceMinor:'200',priceQuantity:'100'},availableCashMinor:'10000'}});
 let operations=createOperatingBook(catalog,'co',{...opsPolicy,...(o.bound?{lifecycle:{depots:[{depotId:'depot-a',slots:1,modelIds:['engine'],feeMinor:'20'}],resaleRules:[{modelId:'engine',minProceedsMinor:'0',maxProceedsMinor:'1000'}]}}:{}),trackRates:[{regionId:'synthetic-r11',trackClass:'main',minorPerKm:o.rate??'100'}],terminalRates:[{stationId:'s-a',activity:'departure',chargeMinor:'10'},{stationId:'s-a',activity:'arrival',chargeMinor:'20'},{stationId:'s-b',activity:'departure',chargeMinor:'10'},{stationId:stops.at(-1),activity:'arrival',chargeMinor:'20'},...(o.multi?[{stationId:'s-b',activity:'transit',chargeMinor:'5'}]:[])],crew:o.crew?[{employeeId:'driver1',roleId:'driver'},{employeeId:'driver2',roleId:'driver'}]:[],crewRates:o.crew?[{roleId:'driver',minorPerHour:'3600'}]:[],staff:o.staff?[{employeeId:'staff',minorPerPeriod:o.staff}]:[]},roster.map(r=>({train:{id:r.trainId,companyId:'co',modelId:'engine',state:o.blocked&&r.trainId==='t1'?'BLOCKED':o.parked&&r.trainId==='t1'?'PARKED':'IDLE',conditionBps:(o.serviceJob||o.repair)&&r.trainId==='t1'?3000:10000,baseId:o.parked&&r.trainId==='t1'?'base-a':null,routeId:null},catalogReference:reference,acquiredAtSimS:0,ageAtAcquisitionS:0,odometerM:0})));
 for(const r of roster){const e={type:'configure-maintenance',trainId:r.trainId,atSimS:0,service:(o.serviceJob||o.repair)&&r.trainId==='t1'?{...service,restoreToBps:3100}:service,asset};operations=o.bound?(await prepareLifecycleAction(catalog,operations,{ledgerRevision:0,availableCashMinor:'10000'},{expectedRevision:operations.revision,expectedOperatingSha256:await operatingSnapshotHash(catalog,operations)},{...e,evidence:{evidenceId:'opening-'+r.trainId,evidenceSha256:'a'.repeat(64),acquiredAtSimS:0,paidMinor:'1000'}})).operating:applyOperatingEvent(catalog,operations,{expectedRevision:operations.revision,event:e});}
 const incentives=createIncentiveBook({seed:123,programs:o.subsidy?[{program:{id:'grant',budgetMinor:'250',remainingMinor:'250',startS:0,endS:1000},serviceId:'svc',stopIds:stops,unit:'passenger',rateMinor:'20'}]:[],inspectionPolicies:o.inspection?[{serviceId:'svc',classId:'std',evasionBps:10000,deterrenceBps:0,detectionBps:10000,fineMinor:'50',fineCapMinor:'30'}]:[],marketing:{budgetMinor:'1000',halfSaturationMinor:'100',maxLiftBps:5000}},demand,revenue);
 const context=()=>({catalog,demand,revenue,energy,operations,incentives});
 let accounting=await createAccountingBook(o.cash??'10000',0,finance,context());
 const apply=async(action:unknown)=>{const c=context();accounting=await applyAccountingCommand(accounting,c,{expectedRevision:accounting.revision,expectedSources:{demand:demand.revision,revenue:revenue.revision,energy:energy.revision,operations:operations.revision,incentives:incentives.revision},commandId:'opening-'+accounting.revision,action});};
 for(const r of roster)await apply({type:'acquire-asset',atSimS:0,trainId:r.trainId});
 await apply({type:'buy-energy',atSimS:0,lotId:'lot'});
 if(o.serviceJob){
  operations=applyOperatingEvent(catalog,operations,{expectedRevision:operations.revision,event:{type:'service-start',jobId:'job',trainId:'t1',atSimS:0,availableCashMinor:'1000'}});
  await apply({type:'maintenance',atSimS:0,jobId:'job'});
 }
 if(o.loan)await apply({type:'borrow',atSimS:0,loanId:'loan',principalMinor:'100',maturityS:o.loanMaturity??15,interestBps:o.interestBps??0});
 const config={schemaVersion:1,governance:gov(o.governance),templates:[{id:'service-template',movementPlanId:'move',serviceId:'svc',request,route,claims:[claim('p','passenger'),claim('f','freight')].map(c=>({...c,alightIndex:o.multi&&!o.earlyDelivery?2:1})),energyFactors:o.multi?[factor,factor]:[factor],expectedCostMinor:'300',reserveMinor:o.reserve??'500',quoteTtlS:o.ttl??30,delayRateMinorPerSecond:'2',delayCapMinor:'15',risks:[],...o.template}],maxPending:o.maxPending??20,maxQuotes:o.maxQuotes??20,maxReceipts:o.maxReceipts??20,maxBulk:o.maxBulk??5};
 const lifecycle={schemaVersion:1,templates:[{templateId:'service-template',trackClasses:o.multi?['main','main']:['main'],terminals:[{stopIndex:0,activity:'departure'},{stopIndex:stops.length-1,activity:'arrival'},...(o.multi?[{stopIndex:1,activity:'transit'}]:[])],loadFactorBps:10000,inspectionMode:o.inspection?'configured':'none',checkedBps:o.inspection?10000:0,collectedBps:o.inspection?10000:0,refunds:[{classId:'std',minorPerPaid:o.refund??'0'}],subsidyProgramId:o.subsidy?'grant':null}],crew:roster.map((r,i)=>({trainId:r.trainId,employeeIds:o.crew?[o.sharedCrew?'driver1':i===0?'driver1':'driver2']:[]})),...o.life};
 const backTemplate={...config.templates[0],id:'relocate',movementPlanId:'back',serviceId:'r36:relocation:back',request:backRequest,route:back,claims:[],energyFactors:[factor],delayRateMinorPerSecond:'0',delayCapMinor:'0'};
 const relocationPolicy={...lifecycle.templates[0],templateId:'relocate',trackClasses:['main'],terminals:[{stopIndex:0,activity:'departure'},{stopIndex:1,activity:'arrival'}],inspectionMode:'none',checkedBps:0,collectedBps:0,refunds:[],subsidyProgramId:null};
 const fleet={schemaVersion:1,bases:[{id:'base-a',companyId:'co',stationId:'s-a',capacity:o.baseCapacity??2},{id:'base-b',companyId:o.foreign?'other':'co',stationId:'s-b',capacity:2}],yards:[{id:'yard-a',baseId:'base-a',capacity:o.yardCapacity??2},{id:'yard-a2',baseId:'base-a',capacity:2},{id:'yard-b',baseId:'base-b',capacity:2}],anchors:[{baseId:'base-a',nodeId:o.invalidAnchor?'b':'a'},{baseId:'base-b',nodeId:'b'}],opening:roster.map(r=>({trainId:r.trainId,yardId:o.parked&&r.trainId==='t1'?'yard-a':null})),relocations:o.relocation===false?[]:[{templateId:'relocate',yardId:'yard-a'}],maxHistory:100};
 const runtime=await prepareDispatch(g,catalog,movement,{...config,templates:o.relocation===false?config.templates:[...config.templates,backTemplate]}, {...lifecycle,templates:o.relocation===false?lifecycle.templates:[...lifecycle.templates,relocationPolicy]},fleet);
 const opening={demand,revenue,energy,operations,incentives,accounting,market};
 const authority=await runtime.initialize(0,123,opening);
 return {runtime,authority,g,catalog,movement,config,opening,lifecycle,fleet};
}
type Authority=Awaited<ReturnType<typeof fixture>>['authority'];
const quote=(a:Authority,quoteId='q1',trainId='t1')=>a.quoteTrip({quoteId,trainId,templateId:'service-template'},a.snapshot().checksum);
const dispatch=(a:Authority,commandId='c1',quoteId='q1')=>a.dispatch({commandId,quoteId},a.snapshot().checksum);
const financial=(a:Authority,catalog:RollingStockCatalog)=>{const s=a.snapshot().state;return inspectAccountingBook(s.accounting,{catalog,demand:s.demand,revenue:s.revenue,energy:s.energy,operations:s.operations,incentives:s.incentives});};
const unchanged=(a:Authority,before:string)=>expect(JSON.stringify(a.snapshot())).toBe(before);


const start=async(a:Authority)=>{await quote(a);return (await dispatch(a)).receipt.tripId;};
const advance=(a:Authority,t:number,b=20)=>a.advance(t,b,a.snapshot().checksum);
const settle=(a:Authority,tripId:string,commandId='finish')=>a.settle({commandId,tripId},a.snapshot().checksum);
const cancel=(a:Authority,tripId:string,commandId='cancel')=>a.cancel({commandId,tripId},a.snapshot().checksum);

const action=(a:Authority,commandId:string,trainId:string,kind:'park'|'unpark'|'service',yardId:string|null=null)=>a.fleetCommand({commandId,trainId,action:kind,yardId},a.snapshot().checksum);
const row=(a:Authority,id='t1')=>a.inspectFleet().find(x=>x.trainId===id)!;
const relocation=async(a:Authority,trainId='t1',quoteId='back',commandId='reloc')=>{await a.quoteTrip({quoteId,trainId,templateId:'relocate'},a.snapshot().checksum);return (await dispatch(a,commandId,quoteId)).receipt.tripId;};

import {prepareLifecycleAction,operatingSnapshotHash} from '../src/rail/economy/operations';
import {prepareFleetAcquisition,fleetAcquisitionBasis} from '../src/rail/fleet/acquisition';
import {createInflationBook,prepareAcquisitionQuote} from '../src/rail/economy/company';
import {accountingSnapshotHash} from '../src/rail/economy/accounting';
import {prepareFleet} from '../src/rail/fleet';
async function setup(extra:Record<string,unknown>={},options:Options={}){
 const f=await fixture({bound:true,...options}),s=f.authority.snapshot().state,c={catalog:f.catalog,demand:s.demand,revenue:s.revenue,energy:s.energy,operations:s.operations,incentives:s.incentives},rows=f.authority.inspectFleet().map(x=>{if(x.nodeId===null)throw Error('stationary fixture missing node');return {...x,nodeId:x.nodeId};});
 const p={policyId:'synthetic-c26',companyId:'co',graphSha256:f.g.graphSha256,catalogSha256:f.catalog.sha256,maxOwnedTrains:10,starterModelIds:['engine'],models:[{modelId:'engine',deliveryDelayS:0,initialConditionBps:10000,residualMinor:'100',usefulLifeS:3000,service}],...extra};
 const inflation=createInflationBook({id:'synthetic-v1',startSimS:0,periodS:100,regions:[{regionId:f.g.regionId,initialIndexBps:11000,minIndexBps:8000,maxIndexBps:12000,minChangeBps:-1000,maxChangeBps:1000}]});
 const locked=await prepareAcquisitionQuote(inflation,f.catalog,f.catalog.reference('engine'),{expectedRevision:0,commandId:'q',contractId:'contract',regionId:f.g.regionId,atSimS:0,expiresAtSimS:100,expectedIndexVersion:0,rounding:'ceil'});
 const purchase=async(b:unknown=s.accounting,ctx:AccountingSources=c,config:unknown=f.fleet,roster:typeof rows=rows,overrides:Record<string,unknown>={},quote:unknown=locked.quote)=>{
  const v=await inspectAccountingBook(b,ctx),basis=await fleetAcquisitionBasis(f.g,ctx,config,roster,p);
  return prepareFleetAcquisition(f.g,b,ctx,locked.inflation,config,roster,p,f.config.governance,quote,{commandId:'buy4',trainId:'t4',yardId:'yard-a',kind:'purchase',expectedAccountingRevision:v.revision,expectedAccountingSha256:await accountingSnapshotHash(b,ctx),expectedOperatingRevision:(ctx.operations as typeof s.operations).revision,expectedOperatingSha256:await operatingSnapshotHash(f.catalog,ctx.operations),expectedInflationRevision:locked.inflation.revision,expectedFleetSha256:basis.fleetSha256,expectedPolicySha256:basis.policySha256,expectedQuoteSha256:locked.quote.sha256,...overrides});
 };
 return {...f,s,c,rows,p,locked,purchase};
}
describe('C26 paid acquisition and owned yard candidate',()=>{
 it('locks catalogue price and posts actual acquisition to R29 asset, not expense',async()=>{const f=await setup(),r=await f.purchase(),ctx={...f.c,operations:r.operations},v=await inspectAccountingBook(r.accounting,ctx);expect(r.paidMinor).toBe('1100');expect(r.placement).toMatchObject({trainId:'t4',yardId:'yard-a',baseId:'base-a',nodeId:'a',state:'PARKED'});expect(r.requiresRuntimeMigration).toBe(true);expect(v.liquidityView.cashMinor).toBe('5300');expect(v.operatingCostsMinor).toBe('0');expect(v.pending.assets).toBe(0);expect(inspectOperatingBook(f.catalog,r.operations).maintenance.find(x=>x.trainId==='t4')?.asset?.purchaseMinor).toBe('1100');expect(r.operations.opening).toHaveLength(4);expect(f.s.operations.opening).toHaveLength(3);});
 it('rejects unaffordable purchase, stale source and counterfeit quote',async()=>{const f=await setup({}, {cash:'4000'});await expect(f.purchase()).rejects.toThrow('unaffordable');await expect(f.purchase(undefined,undefined,undefined,undefined,{expectedOperatingRevision:999})).rejects.toThrow('STALE');await expect(f.purchase(undefined,undefined,undefined,undefined,{}, {...f.locked.quote,sha256:'0'.repeat(64)})).rejects.toThrow('quote mismatch');});
 it('cannot bypass yard ownership or shared capacity',async()=>{const f=await setup({}, {parked:true,yardCapacity:1,foreign:true});await expect(f.purchase()).rejects.toThrow('capacity exhausted');await expect(f.purchase(undefined,undefined,undefined,undefined,{yardId:'yard-b'})).rejects.toThrow('not owned');});
 it('requires explicit delivery delay and refuses second starter grant',async()=>{const f=await setup();await expect(f.purchase(undefined,undefined,undefined,undefined,{kind:'starter'})).rejects.toThrow('starter');const delayed=await setup({models:[{...f.p.models[0],deliveryDelayS:10}]});await expect(delayed.purchase()).rejects.toThrow('not ready');});
 it('consumed price lock cannot buy another train even with fresh revision',async()=>{const f=await setup(),r=await f.purchase(),ctx={...f.c,operations:r.operations};const rows=[...f.rows,{trainId:'t4',nodeId:'a',state:'PARKED',yardId:'yard-a',inboundYardId:null,routeId:null,tripId:null,jobId:null}];await expect(f.purchase(r.accounting,ctx,r.fleetConfig,rows,{commandId:'buy5',trainId:'t5'})).rejects.toThrow('evidence already consumed');});
 it('active trips and duplicate roster expansion are refused',async()=>{const f=await setup(),fleet=prepareFleet(f.g,'co',f.fleet);expect(()=>fleet.planRosterAddition(f.rows.map(x=>({...x})),'t1','yard-a')).toThrow('duplicate');const active=f.rows.map((x,i)=>i===0?{...x,tripId:'trip'}:x);await expect(f.purchase(undefined,undefined,undefined,active)).rejects.toThrow('finish active');});
});
