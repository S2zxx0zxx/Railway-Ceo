import type {Management} from '../src/rail/map/projection';
type Train=Management['rows'][number];

export function routeEntryReason(row:Train|undefined,{hasRoutes,clockReady,catchupPending,recoveryRequired,busy,companyStage}:{
 hasRoutes:boolean;clockReady:boolean;catchupPending:boolean;recoveryRequired:boolean;busy:boolean;companyStage?:string;
}):string|undefined{
 if(!row)return;
 if(recoveryRequired)return 'Resolve saved-company recovery before creating a route.';
 if(catchupPending)return 'Wait for offline catch-up to finish, then try again.';
 if(!clockReady)return 'Wait for the game clock to open.';
 if(companyStage==='LIQUIDATION')return 'Company in liquidation. See Company → Company health.';
 if(companyStage==='RESTART_AUTHORIZED')return 'This archived company cannot dispatch.';
 if(busy)return 'Wait for the current train action to finish.';
 if(row.state==='RUNNING'||row.state==='DWELL')return 'Let this train finish its current trip.';
 if(row.state==='RESERVED')return 'This train already has a reserved departure.';
 if(row.state==='SERVICE'||row.jobId)return 'Wait until train service finishes.';
 if(row.state==='OUT_OF_SERVICE'||row.state==='BLOCKED'||row.condition.conditionBps===0)return 'This train is out of service; check Service before dispatch.';
 if(row.state==='ARRIVED'||row.state==='SETTLED'||row.tripId)return 'Wait for the previous trip to finish settling.';
 if(row.maintenance.availability!=='AVAILABLE')return 'Check this train’s maintenance before dispatch.';
 if(row.state==='PARKED'||row.yardId)return 'Release this train from the yard first.';
 if(!row.nodeId)return 'This train is not at a station.';
 if(!hasRoutes)return 'No compatible route from this station is in range for this train.';
}
