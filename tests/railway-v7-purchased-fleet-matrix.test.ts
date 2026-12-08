import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {rebuildRailwayRuntime} from '../src/rail/offline/runtime';

describe('V7 paid fleet matrix on authentic opening rules',()=>{
 it('runs five distinct models across independent normal companies with paid acquisition, movement, energy, arrival and restore',async()=>{
  const seed=20261208,rows:Array<{modelId:string;durationS:number;unit:string;speed:number;expected:string}>=[];
  for(const [modelId,unit] of [['rc-dp-01','mL'],['rc-dp-02','mL'],['rc-dp-03','mL'],['rc-ep-01','Wh'],['rc-ep-02','Wh']] as const){
   const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'V7 fleet '+modelId,seed,difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01'});
   try{
    let run=await s.runtime.initialize(0,seed,s.opening);
    const sum=()=>run.snapshot().checksum,trainId=modelId==='rc-dp-01'?s.starterTrainId:'game-shop-train';
    let m=await run.inspectManagement();
    expect(m.rows).toHaveLength(1);expect(m.liquidity.availableCashMinor).toBe('100000000');
    if(modelId!=='rc-dp-01'){
     await run.finance({commandId:'actual-bank-loan',action:{type:'borrow-offer',offerId:'deccan-infra-bond',principalMinor:'2500000000'}},sum());
     const before=(await run.inspectManagement()).liquidity.availableCashMinor;
     await run.finance({commandId:'actual-catalog-purchase',action:{type:'buy-train',trainId,modelId,yardId:'yard-hwh-main'}},sum());
     const after=(await run.inspectManagement()).liquidity.availableCashMinor;
     expect(BigInt(after)).toBeLessThan(BigInt(before));
     await run.fleetCommand({commandId:'release-from-owned-yard',action:'unpark',trainId,yardId:null},sum());
    }
    m=await run.inspectManagement();
    const t=m.templates.find(t=>t.id==='b01-howrah-chord-regional-hwh-bwn--'+modelId)!;
    const before=m.licensedRoutes!.assignments.find(x=>x.trainId===trainId);
    if(before){
     const old=m.licensedRoutes!.routes.find(x=>x.routeId===before.routeId)!;
     await run.licensedRoute({eventId:'remove-prior',type:'unassign',routeId:old.routeId,routeVersion:old.version,expectedRouteRevision:m.licensedRoutes!.revision,trainId},sum());
     m=await run.inspectManagement();
    }
    await run.licensedRoute({eventId:'real-licence',type:'create',templateId:t.id,expectedRouteRevision:m.licensedRoutes!.revision,name:'Revenue test',color:'#295e99'},sum());
    m=await run.inspectManagement();
    const lic=m.licensedRoutes!.routes.find(r=>r.routeId===t.route.id)!;
    await run.licensedRoute({eventId:'assign-real-licence',type:'assign',routeId:lic.routeId,routeVersion:lic.version,expectedRouteRevision:m.licensedRoutes!.revision,trainId},sum());
    const q=await run.quoteTrip({quoteId:'official-quote',trainId,templateId:t.id},sum());
    const energy=q.quote.quote.energy.find(x=>x.unit===unit)!;
    expect(BigInt(energy.quantity)).toBeGreaterThan(0n);
    expect(q.quote.quote.route.distanceM).toBe(94400);
    const active=await run.dispatch({commandId:'depart-paid-run',quoteId:q.quote.quote.id},sum());
    const m1=await run.inspectManagement(),live=m1.rows.find(r=>r.trainId===trainId)!;
    const eta=live.trip!.expectedArrivalSimS, departed=live.trip!.departureSimS;
    await run.advance(departed+180,500,sum());
    const mid=await run.inspectManagement(),moving=mid.rows.find(r=>r.trainId===trainId)!;
    expect(moving.trip!.motion!.distanceM).toBeGreaterThan(0);
    expect(moving.trip!.motion!.distanceM).toBeLessThan(94400);
    const speed=moving.trip!.motion!.speedMmPerS;
    expect(speed).toBeGreaterThan(0);
    expect(speed*0.0036).toBeLessThanOrEqual(125.01);
    const out=run.snapshot();
    const rebuilt=await rebuildRailwayRuntime(s.runtime.workerRecipe,s.runtime.configurationSha256);
    run=await rebuilt.open(JSON.parse(JSON.stringify(out)));expect(run.snapshot()).toEqual(out);
    await run.advance(eta,500,sum());
    await run.settle({commandId:'settle-paid-run',tripId:active.receipt.tripId},sum());
    m=await run.inspectManagement();
    expect(m.rows.find(r=>r.trainId===trainId)?.nodeId).toBe(t.destination);
    const trip=m.trips.find(r=>r.receipt.tripId===active.receipt.tripId)!;
    expect(trip.closure?.outcome).toBe('settled');
    expect(trip.energy).not.toBeNull();
    rows.push({modelId,durationS:eta-departed,unit,speed,expected:energy.quantity});
   }finally{s.session.close();}
  }
  expect(rows).toHaveLength(5);
  expect(new Set(rows.map(x=>x.durationS)).size).toBeGreaterThan(2);
  expect(new Set(rows.map(x=>x.unit+':'+x.expected)).size).toBe(5);
  console.log(JSON.stringify({trackM:94400,rows}));
 },180000);
});
