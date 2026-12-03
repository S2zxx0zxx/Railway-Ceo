import test from 'node:test';
import assert from 'node:assert/strict';
import {checklistGroups,missionCommand,missionEvidenceLabel,missionTitle} from '../../private-play/mission-checklist-model.mjs';

const mission={id:'first-dispatch',metric:'completed-trips',target:1,progress:0,completed:false,points:10,rewardClaimed:false,claim:null};

test('a fresh company cannot display a completed or claimable mission just because it has a configured reward',()=>{
 assert.deepEqual(checklistGroups([mission]),{unclaimed:[],unfinished:[mission],finished:[]});
});
test('engine completion is separate from claim eligibility and persisted claims',()=>{
 const a={...mission,completed:true,progress:1,claimable:false};
 const b={...a,id:'finance-claimed',rewardClaimed:true};
 const c={...a,id:'legacy-claimed',points:null,claim:{missionId:'legacy-claimed'}};
 const d={...mission,id:'other'};
 assert.deepEqual(checklistGroups([a,b,c,d]),{unclaimed:[a],unfinished:[d],finished:[b,c]});
});
test('mission text uses actual witnessed metric and its threshold',()=>{
 assert.equal(missionTitle(mission),'Complete your first trip');
 assert.equal(missionEvidenceLabel(mission),'settled trips');
 assert.equal(missionTitle({...mission,metric:'served-routes',target:8}),'Serve 8 different routes');
 assert.equal(missionTitle({...mission,metric:'on-time-trips',target:30}),'Complete 30 trips on time');
 assert.equal(missionTitle({...mission,metric:'service-completions',target:3}),'Complete 3 locomotive services');
});
test('claim routes configured points through finance and legacy recognition through achievements',()=>{
 assert.deepEqual(missionCommand(mission,'request-1'),{requestId:'request-1',kind:'finance',input:{commandId:'request-1',action:{type:'claim-reward',milestoneId:mission.id}}});
 assert.deepEqual(missionCommand({...mission,points:null},'request-2'),{requestId:'request-2',kind:'achievement',input:{missionId:mission.id}});
});
