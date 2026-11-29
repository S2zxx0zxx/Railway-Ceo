// C31: isolated research campaign on the existing R41 authority. No production
// approval can be inferred from a manifest hash, label or numerical result.
import {CASES,DAY,PROFILE,runScenario,summarize,decodeResearchOverrides,type Result,type Case} from './railway-lab';
import {object,list,distinct,id,sha256,enumeration,version1,nullable} from '../../src/domain/validation';
import {integer,signedMinor} from '../../src/domain/units';
import {digest} from '../../src/rail/routing';
const fail=(s:string):never=>{throw Error('C31: '+s);};
const pos=(v:unknown,p='positive')=>integer(v,p,1);
const horizon=(v:unknown)=>v===30||v===90?v:fail('unsupported horizon');
const caseRow=object({kind:enumeration(CASES),overrides:decodeResearchOverrides});
const goal=object({days:horizon,minPositiveMarginRuns:integer,minNegativeMarginRuns:integer,maxLiquidations:integer,minExpansionEligible:integer,minMedianProfitMinor:nullable(signedMinor),maxFirstProfitMedianS:nullable(pos)});
const profile=object({schemaVersion:version1,id,revision:pos,scope:enumeration(['SYNTHETIC_RESEARCH']),referenceProfile:enumeration([PROFILE.id]),sourceSha256:enumeration(['d634a4f5a3e3bb8d0787365d4ff2318cf624171eda9e957f79c1fe7de8c78a87']),caseOverrides:distinct(list(caseRow,CASES.length,CASES.length),x=>x.kind),objectives:distinct(list(goal,2,2),x=>x.days)});
const campaign=object({schemaVersion:version1,profiles:distinct(list(profile,1,8),x=>x.id),seeds:distinct(list((v,p)=>integer(v,p,1,4294967295),100,1000),x=>x),datasetSha256:sha256});
type Profile=ReturnType<typeof profile>;
type Campaign=ReturnType<typeof campaign>;
export const campaignHash=async(input:unknown)=>digest(campaign(input));
function checked(input:unknown):Campaign{
 const c=campaign(input);
 for(const p of c.profiles){
  if(p.objectives.some(g=>[g.minPositiveMarginRuns,g.minNegativeMarginRuns,g.maxLiquidations,g.minExpansionEligible].some(n=>n>c.seeds.length)||g.minPositiveMarginRuns+g.minNegativeMarginRuns>c.seeds.length))fail('impossible objective counts');
 }
 return c;
}
function freezeInput<T>(v:T):T{if(v!==null&&typeof v==='object'){for(const x of Object.values(v))freezeInput(x);Object.freeze(v);}return v;}
export async function prepareCampaign(input:unknown,trustedHash:unknown){
 const c=checked(input),hash=await campaignHash(c);
 if(hash!==sha256(trustedHash))fail('campaign identity mismatch');
 return {campaign:freezeInput(c),sha256:hash};
}
export type BoundRow={profileId:string;profileSha256:string;scenarioSha256:string;result:Result};
const caseFor=(index:number)=>CASES[index%CASES.length];
export async function runBoundScenario(c:Campaign,p:Profile,index:number,days:30|90,partition:'wide'|'narrow'='wide'):Promise<BoundRow>{
 if(!c.profiles.some(x=>x.id===p.id&&JSON.stringify(x)===JSON.stringify(p)))fail('profile outside campaign');
 const seed=c.seeds[integer(index,'seed index',0,c.seeds.length-1)],kind=caseFor(index);
 const override=p.caseOverrides.find(x=>x.kind===kind)??fail('missing scenario override');
 const profileSha256=await digest(p);
 const result=await runScenario(seed,days,kind,partition,override.overrides);
 if(result.datasetSha256!==c.datasetSha256||result.seed!==seed||result.days!==days||result.kind!==kind||result.metrics.simTimeS!==days*DAY)fail('runtime dataset or scenario mismatch');
 const scenarioSha256=await digest({profileSha256,seed,days,kind,policySha256:result.policySha256,datasetSha256:result.datasetSha256,configurationSha256:result.configurationSha256});
 return {profileId:p.id,profileSha256,scenarioSha256,result};
}
function median(xs:bigint[]){return xs.length?[...xs].sort((a,b)=>a<b?-1:a>b?1:0)[Math.ceil(xs.length/2)-1]:null;}
export async function summarizeBound(c:Campaign,p:Profile,rows:readonly BoundRow[],days:30|90){
 const selected=rows.filter(x=>x.profileId===p.id&&x.result.days===days),hash=await digest(p);
 if(selected.length!==c.seeds.length||new Set(selected.map(x=>x.result.seed)).size!==c.seeds.length)fail('incomplete or duplicate horizon coverage');
 const ordered=c.seeds.map((seed,i)=>{
  const row=selected.find(x=>x.result.seed===seed)??fail('missing seed');
  if(row.profileSha256!==hash||row.result.datasetSha256!==c.datasetSha256||row.result.kind!==caseFor(i)||row.result.metrics.simTimeS!==days*DAY||row.result.productionAccepted!==false||row.result.audits<1)fail('mismatched run identity');
  return row;
 });
 for(const row of ordered){const r=row.result;if(row.scenarioSha256!==await digest({profileSha256:hash,seed:r.seed,days,kind:r.kind,policySha256:r.policySha256,datasetSha256:r.datasetSha256,configurationSha256:r.configurationSha256}))fail('scenario digest mismatch');}
 const stats=summarize(ordered.map(x=>x.result),days),g=p.objectives.find(x=>x.days===days)??fail('missing horizon objective');
 const first=median(ordered.flatMap(x=>x.result.firstPositiveMarginS===null?[]:[BigInt(x.result.firstPositiveMarginS)]));
 const objectiveChecks={positiveMargin:stats.positiveMarginRuns>=g.minPositiveMarginRuns,negativeMargin:stats.negativeMarginRuns>=g.minNegativeMarginRuns,liquidations:stats.liquidations<=g.maxLiquidations,expansion:stats.expansionEligible>=g.minExpansionEligible,medianProfit:g.minMedianProfitMinor===null||BigInt(stats.profitMinor.median)>=BigInt(g.minMedianProfitMinor),firstProfit:g.maxFirstProfitMedianS===null||first!==null&&first<=BigInt(g.maxFirstProfitMedianS)};
 return {...stats,profileId:p.id,profileSha256:hash,firstPositiveMarginMedianS:first===null?null:String(first),firstProfitObservedRuns:ordered.filter(x=>x.result.firstPositiveMarginS!==null).length,objectiveChecks,withinSuppliedObjectives:Object.values(objectiveChecks).every(Boolean),productionAccepted:false as const};
}
// Matched seeds and case classes, no comparison of unrelated samples.
export function pairedSensitivity(a:readonly BoundRow[],b:readonly BoundRow[]){
 if(!a.length||a.length!==b.length)fail('unmatched sensitivity coverage');
 if(a.some(x=>x.profileId!==a[0].profileId||x.profileSha256!==a[0].profileSha256)||b.some(x=>x.profileId!==b[0].profileId||x.profileSha256!==b[0].profileSha256))fail('mixed sensitivity profile');
 const key=(x:BoundRow)=>x.result.days+':'+x.result.seed+':'+x.result.kind;
 const right=new Map(b.map(x=>[key(x),x]));
 if(right.size!==b.length||new Set(a.map(key)).size!==a.length)fail('duplicate sensitivity identity');
 const deltas=a.map(x=>{const y=right.get(key(x))??fail('unmatched sensitivity seed');if(x.result.datasetSha256!==y.result.datasetSha256)fail('different datasets');return {seed:x.result.seed,days:x.result.days,kind:x.result.kind,cashDeltaMinor:String(BigInt(y.result.metrics.cashMinor)-BigInt(x.result.metrics.cashMinor)),profitDeltaMinor:String(BigInt(y.result.metrics.profitMinor)-BigInt(x.result.metrics.profitMinor)),marginDeltaMinor:String(BigInt(y.result.metrics.operatingMarginMinor)-BigInt(x.result.metrics.operatingMarginMinor)),debtDeltaMinor:String(BigInt(y.result.metrics.debtMinor)-BigInt(x.result.metrics.debtMinor))};});
 return {from:a[0].profileId,to:b[0].profileId,matched:deltas.length,medianProfitDeltaMinor:String(median(deltas.map(x=>BigInt(x.profitDeltaMinor)))),deltas,productionAccepted:false as const};
}
export async function executeCampaign(input:unknown,trustedHash:unknown){
 const {campaign:c,sha256:hash}=await prepareCampaign(input,trustedHash),rows:BoundRow[]=[],failures:{profileId:string;days:number;seed:number;reason:string}[]=[];
 for(const p of c.profiles)for(const days of [30,90] as const)for(let i=0;i<c.seeds.length;i++){
  try{rows.push(await runBoundScenario(c,p,i,days));}catch(e){failures.push({profileId:p.id,days,seed:c.seeds[i],reason:String(e)});}
 }
 const summaries=[];for(const p of c.profiles)for(const days of [30,90] as const){if(!failures.some(f=>f.profileId===p.id&&f.days===days))summaries.push(await summarizeBound(c,p,rows,days));}
 const sensitivity=[];if(!failures.length)for(const p of c.profiles.slice(1))sensitivity.push(pairedSensitivity(rows.filter(x=>x.profileId===c.profiles[0].id),rows.filter(x=>x.profileId===p.id)));
 const report={schemaVersion:1,campaignSha256:hash,expectedRuns:c.profiles.length*c.seeds.length*2,completedRuns:rows.length,failures,summaries,sensitivity,rows,productionAccepted:false as const};
 return {...report,reportSha256:await digest(report)};
}
