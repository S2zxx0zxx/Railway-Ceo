import {fixture as r39Fixture} from './fixtures/railway-r39';
import {describe,it,expect} from 'vitest';
import {prepareDispatch} from '../src/rail/dispatch';
import {prepareMovement} from '../src/rail/movement';
import {RailGraph} from '../src/rail/graph';
import {RollingStockCatalog,type CatalogField} from '../src/rail/catalog';
import {findRoute,profileHash,policyHash} from '../src/rail/routing';
import {pack,edge,policy,diesel} from './fixtures/railway-synthetic';
import {createDemandBook} from '../src/rail/economy/demand';
import {createRevenueBook} from '../src/rail/economy/revenue';
import {createEnergyBook,applyEnergyEvent,inspectEnergyBook} from '../src/rail/economy/energy';
import {createOperatingBook,applyOperatingEvent} from '../src/rail/economy/operations';
import {createIncentiveBook} from '../src/rail/economy/incentives';
import {createAccountingBook,applyAccountingCommand,inspectAccountingBook,type AccountingSources} from '../src/rail/economy/accounting';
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
type Options={capacity?:number;passengers?:number;energy?:string;cash?:string;reserve?:string;ttl?:number;maxPending?:number;maxBulk?:number;maxQuotes?:number;maxReceipts?:number;blocked?:boolean;serviceJob?:boolean;market?:boolean;governance?:Record<string,unknown>;template?:Record<string,unknown>;loan?:boolean};
async function fixture(o:Options={}){
 const catalog=await cat(),g=new RailGraph(pack({a:[0,0],b:[1,0]},[edge('ab','a','b')]));
 const reference=catalog.reference('engine'),profile=catalog.profile(reference),pol=policy();
 const request={routeId:'route',graphSha256:g.graphSha256,trainProfileSha256:await profileHash(profile),policySha256:await policyHash(pol),profile,policy:pol,stopIds:['s-a','s-b'],objective:'time',initialOperating:diesel,maxLabels:1000,maxWork:10000};
 const route=await findRoute(g,request);if(!route.ok)throw Error(route.reason);
 const roster=['t1','t2','t3'].map(trainId=>({trainId,catalogReference:reference,nodeId:'a'}));
 const movement=await prepareMovement(g,catalog,{schemaVersion:1,resources:[{id:'block',capacity:o.capacity??2}],edges:[{edgeId:'ab',resourceId:'block'}],nodes:[]},[{id:'move',catalogReference:reference,request,route,dynamics:{accelerationS:10,brakingS:10,dwellS:[]}}],roster,{maxTrips:10,maxPending:20});
 const demand=createDemandBook([bucket('p','passenger',o.passengers??100),bucket('f','freight',100)]),revenue=createRevenueBook();
 const cap=[{unit:'mL',quantity:'1000'}],qty=o.energy??'300';
 let market:EnergyMarketBook|null=null,energy=createEnergyBook(cap);
 if(o.market){
  market=createEnergyMarket({startSimS:0,periodS:100,seed:123,maxContractDurationS:100,rules:[{unit:'mL',priceQuantity:'100',minPriceMinor:'200',meanPriceMinor:'200',maxPriceMinor:'200',initialPriceMinor:'200',reversionBps:0,shockAmplitudeMinor:'0',contractDiscountBps:0}]},cap);
  market=applyMarketAction(market,{expectedRevision:market.revision,action:{type:'purchase',lotId:'lot',unit:'mL',quantity:qty,contractId:null,availableCashMinor:'10000'}});energy=inspectEnergyMarket(market).energy;
 }else energy=applyEnergyEvent(energy,{expectedRevision:energy.revision,event:{type:'purchase',lotId:'lot',energy:{unit:'mL',quantity:qty},source:{kind:'spot',contractId:null,priceMinor:'200',priceQuantity:'100'},availableCashMinor:'10000'}});
 let operations=createOperatingBook(catalog,'co',opsPolicy,roster.map(r=>({train:{id:r.trainId,companyId:'co',modelId:'engine',state:o.blocked&&r.trainId==='t1'?'BLOCKED':'IDLE',conditionBps:o.serviceJob&&r.trainId==='t1'?3000:10000,baseId:null,routeId:null},catalogReference:reference,acquiredAtSimS:0,ageAtAcquisitionS:0,odometerM:0})));
 for(const r of roster)operations=applyOperatingEvent(catalog,operations,{expectedRevision:operations.revision,event:{type:'configure-maintenance',trainId:r.trainId,atSimS:0,service:o.serviceJob&&r.trainId==='t1'?{...service,restoreToBps:3100}:service,asset}});
 const incentives=createIncentiveBook({seed:123,programs:[],inspectionPolicies:[],marketing:{budgetMinor:'1000',halfSaturationMinor:'100',maxLiftBps:5000}},demand,revenue);
 const context=()=>({catalog,demand,revenue,energy,operations,incentives});
 let accounting=await createAccountingBook(o.cash??'10000',0,finance,context());
 const apply=async(action:unknown)=>{const c=context();accounting=await applyAccountingCommand(accounting,c,{expectedRevision:accounting.revision,expectedSources:{demand:demand.revision,revenue:revenue.revision,energy:energy.revision,operations:operations.revision,incentives:incentives.revision},commandId:'opening-'+accounting.revision,action});};
 for(const r of roster)await apply({type:'acquire-asset',atSimS:0,trainId:r.trainId});
 await apply({type:'buy-energy',atSimS:0,lotId:'lot'});
 if(o.serviceJob){
  operations=applyOperatingEvent(catalog,operations,{expectedRevision:operations.revision,event:{type:'service-start',jobId:'job',trainId:'t1',atSimS:0,availableCashMinor:'1000'}});
  await apply({type:'maintenance',atSimS:0,jobId:'job'});
 }
 if(o.loan)await apply({type:'borrow',atSimS:0,loanId:'loan',principalMinor:'100',maturityS:15,interestBps:0});
 const config={schemaVersion:1,governance:gov(o.governance),templates:[{id:'service-template',movementPlanId:'move',serviceId:'svc',request,route,claims:[claim('p','passenger'),claim('f','freight')],energyFactors:[factor],expectedCostMinor:'300',reserveMinor:o.reserve??'500',quoteTtlS:o.ttl??30,delayRateMinorPerSecond:'2',delayCapMinor:'15',risks:[],...o.template}],maxPending:o.maxPending??20,maxQuotes:o.maxQuotes??20,maxReceipts:o.maxReceipts??20,maxBulk:o.maxBulk??5};
 const runtime=await prepareDispatch(g,catalog,movement,config);
 const opening={demand,revenue,energy,operations,incentives,accounting,market};
 const authority=await runtime.initialize(0,123,opening);
 return {runtime,authority,g,catalog,movement,config,opening};
}
type Authority=Awaited<ReturnType<typeof fixture>>['authority'];
const quote=(a:Authority,quoteId='q1',trainId='t1')=>a.quoteTrip({quoteId,trainId,templateId:'service-template'},a.snapshot().checksum);
const dispatch=(a:Authority,commandId='c1',quoteId='q1')=>a.dispatch({commandId,quoteId},a.snapshot().checksum);
const financial=(a:Authority,catalog:RollingStockCatalog)=>{const s=a.snapshot().state;return inspectAccountingBook(s.accounting,{catalog,demand:s.demand,revenue:s.revenue,energy:s.energy,operations:s.operations,incentives:s.incentives});};
const unchanged=(a:Authority,before:string)=>expect(JSON.stringify(a.snapshot())).toBe(before);


import {createLicensedRouteBook,inspectLicensedRoutes,verifyLicensedRoutes,planRouteDepartures} from '../src/rail/dispatch/route-book';
import {prepareRouteLicenceQuote,prepareRouteLicencePurchase,prepareRouteMutation} from '../src/rail/dispatch/route-management';
import {accountingSnapshotHash} from '../src/rail/economy/accounting';
const settings={name:'East service',color:'#123456',serviceId:'svc',fares:[{classId:'std',policy:fare}],inspection:{mode:'none',checkedBps:0,collectedBps:0}};
async function setup(cash='10000'){
 const f=await fixture({cash}),s=f.authority.snapshot().state,t=f.config.templates[0],request=t.request,route=t.route;
 const routes=createLicensedRouteBook({id:'route-policy',companyId:'co',graphSha256:f.g.graphSha256,catalogSha256:f.catalog.sha256,compatibilitySha256:request.policySha256,createBaseMinor:'100',editBaseMinor:'20',rateMinorPerKm:'50',quoteTtlS:30,minDepartureGapS:5,maxRoutes:10,maxHistory:30,maxRepeatCount:5});
 const c={catalog:f.catalog,demand:s.demand,revenue:s.revenue,energy:s.energy,operations:s.operations,incentives:s.incentives,routes};
 const prepare=(b:unknown,ctx:typeof c,extra:Record<string,unknown>={})=>prepareRouteLicenceQuote(f.g,b,ctx,{quoteId:'lic1',operation:'create',expectedRouteRevision:ctx.routes.revision,expectedAccountingRevision:(b as typeof s.accounting).revision,settings,catalogReference:f.catalog.reference('engine'),request,route,...extra});
 const purchase=(b:unknown,ctx:typeof c,q:Awaited<ReturnType<typeof prepare>>,eventId='licence1')=>prepareRouteLicencePurchase(f.g,b,ctx,f.config.governance,{eventId,expectedQuoteSha256:q.quoteSha256,quote:q});
 const mutate=async(b:unknown,ctx:typeof c,action:Record<string,unknown>)=>prepareRouteMutation(f.g,b,ctx,f.config.governance,{eventId:'mutation'+ctx.routes.revision,expectedRouteRevision:ctx.routes.revision,expectedAccountingRevision:(b as typeof s.accounting).revision,expectedAccountingSha256:await accountingSnapshotHash(b,ctx),routeId:'route',routeVersion:1,...action});
 return {...f,s,c,prepare,purchase,mutate};
}
describe('C24 route source and authoritative dispatch',()=>{
 it('licence quote binds geometry and source fee to balanced R29 journal once',async()=>{const f=await setup(),q=await f.prepare(f.s.accounting,f.c),r=await f.purchase(f.s.accounting,f.c,q),v=await inspectAccountingBook(r.accounting,{...f.c,routes:r.routes});expect(q.feeMinor).toBe('150');expect(v.pending.routeFees).toEqual([]);expect(v.operatingCostsMinor).toBe('150');expect(v.liquidityView.cashMinor).toBe('6250');expect(inspectLicensedRoutes(r.routes).routes[0]).toMatchObject({routeId:'route',version:1});expect(await verifyLicensedRoutes(f.g,f.catalog,copy(r.routes))).toEqual(r.routes);await expect(f.purchase(r.accounting,{...f.c,routes:r.routes},q)).rejects.toThrow('STALE');});
 it('insufficient cash and forged quote reject without source mutation',async()=>{const f=await setup('3700'),q=await f.prepare(f.s.accounting,f.c);await expect(f.purchase(f.s.accounting,f.c,q)).rejects.toThrow();expect(f.c.routes.revision).toBe(0);const forged={...q,feeMinor:'0'} as unknown as typeof q;await expect(f.purchase(f.s.accounting,f.c,forged)).rejects.toThrow('STALE');});
 it('rejects altered route geometry or wrong profile and stale source revision',async()=>{const f=await setup();const route=copy(f.config.templates[0].route);route.steps[0].geometry[1]=[2,2];await expect(f.prepare(f.s.accounting,f.c,{route})).rejects.toThrow();await expect(f.prepare(f.s.accounting,f.c,{expectedRouteRevision:1})).rejects.toThrow('STALE');});
 it('assigns compatible train; assigned route cannot delete or edit until unassigned',async()=>{const f=await setup(),q=await f.prepare(f.s.accounting,f.c),r=await f.purchase(f.s.accounting,f.c,q),ctx={...f.c,routes:r.routes},m=await f.mutate(r.accounting,ctx,{type:'assign',trainId:'t1'}),c={...ctx,routes:m.routes};expect(inspectLicensedRoutes(m.routes).assignments).toEqual([{trainId:'t1',routeId:'route'}]);await expect(f.mutate(r.accounting,c,{type:'delete'})).rejects.toThrow('unassign');const u=await f.mutate(r.accounting,c,{type:'unassign',trainId:'t1'}),del=await f.mutate(r.accounting,{...c,routes:u.routes},{type:'delete'});expect(inspectLicensedRoutes(del.routes).routes).toEqual([]);expect((await inspectAccountingBook(r.accounting,{...c,routes:del.routes})).operatingCostsMinor).toBe('150');});
 it('edit locks new version and fee; duplicate service and stale assignment fail',async()=>{const f=await setup(),r=await f.purchase(f.s.accounting,f.c,await f.prepare(f.s.accounting,f.c)),c={...f.c,routes:r.routes},q=await f.prepare(r.accounting,c,{operation:'edit',quoteId:'lic2',settings:{...settings,name:'Updated'}}),e=await f.purchase(r.accounting,c,q,'licence2');expect(q.feeMinor).toBe('70');expect(inspectLicensedRoutes(e.routes).routes[0]).toMatchObject({version:2,settings:{name:'Updated'}});await expect(f.mutate(e.accounting,{...c,routes:e.routes},{type:'assign',trainId:'t1'})).rejects.toThrow('stale route version');});
 it('licensed R34 opening rejects unassigned train then dispatches exact registered route',async()=>{const f=await setup(),r=await f.purchase(f.s.accounting,f.c,await f.prepare(f.s.accounting,f.c)),c={...f.c,routes:r.routes};const unassigned=await f.runtime.initialize(0,123,{...f.opening,routes:r.routes,accounting:r.accounting});await expect(quote(unassigned)).rejects.toThrow('assignment mismatch');const m=await f.mutate(r.accounting,c,{type:'assign',trainId:'t1'}),a=await f.runtime.initialize(0,123,{...f.opening,routes:m.routes,accounting:r.accounting});await quote(a);const out=await dispatch(a);expect(out.snapshot.state.receipts).toHaveLength(1);expect(out.snapshot.state.routes).toEqual(m.routes);await expect(quote(a,'q2','t2')).rejects.toThrow();});
 it('repeat calendar bounded by cycle, count, assignment and overflow',async()=>{const f=await setup(),r=await f.purchase(f.s.accounting,f.c,await f.prepare(f.s.accounting,f.c)),m=await f.mutate(r.accounting,{...f.c,routes:r.routes},{type:'assign',trainId:'t1'});const q={routeId:'route',routeVersion:1,trainId:'t1',firstDepartureSimS:10,periodS:300,count:3,atSimS:0,minimumCycleS:220};expect(planRouteDepartures(m.routes,q).departureTimes).toEqual([10,310,610]);expect(()=>planRouteDepartures(m.routes,{...q,periodS:224})).toThrow('repeat');expect(()=>planRouteDepartures(m.routes,{...q,firstDepartureSimS:Number.MAX_SAFE_INTEGER})).toThrow('overflow');});
});

describe('C33 configured route commands through single aggregate authority',()=>{
 it('licenses, assigns, unassigns and edits fixed geometry with exact fees',async()=>{
  const f=await r39Fixture(),t=f.config.templates[0],routes=createLicensedRouteBook({id:'route-policy',companyId:'co',graphSha256:f.g.graphSha256,catalogSha256:f.catalog.sha256,compatibilitySha256:t.request.policySha256,createBaseMinor:'100',editBaseMinor:'20',rateMinorPerKm:'50',quoteTtlS:30,minDepartureGapS:5,maxRoutes:10,maxHistory:30,maxRepeatCount:5}),a=await f.runtime.initialize(0,123,{...f.opening,routes});
  const context={catalog:f.catalog,demand:f.opening.demand,revenue:f.opening.revenue,energy:f.opening.energy,operations:f.opening.operations,incentives:f.opening.incentives};
  const run=(input:unknown)=>a.licensedRoute(input,a.snapshot().checksum);
  const p=await run({eventId:'create33',type:'create',templateId:'service-template',expectedRouteRevision:0,name:'Configured service',color:'#123456'});
  expect(p.result.feeMinor).toBe('150');expect(p.result.registry.routes[0].version).toBe(1);
  const before=a.snapshot().checksum;
  await expect(run({eventId:'stale33',type:'assign',trainId:'t1',routeId:'route',routeVersion:1,expectedRouteRevision:0})).rejects.toThrow('stale');
  expect(a.snapshot().checksum).toBe(before);
  await run({eventId:'assign33',type:'assign',trainId:'t1',routeId:'route',routeVersion:1,expectedRouteRevision:1});
  const locked=a.snapshot().checksum;
  await expect(run({eventId:'blocked33',type:'edit',templateId:'service-template',expectedRouteRevision:2,name:'No',color:'#123456'})).rejects.toThrow();
  expect(a.snapshot().checksum).toBe(locked);
  await run({eventId:'unassign33',type:'unassign',trainId:'t1',routeId:'route',routeVersion:1,expectedRouteRevision:2});
  const e=await run({eventId:'edit33',type:'edit',templateId:'service-template',expectedRouteRevision:3,name:'Renamed',color:'#654321'});
  expect(e.result.feeMinor).toBe('70');expect(e.result.registry.routes[0]).toMatchObject({version:2,settings:{name:'Renamed'}});
  const restored=await f.runtime.openPersisted(a.snapshot(),a.issuedQuotes());expect(restored.snapshot().checksum).toBe(a.snapshot().checksum);
  const d=await run({eventId:'delete33',type:'delete',routeId:'route',routeVersion:2,expectedRouteRevision:4});expect(d.result.registry.routes).toEqual([]);
  const s=a.snapshot().state,view=await inspectAccountingBook(s.accounting,{...context,routes:s.routes!});
  expect(view.operatingCostsMinor).toBe('220');expect(view.pending.routeFees).toEqual([]);
 },30000);
 it('fails closed without configured licence authority and never accepts arbitrary geometry',async()=>{
  const f=await fixture(),a=f.authority,before=a.snapshot().checksum;
  const cmd={eventId:'bad33',type:'create',templateId:'service-template',expectedRouteRevision:0,name:'Route',color:'#123456'};
  await expect(a.licensedRoute(cmd,before)).rejects.toThrow('policy not configured');
  await expect(a.licensedRoute({...cmd,route:{edgeIds:['invented']}},before)).rejects.toThrow();
  expect(a.snapshot().checksum).toBe(before);
 },30000);
});
