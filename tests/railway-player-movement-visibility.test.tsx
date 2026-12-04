import {renderToStaticMarkup} from 'react-dom/server';
import {expect,test} from 'vitest';
import type {Management} from '../src/rail/map/projection';
import {TrainOperationsPanel} from '../private-play/TrainOperationsPanel';
import {DepartureReceiptPanel} from '../private-play/RouteTicketReview';
import {energyTotals,readTrainMotion} from '../private-play/train-operations';

type Row=Management['rows'][number];
type Trip=Management['trips'][number];
const stations=[
 {id:'s-a',name:'Howrah'},{id:'s-b',name:'Kharagpur'},{id:'s-c',name:'Tatanagar'},
];
const echo={tripId:'t-01',trainId:'trn-01',edgeId:'repeat',speedMmPerS:12500,distanceM:1700,edgeDistanceM:700,status:'RUNNING'};
const motionRow={trainId:'trn-01',tripId:'t-01',trip:{motion:echo,distanceM:2000,expectedArrivalSimS:480,departureSimS:200}} as unknown as Row;
const receipt={
 tripId:'t-01',trainId:'trn-01',payloadSlotsKg:[51170,0],payloadKg:51170,quote:{
  quote:{route:{distanceM:2000},expectedRevenueMinor:'50',expectedCostMinor:'30',reserveMinor:'40',energy:[{unit:'mL',quantity:'9400'}]},
  routeSnapshot:{steps:[{edgeId:'repeat',distanceM:1000,to:'b'},{edgeId:'repeat',distanceM:1000,to:'c'}],stopAnchors:['a','b','c']},
 },
};
const pending={receipt,closure:null,energy:{allocations:[{unit:'mL',quantity:'2000'},{unit:'mL',quantity:'3001'}],closed:null}} as unknown as Trip;
const settled={...pending,feederSettlement:{brakingInputWh:'3000',chargedWh:'2700',conversionLossWh:'300',unacceptedWh:'0',storedWh:'3400',exportedWh:'2000',exportCreditMinor:'440'},closure:{outcome:'settled',distanceM:2000},postings:[],energy:{closed:{outcome:'consumed',consumed:[{unit:'Wh',quantity:'4900'},{unit:'Wh',quantity:'100'}],totalCostMinor:'2460'}}} as unknown as Trip;

test('matches the actual repeated edge occurrence; stale trip identity is not projected',()=>{
 expect(readTrainMotion(motionRow,pending,420)).toMatchObject({activeLeg:1,speedKmh:45,remainingM:300,arrivalEtaS:60});
 expect(readTrainMotion({...motionRow,tripId:'different'},pending,420)).toBeNull();
 expect(readTrainMotion({...motionRow,trip:null},pending,420)).toBeNull();
});

test('shows canonical speed, remaining distance, current booked leg and held fuel rather than the quote',()=>{
 const html=renderToStaticMarkup(<TrainOperationsPanel row={motionRow} trip={pending} stations={stations} busy={false}
  simTimeS={420} catchupPending onReceipt={()=>undefined}/>);
 for(const label of ['45 km/h','1.7 km of 2 km','0.3 km','Expected ETA (sim)','51,170 kg','Kharagpur → Tatanagar (current leg)','5.001 L','OPEN TRIP RECEIPT','offline catch-up pending'])
  expect(html).toContain(label);
 expect(html).not.toContain('9.4 L');
 expect(html).not.toContain('Diesel used');
});

test('settlement reads consumed quantities and recorded distance without guessing diesel or electricity',()=>{
 const html=renderToStaticMarkup(<DepartureReceiptPanel trip={settled} stations={stations} onClose={()=>undefined}/>);
 expect(html).toContain('Recorded distance travelled');
 expect(html).toContain('Electricity used');
 expect(html).toContain('5 kWh');
 expect(html).toContain('Inventory cost of energy used');
 expect(html).toContain('Shared feeder export');
 expect(html).toContain('Metered export credit');
 expect(html).not.toContain('9.4 L');
 expect(energyTotals([{unit:'g',quantity:'3001'},{unit:'g',quantity:'1999'}])[0]?.text).toBe('5 kg');
});
