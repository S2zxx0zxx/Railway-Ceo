// C37 production composition: only build-pinned reviewed scenario bytes.
// Never import scenario recipes from save files, URL parameters or player input.
import {object,id,sha256,text,version1,enumeration,nullable,record} from '../../domain/validation';
import {integer} from '../../domain/units';
import {rebuildRailwayRuntime,type RailwayWorkerRecipe} from '../offline/runtime';
import {decodeOfflinePolicy} from '../offline';
import {createGuestSession} from './index';
const raw=(v:unknown)=>v;
const positive=(v:unknown,p?:string)=>integer(v,p,1);
const release=object({schemaVersion:version1,scope:enumeration(['APPROVED_PRODUCTION']),approvalId:id,rightsEvidence:text(240),regionId:id,graphSha256:sha256,configurationSha256:sha256,companyId:id,companyName:text(80),baseStationId:id,difficulty:enumeration(['easy','realism']),starterModelId:id,starterTrainId:id,recipe:raw,opening:raw,startSimS:integer,seed:integer,limits:object({maxJournalEntries:(v,p)=>integer(v,p,1,100000),maxBytes:(v,p)=>integer(v,p,1024,64000000)}),offlinePolicy:decodeOfflinePolicy,workerTimeoutMs:(v,p)=>integer(v,p,1,600000)});
const pointer=object({schemaVersion:version1,scenarioSha256:nullable(sha256)});
export type ApprovedGuestInfo={companyName:string;regionId:string;baseStationName:string;difficulty:'easy'|'realism';starterName:string;approvalId:string};
export async function prepareApprovedGuest(input:unknown,expected:unknown){
 const p=release(input),pin=sha256(expected),canonical=JSON.stringify(input);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical))),b=>b.toString(16).padStart(2,'0')).join('');
 if(hash!==pin)throw Error('C37 scenario digest mismatch');
 const recipe=p.recipe as RailwayWorkerRecipe;
 const runtime=await rebuildRailwayRuntime(recipe,p.configurationSha256);
 if(runtime.companyId!==p.companyId||runtime.graph.regionId!==p.regionId||runtime.graph.graphSha256!==p.graphSha256||!runtime.supportsLifecycle)throw Error('C37 scenario identity mismatch');
 // Source provenance must be reviewed, not synthetic fixtures.
 const graph=runtime.graph.snapshot();
 if([graph.regionId,...graph.nodes.map(n=>n.provenance.sourceId),...graph.edges.map(e=>e.provenance.sourceId),...graph.stations.map(s=>s.provenance.sourceId)].some(x=>/synthetic|(^|[-:])qa([-:]|$)|fixture/i.test(x)))throw Error('C37 synthetic region rejected');
 const base=runtime.graph.station(p.baseStationId),model=runtime.catalog.entry(p.starterModelId);
 if(model.kind!=='passenger-train'||!('energyPerKm' in model)||!['diesel','electric'].includes(model.model.traction))throw Error('C37 incompatible starter model');
 const candidate=await runtime.initialize(p.startSimS,p.seed,p.opening),finance=await candidate.inspectFinance(),fleet=await candidate.inspectManagement();
 if(finance.governance.progression?.difficulty!==p.difficulty||finance.governance.stage!=='HEALTHY')throw Error('C37 unapproved difficulty or opening solvency');
 if(!fleet.rows.some(row=>row.trainId===p.starterTrainId&&row.model.model.id===p.starterModelId&&row.location?.some(x=>x.id===base.id)))throw Error('C37 starter/base mismatch');
 const info:ApprovedGuestInfo={companyName:p.companyName,regionId:p.regionId,baseStationName:base.name,difficulty:p.difficulty,starterName:model.name,approvalId:p.approvalId};
 return {session:createGuestSession({runtime,opening:p.opening,startSimS:p.startSimS,seed:p.seed,limits:p.limits,offlinePolicy:p.offlinePolicy,workerTimeoutMs:p.workerTimeoutMs}),info};
}
export async function loadBundledGuest(index:unknown,read:(hash:string)=>Promise<unknown>){
 const pin=pointer(index).scenarioSha256;if(pin===null)return null;
 return prepareApprovedGuest(await read(pin),pin);
}
