import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {licensedReturns,serviceRouteLabel} from '../private-play/licensed-service-options';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {RouteTicketReview} from '../private-play/RouteTicketReview';
import {scheduleOptions} from '../private-play/SchedulingPanel';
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
});
