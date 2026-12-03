type Mission={id:string;metric:string;completed:boolean;target:number;points:number|null;rewardClaimed:boolean;claim?:unknown};
export function checklistGroups<T extends Mission>(missions:readonly T[]):{unclaimed:T[];unfinished:T[];finished:T[]};
export function missionTitle(mission:Pick<Mission,'id'|'metric'|'target'>):string;
export function missionCommand(mission:Pick<Mission,'id'|'points'>,requestId:string):{requestId:string;kind:string;input:unknown};
export function missionEvidenceLabel(mission:Pick<Mission,'metric'>):string;
