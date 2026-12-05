import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trainBucket,fleetBucket,inServiceAtStation,serviceDestinations,passengerDestinations,destinationChoices,listedServiceChoices,sharedDestinationPath,stationBookingLabels,percentStock,tutorialStep} from '../../private-play/gameplay-model.mjs';
test('train categories reflect observable state and durable arrival even after settlement projects IDLE',()=>{
 for(const s of ['RUNNING','DWELL'])assert.equal(trainBucket(s),'enroute');
 for(const s of ['ARRIVED','SETTLED','IDLE','ASSIGNED'])assert.equal(trainBucket(s),'station');
 for(const s of ['PARKED','SERVICE','BLOCKED','OUT_OF_SERVICE'])assert.equal(trainBucket(s),'yarded');
 assert.equal(trainBucket('RESERVED'),'pending');
 const row={state:'IDLE',condition:{conditionBps:10000},nodeId:'real-a'};
 assert.equal(fleetBucket({...row,nodeId:null}),'pending');
 const finished={closure:{outcome:'settled',nodeId:'real-a'}};
 assert.equal(fleetBucket(row,finished),'station');
 assert.equal(fleetBucket({...row,nodeId:'real-b'},finished),'station');
 assert.equal(fleetBucket({...row,condition:{conditionBps:0}},finished),'yarded');
 assert.equal(fleetBucket({...row,state:'PARKED',yardId:'y'},finished),'yarded');
 assert.equal(fleetBucket({...row,state:'RUNNING',condition:{conditionBps:0}},finished),'enroute');
 assert.equal(fleetBucket({...row,state:'DWELL',inboundYardId:'owned-yard'},finished),'enroute');
 assert.equal(fleetBucket({...row,state:'RESERVED',inboundYardId:'owned-yard'},finished),'pending');
 assert.equal(fleetBucket({...row,state:'IDLE',inboundYardId:'owned-yard'},finished),'station');
});
test('station service view is inventory- and maintenance-backed, never an enable/disable action',()=>{
 const row={state:'IDLE',nodeId:'actual-node',maintenance:{availability:'AVAILABLE'},condition:{conditionBps:10000}};
 assert.equal(inServiceAtStation(row),true);
 for(const unavailable of [{nodeId:null},{yardId:'yard'},{tripId:'trip'},{jobId:'job'},{maintenance:{availability:'SERVICE_DUE'}},{condition:{conditionBps:0}},{state:'PARKED'},{state:'RUNNING'}])assert.equal(inServiceAtStation({...row,...unavailable}),false);
});
test('only same model, actual origin, configured passenger route and actual range eligible',()=>{const row={state:'IDLE',nodeId:'a',model:{model:{id:'m',rangeM:1000,capacitySeats:350}}};const base={id:'ok',modelId:'m',origin:'a',destination:'b',relocationYardId:null,route:{distanceM:1000},claims:[{pricing:{kind:'passenger'}}]};assert.deepEqual(passengerDestinations(row,[base,{...base,id:'too-far',route:{distanceM:1001}},{...base,id:'wrong-origin',origin:'c'},{...base,id:'wrong-model',modelId:'z'},{...base,id:'freight',claims:[{pricing:{kind:'freight'}}]},{...base,id:'relocate',relocationYardId:'yard'}]).map(t=>t.id),['ok']);assert.deepEqual(passengerDestinations({...row,state:'RUNNING'},[base]),[]);});
test('no fake points or fuel capacity, tutorial derived from durable receipts',()=>{assert.equal(percentStock(undefined),null);assert.equal(percentStock({capacity:'0',onHand:'0'}),null);assert.equal(percentStock({capacity:'1000',onHand:'650'}),65);assert.equal(tutorialStep([]),'create');assert.equal(tutorialStep([{closure:null}]),'travel');assert.equal(tutorialStep([{closure:{outcome:'settled'}}]),'done');});

test('unsupported intermediate and duplicate terminal cannot be offered as extra paid services',()=>{
 const stops=[{id:'origin'},{id:'middle'},{id:'terminal'}];
 const tickets=destinationChoices([{id:'shortest',stations:stops},{id:'alternate',stations:stops}]);
 assert.equal(tickets.size,1);
 assert.equal(tickets.get('terminal').id,'shortest');assert.equal(tickets.has('middle'),false);
 const row={state:'IDLE',nodeId:'a',model:{model:{id:'m',rangeM:1000,capacitySeats:0}}};
 const route={id:'cargo',modelId:'m',origin:'a',destination:'b',relocationYardId:null,route:{distanceM:1000},claims:[{pricing:{kind:'freight'}}]};
 assert.deepEqual(serviceDestinations(row,[route],'freight'),[route]);
 assert.deepEqual(serviceDestinations({...row,maintenance:{availability:'BLOCKED'}},[route],'freight'),[]);
});

test('keeps one map destination while listing actual alternate services and intermediate bookings',()=>{
 const stations=[{id:'a',name:'Howrah'},{id:'b',name:'Kharagpur'},{id:'c',name:'Tatanagar'}];
 const base={id:'through',stations,route:{distanceM:220000},claims:[{boardIndex:0,alightIndex:2,pricing:{kind:'passenger'}}]};
 const local={...base,id:'local',claims:[{boardIndex:0,alightIndex:1,pricing:{kind:'passenger'}}]};
 const parcel={...base,id:'parcel',claims:[{boardIndex:1,alightIndex:2,pricing:{kind:'freight'}}]};
 assert.deepEqual([...destinationChoices([base,local,parcel]).keys()],['c']);
 assert.deepEqual(listedServiceChoices([base,local,parcel]).map(x=>[x.template.id,x.detail]),[
  ['through','Variant 1 via Kharagpur'],['local','Passengers: Howrah to Kharagpur'],['parcel','Cargo: Kharagpur to Tatanagar'],
 ]);
 assert.deepEqual(stationBookingLabels(base),[]);
 assert.deepEqual(listedServiceChoices([base]).map(x=>x.label),['Tatanagar · 220 km']);
});


test('a 200 km locomotive includes the exact boundary and rejects longer rail routes in any direction',()=>{
 const train={state:'IDLE',nodeId:'hub',model:{model:{id:'m',rangeM:200000,capacitySeats:80}}};
 const build=(destination,distanceM)=>({id:destination,destination,origin:'hub',modelId:'m',route:{distanceM},claims:[{pricing:{kind:'passenger'}}],stations:[{id:'hub'},{id:destination}]});
 const candidates=serviceDestinations(train,[build('east',200000),build('north',199999),build('west',200001),build('south',90000),build('hub',0)],'passenger');
 assert.deepEqual([...destinationChoices(candidates).keys()],['south','north','east']);
 assert.deepEqual(serviceDestinations({...train,nodeId:'elsewhere'},candidates,'passenger'),[]);
});
test('a destination preview is drawn early only when variants share the same directed geometry',()=>{
 const first={id:'express',origin:'a',destination:'b',route:{edgeIds:['a-c','c-b']}};
 assert.equal(sharedDestinationPath([first,{...first,id:'local'}]),first);
 assert.equal(sharedDestinationPath([first,{...first,route:{edgeIds:['a-d','d-b']}}]),undefined);
 assert.equal(sharedDestinationPath([first,{...first,route:{edgeIds:['c-b','a-c']}}]),undefined);
 assert.equal(sharedDestinationPath([]),undefined);
});
