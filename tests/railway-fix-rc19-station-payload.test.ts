import {describe,it,expect} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {prepareMovement} from '../src/rail/movement';
import {findDemandTrip,deliveredDemandQuantity} from '../src/rail/economy/demand';
import {findEnergyReserveEvent,findEnergyCloseEvent} from '../src/rail/economy/energy';

const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
describe('RC11/19 booked payload at intermediate stations',()=>{
 it.each([
  {templateId:'hwh-tata-local--rc-dp-01',modelId:'rc-dp-01',board:0,alight:1,multiplier:85},
  {templateId:'hwh-tata-parcel--rc-fl-01',modelId:'rc-fl-01',board:1,alight:2,multiplier:1},
  {templateId:'hwh-rou-mixed--rc-fl-01',modelId:'rc-fl-01',board:0,alight:2,multiplier:1,mixed:true},
 ])('runs $templateId with deterministic paid OD movement, energy and reopen',async t=>{
  const seed=20261203;
  const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Different leg payload',difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01',economyStart:undefined,seed});
  try{
   let a=await s.runtime.initialize(0,seed,s.opening);
   const sum=()=>a.snapshot().checksum,trainId=t.modelId==='rc-dp-01'?s.starterTrainId:'parcel-aurochs';
   if(trainId!==s.starterTrainId){
    await a.finance({commandId:'buy-parcel',action:{type:'buy-train',trainId,modelId:t.modelId,yardId:'yard-hwh-main'}},sum());
    await a.fleetCommand({commandId:'unpark-parcel',action:'unpark',trainId,yardId:null},sum());
   }
   const m=await a.inspectManagement(),def=m.templates.find(p=>p.id===t.templateId)!;
   let routes=m.licensedRoutes!;
   const assigned=routes.assignments.find(x=>x.trainId===trainId);
   if(assigned){
    const prior=routes.routes.find(x=>x.routeId===assigned.routeId)!;
    await a.licensedRoute({eventId:'detach-previous',type:'unassign',routeId:prior.routeId,routeVersion:prior.version,expectedRouteRevision:routes.revision,trainId},sum());
    routes=(await a.inspectManagement()).licensedRoutes!;
   }
   await a.licensedRoute({eventId:'license-station-load',type:'create',templateId:t.templateId,expectedRouteRevision:routes.revision,name:'Station load line',color:'#663311'},sum());
   routes=(await a.inspectManagement()).licensedRoutes!;
   const line=routes.routes.find(x=>x.routeId===def.route.id)!;
   await a.licensedRoute({eventId:'assign-station-load',type:'assign',routeId:line.routeId,routeVersion:line.version,expectedRouteRevision:routes.revision,trainId},sum());
   const requirement=def.requirements.find(e=>e.unit==='mL')!;
   if(BigInt((await a.inspectFinance()).energy.inventory.find(e=>e.unit==='mL')!.available)<BigInt(requirement.quantity))
    await a.finance({commandId:'enough-station-fuel',action:{type:'purchase',unit:'mL',quantity:requirement.quantity,contractId:null}},sum());
   const q=await a.quoteTrip({quoteId:'station-load-q',trainId,templateId:t.templateId},sum());
   const {receipt}=await a.dispatch({commandId:'station-load-d',quoteId:'station-load-q'},sum());
   const trip=receipt.tripId,book=findDemandTrip(a.snapshot().state.demand,trip)!;
   const claim=book.claims.find(c=>c.allocated>0&&c.boardIndex===t.board)!;
   const secondary=t.mixed?book.claims.find(c=>c.allocated>0&&c.boardIndex===1):undefined;
   if(t.mixed)expect(secondary?.alightIndex).toBe(2);
   expect(claim).toMatchObject({boardIndex:t.board,alightIndex:t.alight});
   const kg=claim.allocated*t.multiplier;
   expect(receipt.payloadKg).toBe(kg+(secondary?.allocated??0));
   expect(receipt.payloadSlotsKg).toEqual(secondary?[kg,kg+secondary.allocated]:t.board===0?[kg,0]:[0,kg]);
   if(t.mixed){
    const banks=(await a.inspectManagement()).trips.find(x=>x.receipt.tripId===trip)!.commodityBanks!;
    expect(banks.map(x=>[x.commodityId,x.bookedKg,x.groups[0].wagonModelId])).toEqual([['dry-ballast',kg,'rc-fw-02'],['express-parcels',secondary!.allocated,'rc-fw-01']]);
    expect(banks.every(x=>x.bookedKg<=x.capacityKg)).toBe(true);
   }
   const {runtime}=s,motionRecipe=runtime.workerRecipe.movement;
   const motion=await prepareMovement(runtime.graph,runtime.catalog,motionRecipe.infrastructure,motionRecipe.plans,motionRecipe.roster,motionRecipe.limits);
   const basePlan=runtime.workerRecipe.config.templates.find(x=>x.id===t.templateId)!.movementPlanId;
   const planned=motion.segmentPayloadPlan(basePlan,receipt.payloadSlotsKg!);
   const unloaded=motion.segmentPayloadPlan(basePlan,[0,0]);
   const rows=motion.preciseWheelWork(planned.id),emptyRows=motion.preciseWheelWork(unloaded.id);
   let atLeg=0,edge=0,changed=false;
   for(const phase of planned.phases){
    if(phase.kind==='DWELL')atLeg++;
    if(phase.kind!=='MOVE')continue;
    if(!t.mixed&&atLeg!==t.board)expect(rows[edge]).toEqual(emptyRows[edge]);
    else if(JSON.stringify(rows[edge])!==JSON.stringify(emptyRows[edge]))changed=true;
    edge++;
   }
   expect(changed).toBe(true);
   expect(()=>motion.inspectPlan(basePlan+':seg-00.0')).toThrow('noncanonical station payload identity');

   expect(findEnergyReserveEvent(a.snapshot().state.energy,trip)?.requirements).toEqual(q.quote.quote.energy);
   const eta=(await a.inspectManagement()).rows.find(x=>x.trainId===trainId)!.trip!.expectedArrivalSimS!;
   await a.advance(Math.floor(eta/2),500,sum());
   a=await s.runtime.open(copy(a.snapshot()));
   await a.advance(eta,500,sum());
   await a.settle({commandId:'settle-station-load',tripId:trip},sum());
   const snap=a.snapshot(),closed=findDemandTrip(snap.state.demand,trip)!;
   expect(deliveredDemandQuantity(closed,claim.bucketId)).toBe(claim.allocated);
   if(secondary)expect(deliveredDemandQuantity(closed,secondary.bucketId)).toBe(secondary.allocated);
   expect(findEnergyCloseEvent(snap.state.energy,trip)?.actual[0].unit).toBe('mL');
   expect((await a.inspectFinance()).accounting.balanceSheet.totalAssetsMinor).toBe((await a.inspectFinance()).accounting.balanceSheet.totalLiabilitiesAndEquityMinor);
   a=await s.runtime.open(copy(snap));
   expect(a.snapshot()).toEqual(snap);
  }finally{s.session.close();}
 },30000);
});
