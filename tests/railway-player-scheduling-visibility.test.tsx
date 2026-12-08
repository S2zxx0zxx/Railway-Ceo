import {renderToStaticMarkup} from 'react-dom/server';
import {expect,test} from 'vitest';
import {SchedulingPanel,scheduleOptions,nextScheduledDeparture,sameScheduleReview,scheduleTime,timetableDays} from '../private-play/SchedulingPanel';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

const settings={...NEW_PRIVATE_COMPANY_POLICY,difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',companyName:'Player scheduling QA',seed:20261204} as const;
const run=<T,>(f:()=>Promise<T>)=>f();
test('renders only durable schedules and real reservation receipts from checked runtime state',async()=>{
 const sc=await createIndianPlayableScenario(settings);
 try{
  let engine=await sc.runtime.initialize(0,settings.seed,sc.opening);
  const initial=await engine.inspectManagement();
  const options=scheduleOptions(initial);
  const row=options.find(x=>x.train.trainId===sc.starterTrainId)!;
  expect(row).toBeTruthy();
  const p=row.outbound.find(y=>y.template.id===sc.starterTemplateId)!;
  expect(p.reciprocal[0].origin).toBe(p.template.destination);
  expect(scheduleOptions({...initial,licensedRoutes:null})).toEqual([]);
  const input={type:'register' as const,seriesId:'visible-schedule',trainId:row.train.trainId,outboundTemplateId:p.template.id,inboundTemplateId:p.reciprocal[0].id,
   firstDepartureSimS:800,intervalS:Math.max(p.template.durationS,p.reciprocal[0].durationS)+7200,count:3};
  const registered=(await engine.commercialSeries(input,engine.snapshot().checksum)).result!;
  const running=await engine.inspectManagement();
  const render=(management:typeof running)=>renderToStaticMarkup(<SchedulingPanel store={sc.session.store} management={management} onClose={()=>{}} onRefresh={async()=>{}} runSerialized={run} blocked={false} onOpenTrip={()=>{}}/>);
  expect(nextScheduledDeparture(registered)).toBe(800);
  expect(sameScheduleReview(registered,{...registered,registeredAtSimS:5})).toBe(true);
  expect(sameScheduleReview(registered,{...registered,status:'cancelled'})).toBe(false);
  expect(scheduleOptions(running).some(v=>v.train.trainId===input.trainId)).toBe(false);
  const html=render(running);
  expect(html).toContain('Review stopping repeats');
  expect(html).toContain(scheduleTime(800));
  expect(html).toContain(scheduleTime(740));
  expect(html).toContain('No train is waiting for a confirmed departure.');
  await engine.advance(740,100,engine.snapshot().checksum);
  const booked=await engine.inspectManagement();
  expect(booked.trips).toHaveLength(1);
  expect(booked.trips[0].receipt.quote.plannedDepartureSimS).toBe(800);
  const agenda=timetableDays(booked.trips,booked.commercialSeries,booked.simTimeS).flatMap(([,events])=>events);
  expect(agenda.map(row=>[row.kind,row.time])).toEqual([['Reserved',800],['Planned check',800+input.intervalS]]);
  expect(timetableDays([],[],booked.simTimeS)).toEqual([]);
  expect(render(booked)).toContain('By game day');
  for(const text of ['Cash held at booking','Energy reserved at booking','View departure receipt'])expect(render(booked)).toContain(text);
  const id=booked.trips[0].receipt.tripId;
  await engine.commercialSeries({type:'cancel',seriesId:input.seriesId},engine.snapshot().checksum);
  const checkpoint=JSON.parse(JSON.stringify(engine.snapshot()));
  engine=await sc.runtime.open(checkpoint);
  const stopped=await engine.inspectManagement(),markup=render(stopped);
  expect(stopped.trips[0].receipt.tripId).toBe(id);
  expect(markup).toContain('cancelled');
  expect(markup).not.toContain('Next automatic check');
  expect(markup).toContain('Cash held at booking');
 }finally{sc.session.close();}
},30000);
