// Only real configured and compatible routes are selectable. A graph station
// without a validated service cannot be offered as a dispatch destination.
export function trainBucket(state){
 if(state==='RUNNING'||state==='DWELL')return 'enroute';
 if(state==='ARRIVED'||state==='SETTLED')return 'station';
 if(['IDLE','ASSIGNED','PARKED','SERVICE','BLOCKED','OUT_OF_SERVICE'].includes(state))return 'yarded';
 return 'pending';
}
export function fleetBucket(row,lastTrip){
 if(row.state==='RUNNING'||row.state==='DWELL')return 'enroute';
 if(row.state==='PARKED'||row.yardId||row.state==='SERVICE'||row.state==='BLOCKED'||row.state==='OUT_OF_SERVICE'||row.condition.conditionBps===0)return 'yarded';
 // Settling a trip can return the fleet state to IDLE; retain the actual
 // completed arrival until the train moves from that location or is parked.
 if(lastTrip?.closure?.outcome==='settled'&&lastTrip.closure.nodeId===row.nodeId&&['IDLE','ASSIGNED','ARRIVED','SETTLED'].includes(row.state))return 'station';
 return trainBucket(row.state);
}
export function serviceDestinations(row,templates,kind){
 if(!row||!row.nodeId||!['IDLE','ASSIGNED'].includes(row.state)||row.yardId||row.jobId||row.tripId||row.condition?.conditionBps===0||(row.maintenance&&row.maintenance.availability!=='AVAILABLE'))return [];
 const model=row.model.model;
 if(!Number.isSafeInteger(model.rangeM)||model.rangeM<=0||(kind==='passenger'&&model.capacitySeats<=0))return [];
 return templates.filter(t=>t.modelId===model.id&&t.origin===row.nodeId&&t.destination!==row.nodeId&&!t.relocationYardId&&Number.isSafeInteger(t.route.distanceM)&&t.route.distanceM>0&&t.route.distanceM<=model.rangeM&&t.claims.some(c=>c.pricing.kind===kind))
 .sort((a,b)=>a.route.distanceM-b.route.distanceM||a.id.localeCompare(b.id));
}
export const passengerDestinations=(row,templates)=>serviceDestinations(row,templates,'passenger');
export function destinationChoices(templates){
 const choices=new Map();
 for(const t of templates){
  const stop=t.stations.at(-1);
  if(stop&&!choices.has(stop.id))choices.set(stop.id,t);
 }
 return choices;
}
export function percentStock(stock){if(!stock||BigInt(stock.capacity)<=0n)return null;return Number(BigInt(stock.onHand)*100n/BigInt(stock.capacity));}
export function tutorialStep(trips){return trips.length===0?'create':trips.some(t=>t.closure?.outcome==='settled')?'done':'travel';}
