import {expect,it} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {rebuildRailwayRuntime} from '../src/rail/offline/runtime';

// One opening balance, one charter, five paid services. Stock turns over through
// real disposals, so this does not bypass or certify a five-slot fleet charter.
it('operates five different models in one save with secondary-yard arrivals and real disposals',async()=>{
 const seed=590;
 const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Eastern Links',
   difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',seed});
 try{
   let a=await s.runtime.initialize(0,seed,s.opening);
   const sum=()=>a.snapshot().checksum;
   const finance=(commandId:string,action:unknown)=>a.finance({commandId,action},sum());
   const home='yard-csmt-main',end='yard-pune-main';
   expect((await a.inspectManagement()).liquidity.availableCashMinor).toBe('100000000');
   // Earn the charter and listing through the sponsored Mumbai–Pune pair.
   const day=86400;
   const trainId=s.starterTrainId;
   for(const [i,at] of [0,day,7*day+1,8*day].entries()){
     await a.advance(at,1000,sum());
     const m=await a.inspectManagement(),registry=m.licensedRoutes!;
     const previousRouteId=registry.assignments.find(x=>x.trainId===trainId)!.routeId;
     const templateId=(i%2?'pune-csmt':'csmt-pune')+'--rc-dp-01';
     const target=registry.routes.find(t=>t.routeId===m.templates.find(t=>t.id===templateId)!.route.id)!;
     if(previousRouteId!==target.routeId)await a.licensedRoute({eventId:'opening-route-'+i,type:'reroute',
       trainId,routeId:target.routeId,routeVersion:target.version,previousRouteId,expectedRouteRevision:registry.revision},sum());
     const q=await a.quoteTrip({trainId,templateId,quoteId:'opening-quote-'+i},sum());
     const d=await a.dispatch({commandId:'opening-trip-'+i,quoteId:q.quote.quote.id},sum());
     await a.advance((await a.inspectManagement()).rows[0].trip!.expectedArrivalSimS,1000,sum());
     await a.settle({commandId:'opening-close-'+i,tripId:d.receipt.tripId},sum());
     if(i===0)await finance('reward',{type:'claim-reward',milestoneId:'first-dispatch'});
     if(i===2){
       await a.advance(a.snapshot().simTimeS+1,1000,sum());
       await finance('listing',{type:'ipo-issue',buyerId:'npc-bharat-infra',shares:15000});
     }
   }
   await a.advance(a.snapshot().simTimeS+1200,1000,sum());
   await finance('bond',{type:'borrow-offer',offerId:'deccan-infra-bond',principalMinor:'2500000000'});
   await finance('loan',{type:'borrow-offer',offerId:'bharat-rail-term-loan',principalMinor:'1000000000'});
   await finance('terminal',{type:'acquire-yard',yardId:end});
   const models=['rc-dp-01','rc-ep-02','rc-dp-03','rc-dp-02','rc-ep-01'];
   for(const [i,modelId] of models.entries()){
     const trainId=i?'purchase-'+i:s.starterTrainId;
     if(i){
       await finance('buy-'+i,{type:'buy-train',modelId,trainId,yardId:home});
       await a.fleetCommand({commandId:'release-'+i,action:'unpark',trainId,yardId:null},sum());
     }
     const m=await a.inspectManagement();
     const templateId='b01-mumbai-ghat-regional-csmt-pune--'+modelId;
     const route=m.templates.find(t=>t.id===templateId)!;
     const licence=await a.licensedRoute({eventId:'licence-'+i,type:'create',templateId,name:'Through '+i,color:'#295e99',
       expectedRouteRevision:m.licensedRoutes!.revision},sum());
     const registry=licence.result.registry;
     const prior=registry.assignments.find(t=>t.trainId===trainId);
     const target=registry.routes.find(t=>t.routeId===route.route.id)!;
     await a.licensedRoute({eventId:'assign-'+i,trainId,expectedRouteRevision:registry.revision,routeId:target.routeId,
       routeVersion:target.version,...(prior?{type:'reroute',previousRouteId:prior.routeId}:{type:'assign'})},sum());
     const q=await a.quoteTrip({trainId,templateId,quoteId:'quote-'+i},sum());
     expect(q.quote.quote.energy.some(e=>e.unit===(modelId.startsWith('rc-dp')?'mL':'Wh')&&BigInt(e.quantity)>0n)).toBe(true);
     const dispatched=await a.dispatch({commandId:'dispatch-'+i,quoteId:q.quote.quote.id},sum());
     const eta=(await a.inspectManagement()).rows.find(r=>r.trainId===trainId)!.trip!.expectedArrivalSimS;
     if(i===4){
       const rebuilt=await rebuildRailwayRuntime(s.runtime.workerRecipe,s.runtime.configurationSha256);
       a=await rebuilt.open(JSON.parse(JSON.stringify(a.snapshot())));
     }
     await a.advance(eta,1000,sum());
     await a.settle({commandId:'arrival-'+i,tripId:dispatched.receipt.tripId},sum());
     const after=await a.inspectManagement();
     expect(after.rows.find(t=>t.trainId===trainId)?.nodeId).toBe('n-pune');
     expect(after.trips.find(t=>t.receipt.trainId===trainId)?.energy?.closed?.outcome).toBe('consumed');
     await a.licensedRoute({type:'unassign',eventId:'detach-'+i,trainId,routeId:target.routeId,routeVersion:target.version,
       expectedRouteRevision:after.licensedRoutes!.revision},sum());
     await a.fleetCommand({commandId:'park-'+i,action:'park',trainId,yardId:end},sum());
     if(i>0&&i<3)await finance('sell-'+i,{type:'sell-train',trainId});
     await a.advance(eta+1200,1000,sum());
   }
   const m=await a.inspectManagement();
   expect(m.trips.filter(t=>t.closure?.outcome==='settled')).toHaveLength(9);
   expect(m.yards.find(y=>y.id===end)).toMatchObject({owned:true,occupied:3});
   expect(m.fleetProgress?.activeFleet).toBe(3);
 }finally{s.session.close();}
},150000);
