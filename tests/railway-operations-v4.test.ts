import {expect,it} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {serviceOptions} from '../private-play/ServicePlanner';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {buildBatch01Services,PLAYABLE_NETWORK_LINES,PLAYABLE_NETWORK_V3} from '../src/rail/guest/playable-network';
import {rebuildRailwayRuntime} from '../src/rail/offline/runtime';

const seed=931;
const choice={...NEW_PRIVATE_COMPANY_POLICY,companyName:'Station Works',difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01',seed} as const;
it('offers every configured subset on the same edges in both directions',()=>{
 const all=buildBatch01Services(true,true);
 expect(new Set(all.map(t=>t.id)).size).toBe(all.length);
 for(const line of PLAYABLE_NETWORK_LINES){
   const ends=[line.nodes[0][0],line.nodes.at(-1)![0]].map(c=>'s-'+c.toLowerCase());
   for(const [from,to] of [ends,[...ends].reverse()]){
     const options=all.filter(t=>t.lineLabel===line.label&&t.stops[0]===from&&t.stops.at(-1)===to&&t.commercialPattern);
     const n=line.id==='bengaluru-north'?4:8;
     expect(options,line.id).toHaveLength(n);
     expect(new Set(options.map(t=>t.exactEdgeIds.join('/'))).size).toBe(1);
     expect(new Set(options.map(t=>[...t.stops,t.operatingCapKmh].join('/'))).size).toBe(n);
   }
 }
});

it('requires paid rights, persists them through a worker rebuild and uses the new yard',async()=>{
 const s=await createIndianPlayableScenario(choice);
 try{
   let run=await s.runtime.initialize(0,seed,s.opening);
   const sum=()=>run.snapshot().checksum, yardId='yard-bwn-main';
   const finance=(commandId:string,action:unknown)=>run.finance({commandId,action},sum());
   const purchase={type:'acquire-yard',yardId};
   const train={type:'buy-train',yardId,modelId:'rc-ep-01',trainId:'bwn-local'};
   const before=sum();
   expect((await run.inspectManagement()).yards.filter(y=>y.forSale)).toHaveLength(7);
   await expect(finance('too-early',purchase)).rejects.toThrow(/insufficient/);
   await expect(finance('free-expansion',{type:'expand-yard',yardId})).rejects.toThrow(/Acquire/);
   await expect(finance('locked',train)).rejects.toThrow(/Acquire/);
   expect(sum()).toBe(before);
   await finance('fund',{type:'borrow-offer',offerId:'deccan-infra-bond',principalMinor:'2500000000'});
   const {result}=await finance('acquire',purchase);
   expect(BigInt(result.cashBeforeMinor)-BigInt(result.cashAfterMinor)).toBe(450000000n);
   expect(result.journal).toHaveLength(1);
   const paid=sum();
   await expect(finance('acquire',purchase)).rejects.toThrow(/already used/);
   await expect(finance('another-click',purchase)).rejects.toThrow(/already owned/);
   await expect(finance('stranded',{...train,modelId:'rc-dl-01'})).rejects.toThrow(/commercial service/);
   expect(sum()).toBe(paid);
   await finance('order',train);
   const restored=await rebuildRailwayRuntime(s.runtime.workerRecipe,s.runtime.configurationSha256);
   run=await restored.open(JSON.parse(JSON.stringify(run.snapshot())));
   let m=await run.inspectManagement();
   expect(m.yards.find(y=>y.id===yardId)).toMatchObject({occupied:1,capacity:4,owned:true});
   expect(m.rows.find(t=>t.trainId===train.trainId)).toMatchObject({yardId,nodeId:'n-bwn',state:'PARKED'});
   await finance('expand',{type:'expand-yard',yardId});
   m=await run.inspectManagement();
   expect(m.yards.find(y=>y.id===yardId)?.capacity).toBe(6);
 }finally{s.session.close();}
},120000);

it('switches one stop and speed, keeps the old assignment on rejection and settles a paid reroute',async()=>{
 const s=await createIndianPlayableScenario(choice);
 try{
   const run=await s.runtime.initialize(0,seed,s.opening),sum=()=>run.snapshot().checksum,trainId=s.starterTrainId;
   let m=await run.inspectManagement();
   const direct=m.templates.find(t=>t.id==='b01-howrah-chord-regional-hwh-bwn--rc-dp-01')!;
   const plan=serviceOptions(direct,m.templates);
   const selected=plan.find(new Set(['s-dkae']),true)!;
   expect(selected.stations.map(t=>t.id)).toEqual(['s-hwh','s-dkae','s-bwn']);
   expect(selected.route.distanceM).toBe(94400);
   expect(selected.dwellS).toBe(180);
   expect(selected.peakLimitKmh).toBeLessThanOrEqual(80);
   expect(selected.runningS).toBeGreaterThan(direct.runningS);
   expect(selected.requirements).not.toEqual(direct.requirements);
   expect(plan.find(new Set(['s-not-on-line']),true)).toBeUndefined();
   await run.licensedRoute({type:'create',eventId:'new-route',templateId:selected.id,expectedRouteRevision:m.licensedRoutes!.revision,name:'Dankuni',color:'#295e99'},sum());
   m=await run.inspectManagement();
   const old=m.licensedRoutes!.assignments.find(a=>a.trainId===trainId)!;
   const target=m.licensedRoutes!.routes.find(r=>r.routeId===selected.route.id)!;
   const cmd={type:'reroute',eventId:'switch',trainId,previousRouteId:old.routeId,routeId:target.routeId,routeVersion:target.version,expectedRouteRevision:m.licensedRoutes!.revision};
   const original=sum();
   await expect(run.licensedRoute({...cmd,routeVersion:target.version+1},sum())).rejects.toThrow();
   expect(sum()).toBe(original);
   expect((await run.inspectManagement()).licensedRoutes!.assignments).toContainEqual(old);
   await run.licensedRoute(cmd,sum());
   const after=await run.inspectManagement();
   expect(after.licensedRoutes!.routes).toHaveLength(m.licensedRoutes!.routes.length);
   expect(after.liquidity.availableCashMinor).toBe(m.liquidity.availableCashMinor);
   const q=await run.quoteTrip({quoteId:'q-1',trainId,templateId:selected.id},sum());
   const trip=await run.dispatch({commandId:'depart',quoteId:q.quote.quote.id},sum());
   const active=await run.inspectManagement(),live=sum();
   await expect(run.licensedRoute({...cmd,eventId:'in-motion',previousRouteId:target.routeId,routeId:old.routeId,expectedRouteRevision:active.licensedRoutes!.revision},sum())).rejects.toThrow();
   expect(sum()).toBe(live);
   const opened=await s.runtime.open(JSON.parse(JSON.stringify(run.snapshot())));
   await opened.advance(active.rows[0].trip!.expectedArrivalSimS,1000,opened.snapshot().checksum);
   await opened.settle({commandId:'finish',tripId:trip.receipt.tripId},opened.snapshot().checksum);
   expect((await opened.inspectManagement()).rows[0].nodeId).toBe('n-bwn');
 }finally{s.session.close();}
},120000);

it('keeps existing v3 companies on their original network and yards',async()=>{
 const s=await createIndianPlayableScenario({...choice,playableNetworkRevision:PLAYABLE_NETWORK_V3});
 try{
   const run=await s.runtime.initialize(0,seed,s.opening);
   const m=await run.inspectManagement();
   expect(m.yards).toHaveLength(7);
   expect(m.templates.some(t=>t.id.startsWith('op-'))).toBe(false);
   expect(m.templates.some(t=>t.id.startsWith('b01-chord-stops-cap80-'))).toBe(true);
   await expect(run.finance({commandId:'buy',action:{type:'acquire-yard',yardId:'yard-bwn-main'}},run.snapshot().checksum)).rejects.toThrow(/not for sale/);
 }finally{s.session.close();}
},90000);
