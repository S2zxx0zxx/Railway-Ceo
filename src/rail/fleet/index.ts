import { integer } from '../../domain/units';
import { object, list, distinct, id, nullable, enumeration, version1 } from '../../domain/validation';
import { decodeBase, decodeYard } from '../../domain/models';
import type { RailGraph } from '../graph';
import { freezeResult } from '../routing';

const fail=(m:string):never=>{throw Error('R36: '+m);};
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const limit=(v:unknown,p='limit')=>integer(v,p,1,100000);
const opening=object({trainId:id,yardId:nullable(id)});
const relocation=object({templateId:id,yardId:id});
const cfgDecoder=object({schemaVersion:version1,bases:distinct(list(decodeBase,1,10000),x=>x.id),yards:distinct(list(decodeYard,1,10000),x=>x.id),anchors:distinct(list(object({baseId:id,nodeId:id}),1,10000),x=>x.baseId),opening:distinct(list(opening,1,10000),x=>x.trainId),relocations:distinct(list(relocation,0,10000),x=>x.templateId),maxHistory:limit});
export const fleetCommand=object({commandId:id,trainId:id,action:enumeration(['park','unpark','service']),yardId:nullable(id)});
export const fleetCompletion=object({trainId:id,jobId:id});
export const fleetRecord=object({commandId:id,trainId:id,kind:enumeration(['dispatch','close','park','unpark','service','complete']),atSimS:integer,tripId:nullable(id),yardId:nullable(id),jobId:nullable(id)});
export type FleetRecord=ReturnType<typeof fleetRecord>;
export type FleetProjectionRow=Readonly<Row>;
type Start={trainId:string;nodeId:string;state:string;baseId:string|null;routeId:string|null};
type Row={trainId:string;nodeId:string;state:string;yardId:string|null;inboundYardId:string|null;routeId:string|null;tripId:string|null;jobId:string|null};
type Trip={commandId:string;trainId:string;tripId:string;atSimS:number;origin:string;routeId:string;templateId:string};
type Closure={commandId:string;tripId:string;atSimS:number;nodeId:string;outcome:string};
type Job={jobId:string;trainId:string;startS:number;endS:number;completedAtSimS:number|null};

export function prepareFleet(graph:RailGraph,companyId:string,input:unknown){
  const config=cfgDecoder(input);
  for(const key of ['bases','yards','anchors','opening','relocations'] as const){
    // Canonical configuration order is independent of insertion order.
    const rows=config[key] as {id?:string;baseId?:string;trainId?:string;templateId?:string}[];
    rows.sort((a,b)=>order(a.id??a.baseId??a.trainId??a.templateId!,b.id??b.baseId??b.trainId??b.templateId!));
  }
  const bases=new Map(config.bases.map(b=>[b.id,b])),yards=new Map(config.yards.map(y=>[y.id,y])),anchors=new Map(config.anchors.map(a=>[a.baseId,a.nodeId]));
  const openingMap=new Map(config.opening.map(o=>[o.trainId,o]));
  const relocationMap=new Map(config.relocations.map(r=>[r.templateId,r.yardId]));
  if(config.anchors.length!==bases.size)fail('base anchor coverage');
  for(const b of config.bases){
    const node=anchors.get(b.id)??fail('base anchor missing');
    if(!graph.station(b.stationId).nodeIds.includes(node))fail('base is not located on its station anchor');
  }
  for(const y of config.yards)if(!bases.has(y.baseId))fail('yard base missing');
  function yard(key:string){
    const y=yards.get(key)??fail('unknown yard'),b=bases.get(y.baseId)!;
    if(b.companyId!==companyId)fail('base not owned by company');
    return {yard:y,base:b,nodeId:anchors.get(b.id)!};
  }
  for(const r of config.relocations)yard(r.yardId);
  const destination=(templateId:string)=>relocationMap.get(templateId)??null;
  function capacity(rows:readonly Row[],yardId:string,yardExtras?:Readonly<Record<string,number>>){
    const y=yard(yardId);let yardCount=0,baseCount=0;
    for(const r of rows){
      if(r.state==='OUT_OF_SERVICE')continue;
      const held=r.yardId??r.inboundYardId;
      if(held===null)continue;
      if(held===yardId)yardCount++;
      if(yards.get(held)?.baseId===y.base.id)baseCount++;
    }
    const yExtra=yardExtras?.[yardId]??0;
    let bExtra=0;
    if(yardExtras)for(const z of config.yards)if(z.baseId===y.base.id)bExtra+=yardExtras[z.id]??0;
    if(yardCount>=y.yard.capacity+yExtra)fail('yard capacity exhausted');
    if(baseCount>=y.base.capacity+bExtra)fail('base capacity exhausted');
    return y;
  }
  function project(starts:readonly Start[],history:readonly FleetRecord[],trips:readonly Trip[],closures:readonly Closure[],jobs:readonly Job[],dynamic?:{extra?:readonly {trainId:string;yardId:string;nodeId:string}[];retired?:readonly string[];liquidated?:ReadonlySet<string>;yardExtras?:Readonly<Record<string,number>>}){
    const extraCount=dynamic?.extra?.length??0;
    if(starts.length!==config.opening.length+extraCount||history.length>config.maxHistory)fail('fleet opening or history limit');
    const rows:Row[]=[],rowByTrain=new Map<string,Row>();
    const yardOcc=new Map<string,number>(),baseOcc=new Map<string,number>();
    const yardExtras=dynamic?.yardExtras;
    const baseExtras=new Map<string,number>();
    if(yardExtras)for(const z of config.yards)baseExtras.set(z.baseId,(baseExtras.get(z.baseId)??0)+(yardExtras[z.id]??0));
    const checkAndIncYard=(yardId:string)=>{
      const y=yard(yardId),yc=yardOcc.get(yardId)??0,bc=baseOcc.get(y.base.id)??0;
      if(yc>=y.yard.capacity+(yardExtras?.[yardId]??0))fail('yard capacity exhausted');
      if(bc>=y.base.capacity+(baseExtras.get(y.base.id)??0))fail('base capacity exhausted');
      yardOcc.set(yardId,yc+1);baseOcc.set(y.base.id,bc+1);
      return y;
    };
    const decYard=(yardId:string|null)=>{
      if(yardId===null)return;
      const bId=yards.get(yardId)?.baseId;
      yardOcc.set(yardId,(yardOcc.get(yardId)??1)-1);
      if(bId)baseOcc.set(bId,(baseOcc.get(bId)??1)-1);
    };
    const extraMap=new Map((dynamic?.extra??[]).map(e=>[e.trainId,e]));
    for(const x of [...starts].sort((a,b)=>order(a.trainId,b.trainId))){
      const init=openingMap.get(x.trainId)??extraMap.get(x.trainId)??fail('missing fleet opening');
      if(!['IDLE','ASSIGNED','PARKED','BLOCKED','OUT_OF_SERVICE'].includes(x.state))fail('unsupported opening train state');
      if(init.yardId!==null){
        const y=checkAndIncYard(init.yardId);
        if(x.state!=='PARKED'||x.nodeId!==y.nodeId||x.baseId!==y.base.id||x.routeId!==null)fail('opening parking mismatch');
      }else if(x.state==='PARKED'||x.baseId!==null)fail('unbound opening parking');
      const row:Row={trainId:x.trainId,nodeId:x.nodeId,state:x.state,yardId:init.yardId,inboundYardId:null,routeId:x.routeId,tripId:null,jobId:null};
      rows.push(row);rowByTrain.set(row.trainId,row);
    }
    const tripsByCmd=new Map<string,Trip>();for(const t of trips)tripsByCmd.set(t.commandId,t);
    const closuresByCmd=new Map<string,Closure>();for(const c of closures)closuresByCmd.set(c.commandId,c);
    const jobsById=new Map<string,Job>();for(const j of jobs)jobsById.set(j.jobId,j);
    const used=new Set<string>(),started=new Set<string>(),finished=new Set<string>(),serviceStarted=new Set<string>(),serviceFinished=new Set<string>();
    let previous=-1;
    for(const e of history){
      if(e.atSimS<previous||used.has(e.commandId))fail('fleet history order or duplicate command');
      previous=e.atSimS;used.add(e.commandId);
      const r=rowByTrain.get(e.trainId)??fail('unknown fleet train');
      if(e.kind==='dispatch'){
        const t=tripsByCmd.get(e.commandId)??fail('missing dispatch evidence');
        if(t.tripId!==e.tripId)fail('missing dispatch evidence');
        if(t.trainId!==r.trainId||t.atSimS!==e.atSimS||t.origin!==r.nodeId||r.tripId||r.jobId||!['IDLE','ASSIGNED'].includes(r.state)||r.yardId!==null||e.jobId!==null||e.yardId!==destination(t.templateId)||started.has(t.tripId))fail('invalid fleet dispatch');
        if(e.yardId!==null)checkAndIncYard(e.yardId);
        r.inboundYardId=e.yardId;r.tripId=t.tripId;r.routeId=t.routeId;r.state='RESERVED';started.add(t.tripId);
      }else if(e.kind==='close'){
        const c=closuresByCmd.get(e.commandId)??fail('missing terminal evidence');
        if(c.tripId!==e.tripId)fail('missing terminal evidence');
        if(r.tripId!==c.tripId||c.atSimS!==e.atSimS||finished.has(c.tripId)||e.jobId!==null)fail('invalid terminal fleet transition');
        const dest=r.inboundYardId;
        if(e.yardId!==(c.outcome==='settled'?dest:null))fail('terminal yard mismatch');
        if(e.yardId!==null&&yard(e.yardId).nodeId!==c.nodeId)fail('relocation did not reach authorized base');
        if(e.yardId===null&&dest!==null)decYard(dest);
        r.nodeId=c.nodeId;r.state=e.yardId===null?'IDLE':'PARKED';r.yardId=e.yardId;r.inboundYardId=null;r.tripId=null;r.routeId=null;finished.add(c.tripId);
      }else{
        if(r.tripId||r.inboundYardId||e.tripId!==null)fail('train active or inbound');
        if(e.kind==='park'){
          if(!['IDLE','ASSIGNED'].includes(r.state)||r.yardId!==null||r.jobId||e.yardId===null||e.jobId!==null)fail('invalid parking transition');
          const y=checkAndIncYard(e.yardId??fail('yard required'));if(r.nodeId!==y.nodeId)fail('parking requires actual base location');
          r.yardId=e.yardId;r.state='PARKED';r.routeId=null;
        }else if(e.kind==='unpark'){
          if(r.state!=='PARKED'||r.yardId===null||r.jobId||e.yardId!==null||e.jobId!==null)fail('invalid unpark transition');
          decYard(r.yardId);
          r.yardId=null;r.state='IDLE';r.routeId=null;
        }else if(e.kind==='service'){
          const j=(e.jobId?jobsById.get(e.jobId):undefined)??fail('missing service evidence');
          if(r.state!=='PARKED'||r.yardId===null||r.jobId||e.yardId!==r.yardId||j.trainId!==r.trainId||j.startS!==e.atSimS||serviceStarted.has(j.jobId))fail('invalid service transition');
          r.state='SERVICE';r.jobId=j.jobId;serviceStarted.add(j.jobId);
        }else{
          const j=(e.jobId?jobsById.get(e.jobId):undefined)??fail('missing completion evidence');
          if(r.state!=='SERVICE'||r.jobId!==j.jobId||e.yardId!==r.yardId||j.trainId!==r.trainId||j.endS!==e.atSimS||j.completedAtSimS!==e.atSimS||serviceFinished.has(j.jobId))fail('invalid service completion');
          r.state='PARKED';r.jobId=null;serviceFinished.add(j.jobId);
        }
      }
    }
    let finishedJobs=0;for(const j of jobs)if(j.completedAtSimS!==null)finishedJobs++;
    if(started.size!==trips.length||finished.size!==closures.length||serviceStarted.size!==jobs.length||serviceFinished.size!==finishedJobs)fail('missing fleet transition evidence');
    if(dynamic?.retired){
      for(const tid of dynamic.retired){
        const r=rowByTrain.get(tid);
        if(!r||r.tripId||r.jobId||r.inboundYardId)return fail('invalid retired train state');
        if(r.state==='PARKED'&&r.yardId!==null)decYard(r.yardId);
        else if(!dynamic.liquidated?.has(tid)||r.yardId!==null||!['IDLE','ASSIGNED'].includes(r.state))return fail('invalid retired train state');
        r.yardId=null;r.state='OUT_OF_SERVICE';r.routeId=null;
      }
    }
    return freezeResult(rows);
  }
  /** A future configuration candidate, not a replacement of an active
   * scheduler. Uses existing owned-yard and aggregate capacity authority. */
  function planRosterAddition(rows:readonly Row[],trainIdInput:unknown,yardIdInput:unknown){
    const trainId=id(trainIdInput),yardId=id(yardIdInput);
    if(config.opening.some(x=>x.trainId===trainId)||rows.some(x=>x.trainId===trainId))fail('duplicate train acquisition');
    if(rows.length!==config.opening.length||config.opening.some(x=>!rows.some(r=>r.trainId===x.trainId)))fail('fleet projection coverage mismatch');
    const y=capacity(rows,yardId);
    const next=prepareFleet(graph,companyId,{...config,opening:[...config.opening,{trainId,yardId}]});
    return freezeResult({config:next.config,placement:{trainId,yardId,baseId:y.base.id,nodeId:y.nodeId,state:'PARKED' as const}});
  }
  return Object.freeze({config:freezeResult(config),yard,capacity,destination,project,planRosterAddition});
}
