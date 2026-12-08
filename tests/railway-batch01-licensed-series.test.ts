import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {licensedReturns,serviceRouteLabel} from '../private-play/licensed-service-options';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {RouteTicketReview} from '../private-play/RouteTicketReview';
import {scheduleOptions} from '../private-play/SchedulingPanel';
import {rebuildRailwayRuntime} from '../src/rail/offline/runtime';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

describe('Batch 01 reciprocal licence selection',()=>{
 it('keeps alternate paths distinct, requires explicit licences, and replays the chosen return',async()=>{
  const seed=20261207;
  const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Howrah route alternatives QA',
    difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01',seed});
  try{
   let a=await s.runtime.initialize(0,seed,s.opening);
   const sum=()=>a.snapshot().checksum,trainId=s.starterTrainId;
   let m=await a.inspectManagement();
   const stem='b01-howrah-';
   const lookup=(track:string,pair:string)=>m.templates.find(t=>t.id===stem+track+'-regional-'+pair+'--rc-dp-01')!;
   const out=lookup('chord','hwh-bwn'),back=lookup('chord','bwn-hwh'),alt=lookup('main','bwn-hwh');
   expect(out.route.id).not.toBe(lookup('main','hwh-bwn').route.id);
   expect(back.route.distanceM).toBe(94400);
   expect(alt.route.distanceM).toBe(106730);
   const first=700,interval=Math.max(out.durationS,back.durationS)+7200;
   const request={type:'register',seriesId:'chord-repeat',trainId,outboundTemplateId:out.id,inboundTemplateId:back.id,
       firstDepartureSimS:first,intervalS:interval,count:2};
   expect(licensedReturns(m,out,'passenger')).toEqual([]);
   const rejected=sum();
   await expect(a.commercialSeries(request,rejected)).rejects.toThrow('series route licence missing');
   expect(sum()).toBe(rejected);
   for(const [i,t] of [out,back,alt].entries()){
    await a.licensedRoute({eventId:'new-route-'+i,type:'create',templateId:t.id,expectedRouteRevision:m.licensedRoutes!.revision,
      name:'Reviewed route '+i,color:'#295e99'},sum());
    m=await a.inspectManagement();
   }
   const options=licensedReturns(m,out,'passenger');
   expect(options.map(t=>t.id).sort()).toEqual([back.id,alt.id].sort());
   const timetable=scheduleOptions(m).find(x=>x.train.trainId===trainId)?.outbound.find(x=>x.template.id===out.id);
   expect(timetable?.reciprocal.map(t=>t.id)).toEqual(options.map(t=>t.id));
   const html=renderToStaticMarkup(createElement(RouteTicketReview,{template:out,allowDynamicFares:false,busy:false,
      returnOptions:options,onBack(){},onPreview(){},onConfirmLicence(){},onDepart(){},onRegisterSeries(){}}));
   expect(html).toContain('Select a return route');
   for(const t of options)expect(html).toContain(serviceRouteLabel(t));
   expect(html).toMatch(/<button[^>]+disabled=""[^>]*>START RECURRING SERVICE/);
   await a.commercialSeries(request,sum());
   const saved=a.snapshot();a=await s.runtime.open(JSON.parse(JSON.stringify(saved)));expect(a.snapshot()).toEqual(saved);
   for(const [i,t] of [out,back].entries()){
    const slot=first+i*interval;
    await a.advance(slot-60,500,sum());
    const receipt=a.snapshot().state.receipts.find(r=>r.quote.plannedDepartureSimS===slot);
    expect(receipt?.templateId).toBe(t.id);
    const eta=(await a.inspectManagement()).rows.find(r=>r.trainId===trainId)?.trip?.expectedArrivalSimS;
    expect(eta).toBeGreaterThan(slot);
    await a.advance(eta!,500,sum());
    await a.settle({commandId:'close-'+i,tripId:receipt!.tripId},sum());
   }
   expect(a.snapshot().state.commercialSeries?.[0].status).toBe('completed');
   expect(a.snapshot().state.closures.filter(x=>x.outcome==='settled')).toHaveLength(2);
   const done=a.snapshot();expect((await s.runtime.open(JSON.parse(JSON.stringify(done)))).snapshot()).toEqual(done);
  }finally{s.session.close();}
 },90000);
 it('lets a purchased electric train and the starter hold separate licences and safely contest the same single track',async()=>{
  const seed=20261207;
  const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Howrah shared track QA',
    difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01',seed});
  try{
   let a=await s.runtime.initialize(0,seed,s.opening);
   const sum=()=>a.snapshot().checksum,dieselId=s.starterTrainId,electricId='electric-purchase';
   expect((await a.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
   await a.finance({commandId:'bank-purchase-funds',action:{type:'borrow-offer',offerId:'deccan-infra-bond',principalMinor:'1500000000'}},sum());
   await a.finance({commandId:'buy-electric',action:{type:'buy-train',trainId:electricId,modelId:'rc-ep-01',yardId:'yard-hwh-main'}},sum());
   await a.fleetCommand({commandId:'unpark-electric',action:'unpark',trainId:electricId,yardId:null},sum());
   let m=await a.inspectManagement();
   const lookup=(pair:string,model:string)=>m.templates.find(t=>t.id==='b01-howrah-main-local-'+pair+'--'+model)!;
   const [dOut,dBack,eOut,eBack]=[lookup('hwh-llh','rc-dp-01'),lookup('llh-hwh','rc-dp-01'),lookup('hwh-llh','rc-ep-01'),lookup('llh-hwh','rc-ep-01')];
   const legs=[dOut,dBack,eOut,eBack];
   expect(new Set(legs.map(t=>t.route.id)).size).toBe(4);
   expect(dOut.route.edgeIds).toEqual(eOut.route.edgeIds);
   expect(dBack.route.edgeIds).toEqual(eBack.route.edgeIds);
   for(const [i,t] of legs.entries()){
    await a.licensedRoute({eventId:'open-block-route-'+i,type:'create',templateId:t.id,
      expectedRouteRevision:m.licensedRoutes!.revision,name:'Shared block '+i,color:'#295e99'},sum());
    m=await a.inspectManagement();
   }
   const registry=m.licensedRoutes!,open=registry.assignments.find(x=>x.trainId===dieselId)!;
   const old=registry.routes.find(x=>x.routeId===open.routeId)!;
   await a.licensedRoute({eventId:'release-starter',type:'unassign',routeId:old.routeId,routeVersion:old.version,
     expectedRouteRevision:registry.revision,trainId:dieselId},sum());
   m=await a.inspectManagement();
   const dLicence=m.licensedRoutes!.routes.find(r=>r.routeId===dOut.route.id)!;
   await a.licensedRoute({eventId:'stage-diesel-assignment',type:'assign',routeId:dLicence.routeId,routeVersion:dLicence.version,
     expectedRouteRevision:m.licensedRoutes!.revision,trainId:dieselId},sum());
   const q=await a.quoteTrip({quoteId:'stage-diesel',trainId:dieselId,templateId:dOut.id},sum());
   const staged=await a.dispatch({commandId:'leave-for-llh',quoteId:q.quote.quote.id},sum());
   const eta=(await a.inspectManagement()).rows.find(r=>r.trainId===dieselId)!.trip!.expectedArrivalSimS;
   await a.advance(eta,500,sum());
   await a.settle({commandId:'diesel-in-llh',tripId:staged.receipt.tripId},sum());
   const slot=eta+14400;
   const plans=[{seriesId:'diesel-westbound',trainId:dieselId,outboundTemplateId:dBack.id,inboundTemplateId:dOut.id},
                {seriesId:'electric-eastbound',trainId:electricId,outboundTemplateId:eOut.id,inboundTemplateId:eBack.id}];
   for(const plan of plans)await a.commercialSeries({type:'register',...plan,firstDepartureSimS:slot,intervalS:14400,count:2},sum());
   await a.advance(slot-60,500,sum());
   const mid=a.snapshot(),pairs=mid.state.commercialSeries!.map(x=>x.attempts[0]);
   for(const p of pairs)expect(p.tripId,p.reason??'').toBeTruthy();
   const departures=mid.state.receipts.filter(r=>pairs.some(p=>p.tripId===r.tripId)).map(r=>r.quote.plannedDepartureSimS!).sort((x,y)=>x-y);
   expect(departures[0]).toBe(slot);
   expect(departures[1]).toBeGreaterThan(slot);
   const restoredRuntime=await rebuildRailwayRuntime(s.runtime.workerRecipe,s.runtime.configurationSha256);
   a=await restoredRuntime.open(JSON.parse(JSON.stringify(mid)));expect(a.snapshot()).toEqual(mid);
   m=await a.inspectManagement();
   const held=m.rows.map(r=>r.trip!).sort((x,y)=>x.departureSimS-y.departureSimS);
   expect(held[0].expectedArrivalSimS).toBeLessThanOrEqual(held[1].departureSimS);
   const arrivals=held.map(r=>r.expectedArrivalSimS);
   await a.advance(Math.max(...arrivals),500,sum());
   for(const [i,p] of pairs.entries())await a.settle({commandId:'arrived-shared-block-'+i,tripId:p.tripId!},sum());
   m=await a.inspectManagement();
   expect(m.rows.find(r=>r.trainId===dieselId)?.nodeId).toBe(dBack.destination);
   expect(m.rows.find(r=>r.trainId===electricId)?.nodeId).toBe(eOut.destination);
   const units=m.trips.filter(r=>pairs.some(p=>p.tripId===r.receipt.tripId)).flatMap(r=>r.receipt.quote.quote.energy.map(e=>e.unit));
   expect(units.sort()).toEqual(['Wh','mL']);
   const aBook=(await a.inspectFinance()).accounting;
   expect(aBook.balanceSheet.totalAssetsMinor).toBe(aBook.balanceSheet.totalLiabilitiesAndEquityMinor);
  }finally{s.session.close();}
 },90000);

});
