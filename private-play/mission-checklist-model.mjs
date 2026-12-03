// Presentation only. Progress, eligibility and durable claim records come from the save.
export function checklistGroups(missions){
 const groups={unclaimed:[],unfinished:[],finished:[]};
 for(const mission of missions){
  const list=mission.rewardClaimed||mission.claim?'finished':mission.completed?'unclaimed':'unfinished';
  groups[list].push(mission);
 }
 groups.unfinished.sort((a,b)=>b.progress/b.target-a.progress/a.target||a.target-b.target||a.id.localeCompare(b.id));
 return groups;
}

export function missionTitle(mission){
 switch(mission.metric){
 case 'paid-passenger-trips': return 'Complete your first paid passenger service';
 case 'paid-freight-trips': return mission.target===1?'Deliver your first paid freight':'Complete '+mission.target+' paid freight deliveries';
 case 'completed-trips': return mission.target===1?'Complete your first trip':`Complete ${mission.target} trips`;
 case 'served-routes': return `Serve ${mission.target} different routes`;
 case 'on-time-trips': return `Complete ${mission.target} trips on time`;
 case 'service-completions': return mission.target===1?'Finish your first locomotive service':`Complete ${mission.target} locomotive services`;
 default:return mission.id.replace(/[-_]+/g,' ');
 }
}

export function missionCommand(mission,requestId){
 return mission.points===null?{requestId,kind:'achievement',input:{missionId:mission.id}}:
  {requestId,kind:'finance',input:{commandId:requestId,action:{type:'claim-reward',milestoneId:mission.id}}};
}

export function missionEvidenceLabel(mission){
 switch(mission.metric){
 case 'paid-passenger-trips':return 'paid passenger settlements';
 case 'paid-freight-trips':return 'paid freight settlements';
 case 'completed-trips':return 'settled trips';
 case 'served-routes':return 'distinct served routes';
 case 'on-time-trips':return 'on-time arrivals';
 case 'service-completions':return 'finished service jobs';
 default:return 'verified progress';
 }
}
