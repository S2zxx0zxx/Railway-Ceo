export const PRIVATE_FLEET_PROGRESS='private-fleet-progress-v1' as const;
type Unlock={id:string;eligible:boolean;fleetLimit:number;missing:readonly string[]};
export function fleetProgress(difficulty:'easy'|'realism',activeFleet:number,earnedPoints:number,unlocks:readonly Unlock[]){
 const base=difficulty==='easy'?3:2;
 const rules=[{id:'zonal-express-charter',points:10},{id:'national-corridor-licence',points:75}];
 const tiers=rules.map(rule=>{
  const u=unlocks.find(x=>x.id===rule.id);
  const missing=[...(u?.missing??['RULE_UNAVAILABLE']),...(earnedPoints<rule.points?['EARNED_POINTS']:[])];
  return {...rule,fleetLimit:u?.fleetLimit??base,eligible:!!u?.eligible&&missing.length===0,missing};
 });
 const limit=Math.max(base,...tiers.filter(t=>t.eligible).map(t=>t.fleetLimit));
 return {policyId:PRIVATE_FLEET_PROGRESS,difficulty,base,limit,activeFleet,earnedPoints,availableSlots:Math.max(0,limit-activeFleet),tiers};
}
