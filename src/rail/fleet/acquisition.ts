// C26 pure R36/R26/R29 transaction candidates. Trusted host supplies actual
// authenticated fleet projection and owner-approved scenario policy. No second
// wallet, live roster mutation, automatic delivery, real-world ownership.
import {integer,minor,basisPoints,checkedAdd} from '../../domain/units';
import {object,list,distinct,id,sha256,enumeration,version1,record,refine} from '../../domain/validation';
import {digest,freezeResult} from '../routing';
import type {RailGraph} from '../graph';
import {prepareFleet,type FleetProjectionRow} from './index';
import {decodeInflationBook,resolveLockedPrice} from '../economy/company';
import {appendAcquiredTrain,decodeOperatingBook,operatingSnapshotHash,prepareLifecycleAction,inspectOperatingBook} from '../economy/operations';
import {inspectAccountingBook,accountingSnapshotHash,type AccountingSources} from '../economy/accounting';
import {evaluateSolvency,applyGovernedAccountingCommand} from '../economy/governance';
import {decodeDemandBook} from '../economy/demand';
const fail=(s:string):never=>{throw Error('C26: '+s);};
const positive=(v:unknown,p?:string)=>integer(v,p,1);
const modelRule=object({modelId:id,deliveryDelayS:integer,initialConditionBps:refine(basisPoints,x=>x>0,'positive condition'),residualMinor:minor,usefulLifeS:positive,service:object({intervalS:positive,repairThresholdBps:basisPoints,restoreToBps:basisPoints,scheduledCostMinor:minor,repairMinorPerBps:minor,scheduledDurationS:positive,repairBaseDurationS:positive,repairSecondsPerBps:integer})});
const purchasePolicy=object({policyId:id,companyId:id,graphSha256:sha256,catalogSha256:sha256,maxOwnedTrains:positive,starterModelIds:distinct(list(id,1,10000),x=>x),models:distinct(list(modelRule,1,10000),x=>x.modelId)});
const request=object({commandId:id,trainId:id,yardId:id,kind:enumeration(['starter','purchase']),expectedAccountingRevision:integer,expectedAccountingSha256:sha256,expectedOperatingRevision:integer,expectedOperatingSha256:sha256,expectedInflationRevision:integer,expectedFleetSha256:sha256,expectedPolicySha256:sha256,expectedQuoteSha256:sha256});
const quoteInput=object({schemaVersion:version1,catalogReference:(v:unknown)=>v,locked:(v:unknown)=>v,sha256});
function stationary(c:AccountingSources,rows:readonly FleetProjectionRow[]){
 if(decodeDemandBook(c.demand).trips.some(x=>x.status==='reserved')||rows.some(x=>x.tripId||x.inboundYardId||x.jobId))fail('finish active trips and services before roster replacement');
 const op=inspectOperatingBook(c.catalog,c.operations);
 if(op.workforce?.duties.some(x=>x.status==='assigned')||op.maintenance.some(x=>x.activeJob))fail('outstanding duty or service');
 if(op.trains.length!==rows.length||op.trains.some(x=>!rows.some(r=>r.trainId===x.trainId)))fail('fleet projection does not cover owned history');
}
export async function fleetAcquisitionBasis(graph:RailGraph,c:AccountingSources,config:unknown,rows:readonly FleetProjectionRow[],policyInput:unknown){
 const p=purchasePolicy(policyInput),fleet=prepareFleet(graph,p.companyId,config);
 if(p.graphSha256!==graph.graphSha256||p.catalogSha256!==c.catalog.sha256||p.companyId!==decodeOperatingBook(c.catalog,c.operations).companyId)fail('acquisition policy identity mismatch');
 p.models.sort((a,b)=>a.modelId.localeCompare(b.modelId));p.starterModelIds.sort();
 return freezeResult({policy:p,policySha256:await digest(p),fleetSha256:await digest({config:fleet.config,rows:[...rows].sort((a,b)=>a.trainId.localeCompare(b.trainId))})});
}
/** Purchase is recognized only at delivery handoff (no prepaid or guaranteed
 * order, no automatic scheduler event). Lock expiry is exclusive. Price and
 * train basis come from existing C21/C17 authority, not the UI request. */
export async function prepareFleetAcquisition(graph:RailGraph,input:unknown,c:AccountingSources,inflationInput:unknown,config:unknown,trustedRows:readonly FleetProjectionRow[],policyInput:unknown,governance:unknown,trustedQuote:unknown,cmd:unknown){
 const q=request(cmd),quote=quoteInput(trustedQuote),basis=await fleetAcquisitionBasis(graph,c,config,trustedRows,policyInput),p=basis.policy;
 const s=decodeOperatingBook(c.catalog,c.operations),inflation=decodeInflationBook(inflationInput),v=await inspectAccountingBook(input,c),at=v.liquidityView.simTimeS;
 if(q.expectedAccountingRevision!==v.revision||q.expectedAccountingSha256!==await accountingSnapshotHash(input,c)||q.expectedOperatingRevision!==s.revision||q.expectedOperatingSha256!==await operatingSnapshotHash(c.catalog,s)||q.expectedInflationRevision!==inflation.revision||q.expectedFleetSha256!==basis.fleetSha256||q.expectedPolicySha256!==basis.policySha256)fail('STALE_FLEET_ACQUISITION');
 if(!s.policy.lifecycle)fail('explicit acquisition lifecycle required');
 stationary(c,trustedRows);
 if((await evaluateSolvency(input,c,governance)).stage!=='HEALTHY')fail('acquisition requires healthy company');
 if(v.pending.assets||v.pending.operations||v.pending.trips.length||v.pending.energyLots.length||v.pending.energyReservations.length||v.pending.incentives||v.pending.marketFees?.length||v.pending.equityIssues?.length||v.pending.routeFees?.length)fail('unreconciled acquisition sources');
 const model=c.catalog.resolve(quote.catalogReference),ref=c.catalog.reference(model.model.id),locked=resolveLockedPrice(inflation,record(quote.locked,'lock').contractId,at);
 if(locked.regionId!==graph.regionId||locked.baseMinor!==model.model.purchasePriceMinor||q.expectedQuoteSha256!==quote.sha256||await digest({schemaVersion:1,catalogReference:ref,locked})!==quote.sha256)fail('acquisition quote mismatch');
 const terms=p.models.find(x=>x.modelId===model.model.id)??fail('model not available for acquisition');
 if(q.kind==='starter'&&(!p.starterModelIds.includes(model.model.id)||s.opening.length!==0))fail('starter only for an empty approved roster');
 if(at<checkedAdd(locked.issuedAtSimS,terms.deliveryDelayS))fail('train not ready for delivery');
 if(BigInt(locked.priceMinor)>BigInt(v.liquidityView.availableCashMinor)||BigInt(terms.residualMinor)>BigInt(locked.priceMinor))fail('unaffordable acquisition or invalid residual');
 const active=inspectOperatingBook(c.catalog,s).maintenance.filter(x=>x.asset?.disposedAtSimS===null).length;
 if(active>=p.maxOwnedTrains)fail('owned fleet capacity exhausted');
 const placement=prepareFleet(graph,p.companyId,config).planRosterAddition(trustedRows.map(x=>({...x})),q.trainId,q.yardId);
 const evidenceId='c26:lock:'+await digest({policyId:locked.policyId,contractId:locked.contractId});
 const evidenceSha256=await digest({quoteSha256:quote.sha256,policySha256:basis.policySha256,trainId:q.trainId,placement:placement.placement,atSimS:at});
 const operations=await appendAcquiredTrain(c.catalog,s,{expectedRevision:s.revision,expectedOperatingSha256:q.expectedOperatingSha256},{train:{id:q.trainId,companyId:p.companyId,modelId:model.model.id,state:'PARKED',conditionBps:terms.initialConditionBps,baseId:placement.placement.baseId,routeId:null},catalogReference:ref,acquiredAtSimS:at,ageAtAcquisitionS:0,odometerM:0},{type:'configure-maintenance',trainId:q.trainId,atSimS:at,service:terms.service,asset:{purchaseMinor:locked.priceMinor,residualMinor:terms.residualMinor,usefulLifeS:terms.usefulLifeS},evidence:{evidenceId,evidenceSha256,acquiredAtSimS:at,paidMinor:locked.priceMinor}});
 const ctx={...c,operations},posted=await applyGovernedAccountingCommand(input,ctx,governance,{expectedRevision:v.revision,expectedSources:{...v.sourceVersions,operations:operations.revision},commandId:q.commandId,action:{type:'acquire-asset',atSimS:at,trainId:q.trainId}});
 const after=await inspectAccountingBook(posted.accounting,ctx);
 if(after.pending.assets||BigInt(v.liquidityView.cashMinor)-BigInt(after.liquidityView.cashMinor)!==BigInt(locked.priceMinor))fail('acquisition accounting mismatch');
 const result={schemaVersion:1 as const,requiresRuntimeMigration:true as const,expectedAccountingSha256:q.expectedAccountingSha256,expectedOperatingSha256:q.expectedOperatingSha256,expectedFleetSha256:q.expectedFleetSha256,expectedInflationRevision:q.expectedInflationRevision,operations,accounting:posted.accounting,fleetConfig:placement.config,placement:placement.placement,paidMinor:locked.priceMinor,consumedEvidenceId:evidenceId};
 return freezeResult({...result,sha256:await digest(result)});
}
const lifecycleRequest=object({commandId:id,trainId:id,expectedAccountingRevision:integer,expectedAccountingSha256:sha256,expectedOperatingSha256:sha256,expectedFleetSha256:sha256,expectedDepotPolicySha256:sha256});
const depotPolicy=object({companyId:id,depots:distinct(list(object({depotId:id,yardId:id}),1,10000),x=>x.depotId)});
/** Bind C17 service or disposal candidate to actual R36 parked/servicing row.
 * Evidence and sale terms remain trusted external scenario inputs. R29 posts
 * service expense or disposal once; a caller must also commit matching fleet
 * history and scheduler events. Does not manufacture inspection evidence. */
export async function prepareParkedLifecycle(graph:RailGraph,input:unknown,c:AccountingSources,config:unknown,trustedRows:readonly FleetProjectionRow[],trustedDepotPolicy:unknown,governance:unknown,cmd:unknown,trustedEvent:unknown){
 const q=lifecycleRequest(cmd),p=depotPolicy(trustedDepotPolicy),fleet=prepareFleet(graph,p.companyId,config),s=decodeOperatingBook(c.catalog,c.operations),v=await inspectAccountingBook(input,c),at=v.liquidityView.simTimeS;
 const rows=[...trustedRows].sort((a,b)=>a.trainId.localeCompare(b.trainId));p.depots.sort((a,b)=>a.depotId.localeCompare(b.depotId));
 if(p.companyId!==s.companyId||q.expectedAccountingRevision!==v.revision||q.expectedAccountingSha256!==await accountingSnapshotHash(input,c)||q.expectedOperatingSha256!==await operatingSnapshotHash(c.catalog,s)||q.expectedFleetSha256!==await digest({config:fleet.config,rows})||q.expectedDepotPolicySha256!==await digest(p))fail('STALE_PARKED_LIFECYCLE');
 const row=rows.find(x=>x.trainId===q.trainId)??fail('unknown fleet train'),e=record(trustedEvent,'event'),evidence=record(e.evidence,'evidence');
 if(e.trainId!==q.trainId||e.atSimS!==at||row.tripId||row.inboundYardId||row.yardId===null)fail('train not cleared at owned yard');
 const y=fleet.yard(row.yardId!);if(row.nodeId!==y.nodeId)fail('train not at actual yard location');
 if(e.type==='service-start'||e.type==='service-complete'){
  if(!p.depots.some(x=>x.depotId===evidence.depotId&&x.yardId===row.yardId))fail('depot not bound to actual yard');
  if(e.type==='service-start'?(row.state!=='PARKED'||row.jobId!==null):(row.state!=='SERVICE'||row.jobId!==e.jobId))fail('invalid service fleet state');
 }else if(e.type==='dispose'){
  if(row.state!=='PARKED'||row.jobId||c.routes!==undefined&&record(c.routes,'routes').events===undefined)fail('invalid sale fleet state');
  // Route registry assignment is cleared by existing C24 authority first.
  if(c.routes!==undefined)fail('sale with route registry requires explicit unassignment integration');
 }else fail('unsupported parked lifecycle action');
 const candidate=await prepareLifecycleAction(c.catalog,s,{ledgerRevision:v.revision,availableCashMinor:v.liquidityView.availableCashMinor},{expectedRevision:s.revision,expectedOperatingSha256:q.expectedOperatingSha256},trustedEvent);
 const action=e.type==='service-start'?{type:'maintenance',atSimS:at,jobId:e.jobId}:e.type==='dispose'?{type:'disposal',atSimS:at,trainId:q.trainId}:{type:'advance',atSimS:at};
 const ctx={...c,operations:candidate.operating},posted=await applyGovernedAccountingCommand(input,ctx,governance,{expectedRevision:v.revision,expectedSources:{...v.sourceVersions,operations:candidate.operating.revision},commandId:q.commandId,action});
 return freezeResult({operations:candidate.operating,accounting:posted.accounting,receipt:candidate.receipt,requiresFleetHistoryCommit:true as const});
}
