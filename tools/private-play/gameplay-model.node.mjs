import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trainBucket,fleetBucket,inServiceAtStation,serviceDestinations,passengerDestinations,destinationChoices,percentStock,tutorialStep} from '../../private-play/gameplay-model.mjs';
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
