// UI-05: only actual configured, range-compatible routes; never fabricate geography.
export function trainBucket(state){
 if(state==='RUNNING'||state==='DWELL')return 'enroute';
 if(state==='ARRIVED'||state==='SETTLED')return 'station';
 if(state==='IDLE'||state==='ASSIGNED'||state==='PARKED')return 'yarded';
 return 'pending';
}
export function passengerDestinations(row,templates){
 if(!row||!row.nodeId||!['IDLE','ASSIGNED','SETTLED'].includes(row.state))return [];
 const model=row.model.model;
 if(!Number.isFinite(model.rangeM)||model.capacitySeats<=0)return [];
 return templates.filter(t=>t.modelId===model.id&&t.origin===row.nodeId&&t.destination!==row.nodeId&&!t.relocationYardId&&t.route.distanceM<=model.rangeM&&t.claims.some(c=>c.pricing.kind==='passenger'))
 .sort((a,b)=>a.route.distanceM-b.route.distanceM||a.id.localeCompare(b.id));
}
export function percentStock(stock){if(!stock||BigInt(stock.capacity)<=0n)return null;return Number(BigInt(stock.onHand)*100n/BigInt(stock.capacity));}
export function tutorialStep(trips){return trips.length===0?'create':trips.some(t=>t.closure?.outcome==='settled')?'done':'travel';}
