import {appendFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {findEnergyReservation} from '../src/rail/economy/energy';
import {findRevenueRecord} from '../src/rail/economy/revenue';

const DAY=86_400, seed=20261203;
const copy=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
describe('repeated new private V6 passenger operations',()=>{
 it.each([
  {difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',unit:'mL'},
  {difficulty:'realism',baseStationId:'s-ndls',starterModelId:'rc-ep-01',unit:'Wh'},
 ] as const)('retains active $difficulty $unit operations and audited horizons',async({unit,...choice})=>{
  const sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,...choice,companyName:'Active campaign verification',seed});
  try{
   const {runtime,opening,starterTrainId:trainId,starterTemplateId}=sc;
   let a=await runtime.initialize(0,seed,opening);
   const cas=()=>a.snapshot().checksum;
   const jump=async(target:number)=>{
    for(let n=0;n<40&&(a.snapshot().simTimeS<target||a.snapshot().pendingEvents.some(e=>e.simTimeS<=target));n++){
     const before=cas();await a.advance(target,250,cas());expect(cas()).not.toBe(before);
    }
    expect(a.snapshot().simTimeS).toBe(target);
   };
   const start=(await a.inspectManagement()).templates.find(t=>t.id===starterTemplateId)!;
   const ret=(await a.inspectManagement()).templates.find(t=>t.modelId===start.modelId&&t.origin===start.destination&&t.destination===start.origin&&t.relocationYardId===null)!;
   expect(ret).toBeDefined();
   const availableYard=(m:Awaited<ReturnType<typeof a.inspectManagement>>,nodeId:string)=>m.yards.find(y=>y.owned&&y.nodeId===nodeId&&y.occupied<y.capacity)?.id;
   let prevDone=0,spent=0n,turn=0,shops=0,stopped='',nextAt=0;
   const openingCash=(await a.inspectFinance()).accounting.liquidityView.availableCashMinor;
   for(const horizon of [1,7,30,90,365]){
    while(nextAt<horizon*DAY&&!stopped){
     const at=nextAt;
     if(a.snapshot().simTimeS<at)await jump(at);
     const m=await a.inspectManagement(),f=await a.inspectFinance();
     if(['LIQUIDATION','RESTART_AUTHORIZED'].includes(f.governance.stage)){stopped=f.governance.stage;break;}
     const route=turn%2?ret:start;
     const row=m.rows.find(x=>x.trainId===trainId)!;
     const serviceEvery=(choice.difficulty==='easy'?14:7)*DAY;
     const serviceDeadline=(row.maintenance.lastServiceSimS??0)+serviceEvery;
     const dueAtHome=turn%2===0&&a.snapshot().simTimeS+6*DAY>serviceDeadline;
     if(dueAtHome&&serviceDeadline+7200+route.durationS>=horizon*DAY)break;
     if(dueAtHome&&a.snapshot().simTimeS<serviceDeadline)await jump(serviceDeadline);
     if(a.snapshot().simTimeS+route.durationS>=horizon*DAY)break;
     if(dueAtHome||row.maintenance.availability!=='AVAILABLE'){
      const yard=availableYard(m,route.origin);
      if(!yard){stopped='NO_COMPATIBLE_SERVICE_AT_ORIGIN';break;}
      await a.fleetCommand({commandId:'park-'+turn,action:'park',trainId,yardId:yard},cas());
      await a.fleetCommand({commandId:'service-'+turn,action:'service',trainId,yardId:null},cas());
      const complete=a.snapshot().pendingEvents.find(e=>e.kind==='fleet.complete')!;await jump(complete.simTimeS);
      await a.fleetCommand({commandId:'unpark-'+turn,action:'unpark',trainId,yardId:null},cas());
     }
     const market=(await a.inspectFinance()).market!;
     const stock=market.inventory.inventory.find(e=>e.unit===unit)!;
     const requirement=BigInt(route.requirements.find(e=>e.unit===unit)?.quantity??'0');
     if((BigInt(stock.available)<requirement*3n||turn===2)&&BigInt(f.accounting.liquidityView.availableCashMinor)>1_000_000n){
      const quantity=String(requirement*2n);
      await a.finance({commandId:'proc-'+turn,action:unit==='mL'?{type:'purchase',unit,quantity,contractId:null}:
        {type:'prepay-electricity',quantity,expiresAtSimS:a.snapshot().simTimeS+7*DAY}},cas());shops++;
     }
     let registry=(await a.inspectManagement()).licensedRoutes!;
     const desired=registry.routes.find(r=>r.routeId===route.route.id)!;
     const assigned=registry.assignments.find(x=>x.trainId===trainId)?.routeId;
     if(assigned!==desired.routeId){
      const prior=registry.routes.find(r=>r.routeId===assigned);
      if(prior) {
       await a.licensedRoute({eventId:'unassign-'+turn,type:'unassign',routeId:prior.routeId,routeVersion:prior.version,expectedRouteRevision:registry.revision,trainId},cas());
       registry=(await a.inspectManagement()).licensedRoutes!;
      }
      await a.licensedRoute({eventId:'assign-'+turn,type:'assign',routeId:desired.routeId,routeVersion:desired.version,expectedRouteRevision:registry.revision,trainId},cas());
     }
     const q=await a.quoteTrip({quoteId:'quote-'+turn,templateId:route.id,trainId},cas());
     const id=(await a.dispatch({commandId:'dispatch-'+turn,quoteId:q.quote.quote.id},cas())).receipt.tripId;
     const eta=(await a.inspectManagement()).rows.find(x=>x.trainId===trainId)?.trip?.expectedArrivalSimS;
     if(eta===undefined)throw Error('No authoritative active-trip arrival');
     expect(eta).toBeLessThan(horizon*DAY);
     await jump(eta);
     await a.settle({commandId:'close-'+turn,tripId:id},cas());
     const state=a.snapshot().state, bill=findEnergyReservation(state.energy,id)?.closed!;
     expect(bill.outcome).toBe('consumed');
     const gross=BigInt(findRevenueRecord(state.revenue,id)?.closed?.totals.passengerGrossMinor??'0');
     expect(gross).toBeGreaterThan(0n);
     expect(gross).toBeLessThanOrEqual(BigInt(q.quote.quote.expectedRevenueMinor));
     spent+=BigInt(bill.totalCostMinor);turn++;nextAt=eta+3*DAY;
    }
    await jump(horizon*DAY);
    const view=await a.inspectFinance(),ledger=view.accounting;
    expect(ledger.liquidityView.reservedCashMinor).toBe('0');
    expect(ledger.balanceSheet.totalAssetsMinor).toBe(ledger.balanceSheet.totalLiabilitiesAndEquityMinor);
    expect(ledger.journal.every(x=>x.postings.reduce((t,p)=>t+BigInt(p.debitMinor)-BigInt(p.creditMinor),0n)===0n)).toBe(true);
    expect(turn).toBeGreaterThan(prevDone);prevDone=turn;
    expect(view.market?.tick).toBe(horizon);
    expect(view.governance.stage).toBe('HEALTHY');
    const snap=a.snapshot();a=await runtime.open(savedSnapshot(snap));expect(a.snapshot()).toEqual(snap);
    const cash=ledger.liquidityView.cashMinor;
    const row={horizon,trips:turn,shops,spent:String(spent),cash,
      cashChangeMinor:String(BigInt(cash)-BigInt(openingCash)),revenueMinor:ledger.revenueMinor,
      operatingCostsMinor:ledger.operatingCostsMinor,accountingProfitMinor:ledger.accountingProfitMinor,
      netAssetsMinor:ledger.balanceSheet.totalAssetsMinor,debtMinor:view.loanPayoff.totalPayoffMinor,
      stage:view.governance.stage,stopped,checksum:snap.checksum,configurationSha256:runtime.configurationSha256};
    const evidence=process.env.RAILWAY_CAMPAIGN_EVIDENCE;
    if(evidence)appendFileSync(evidence,JSON.stringify({choice,sample:row})+'\n');
    expect(view.loanPayoff.totalPayoffMinor).toBe('0');
    if(horizon===365){expect(BigInt(row.cashChangeMinor)).toBeGreaterThan(0n);expect(BigInt(row.accountingProfitMinor)).toBeGreaterThan(0n);}
   }
   expect(turn).toBeGreaterThan(4);
   expect(spent).toBeGreaterThan(0n);

  } finally{sc.session.close();}
 },180_000);
});
const savedSnapshot=copy;
