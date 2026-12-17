import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, test} from 'vitest';
import type {ComponentProps} from 'react';
import type {Management} from '../src/rail/map/projection';
import {FleetTrainDrawer} from '../private-play/FleetTrainDrawer';
import {routeEntryReason} from '../private-play/fleet-route-entry';

type Props=ComponentProps<typeof FleetTrainDrawer>;
type Row=Management['rows'][number];
const noop=()=>undefined;
const makeRow=(trainId:string,state:string,conditionBps:number,trip?:{expectedArrivalSimS:number})=>({
  trainId,state,nodeId:'hwh',condition:{conditionBps},maintenance:{availability:'AVAILABLE'},trip,location:[{id:'hwh',name:'Howrah Junction'}],
  model:{name:'River Finch',modelRevision:1,model:{id:'rc-dp-01',maxSpeedKmh:110,rangeM:900000,capacitySeats:640,cargoCapacityKg:0},energyPerKm:[{unit:'mL',quantityPerKm:'2850'}]},
} as unknown as Row);
const makeTrip=(trainId:string,arrivalSimS:number|null)=>(
  {receipt:{trainId,templateId:'real-hwh-ndls'},closure:arrivalSimS===null?null:{arrivalSimS,outcome:'settled',nodeId:'hwh'}}
) as Management['trips'][number];
function render(partial:Partial<Props>&{management:Management}){
  const standard:Omit<Props,'management'>={bucket:'yarded',selectedId:'trn-01',detail:false,busy:false,onBucket:noop,onSelect:noop,onBack:noop,onClose:noop,
    bucketFor:r=>r.state==='RUNNING'?'enroute':r.state==='SETTLED'?'station':r.state==='RESERVED'?'pending':'yarded'};
  return renderToStaticMarkup(<FleetTrainDrawer {...standard} {...partial}/>);
}
const management=(rows:Row[],trips:Management['trips'])=>({
  rows,trips,simTimeS:3000,templates:[{id:'real-hwh-ndls',route:{distanceM:850000},stations:[{name:'Howrah Junction'},{name:'Dhanbad Junction'},{name:'New Delhi'}]}],
  catalogIdentity:{catalogId:'fictional-in',catalogRevision:1,catalogSha256:'0'.repeat(64)},
}) as unknown as Management;

describe('map fleet drawer',()=>{
  test('shows the only real starter in full, with route action only when connected',()=>{
    const m=management([makeRow('trn-01','ASSIGNED',10000)],[]);
    const intro=render({management:m});
    expect(intro).toContain('starter-diesel.webp');
    expect(intro).toContain('ALL DETAILS');
    expect(intro).not.toContain('CREATE NEW ROUTE');
    expect(render({management:m,onCreateRoute:noop,tutorial:true})).toContain('CREATE NEW ROUTE');
  });
  test('puts a selected train’s route entry before the detail scroll, with accurate disabled reasons',()=>{
    const parked={...makeRow('trn-01','PARKED',9900),yardId:'yard-hwh-main'};
    const ready={...parked,state:'IDLE',yardId:null} as Row;
    const context={hasRoutes:false,clockReady:true,catchupPending:false,recoveryRequired:false,busy:false};
    expect(routeEntryReason(ready,{...context,hasRoutes:true})).toBeUndefined();
    expect(routeEntryReason(ready,context)).toMatch(/No compatible route/);
    expect(routeEntryReason(ready,{...context,hasRoutes:true,companyStage:'LIQUIDATION'})).toMatch(/Company in liquidation/);
    expect(routeEntryReason(ready,{...context,hasRoutes:true,companyStage:'RESTART_AUTHORIZED'})).toMatch(/archived company/);
    expect(routeEntryReason(parked,{...context,catchupPending:true})).toMatch(/offline catch-up/);
    expect(routeEntryReason({...ready,state:'RUNNING'} as Row,context)).toMatch(/current trip/);
    expect(routeEntryReason({...ready,state:'RESERVED'} as Row,context)).toMatch(/reserved departure/);
    expect(routeEntryReason({...ready,state:'BLOCKED'} as Row,context)).toMatch(/out of service/);
    const html=render({management:management([parked],[]),detail:true,onUnpark:noop,routeBlockReason:routeEntryReason(parked,context)});
    expect(html).toMatch(/<button[^>]+disabled=""[^>]*aria-describedby="rc-fleet-route-reason"[^>]*>[+] CREATE NEW ROUTE/);
    expect(html).toContain('Release this train from the yard first.');
    expect(html.indexOf('CREATE NEW ROUTE')).toBeLessThan(html.indexOf('rc-fleet-scroll'));
    expect(html).toContain('RELEASE FROM YARD');
  });
  test('shows stable line aliases and real ETA/arrival in compact tabs',()=>{
    const m=management([makeRow('trn-02','RUNNING',9280,{expectedArrivalSimS:5100}),makeRow('trn-01','SETTLED',9800)],
      [makeTrip('trn-01',1800),makeTrip('trn-02',null)]);
    const enroute=render({management:m,bucket:'enroute',selectedId:'trn-02'});
    expect(enroute).toContain('Open B-Line train details');
    expect(enroute).toContain('35m ETA');
    expect(enroute).toContain('7.20%');
    expect(enroute).not.toContain('Open A-Line');
    const station=render({management:m,bucket:'station'});
    expect(station).toContain('Open A-Line train details');
    expect(station).toContain('20m ago');
    expect(station).not.toContain('starter-diesel.webp');
  });
  test('details retain route facts and never grant unsupported actions',()=>{
    const m=management([makeRow('trn-01','SETTLED',9900)],[makeTrip('trn-01',2400)]);
    const detailed=render({management:m,bucket:'station',detail:true});
    expect(detailed).toContain('Back to train list');
    for(const fact of ['Howrah Junction → New Delhi','850 km','900 km','640','2.85 L'])expect(detailed).toContain(fact);
    expect(detailed).not.toContain('PARK LOCOMOTIVE');
    expect(render({management:m,bucket:'station',detail:true,onPark:noop})).toContain('PARK LOCOMOTIVE');
  });
  test('station list uses reference columns and only selects reviewable trains',()=>{
    const m=management([makeRow('trn-01','SETTLED',9900),makeRow('trn-02','SETTLED',9800)],[makeTrip('trn-01',2400),makeTrip('trn-02',2500)]);
    const inStation=render({management:m,bucket:'station',canReviewSelected:r=>r.trainId==='trn-01',onReviewSelected:noop});
    for(const value of ['AT STATION','ROUTE','WEAR','ARRIVED','FLEET ACTIONS','Show only in-service trains','Select all reviewable trains','Select A-Line for departure review','REVIEW DEPARTURE'])expect(inStation).toContain(value);
    expect(inStation).toContain('data-ready="true"');
    expect(inStation).not.toContain('Select B-Line for departure review');
    expect(inStation).not.toContain('DEPART ALL');
  });
});
