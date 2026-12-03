import {describe,expect,it} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {applyOperatingEvent,findOperatingDuty,findOperatingTripReceipt,selectRestedOperatingCrew} from '../src/rail/economy/operations';

const seed=20261203, clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const base={...NEW_PRIVATE_COMPANY_POLICY,companyName:'Rested crew verification',difficulty:'easy',
  baseStationId:'s-csmt',starterModelId:'rc-dp-01',seed} as const;

describe('RC22 roster rest, allocation and wages',()=>{
 it('rotates the next eligible pilot in actual dispatch and pays the originally assigned worker after reopen',async()=>{
  const s=await createIndianPlayableScenario(base);
  const prior=await createIndianPlayableScenario({...base,crewRestRevision:undefined});
  try{
   const a=await s.runtime.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum;
   const before=await prior.runtime.initialize(0,seed,prior.opening);
   expect(a.snapshot().state.operations.policy.workforce?.crewRestS).toBe(900);
   expect(before.snapshot().state.operations.policy.workforce?.crewRestS).toBeUndefined();
   await expect(s.runtime.open(clone(before.snapshot()))).rejects.toThrow();
   expect((await prior.runtime.open(clone(before.snapshot()))).snapshot()).toEqual(before.snapshot());
   const trainId=s.starterTrainId;
   const runLeg=async(templateId:string,i:number,expected:string)=>{
    const management=await a.inspectManagement(),template=management.templates.find(t=>t.id===templateId)!;
    let routes=management.licensedRoutes!;
    const current=routes.assignments.find(x=>x.trainId===trainId);
    if(current&&current.routeId!==template.route.id){
     const prev=routes.routes.find(x=>x.routeId===current.routeId)!;
     await a.licensedRoute({eventId:'unassign-'+i,type:'unassign',routeId:prev.routeId,routeVersion:prev.version,trainId,
       expectedRouteRevision:routes.revision},sum());
     routes=(await a.inspectManagement()).licensedRoutes!;
     const next=routes.routes.find(x=>x.routeId===template.route.id)!;
     await a.licensedRoute({eventId:'assign-'+i,type:'assign',routeId:next.routeId,routeVersion:next.version,trainId,
       expectedRouteRevision:routes.revision},sum());
    }
    const now=a.snapshot().simTimeS;
    expect(selectRestedOperatingCrew(s.catalog,a.snapshot().state.operations,trainId,now,now+template.durationS)).toEqual([expected]);
    if(i>0){
     const ops=a.snapshot().state.operations,checksum=sum();
     expect(()=>applyOperatingEvent(s.catalog,ops,{expectedRevision:ops.revision,event:{
      type:'assign-duty',tripId:'injured-rest-window-'+i,trainId,atSimS:now,startSimS:now,endSimS:now+template.durationS,
      members:[{employeeId:expected==='crew-pilot-1'?'crew-pilot-2':'crew-pilot-1',shiftId:'blocked-duty-'+i}],
     }})).toThrow('crew rest window');
     expect(sum()).toBe(checksum);
    }
    const quoteId='crew-quote-'+i;
    await a.quoteTrip({quoteId,trainId,templateId},sum());
    const d=await a.dispatch({commandId:'crew-dispatch-'+i,quoteId},sum()),tripId=d.receipt.tripId;
    expect(findOperatingDuty(s.catalog,d.snapshot.state.operations,tripId)?.members[0].employeeId).toBe(expected);
    const arrival=(await a.inspectManagement()).rows.find(x=>x.trainId===trainId)?.trip?.expectedArrivalSimS;
    if(arrival===undefined)throw Error('Missing authoritative active-trip arrival');
    const durationS=arrival-now;
    expect(durationS).toBeGreaterThan(0);
    expect(durationS).toBeLessThanOrEqual(template.durationS);
    expect((await s.runtime.open(clone(d.snapshot))).snapshot()).toEqual(d.snapshot);
    await a.advance(arrival,500,sum());
    const settled=await a.settle({commandId:'crew-settle-'+i,tripId},sum());
    const payroll=findOperatingTripReceipt(s.catalog,settled.snapshot.state.operations,tripId)?.payroll;
    expect(payroll).toHaveLength(1);
    expect(payroll?.[0]).toMatchObject({employeeId:expected,durationS});
    const hours=48000n*BigInt(durationS);
    expect(payroll?.[0].costMinor).toBe(String((hours+3599n)/3600n)); // Both 192 km legs are under 4h regular duty.
    const f=await a.inspectFinance();
    expect(f.accounting.balanceSheet.totalAssetsMinor).toBe(f.accounting.balanceSheet.totalLiabilitiesAndEquityMinor);
   };
   await runLeg(s.starterTemplateId,0,'crew-pilot-1');
   await runLeg('pune-csmt--rc-dp-01',1,'crew-pilot-2');
   await runLeg(s.starterTemplateId,2,'crew-pilot-1');
  }finally{s.session.close();prior.session.close();}
 },30000);
});
