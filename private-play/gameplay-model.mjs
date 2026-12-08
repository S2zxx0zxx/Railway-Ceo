// Only real configured and compatible routes are selectable. A graph station
// without a validated service cannot be offered as a dispatch destination.
export function trainBucket(state){
 if(state==='RUNNING'||state==='DWELL')return 'enroute';
 if(['ARRIVED','SETTLED','IDLE','ASSIGNED'].includes(state))return 'station';
 if(['PARKED','SERVICE','BLOCKED','OUT_OF_SERVICE'].includes(state))return 'yarded';
 return 'pending';
}
export function fleetBucket(row){
 if(row.state==='RUNNING'||row.state==='DWELL')return 'enroute';
 // A committed reservation is pending until the movement engine starts it.
 // An inbound yard reservation is never evidence of current yard parking.
 if(row.state==='RESERVED')return 'pending';
 if(row.state==='PARKED'||row.yardId||row.state==='SERVICE'||row.state==='BLOCKED'||row.state==='OUT_OF_SERVICE'||row.condition.conditionBps===0)return 'yarded';
 // Idle/assigned locomotives at a station aren't parked inventory. Their
 // last-arrival receipt controls the timestamp, not this status grouping.
 if(['IDLE','ASSIGNED'].includes(row.state)&&!row.nodeId)return 'pending';
 return trainBucket(row.state);
}
export function inServiceAtStation(row){
 return ['IDLE','ASSIGNED','ARRIVED','SETTLED'].includes(row.state)&&!!row.nodeId&&!row.yardId&&!row.tripId&&!row.jobId&&row.condition.conditionBps>0&&row.maintenance.availability==='AVAILABLE';
}
export function serviceDestinations(row,templates,kind){
 if(!row||!row.nodeId||!['IDLE','ASSIGNED'].includes(row.state)||row.yardId||row.jobId||row.tripId||row.condition?.conditionBps===0||(row.maintenance&&row.maintenance.availability!=='AVAILABLE'))return [];
 const model=row.model.model;
 if(!Number.isSafeInteger(model.rangeM)||model.rangeM<=0||(kind==='passenger'&&model.capacitySeats<=0))return [];
 return templates.filter(t=>t.modelId===model.id&&t.origin===row.nodeId&&t.destination!==row.nodeId&&!t.relocationYardId&&Number.isSafeInteger(t.route.distanceM)&&t.route.distanceM>0&&t.route.distanceM<=model.rangeM&&t.claims.some(c=>c.pricing.kind===kind))
 .sort((a,b)=>a.route.distanceM-b.route.distanceM||a.id.localeCompare(b.id));
}
export const passengerDestinations=(row,templates)=>serviceDestinations(row,templates,'passenger');
// The default suggestion should be a journey the player can actually watch.
 // This ranks approved plans; it never changes their time, availability or distance.
export function suggestPlayableRoute(templates,simulationRate){
 if(!Number.isFinite(simulationRate)||simulationRate<=0)return templates[0];
 return templates.find(x=>x.durationS>=simulationRate*9)??templates.at(-1);
}
export function destinationChoices(templates){
 const choices=new Map();
 for(const t of templates){
  const stop=t.stations.at(-1);
  if(stop&&!choices.has(stop.id))choices.set(stop.id,t);
 }
 return choices;
}
// Variants that differ only in commercial stops can share a map preview.
// Never choose arbitrarily between different physical paths to one station.
export function sharedDestinationPath(variants){
 const first=variants[0],edges=first?.route.edgeIds;
 if(!edges?.length)return undefined;
 return variants.every(t=>t.origin===first.origin&&t.destination===first.destination&&
  t.route.edgeIds.length===edges.length&&t.route.edgeIds.every((id,i)=>id===edges[i]))?first:undefined;
}
export function percentStock(stock){if(!stock||BigInt(stock.capacity)<=0n)return null;return Number(BigInt(stock.onHand)*100n/BigInt(stock.capacity));}
export function tutorialStep(trips){return trips.length===0?'create':trips.some(t=>t.closure?.outcome==='settled')?'done':'travel';}

export function stationBookingLabels(t){
 const terminal=t.stations.length-1;
 return t.claims.flatMap(c=>{
  const bank=t.freightCompartments?.find(x=>x.bucketId===c.bucketId);
  if(!bank&&c.boardIndex===0&&c.alightIndex===terminal)return [];
  const origin=t.stations[c.boardIndex],destination=t.stations[c.alightIndex];
  if(!origin||!destination)return [];
  return [`${bank?bank.commodityId.replaceAll('-',' ').replace(/^./,x=>x.toUpperCase()):c.pricing.kind==='passenger'?'Passengers':'Cargo'}: ${origin.name} to ${destination.name}`];
 });
}

export function listedServiceChoices(templates){
 const byDestination=new Map();
 for(const template of templates){
  const final=template.stations.at(-1);
  if(!final)continue;
  const group=byDestination.get(final.id)??[];
  group.push(template);byDestination.set(final.id,group);
 }
 return [...byDestination.values()].flatMap(group=>group.map((template,i)=>{
  const parts=stationBookingLabels(template),via=template.stations.slice(1,-1).map(x=>x.name).join(' / ');
  const label=template.stations.at(-1).name+' · '+(template.route.distanceM/1000).toLocaleString('en-IN')+' km';
  const line=template.risks?.find(x=>x.id==='batch01-line-label')?.reason;
  const source=template.risks?.some(x=>x.id==='game-distance')?'Game-modelled':template.risks?.some(x=>x.id==='dated-chainage')?'Published chainage':'';
  const pattern=template.risks?.find(x=>x.id==='service-pattern')?.reason;
  return {template,label,detail:line?[line,pattern,source,...parts].filter(Boolean).join(' · '):parts.join(' · ')||(group.length>1?(via?`Variant ${i+1} via ${via}`:`Variant ${i+1}`):'')};
 }));
}
