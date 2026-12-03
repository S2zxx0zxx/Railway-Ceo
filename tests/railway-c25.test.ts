import {describe,it,expect} from 'vitest';
import {LOCKED_PAID_REFUNDS,prepareDispatch} from '../src/rail/dispatch';
import {prepareMovement} from '../src/rail/movement';
import {RailGraph} from '../src/rail/graph';
import {RollingStockCatalog,type CatalogField} from '../src/rail/catalog';
import {findRoute,profileHash,policyHash} from '../src/rail/routing';
import {pack,edge,turn,policy,diesel,ac} from './fixtures/railway-synthetic';
import {createDemandBook} from '../src/rail/economy/demand';
import {createRevenueBook} from '../src/rail/economy/revenue';
import {createEnergyBook,applyEnergyEvent,inspectEnergyBook,prepareBoundElectricModel,TripEnergyPlan} from '../src/rail/economy/energy';
import {createOperatingBook,applyOperatingEvent,inspectOperatingBook} from '../src/rail/economy/operations';
import {createIncentiveBook,inspectIncentiveBook} from '../src/rail/economy/incentives';
import {createAccountingBook,applyAccountingCommand,inspectAccountingBook,reportAccountingPeriod,type AccountingSources} from '../src/rail/economy/accounting';
import {createEnergyMarket,applyMarketAction,inspectEnergyMarket,type EnergyMarketBook} from '../src/rail/economy/market';

const fields:CatalogField[]=['name','kind','traction','gaugesMm','voltagesV','frequenciesHz','maxSpeedKmh','rangeM','capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg','energyPerKm'];
const prov={sourceUrl:'urn:railway:r34-fixture',sourceId:'fictional',sourceVersion:'1',license:'original-fixture',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']};
const cat=(electric=false)=>RollingStockCatalog.prepare({schemaVersion:1,id:'fictional-r34',revision:1,currency:'INR',entries:[{name:'Fictional engine',kind:'mixed-train',identity:'fictional',modelRevision:1,model:{id:'engine',traction:electric?'electric':'diesel',gaugesMm:[1676],voltagesV:electric?[25000]:[],frequenciesHz:electric?[50]:[],maxSpeedKmh:72,rangeM:10000,capacitySeats:20,cargoCapacityKg:100,purchasePriceMinor:'1000',massKg:1000,provenance:prov},energyPerKm:[{mode:electric?'electric':'diesel',unit:electric?'Wh':'mL',quantityPerKm:'60'}],fieldOrigins:fields.map(field=>({field,classification:'game-balanced',evidenceId:null}))}]});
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
const syntheticPhysics={schemaVersion:1,classification:'CALIBRATED_GAME',edges:[{
  edgeId:'ab',mode:'diesel',sourceSha256:'e'.repeat(64),adhesionBps:2500,poweredMassKg:800,brakedMassKg:1000,consistMassKg:1300,
  powerW:15000,maximumTractiveEffortN:1300,maximumServiceBrakeN:900,davisA_N:75,davisB_NPerMps:35,
  davisC_NPerMpsSquared:4,curveResistanceN:5,gradientPermille:10,
}]};
const bsfcEngine={schemaVersion:1,modelId:'engine',classification:'CALIBRATED_GAME',sourceSha256:'d'.repeat(64),
 tractionEfficiencyBps:8000,auxiliaryShaftPowerW:0,ratedShaftPowerW:12500,densityMgPerMl:830,zeroShaftMode:'idle',dwellMode:'idle',
 idleMassMgPerHour:3600000,bsfcCurve:[{loadBps:0,bsfcMgPerKWh:200000},{loadBps:10000,bsfcMgPerKWh:200000}]};
const electrical={schemaVersion:1,modelId:'engine',classification:'CALIBRATED_GAME',sourceSha256:'f'.repeat(64),
 tractionEfficiencyBps:8000,regenerationEfficiencyBps:10000,maximumRegenerativeElectricalPowerW:4000,
 movingAuxiliaryPowerW:50,stationaryAuxiliaryPowerW:100,storageHeadroomJ:5000,sinkPriority:'grid-first'};
type Options={electric?:boolean;electricOverrides?:Partial<typeof electrical>;bsfc?:boolean;bsfcOverrides?:Partial<typeof bsfcEngine>;tightEvent?:boolean;legacyShortTick?:boolean;sharedContinuous?:boolean;physics?:boolean;continuous?:boolean;capacity?:number;passengers?:number;energy?:string;cash?:string;reserve?:string;ttl?:number;maxPending?:number;maxBulk?:number;maxQuotes?:number;maxReceipts?:number;blocked?:boolean;serviceJob?:boolean;market?:boolean;governance?:Record<string,unknown>;template?:Record<string,unknown>;loan?:boolean;multi?:boolean;earlyDelivery?:boolean;mixedDelivery?:boolean;actual?:boolean;bound?:boolean;inspection?:boolean;subsidy?:boolean;refund?:string;lockRefund?:boolean;staff?:string;crew?:boolean;sharedCrew?:boolean;loanMaturity?:number;interestBps?:number;rate?:string;life?:Record<string,unknown>;noLifecycle?:boolean};
async function fixture(o:Options={}){
 const shared=o.sharedContinuous===true;
 const routeEdges=o.tightEvent?[edge('ab','a','b',1001),edge('bx','b','x',1),edge('xc','x','c',999)]:[edge('ab','a','b',1001),edge('bc','b','c')];
 const catalog=await cat(o.electric),g=new RailGraph(shared&&o.tightEvent?pack({a:[0,0],b:[1,0],x:[2,0],c:[3,0]},routeEdges,[turn('ab','bx',0),turn('bx','xc',0)]):shared?pack({a:[0,0],b:[1,0],c:[2,0]},[edge('ab','a','b',1001),edge('bc','b','c')],[turn('ab','bc',0)]):o.multi?pack({a:[0,0],b:[1,0],c:[2,0]},[edge('ab','a','b'),edge('bc','b','c')],[turn('ab','bc',5)]):pack({a:[0,0],b:[1,0]},[edge('ab','a','b')]));
 const stops=o.multi&&!shared?['s-a','s-b','s-c']:shared?['s-a','s-c']:['s-a','s-b'],destination=o.multi&&!o.earlyDelivery?'s-c':'s-b';
 const reference=catalog.reference('engine'),profile=catalog.profile(reference),pol=policy();
 const request={routeId:'route',graphSha256:g.graphSha256,trainProfileSha256:await profileHash(profile),policySha256:await policyHash(pol),profile,policy:pol,stopIds:stops,objective:'time',initialOperating:o.electric?ac:diesel,maxLabels:1000,maxWork:10000};
 const route=await findRoute(g,request);if(!route.ok)throw Error(route.reason);
 const roster=['t1','t2','t3'].map(trainId=>({trainId,catalogReference:reference,nodeId:'a'}));
 const edgeIds=route.steps.map(e=>e.edgeId);
 const legacyPhysical=shared?{...syntheticPhysics,edges:edgeIds.map(edgeId=>({...syntheticPhysics.edges[0],edgeId}))}:syntheticPhysics;
 const physical=o.bsfc||o.electric?{...legacyPhysical,edges:edgeIds.map(edgeId=>({...syntheticPhysics.edges[0],edgeId,mode:o.electric?'electric':'diesel',
  adhesionBps:10000,poweredMassKg:1000,brakedMassKg:1000,consistMassKg:1000,powerW:100000,
  maximumTractiveEffortN:1000,maximumServiceBrakeN:1000,davisA_N:0,davisB_NPerMps:0,
  davisC_NPerMpsSquared:0,curveResistanceN:0,gradientPermille:0}))}:legacyPhysical;
 const movement=await prepareMovement(g,catalog,{schemaVersion:1,resources:[{id:'block',capacity:o.capacity??2},...(o.multi?[{id:'block2',capacity:2},{id:'station',capacity:2}]:[])],edges:edgeIds.map((edgeId,i)=>({edgeId,resourceId:shared||i===0?'block':'block2'})),nodes:o.multi?[{nodeId:'b',resourceId:'station'}]:[]},[{id:'move',catalogReference:reference,request,route,dynamics:{accelerationS:10,brakingS:10,dwellS:o.multi&&!shared?[20]:[],...(o.physics?{physics:o.continuous?{...physical,solver:(o.tightEvent||o.bsfc||o.electric)&&!o.legacyShortTick?'continuous-v2':'continuous-v1'}:physical}:{})}}],roster,{maxTrips:10,maxPending:20});
 const demand=createDemandBook([bucket('p','passenger',o.passengers??100),bucket('f','freight',100)].map(b=>({...b,bucket:{...b.bucket,destination:o.mixedDelivery&&b.kind==='passenger'?'s-b':destination}}))),revenue=createRevenueBook();
 const fuelUnit=o.electric?'Wh':'mL';
 const cap=[{unit:fuelUnit,quantity:'1000'}],qty=o.energy??'300';
 let market:EnergyMarketBook|null=null,energy=createEnergyBook(cap);
 if(o.market){
  market=createEnergyMarket({startSimS:0,periodS:100,seed:123,maxContractDurationS:100,rules:[{unit:fuelUnit,priceQuantity:'100',minPriceMinor:'200',meanPriceMinor:'200',maxPriceMinor:'200',initialPriceMinor:'200',reversionBps:0,shockAmplitudeMinor:'0',contractDiscountBps:0}]},cap);
  market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'purchase',lotId:'lot',unit:fuelUnit,quantity:qty,contractId:null,availableCashMinor:'10000'}});energy=inspectEnergyMarket(market).energy;
 }else energy=applyEnergyEvent(energy,{expectedRevision:energy.revision,event:{type:'purchase',lotId:'lot',energy:{unit:fuelUnit,quantity:qty},source:{kind:'spot',contractId:null,priceMinor:'200',priceQuantity:'100'},availableCashMinor:'10000'}});
 let operations=createOperatingBook(catalog,'co',{...opsPolicy,trackRates:[{regionId:'synthetic-r11',trackClass:'main',minorPerKm:o.rate??'100'}],terminalRates:[{stationId:'s-a',activity:'departure',chargeMinor:'10'},{stationId:stops.at(-1),activity:'arrival',chargeMinor:'20'},...(o.multi?[{stationId:'s-b',activity:'transit',chargeMinor:'5'}]:[])],crew:o.crew?[{employeeId:'driver1',roleId:'driver'},{employeeId:'driver2',roleId:'driver'}]:[],crewRates:o.crew?[{roleId:'driver',minorPerHour:'3600'}]:[],staff:o.staff?[{employeeId:'staff',minorPerPeriod:o.staff}]:[]},roster.map(r=>({train:{id:r.trainId,companyId:'co',modelId:'engine',state:o.blocked&&r.trainId==='t1'?'BLOCKED':'IDLE',conditionBps:o.serviceJob&&r.trainId==='t1'?3000:10000,baseId:null,routeId:null},catalogReference:reference,acquiredAtSimS:0,ageAtAcquisitionS:0,odometerM:0})));
 for(const r of roster)operations=applyOperatingEvent(catalog,operations,{expectedRevision:operations.revision,event:{type:'configure-maintenance',trainId:r.trainId,atSimS:0,service:o.serviceJob&&r.trainId==='t1'?{...service,restoreToBps:3100}:service,asset}});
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
 const config={schemaVersion:1,governance:gov(o.governance),templates:[{id:'service-template',movementPlanId:'move',serviceId:'svc',request,route,claims:[claim('p','passenger'),claim('f','freight')].map(c=>({...c,alightIndex:shared||o.mixedDelivery&&c.bucketId==='p'?1:o.multi&&!o.earlyDelivery?2:1})),energyFactors:edgeIds.map(()=>factor),expectedCostMinor:'300',reserveMinor:o.reserve??'500',quoteTtlS:o.ttl??30,delayRateMinorPerSecond:'2',delayCapMinor:'15',risks:[],...o.template}],maxPending:o.maxPending??20,maxQuotes:o.maxQuotes??20,maxReceipts:o.maxReceipts??20,maxBulk:o.maxBulk??5};
 const lifecycle={schemaVersion:1,templates:[{templateId:'service-template',trackClasses:edgeIds.map(()=>'main'),terminals:[{stopIndex:0,activity:'departure'},{stopIndex:stops.length-1,activity:'arrival'},...(o.multi&&!shared?[{stopIndex:1,activity:'transit'}]:[])],loadFactorBps:10000,inspectionMode:o.inspection?'configured':'none',checkedBps:o.inspection?10000:0,collectedBps:o.inspection?10000:0,refunds:[{classId:'std',minorPerPaid:o.refund??'0'}],subsidyProgramId:o.subsidy?'grant':null}],crew:roster.map((r,i)=>({trainId:r.trainId,employeeIds:o.crew?[o.sharedCrew?'driver1':i===0?'driver1':'driver2']:[]})),...o.life,...(o.actual?{actualSettlement:{partialDelivery:'reached-stations',...(o.lockRefund?{passengerRefunds:LOCKED_PAID_REFUNDS}:{}),energyPlans:o.bound?[{templateId:'service-template',calibrationId:'synthetic-c25',...(o.bsfc?{dieselBsfc:{...bsfcEngine,...o.bsfcOverrides}}:{}),...(o.electric?{electricMotion:{...electrical,...o.electricOverrides,edgeAllocations:edgeIds.map(edgeId=>({edgeId,gridPowerW:1000,storagePowerW:2000}))}}:{}),segments:edgeIds.map(edgeId=>({edgeId,maxLoadFactorBps:10000,gradeFactorBps:10000,speedBands:[{maxSpeedKmh:72,speedFactorBps:10000}],maxRunningS:o.physics?1000:120,maxIdleS:30,idleQuantityPerHour:'0',auxQuantityPerHour:o.physics?'360':'0',maxRegenBps:0}))}]:[]}}:{})};
 const fleet=o.physics?{schemaVersion:1,bases:[{id:'base-a',companyId:'co',stationId:'s-a',capacity:3},{id:'base-b',companyId:'co',stationId:'s-b',capacity:3}],
  yards:[{id:'yard-a',baseId:'base-a',capacity:3},{id:'yard-b',baseId:'base-b',capacity:3}],anchors:[{baseId:'base-a',nodeId:'a'},{baseId:'base-b',nodeId:'b'}],
  opening:roster.map(r=>({trainId:r.trainId,yardId:null})),relocations:[],maxHistory:100}:undefined;
 const runtime=await prepareDispatch(g,catalog,movement,config,o.noLifecycle?undefined:lifecycle,fleet);
 const opening={demand,revenue,energy,operations,incentives,accounting,market};
 const authority=await runtime.initialize(0,123,opening);
 return {runtime,authority,g,catalog,movement,config,opening,lifecycle};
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

describe('C25 actual station-delivery and energy lifecycle',()=>{
 it('locks optimized passenger and freight prices into reservation, refund and settlement across restart',async()=>{
  const response=(bucketId:string,baseUnits:number,price:string,ceiling:string,elasticity:number,marginalCostMinor:string)=>({
   bucketId,baseUnits,referenceUnitPriceMinor:price,floorUnitPriceMinor:price,ceilingUnitPriceMinor:ceiling,referenceTimeS:110,
   fareElasticityBps:elasticity,timeElasticityBps:0,serviceQualityBps:10000,seasonBps:10000,
   minRatioBps:5000,maxRatioBps:30000,marginalCostMinor,
  });
  const option=(id:string,passenger:string,freight:string)=>({id,prices:[
   {bucketId:'p',price:{kind:'passenger',policy:{...fare,baseMinor:passenger}}},
   {bucketId:'f',price:{kind:'freight',rateMinorPerTonneKm:freight,serviceFactorBps:10000}},
  ]});
  const dynamicPricing={schemaVersion:1,provenance:'CALIBRATED_GAME',tripVariableCostMinor:'1000',
   responses:[response('p',20,'100','200',-20000,'20'),response('f',10,'100000','180000',0,'1000')],
   candidates:[option('base','100','100000'),option('both-high','200','180000'),option('mixed','100','180000')],
  };
  const {authority:a,runtime,catalog}=await fixture({actual:true,refund:'15',template:{dynamicPricing}});
  const before=copy(a.snapshot()),o=await quote(a);
  expect(o.quote.quote.expectedRevenueMinor).toBe('3800');
  expect(a.snapshot()).toEqual(before);
  const first=await dispatch(a),tripId=first.receipt.tripId;
  const locked=first.snapshot.state.revenue.records[0].terms;
  expect(locked.passengers).toMatchObject([{quantity:20,policy:{baseMinor:'100'}}]);
  expect(locked.cargo).toMatchObject([{massKg:10,rateMinorPerTonneKm:'180000'}]);
  expect(first.snapshot.state.demand.trips[0].claims.map(x=>x.allocated).sort()).toEqual([10,20]);
  const restored=await runtime.open(copy(first.snapshot));
  await advance(restored,110);
  const result=await settle(restored,tripId);
  expect(result.snapshot.state.revenue.records[0].closed!.totals).toMatchObject({
   passengerGrossMinor:'2000',passengerRefundMinor:'300',cargoGrossMinor:'1800',netRevenueMinor:'3500',
  });
  const accounts=await financial(restored,catalog);
  expect(accounts.revenueMinor).toBe('3800');
  expect(accounts.balances).toContainEqual({accountId:'refund',debitBalanceMinor:'300'});
  const replay=await runtime.open(copy(result.snapshot));
  expect((await settle(replay,tripId)).replayed).toBe(true);
  expect(replay.snapshot()).toEqual(result.snapshot);
  await expect(fixture({actual:true,refund:'101',template:{dynamicPricing}})).rejects.toThrow('refund limit');
  // Same route and price response, but four seats of outstanding demand:
  // the high passenger fare still sells all four, changing the chosen mix.
  const scarce=(await fixture({actual:true,passengers:4,refund:'15',template:{dynamicPricing}})).authority;
  expect((await quote(scarce)).quote.quote.expectedRevenueMinor).toBe('2600');
  const scarceReceipt=await dispatch(scarce);
  expect(scarceReceipt.snapshot.state.revenue.records[0].terms.passengers).toMatchObject([{quantity:4,policy:{baseMinor:'200'}}]);
 });

 const electricOptions={multi:true,physics:true,continuous:true,actual:true,bound:true,market:true,capacity:1,energy:'900',reserve:'1400',electric:true};
 it.each([false,true])('settles continuous gross electric import and restart without selling recovery (station cancellation=%s)',async cancelAtStation=>{
  const {authority:a,runtime,movement,catalog,config,lifecycle,g}=await fixture(electricOptions);
  expect(movement.plans[0].durationS).toBe(245);
  const quoted=await quote(a);
  // Two 50 kJ wheel accelerations drawn with 80% efficiency, 50 W
  // while moving for 220 s, and 100 W reserved for up to 60 s stationary.
  expect(quoted.quote.quote.energy.map(x=>({unit:x.unit,quantity:x.quantity}))).toEqual([{unit:'Wh',quantity:'40'}]);
  const id=(await dispatch(a)).receipt.tripId;
  await advance(a,cancelAtStation?120:245);
  const reopened=await runtime.open(copy(a.snapshot()));
  const before=(await financial(reopened,catalog)).journal.length;
  const closed=cancelAtStation?await cancel(reopened,id):await settle(reopened,id),s=closed.snapshot.state;
  // Gross import including 10 s dwell (one edge) or 25 s dwell/turn
  // (two edges). Regeneration and storage never reduce imported Wh.
  const wh=cancelAtStation?'20':'39',cost=String(2*Number(wh));
  expect(s.energy.events.filter(e=>e.type==='close'&&e.reservationId===id)).toEqual([
   expect.objectContaining({outcome:'consumed',actual:[{unit:'Wh',quantity:wh}]}),
  ]);
  expect(inspectEnergyMarket(s.market).energy).toEqual(s.energy);
  const book=inspectEnergyBook(s.energy);
  expect(book.inventory[0].available).toBe(String(900-Number(wh)));
  expect(book.reservations[0].closed?.totalCostMinor).toBe(cost);
  const q=lifecycle.actualSettlement!.energyPlans[0],template=config.templates[0];
  const [first,second]=movement.preciseWheelWork('move');
  const electric=prepareBoundElectricModel(q.electricMotion,10000,[first,second]);
  const plan=await TripEnergyPlan.prepare(catalog,g,template.request,template.route,catalog.reference('engine'),{
   schemaVersion:1,tripId:id,trainId:'t1',calibrationId:q.calibrationId,segments:q.segments,timeBasis:'micros-v1',electric,
  });
  const part=(row:typeof first,distanceM:number,idleS:number)=>({edgeId:row.edgeId,mode:'electric',distanceM,
   runningS:distanceM?Math.ceil(row.runningUs/1_000_000):0,...(distanceM?{runningUs:row.runningUs}:{}),idleS,loadFactorBps:10000,requestedRegenWh:'0'});
  const observation={outcome:cancelAtStation?'cancelled':'completed',
   segments:[part(first,1000,0),part(second,cancelAtStation?0:1000,cancelAtStation?10:25)]};
  const verified=await plan.verifySettlement(s.energy,observation);
  const recovery=verified.electricRecovery!;
  expect(recovery).toHaveLength(cancelAtStation?1:2);
  expect(recovery[0]).toMatchObject({potentialRecoveryMicroJ:'32000000000',storageAcceptedMicroJ:'5000000000'});
  expect(BigInt(recovery[0].gridExportMicroJ)).toBeGreaterThan(0n);
  if(!cancelAtStation)expect(recovery[1].storageAcceptedMicroJ).toBe('0'); // headroom is shared across this trip.
  await expect(plan.measure({...observation,segments:[{...observation.segments[0],requestedRegenWh:'1'},observation.segments[1]]})).rejects.toThrow('locked physical prefix');
  const accounts=await financial(reopened,catalog);
  const ledger=accounts.journal.find(j=>j.commandId===s.closures[0].accountingCommandId);
  expect(accounts.journal.length).toBeGreaterThan(before);
  expect(ledger?.postings).toEqual(expect.arrayContaining([
   expect.objectContaining({accountId:'energy-expense',debitMinor:cost}),
   expect.objectContaining({accountId:'energy-inventory',creditMinor:cost}),
  ]));
  const final=await runtime.open(copy(closed.snapshot));
  expect((cancelAtStation?await cancel(final,id):await settle(final,id)).replayed).toBe(true);
  expect(final.snapshot()).toEqual(closed.snapshot);
 });
 it('rejects a mismatched electric locomotive and legacy movement without fractional evidence',async()=>{
  await expect(fixture({...electricOptions,electricOverrides:{modelId:'wrong'}})).rejects.toThrow('bound electric');
  await expect(fixture({...electricOptions,legacyShortTick:true})).rejects.toThrow('continuous-v2');
 });

 const dieselOptions={multi:true,physics:true,continuous:true,actual:true,bound:true,market:true,capacity:1,energy:'900',reserve:'1400',bsfc:true};
 it.each([false,true])('settles scientific diesel mL through exact R23 reserve, market and replay (station cancellation=%s)',async cancelAtStation=>{
  const {authority:a,runtime,movement,catalog}=await fixture(dieselOptions);
  const at=cancelAtStation?120:245;
  expect(movement.plans[0].durationS).toBe(245);
  const quoted=await quote(a);
  const reserved=quoted.quote.quote.energy;
  expect(reserved.map(x=>({unit:x.unit,quantity:x.quantity}))).toEqual([{unit:'mL',quantity:'322'}]);
  const id=(await dispatch(a)).receipt.tripId;
  await advance(a,at);
  const reopened=await runtime.open(copy(a.snapshot()));
  const closed=cancelAtStation?await cancel(reopened,id):await settle(reopened,id);
  const s=closed.snapshot.state;
  // Per travelled 1 km edge: 50 kJ at the wheel, 62.5 kJ at the shaft,
  // 3,472.222... mg at 200 g/kWh; plus 100 s at 1,000 mg/s.
  // Station cancellation: one edge and 10 s dwell -> 137 mL;
  // arrival: two edges and 25 s dwell/turn -> 280 mL. One ceiling.
  const ml=cancelAtStation?'137':'280';
  const closes=s.energy.events.filter(x=>x.type==='close'&&x.reservationId===id);
  expect(closes).toHaveLength(1);
  expect(closes[0]).toMatchObject({outcome:'consumed',actual:[{unit:'mL',quantity:ml}]});
  expect(s.closures[0]).toMatchObject({distanceM:cancelAtStation?1000:2000});
  expect(inspectEnergyMarket(s.market).energy).toEqual(s.energy);
  const book=inspectEnergyBook(s.energy);
  expect(book.inventory[0].available).toBe(String(900-Number(ml)));
  expect(book.reservations[0].closed?.totalCostMinor).toBe(String(2*Number(ml)));
  const accounts=await financial(reopened,catalog);
  expect(accounts.liquidityView.reservedCashMinor).toBe('0');
  expect(accounts.journal.find(j=>j.commandId===s.closures[0].accountingCommandId)?.postings).toEqual(expect.arrayContaining([
   expect.objectContaining({accountId:'energy-expense',debitMinor:String(2*Number(ml))}),
   expect.objectContaining({accountId:'energy-inventory',creditMinor:String(2*Number(ml))}),
  ]));
  const final=await runtime.open(copy(closed.snapshot));
  expect((cancelAtStation?await cancel(final,id):await settle(final,id)).replayed).toBe(true);
  expect(final.snapshot()).toEqual(closed.snapshot);
 });
 it('books fuel for a whole physical subsecond crossing whose scheduler interval is zero',async()=>{
  const {authority:a,runtime,movement}=await fixture({...dieselOptions,sharedContinuous:true,tightEvent:true});
  const [first,tiny,last]=movement.plans[0].phases;
  expect(tiny).toMatchObject({edgeId:'bx',distanceM:1,startS:first.endS,endS:first.endS});
  const id=await start(a);
  await advance(a,tiny.endS);
  const after=await runtime.open(copy(a.snapshot()));
  expect((await after.inspectJourney(id)).phases.find(p=>p.edgeId==='bx')).toMatchObject({complete:true,runningUs:tiny.runningUs});
  await advance(after,last.endS);
  const {snapshot:{state}}=await settle(after,id);
  // 200.1 idle/coasting seconds plus 3,472.22 mg traction gives 246 mL.
  expect(state.energy.events.find(e=>e.type==='close'&&e.reservationId===id)).toMatchObject({actual:[{unit:'mL',quantity:'246'}]});
 });
 it('refuses unsuited locomotive, insufficient calibrated power and rounded-time fallback', async()=>{
  await expect(fixture({...dieselOptions,bsfcOverrides:{modelId:'another'}})).rejects.toThrow('bound diesel');
  await expect(fixture({...dieselOptions,bsfcOverrides:{ratedShaftPowerW:12499}})).rejects.toThrow('outside calibrated');
  await expect(fixture({...dieselOptions,legacyShortTick:true})).rejects.toThrow('continuous-v2');
 });

 it('keeps a subsecond edge in the scheduler and energy posting across replay',async()=>{
  const options={multi:true,sharedContinuous:true,tightEvent:true,physics:true,continuous:true,actual:true,bound:true,market:true,capacity:1,energy:'900',reserve:'1400'};
  await expect(fixture({...options,legacyShortTick:true})).rejects.toThrow('requires finer event resolution');
  const {authority:a,runtime,movement}=await fixture(options);
  const phases=movement.plans[0].phases,[first,tiny,last]=phases;
  expect(tiny.distanceM).toBe(1);
  expect(tiny.startS).toBe(tiny.endS);
  expect(tiny.runningUs).toBeGreaterThan(0);
  expect(tiny.runningUs).toBeLessThan(1_000_000);
  const id=await start(a),opening=copy(a.snapshot());
  // Deliberately interrupt with one same-tick movement event still due.
  let current=(await advance(a,tiny.startS,1)).snapshot;
  for(let retry=0;retry<10&&current.simTimeS<tiny.startS;retry++){
    current=(await advance(a,tiny.startS,1)).snapshot;
  }
  expect(current.simTimeS).toBe(tiny.startS);
  expect(current.pendingEvents.some(e=>e.kind==='movement.phase'&&e.simTimeS===tiny.startS)).toBe(true);
  const resumed=await runtime.open(copy(current));
  await expect(settle(resumed,id)).rejects.toThrow('process due events');
  await advance(resumed,tiny.startS);
  const journey=await resumed.inspectJourney(id);
  expect(journey.phases.find(p=>p.edgeId==='bx')).toMatchObject({complete:true,distanceM:1,elapsedS:0,runningUs:tiny.runningUs});
  expect(journey.distanceM).toBeGreaterThanOrEqual(first.distanceM+tiny.distanceM);
  await expect(settle(resumed,id)).rejects.toThrow();
  await advance(resumed,last.endS);
  const closed=await settle(resumed,id),s=closed.snapshot.state;
  const direct=await runtime.open(opening);
  await advance(direct,last.endS);
  expect((await settle(direct,id)).snapshot.state).toEqual(s);
  const actual=s.energy.events.filter(e=>e.type==='close'&&e.reservationId===id);
  // Explicit fixture rate, integer mL per edge after its exact-time auxiliary draw.
  const ml=phases.reduce((n,p)=>n+Math.ceil(60*p.distanceM/1000)+Math.ceil(p.runningUs!/10_000_000),0);
  expect(actual).toHaveLength(1);
  expect(actual[0]).toMatchObject({outcome:'consumed',actual:[{unit:'mL',quantity:String(ml)}]});
  expect(s.closures[0]).toMatchObject({arrivalSimS:last.endS,distanceM:2001});
  const reopened=await runtime.open(copy(closed.snapshot));
  expect((await settle(reopened,id)).replayed).toBe(true);
  expect(reopened.snapshot()).toEqual(closed.snapshot);
 });
 it('dispatches, reopens and settles a continuous route occupying one shared block exactly once',async()=>{
  const {authority:a,runtime,movement,catalog}=await fixture({multi:true,sharedContinuous:true,physics:true,continuous:true,actual:true,bound:true,market:true,capacity:1,energy:'900',reserve:'1000'});
  const [first,second]=movement.plans[0].phases;
  expect(second.occupyStartS).toBeLessThan(first.endS);
  const id=await start(a);
  await advance(a,second.startS);
  const resumed=await runtime.open(copy(a.snapshot()));
  const view=await resumed.inspectMovement();
  expect(view.occupied).toEqual([{tripId:id,resourceId:'block',lane:0,start:0,end:second.endS,phaseIndex:1}]);
  expect(view.trips[0]).toMatchObject({edgeId:'bc',status:'RUNNING'});
  expect(await resumed.previewDispatchReservation({quoteId:'q2',trainId:'t2',templateId:'service-template'},resumed.snapshot().checksum)).toMatchObject({available:false});
  await expect(settle(resumed,id)).rejects.toThrow();
  await advance(resumed,second.endS);
  const result=await settle(resumed,id),s=result.snapshot.state;
  expect(s.closures).toHaveLength(1);
  expect(s.closures[0]).toMatchObject({distanceM:2001,arrivalSimS:second.endS});
  const fuelCloses=s.energy.events.filter(e=>e.type==='close'&&e.reservationId===id);
  expect(fuelCloses).toHaveLength(1);
  // Existing synthetic calibration: 60 mL/km plus 360 mL/hour auxiliary,
  // with the current per-segment rounding and no extra physical energy input.
  const expectedMl=121+Math.ceil(first.endS/10)+Math.ceil((second.endS-second.startS)/10);
  expect(fuelCloses[0]).toMatchObject({outcome:'consumed',actual:[{unit:'mL',quantity:String(expectedMl)}]});
  expect(inspectEnergyMarket(s.market).energy).toEqual(s.energy);
  expect((await financial(resumed,catalog)).liquidityView.reservedCashMinor).toBe('0');
  const reopened=await runtime.open(copy(result.snapshot));
  expect((await settle(reopened,id)).replayed).toBe(true);
  expect(reopened.snapshot()).toEqual(result.snapshot);
 });
 it.each([false,true])('settles a synthetic physics-constrained journey after reopening (continuous=%s)',async(continuous)=>{
  const {authority:a,runtime,movement,catalog}=await fixture({actual:true,bound:true,market:true,physics:true,continuous});
  const duration=movement.plans[0].durationS;
  expect(duration).toBeGreaterThan(110);
  const id=await start(a);
  const management=await a.inspectManagement();
  expect(management.templates[0].durationS).toBe(duration);
  expect(a.snapshot().state.revenue.records[0].terms.promisedDurationS).toBe(duration);
  await advance(a,duration-1);
  await expect(settle(a,id)).rejects.toThrow();
  const resumed=await runtime.open(copy(a.snapshot()));
  await advance(resumed,duration);
  const closed=await settle(resumed,id),s=closed.snapshot.state;
  expect(s.closures).toHaveLength(1);
  expect(s.closures[0]).toMatchObject({distanceM:1000,arrivalSimS:duration});
  expect(s.demand.trips[0].status).toBe('served');
  expect(s.revenue.records[0].closed?.evidence.arrivalSimS).toBe(duration);
  const energy=s.energy.events.find(r=>r.type==='close'&&r.reservationId===id);
  expect(energy).toMatchObject({outcome:'consumed',actual:[{unit:'mL',quantity:String(60+Math.ceil(duration/10))}]});
  expect(inspectEnergyMarket(s.market).energy).toEqual(s.energy);
  expect((await financial(resumed,catalog)).liquidityView.reservedCashMinor).toBe('0');
  const reopened=await runtime.open(copy(closed.snapshot));
  expect((await settle(reopened,id)).replayed).toBe(true);
  expect(reopened.snapshot()).toEqual(closed.snapshot);
 });

 it('reached passenger OD is served, undelivered freight released and actual prefix posted atomically',async()=>{const {authority:a,catalog,runtime}=await fixture({multi:true,mixedDelivery:true,actual:true}),id=await start(a);await advance(a,120);const r=await cancel(a,id),s=r.snapshot.state,v=await financial(a,catalog);expect(s.demand.trips[0]).toMatchObject({status:'partial',delivery:{stopIndex:1}});expect(s.demand.buckets.find(b=>b.bucket.id==='p')?.bucket.served).toBe(20);expect(s.demand.buckets.find(b=>b.bucket.id==='f')?.bucket.served).toBe(0);expect(s.demand.buckets.every(b=>b.bucket.reserved===0)).toBe(true);expect(s.revenue.records[0].closed?.totals).toMatchObject({passengerGrossMinor:'2000',cargoGrossMinor:'0'});expect(v.revenueMinor).toBe('2000');expect(v.liquidityView.reservedCashMinor).toBe('0');expect(inspectEnergyBook(s.energy).reservations[0].closed?.totalCostMinor).toBe('120');const reopened=await runtime.open(copy(r.snapshot));expect(reopened.snapshot()).toEqual(r.snapshot);expect((await cancel(reopened,id)).replayed).toBe(true);});
 it('all allocated OD may finish at intermediate station without claiming completed route',async()=>{const {authority:a}=await fixture({multi:true,earlyDelivery:true,actual:true}),id=await start(a);await advance(a,120);await cancel(a,id);expect(a.snapshot().state.demand.trips[0].status).toBe('partial');expect(a.snapshot().state.revenue.records[0].closed?.totals).toMatchObject({passengerGrossMinor:'2000',cargoGrossMinor:'1000'});});
 it('bound R23 energy is reserved by plan and closed from actual phase prefix',async()=>{const {authority:a,runtime}=await fixture({multi:true,mixedDelivery:true,actual:true,bound:true}),id=await start(a);const reserve=a.snapshot().state.energy.events.find(x=>x.type==='reserve'&&x.reservationId===id);expect(reserve).toMatchObject({planSha256:expect.stringMatching(/^[a-f0-9]{64}$/)});await advance(a,120);const r=await cancel(a,id),close=r.snapshot.state.energy.events.find(x=>x.type==='close'&&x.reservationId===id);expect(close).toMatchObject({type:'close',planSha256:(reserve as any).planSha256,evidenceSha256:expect.stringMatching(/^[a-f0-9]{64}$/),actual:[{unit:'mL',quantity:'60'}]});expect((await runtime.open(copy(r.snapshot))).snapshot()).toEqual(r.snapshot);});
 it('R24 market adapter keeps bound plan and energy projection synchronized on full arrival',async()=>{const {authority:a}=await fixture({actual:true,bound:true,market:true}),id=await start(a);await advance(a,110);await settle(a,id);const s=a.snapshot().state;expect(inspectEnergyMarket(s.market).energy).toEqual(s.energy);expect(s.demand.trips[0].status).toBe('served');expect(s.energy.events.find(x=>x.type==='close'&&x.reservationId===id)).toMatchObject({evidenceSha256:expect.stringMatching(/^[a-f0-9]{64}$/)});});
 it('mid-edge abort or missing partial refund approval leaves every source unchanged',async()=>{const {authority:a}=await fixture({multi:true,mixedDelivery:true,actual:true,refund:'10'}),id=await start(a);await advance(a,30);let before=JSON.stringify(a.snapshot());await expect(cancel(a,id)).rejects.toThrow('safe station');unchanged(a,before);await advance(a,120);before=JSON.stringify(a.snapshot());await expect(cancel(a,id)).rejects.toThrow('partial refund');unchanged(a,before);});
 it.each([['10','200','1800'],['150','2000','0']])('locks %s per delivered paid ticket, caps at fare, and journals partial settlement once',async(refund,expense,net)=>{
  const {authority:a,catalog,runtime}=await fixture({multi:true,mixedDelivery:true,actual:true,lockRefund:true,refund});
  const id=await start(a);
  expect(a.snapshot().state.revenue.records[0].terms.passengers[0].refundPolicy).toEqual({refundBps:10000,capMinor:expense});
  await advance(a,120);
  const closed=await cancel(a,id),s=closed.snapshot.state;
  expect(s.revenue.records[0].closed?.totals).toMatchObject({passengerGrossMinor:'2000',passengerRefundMinor:expense,cargoGrossMinor:'0',netRevenueMinor:net});
  expect(s.demand.trips[0]).toMatchObject({status:'partial',delivery:{stopIndex:1}});
  const view=await financial(a,catalog);
  expect(view.liquidityView.reservedCashMinor).toBe('0');
  expect(view.balanceSheet.totalAssetsMinor).toBe(view.balanceSheet.totalLiabilitiesAndEquityMinor);
  const reopened=await runtime.open(copy(closed.snapshot));
  expect((await cancel(reopened,id)).replayed).toBe(true);
  expect(reopened.snapshot()).toEqual(closed.snapshot);
  const postings=view.journal.filter(r=>r.commandId===closed.receipt.accountingCommandId).flatMap(x=>x.postings);
  expect(postings.filter(x=>x.accountId==='refund').map(x=>x.debitMinor)).toEqual([expense]);
 });
 it('partial closure with no reached claims stays released and never earns phantom revenue',async()=>{const {authority:a,catalog}=await fixture({multi:true,actual:true}),id=await start(a);await advance(a,120);await cancel(a,id);expect(a.snapshot().state.demand.trips[0].status).toBe('released');expect((await financial(a,catalog)).revenueMinor).toBe('0');});
 it('bound predeparture cancellation releases reservation with no consumption',async()=>{const {authority:a}=await fixture({actual:true,bound:true}),id=await start(a);await cancel(a,id);expect(inspectEnergyBook(a.snapshot().state.energy).reservations[0].closed?.outcome).toBe('released');});
});

describe('RC19 volume-constrained freight through authoritative dispatch',()=>{
 const load={schemaVersion:1,commodityId:'synthetic-light-cargo',usableVolumeL:49,bulkDensityGPerM3:100000,evidence:{classification:'CALIBRATED_GAME',sourceSha256:'7'.repeat(64)}};
 it('reserves and settles only the volume-limited kg without altering passenger allocation',async()=>{
  const baseline=await fixture(),capped=await fixture({template:{freightLoad:load}}),a=capped.authority;
  expect(capped.runtime.configurationSha256).not.toBe(baseline.runtime.configurationSha256);
  expect((await quote(baseline.authority)).quote.quote.expectedRevenueMinor).toBe('3000');
  expect((await quote(a)).quote.quote.expectedRevenueMinor).toBe('2400');
  const depart=await dispatch(a),id=depart.receipt.tripId;
  expect(depart.snapshot.state.demand.trips[0]).toMatchObject({capacitySeats:20,cargoCapacityKg:4});
  expect(depart.snapshot.state.demand.trips[0].claims.map(c=>[c.bucketId,c.allocated])).toEqual([['f',4],['p',20]]);
  expect(depart.snapshot.state.revenue.records[0].terms.cargo[0]).toMatchObject({massKg:4});
  await expect(baseline.runtime.open(copy(depart.snapshot))).rejects.toThrow();
  const workerSide=await prepareDispatch(capped.g,capped.catalog,capped.movement,copy(capped.runtime.workerRecipe.config),copy(capped.runtime.workerRecipe.lifecycle));
  expect(workerSide.configurationSha256).toBe(capped.runtime.configurationSha256);
  const resumed=await workerSide.open(copy(depart.snapshot));
  await advance(resumed,capped.movement.plans[0].durationS);
  const closed=await settle(resumed,id);
  expect(closed.snapshot.state.demand.buckets.find(b=>b.bucket.id==='f')?.bucket).toMatchObject({total:100,available:96,reserved:0,served:4});
  expect(closed.snapshot.state.revenue.records[0].closed?.totals).toMatchObject({passengerGrossMinor:'2000',cargoGrossMinor:'400'});
  expect((await financial(resumed,capped.catalog)).revenueMinor).toBe('2400');
  expect((await settle(resumed,id)).replayed).toBe(true);
 });
 it('rejects opt-in cargo evidence with no freight claim or invalid density',async()=>{
  await expect(fixture({template:{freightLoad:load,claims:[claim('p','passenger')]}})).rejects.toThrow('freight claims');
  await expect(fixture({template:{freightLoad:{...load,bulkDensityGPerM3:0}}})).rejects.toThrow('bulkDensityGPerM3');
 });
});


describe('RC14 commercial management projection',()=>{
 it('exposes next open on the same simulation clock in the management view for configured fleet',async()=>{
  const timetable={anchorSimS:10,intervalS:100,openDurationS:10};
  const {authority:a}=await fixture({physics:true,template:{timetable}});
  expect((await a.inspectManagement()).templates[0].timetable).toEqual({open:false,nextOpenSimS:10,closesAtSimS:null});
  await a.advance(10,20,a.snapshot().checksum);
  expect((await a.inspectManagement()).templates[0].timetable).toEqual({open:true,nextOpenSimS:110,closesAtSimS:20});
 });
});
