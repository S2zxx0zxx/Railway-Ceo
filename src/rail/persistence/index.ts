import {beginRailwayProfile} from '../profiling';
import Dexie,{type Table} from 'dexie';
import {integer,checkedAdd} from '../../domain/units';
import {object,list,distinct,id,sha256,nullable,enumeration,record,text} from '../../domain/validation';
import type {prepareDispatch,DispatchSnapshot} from '../dispatch';
import {anchorClock,observeClock,checkClock,decodeOfflinePolicy,decodeOfflineClock,catchupInput,AUTO_SETTLEMENT_PREFIX,type OfflineClock,type OfflinePolicy} from '../offline';

import {runCatchupBatch,pending} from '../offline/batch';
import {achievementReceipts,projectAchievements,claimAchievement} from '../progression';

type Runtime=Awaited<ReturnType<typeof prepareDispatch>>;
type Controller=Awaited<ReturnType<Runtime['open']>>;
const fail=(s:string):never=>{throw Error('R39: '+s);};
const pos=(v:unknown,p='positive')=>integer(v,p,1);
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const bytes=(s:string)=>new TextEncoder().encode(s);
function authenticatedBytes(s:string){
  const encoded=bytes(s);
  // TextEncoder otherwise silently replaces lone UTF-16 surrogates, allowing
  // distinct JavaScript payload strings to share the same authenticated bytes.
  if(new TextDecoder('utf-8',{fatal:true}).decode(encoded)!==s)fail('invalid UTF-8 authenticated text');
  return encoded;
}
const raw=(v:unknown)=>v;
const dbName='railway-ceo-save-v1';
const kinds=['quote','dispatch','bulk','settle','cancel','fleet','advance','catchup','finance','achievement','licensed-route','commercial-series'] as const;
const kind=enumeration(kinds);
const request=object({requestId:id,kind,input:raw});
type Request=ReturnType<typeof request>;
const journalRow=object({requestId:id,kind,payload:text(1000000),committedRevision:pos,result:raw});
type Journal=ReturnType<typeof journalRow>;
type Limits={maxJournalEntries:number;maxBytes:number};
const limitDecoder=object({maxJournalEntries:(v,p)=>integer(v,p,1,100000),maxBytes:(v,p)=>integer(v,p,1024,64000000)});
const headDecoder=object({companyId:id,revision:pos,tag:sha256});
type Head=ReturnType<typeof headDecoder>;
const sealDecoder=object({payload:text(64000000),tag:sha256});
export type SealedRailwaySave=ReturnType<typeof sealDecoder>;
type Slot={key:string;seal:SealedRailwaySave};
type KeyRow={companyId:string;key:CryptoKey};
type Body={format:'railway-ceo-save';schemaVersion:2;companyId:string;configurationSha256:string;revision:number;previousTag:string|null;limits:Limits;snapshot:unknown;quotes:unknown;journal:Journal[]};
type OldBody=Omit<Body,'schemaVersion'|'previousTag'>&{schemaVersion:1};
type ClockBody=Omit<Body,'schemaVersion'>&{schemaVersion:3;clock:OfflineClock};
// C29: explicit archive checkpoint, with the same authenticated head authority.
const ARCHIVE_ROWS=512, MAX_HISTORY_ROWS=100000, MAX_ARCHIVE_BYTES=64000000;
const archiveRef=object({sha256,count:(v,p)=>integer(v,p,1,ARCHIVE_ROWS),byteLength:(v,p)=>integer(v,p,1,MAX_ARCHIVE_BYTES),firstRevision:pos,lastRevision:pos});
type ArchiveRef=ReturnType<typeof archiveRef>;
type ArchiveRow={key:string;payload:string};
const archiveRowDecoder=object({key:text(300),payload:text(MAX_ARCHIVE_BYTES)});
const checkpointBundleDecoder=object({seal:sealDecoder,archives:distinct(list(archiveRowDecoder,0,MAX_HISTORY_ROWS),r=>r.key)});
type ArchiveBody=Omit<Body,'schemaVersion'>&{schemaVersion:4;clock:OfflineClock|null;archives:ArchiveRef[]};
type SaveBody=Body|OldBody|ClockBody|ArchiveBody;
type CurrentBody=Body|ClockBody|ArchiveBody;
const clockOf=(b:SaveBody)=>b.schemaVersion===3?b.clock:b.schemaVersion===4?b.clock??undefined:undefined;
const bodyShape={format:enumeration(['railway-ceo-save']),companyId:id,configurationSha256:sha256,revision:pos,limits:limitDecoder,snapshot:raw,quotes:raw,journal:distinct(list(journalRow,0,100000),r=>r.requestId)};
const v1=object({...bodyShape,schemaVersion:(v:unknown)=>v===1?1 as const:fail('unsupported legacy schema')});
const v2=object({...bodyShape,schemaVersion:(v:unknown)=>v===2?2 as const:fail('unsupported schema'),previousTag:nullable(sha256)});
const v3=object({...bodyShape,schemaVersion:(v:unknown)=>v===3?3 as const:fail('unsupported clock schema'),previousTag:nullable(sha256),clock:decodeOfflineClock});
const v4=object({...bodyShape,schemaVersion:(v:unknown)=>v===4?4 as const:fail('unsupported archive schema'),previousTag:nullable(sha256),clock:nullable(decodeOfflineClock),archives:distinct(list(archiveRef,0,MAX_HISTORY_ROWS),r=>r.sha256)});
const archiveSegment=object({companyId:id,configurationSha256:sha256,rows:list(journalRow,1,ARCHIVE_ROWS)});
const archiveDigest=async(payload:string)=>hex(await crypto.subtle.digest('SHA-256',authenticatedBytes(payload)));
const verifiedJournalRows=new WeakSet<object>();
function freezeEvidence<T>(value:T):T{if(value&&typeof value==='object'){for(const child of Object.values(value))freezeEvidence(child);Object.freeze(value);}return value;}
function verifyJournalRows(rows:readonly Journal[],revision:number){
  let previous=0;const ids=new Set<string>();
  for(const r of rows){
    if(r.committedRevision<=previous||r.committedRevision>revision||ids.has(r.requestId))fail('invalid journal order or duplicate ID');
    if(!verifiedJournalRows.has(r)){
      const parsed=JSON.parse(r.payload);if(fingerprint(parsed)!==r.payload)fail('invalid journal fingerprint');
      canonical(r.result);freezeEvidence(r);verifiedJournalRows.add(r);
    }
    previous=r.committedRevision;ids.add(r.requestId);
  }
  achievementReceipts(rows);
}
function verifyArchiveManifest(refs:readonly ArchiveRef[],tail:readonly Journal[],revision:number){
  let previous=0,count=tail.length,total=0;
  for(const ref of refs){
    if(ref.firstRevision<=previous||ref.lastRevision<ref.firstRevision||ref.lastRevision>=revision||ref.count>ref.lastRevision-ref.firstRevision+1)fail('invalid archive revision order');
    previous=ref.lastRevision;count+=ref.count;total+=ref.byteLength;
    if(count>MAX_HISTORY_ROWS||total>MAX_ARCHIVE_BYTES)fail('archive history limit; preserve existing history');
  }
  if(tail.length&&tail[0].committedRevision<=previous)fail('archive overlaps active journal');
}
function canonical(v:unknown,depth=0):unknown{
  if(depth>128)fail('JSON nesting');
  if(v===null||typeof v==='string'||typeof v==='boolean')return v;
  if(typeof v==='number'){if(!Number.isFinite(v)||Object.is(v,-0)||(Number.isInteger(v)&&!Number.isSafeInteger(v)))fail('invalid JSON number');return v;}
  if(Array.isArray(v))return list(x=>canonical(x,depth+1))(v);
  const r=record(v,'R39 JSON');return Object.fromEntries(Object.keys(r).sort().map(k=>[k,canonical(r[k],depth+1)]));
}
const fingerprint=(v:unknown)=>JSON.stringify(canonical(v));
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function validKey(k:CryptoKey){
  if(!k||k.type!=='secret'||k.extractable||k.algorithm.name!=='HMAC'||(k.algorithm as HmacKeyAlgorithm).hash.name!=='SHA-256'||(k.algorithm as HmacKeyAlgorithm).length!==256||k.usages.length!==2||!k.usages.includes('sign')||!k.usages.includes('verify'))fail('missing or invalid installation key');
  return k;
}
export async function createRailwaySaveKey(){return crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign','verify']);}
export async function sealRailwaySave(body:SaveBody,key:CryptoKey):Promise<SealedRailwaySave>{
  const payload=JSON.stringify(body);
  if(bytes(payload).length>body.limits.maxBytes)fail('save size limit; export/reconcile before continuing');
  return {payload,tag:hex(await crypto.subtle.sign('HMAC',validKey(key),bytes(payload)))};
}
export async function decodeRailwaySave(input:unknown,key:CryptoKey,limits:Limits){
  const s=sealDecoder(input);
  const payloadBytes=authenticatedBytes(s.payload);
  if(payloadBytes.length>limits.maxBytes)fail('save size limit');
  const sig=Uint8Array.from(s.tag.match(/../g)!,x=>parseInt(x,16));
  if(!await crypto.subtle.verify('HMAC',validKey(key),sig,payloadBytes))fail('save authentication failed');
  const raw=JSON.parse(s.payload),version=record(raw,'save').schemaVersion;
  const b:SaveBody=version===1?v1(raw):version===2?v2(raw):version===3?v3(raw):version===4?v4(raw):fail('unsupported schema');
  if(!same(b.limits,limits)||b.journal.length>limits.maxJournalEntries)fail('save limits mismatch');
  verifyJournalRows(b.journal,b.revision);
  if(b.schemaVersion===4)verifyArchiveManifest(b.archives,b.journal,b.revision);
  if(b.schemaVersion!==1&&((b.revision===1)!==(b.previousTag===null)))fail('invalid previous commit link');
  return b;
}
class RailwayDB extends Dexie {
  heads!:Table<Head,string>;
  slots!:Table<Slot,string>;
  keys!:Table<KeyRow,string>;
  archives!:Table<ArchiveRow,string>;
  constructor(name:string){super(name);this.version(1).stores({heads:'companyId',slots:'key',keys:'companyId'});this.version(2).stores({heads:'companyId',slots:'key',keys:'companyId',archives:'key'});}
}
type Read={head:Head|undefined;active:Slot|undefined;mirror:Slot|undefined;key:KeyRow|undefined};
type View={revision:number;tag:string;snapshot:DispatchSnapshot;recoveryRequired:boolean;clock?:OfflineClock;catchupPending?:boolean;journalCheckpointRequired?:boolean};
type Loaded={read:Read;body:SaveBody;seal:SealedRailwaySave;controller:Controller;view:View;history:Journal[];lookup:(id:string)=>Journal|undefined};
const cursor=object({revision:pos,tag:sha256});
/** One authoritative railway namespace, not the manufacturing game's legacy DB.
 * Every proposal is computed with an isolated R34/R35/R36 controller outside IDB.
 * Only a read/write CAS transaction can publish it. Non-extractable local HMAC
 * detects untrusted imports and corruption, not a compromised same-origin script
 * or a full old database rollback. No remote anti-cheat claim. */
// Private launch must detect existing records even when the original company
// name/configuration is missing. A per-company probe can mistake them for a
// fresh install. Never enumerate or expose save payloads from this check.
export async function hasRailwaySaveRecords(databaseName:string):Promise<boolean>{
  const db=new RailwayDB(databaseName);
  try {
    return await db.transaction('r',db.heads,db.slots,db.keys,db.archives,async()=>{
      const counts=await Promise.all([db.heads.count(),db.slots.count(),db.keys.count(),db.archives.count()]);
      return counts.some(count=>count>0);
    });
  } finally { db.close(); }
}

export function createRailwayStore(runtime:Runtime,limitsInput:unknown,options:{databaseName?:string;offlinePolicy?:unknown}={}){
  const limits=limitDecoder(limitsInput),companyId=id(runtime.companyId),configurationSha256=sha256(runtime.configurationSha256);
  const offline=options.offlinePolicy===undefined?null:decodeOfflinePolicy(options.offlinePolicy);
  if(offline?.autoSettleArrivals&&!runtime.supportsLifecycle)fail('automatic settlement requires R35 lifecycle');
  const db=new RailwayDB(options.databaseName??dbName),slot=(s:'active'|'mirror')=>companyId+':'+s;
  async function read():Promise<Read>{
    const finishProfile=beginRailwayProfile('persistence.idbRead');
    try {
    return await db.transaction('r',db.heads,db.slots,db.keys,async()=>({head:await db.heads.get(companyId),active:await db.slots.get(slot('active')),mirror:await db.slots.get(slot('mirror')),key:await db.keys.get(companyId)}));
    } finally { finishProfile(); }
  }
  function checkHead(r:Read){if(!r.head||!r.key||r.key.companyId!==companyId)fail('no trusted save head or installation key');const h=headDecoder(r.head);if(h.companyId!==companyId)fail('wrong company head');return {head:h,key:validKey((r.key??fail('missing installation key')).key)};}
  const archiveKey=(hash:string)=>companyId+':'+hash;
  // Only exact bytes previously hashed and decoded in this store may reuse
  // validation. Every load still reads ALL referenced archive rows; corruption
  // or replacement cannot hide behind a head/revision cache.
  const archiveEvidence=new Map<string,{payload:string;byteLength:number;segment:ReturnType<typeof archiveSegment>}>();let archiveEvidenceBytes=0;
  let prefix:{identity:string;rows:Journal[];ids:Map<string,Journal>;lastRevision:number;achievements:Journal[]}|undefined;
  async function historyFor(body:SaveBody,supplied?:ReadonlyMap<string,ArchiveRow>){
    if(body.schemaVersion!==4){if(supplied?.size)fail('unexpected archives for legacy save');return {history:body.journal,lookup:(id:string)=>body.journal.find(r=>r.requestId===id)};}
    if(supplied&&supplied.size!==body.archives.length)fail('archive bundle count mismatch');
    const stored=supplied?body.archives.map(ref=>supplied.get(archiveKey(ref.sha256))):await db.archives.bulkGet(body.archives.map(ref=>archiveKey(ref.sha256)));
    const segments:ReturnType<typeof archiveSegment>[]=[];
    for(let i=0;i<body.archives.length;i++){
      const ref=body.archives[i],row=stored[i];
      if(!row||row.key!==archiveKey(ref.sha256)||typeof row.payload!=='string')fail('missing or corrupt journal archive');
      const old=archiveEvidence.get(ref.sha256);let segment:ReturnType<typeof archiveSegment>;
      if(old&&old.payload===row!.payload){segment=old.segment;const end=beginRailwayProfile('persistence.archiveEvidenceReuse');end();}
      else{
        if(bytes(row!.payload).length!==ref.byteLength||await archiveDigest(row!.payload)!==ref.sha256)fail('missing or corrupt journal archive');
        segment=archiveSegment(JSON.parse(row!.payload));verifyJournalRows(segment.rows,body.revision);
        const size=bytes(row!.payload).length;
        if(size<=MAX_ARCHIVE_BYTES){
          if(old)archiveEvidenceBytes-=old.byteLength;
          archiveEvidence.set(ref.sha256,{payload:row!.payload,byteLength:size,segment:freezeEvidence(segment)});archiveEvidenceBytes+=size;
          while(archiveEvidenceBytes>MAX_ARCHIVE_BYTES){const key=archiveEvidence.keys().next().value!;archiveEvidenceBytes-=archiveEvidence.get(key)!.byteLength;archiveEvidence.delete(key);}
        }
      }
      if(segment.companyId!==companyId||segment.configurationSha256!==configurationSha256||segment.rows.length!==ref.count||segment.rows[0].committedRevision!==ref.firstRevision||segment.rows[segment.rows.length-1].committedRevision!==ref.lastRevision)fail('archive identity mismatch');
      // ref.byteLength also remains bound on exact-byte cache hits.
      if(old&&old.payload===row!.payload&&old.byteLength!==ref.byteLength)fail('archive identity mismatch');
      segments.push(segment);
    }
    const identity=JSON.stringify(body.archives);
    if(!prefix||prefix.identity!==identity){
      const rows=segments.flatMap(s=>s.rows);verifyJournalRows(rows,body.revision);
      prefix={identity,rows,ids:new Map(rows.map(r=>[r.requestId,r])),lastRevision:rows.at(-1)?.committedRevision??0,achievements:rows.filter(r=>r.kind==='achievement')};
    }
    const verified=prefix,tail=new Map<string,Journal>();
    verifyJournalRows(body.journal,body.revision);
    for(const r of body.journal){if(r.committedRevision<=verified.lastRevision||verified.ids.has(r.requestId))fail('invalid journal order or duplicate ID');tail.set(r.requestId,r);}
    achievementReceipts([...verified.achievements,...body.journal]);
    return {history:[...verified.rows,...body.journal],lookup:(id:string)=>tail.get(id)??verified.ids.get(id)};
  }
  async function decode(r:Read,s:unknown,supplied?:ReadonlyMap<string,ArchiveRow>){
    const finishProfile=beginRailwayProfile('persistence.decode');
    try {
    const {head,key}=checkHead(r),seal=sealDecoder(s);
    if(seal.tag!==head.tag)fail('not latest committed save');
    const body=await decodeRailwaySave(seal,key,limits);
    if(body.companyId!==companyId||body.configurationSha256!==configurationSha256||body.revision!==head.revision)fail('save identity or revision mismatch');
    const controller=await runtime.openPersisted(body.snapshot,body.quotes);
    const clock=clockOf(body),{history,lookup}=await historyFor(body,supplied);
    if(clock){if(!offline)fail('offline clock policy required');checkClock(clock,offline,controller.snapshot().simTimeS);}
    if(history.some(r=>r.kind==='achievement')){const f=await controller.inspectFinance();projectAchievements(f.governance.missions,history,f.governance.policySha256,f.simTimeS);}
    // A committed dispatch/terminal/fleet result is bound by the actual domain
    // history; the durable wrapper journal adds identity for quote/bulk/advance.
    return {body,seal,controller,history,lookup};
    } finally { finishProfile(); }
  }
  const viewFor=(body:SaveBody,seal:SealedRailwaySave,c:Controller,recoveryRequired=false):View=>({revision:body.revision,tag:seal.tag,snapshot:c.snapshot(),recoveryRequired,...((body.journal.length>=limits.maxJournalEntries||(body.journal.length>0&&seal.payload.length>=Math.floor(limits.maxBytes*3/4)))?{journalCheckpointRequired:true}:{}),...(clockOf(body)?{clock:structuredClone(clockOf(body)!),catchupPending:pending(c,clockOf(body)!)}:{})});
  async function load(r:Read):Promise<Loaded>{
    const finishProfile=beginRailwayProfile('persistence.load');
    try {
    checkHead(r);
    let active:Awaited<ReturnType<typeof decode>>|undefined,mirror:Awaited<ReturnType<typeof decode>>|undefined;
    try{if(r.active?.key===slot('active'))active=await decode(r,r.active.seal);}catch{/* explicit mirror recovery, never older history */}
    try{if(r.mirror?.key===slot('mirror'))mirror=active&&same(active.seal,r.mirror.seal)?active:await decode(r,r.mirror.seal);}catch{/* explicit mirror repair */}
    const x=active??mirror??fail('no valid latest copy; authenticated export required');
    if(active&&mirror&&!same(active.seal,mirror.seal))fail('divergent authenticated latest copies');
    return {read:r,...x,view:viewFor(x.body,x.seal,x.controller,!active||!mirror)};
    } finally { finishProfile(); }
  }
  function checkExpected(v:View,e:unknown){const c=cursor(e);if(c.revision!==v.revision||c.tag!==v.tag)fail('STALE_DURABLE_REVISION');}
  async function checkCurrentKey(row:KeyRow|undefined,seal:SealedRailwaySave){
    const current=row??fail('STALE_DURABLE_AUTHENTICATION_KEY');
    if(current.companyId!==companyId)fail('STALE_DURABLE_AUTHENTICATION_KEY');
    const signature=Uint8Array.from(seal.tag.match(/../g)!,x=>parseInt(x,16));
    // CryptoKey objects are structured-cloned by IDB; reference/JSON equality
    // cannot compare their secret material. Keep this verification inside the
    // publication transaction so replacement cannot race the final writes.
    const matches=await Dexie.waitFor(crypto.subtle.verify('HMAC',validKey(current.key),signature,bytes(seal.payload)));
    if(!matches)fail('STALE_DURABLE_AUTHENTICATION_KEY');
  }
  async function publish(before:Read,body:CurrentBody,seal:SealedRailwaySave,archives:ArchiveRow[]=[]){
    const finishProfile=beginRailwayProfile('persistence.publish');
    try {
    await db.transaction('rw',db.heads,db.slots,db.keys,db.archives,async()=>{
      const h=await db.heads.get(companyId),a=await db.slots.get(slot('active')),m=await db.slots.get(slot('mirror')),k=await db.keys.get(companyId);
      if(!k||!same(h,before.head)||!same(a,before.active)||!same(m,before.mirror))fail('STALE_DURABLE_REVISION');
      await checkCurrentKey(k,seal);
      if(archives.length)await db.archives.bulkAdd(archives);
      await db.slots.put({key:slot('active'),seal});
      await db.slots.put({key:slot('mirror'),seal});
      await db.heads.put({companyId,revision:body.revision,tag:seal.tag});
    });
    } finally { finishProfile(); }
  }
  const bodyFor=(l:Loaded,snapshot:unknown,quotes:unknown,journal:Journal[],clock?:OfflineClock):CurrentBody=>{
    const base:Body={format:'railway-ceo-save',schemaVersion:2,companyId,configurationSha256,revision:checkedAdd(l.body.revision,1),previousTag:l.seal.tag,limits,snapshot,quotes,journal};
    const current=clock??clockOf(l.body);
    if(l.body.schemaVersion===4)return {...base,schemaVersion:4,clock:current??null,archives:l.body.archives};
    return current?{...base,schemaVersion:3,clock:current}:base;
  };
  async function recoveryCursor(){const {head}=checkHead(await read());return {revision:head.revision,tag:head.tag};}
  async function presence(){const r=await read();return !r.head&&!r.active&&!r.mirror&&!r.key?'absent' as const:r.head&&r.key&&(r.active||r.mirror)?'present' as const:'incomplete' as const;}
  async function initialize(start:unknown,seed:unknown,opening:unknown):Promise<View>{
    const finishProfile=beginRailwayProfile('persistence.initialize');
    try {
    const c=await runtime.initialize(start,seed,opening),key=await createRailwaySaveKey();
    const body:Body={format:'railway-ceo-save',schemaVersion:2,companyId,configurationSha256,revision:1,previousTag:null,limits,snapshot:c.snapshot(),quotes:[],journal:[]};
    const seal=await sealRailwaySave(body,key);
    await db.transaction('rw',db.heads,db.slots,db.keys,async()=>{
      if(await db.heads.get(companyId)||await db.keys.get(companyId)||await db.slots.get(slot('active'))||await db.slots.get(slot('mirror')))fail('save already exists or incomplete initialization');
      await db.keys.add({companyId,key});
      await db.slots.add({key:slot('active'),seal});
      await db.slots.add({key:slot('mirror'),seal});
      await db.heads.add({companyId,revision:1,tag:seal.tag});
    });
    return {revision:1,tag:seal.tag,snapshot:c.snapshot(),recoveryRequired:false};
    } finally { finishProfile(); }
  }
  async function open():Promise<View>{
    const l=await load(await read());
    if(l.body.schemaVersion===1&&!l.view.recoveryRequired){
      const body=bodyFor(l,l.body.snapshot,l.body.quotes,l.body.journal),seal=await sealRailwaySave(body,l.read.key!.key);
      await publish(l.read,body,seal);
      return {revision:body.revision,tag:seal.tag,snapshot:l.controller.snapshot(),recoveryRequired:false};
    }
    return l.view;
  }
  // Read one authenticated durable head and its projections; never publish a candidate.
  async function management(){
    const l=await load(await read());
    return {view:l.view,management:await l.controller.inspectManagement()};
  }
  async function progressionView(){
    const l=await load(await read()),f=await l.controller.inspectFinance();
    return {view:l.view,companyId:f.companyId,missions:projectAchievements(f.governance.missions,l.history,f.governance.policySha256,f.simTimeS).map(m=>{const reward=f.governancePolicy.progression?.rewards.find(r=>r.milestoneId===m.id),claimed=!!f.governance.progression?.claimedMilestones.includes(m.id);return {...m,points:reward?.points??null,rewardClaimed:claimed,claimable:reward?m.completed&&!claimed&&f.governance.stage==='HEALTHY':m.claimable};}),earnedPoints:f.governance.progression?.earnedPoints??null,difficulty:f.governance.progression?.difficulty??null,unlocks:f.governance.unlocks,events:f.progressionEvents,rankings:f.rivalRankings,completedTrips:f.governance.completedTrips,reliabilityBps:f.governance.reliabilityBps,activeFleet:f.governance.activeFleet,eventEffectsEnabled:false,onlineEnabled:false};
  }
  async function financeView(){const l=await load(await read());return {view:l.view,finance:await l.controller.inspectFinance()};}
  /** Resolve an ambiguous caller outcome only from an authenticated committed
   * receipt. Absence is not permission to retry or mint a new request identity. */
  function checkedFingerprint(input:unknown){
    const payload=fingerprint(input);
    if(payload.length>1000000)fail('command payload limit');
    return payload;
  }
  function findIdentity(l:Loaded,q:Request,payload:string){
    const old=l.lookup(q.requestId);
    if(old&&(old.kind!==q.kind||old.payload!==payload))fail('durable command ID conflict');
    return old;
  }
  async function reconcileRequest(input:unknown){
    const q=request(input),payload=checkedFingerprint(q.input),l=await load(await read());
    if(l.view.recoveryRequired)fail('recover save first');
    const old=findIdentity(l,q,payload);
    if(!old)return null;
    return {view:l.view,result:old.result,committedRevision:old.committedRevision,replayed:true};
  }
  async function checkManagement(input:unknown,expected:unknown){
    const q=request(input),payload=checkedFingerprint(q.input),captured:unknown=JSON.parse(payload),e=cursor(expected);
    const l=await load(await read());checkExpected(l.view,e);
    try{
      if(l.view.recoveryRequired||l.body.schemaVersion===1)fail('recover or migrate save first');
      const old=findIdentity(l,q,payload);
      if(old)return {ok:false as const,reason:'Request already committed; reconcile the saved receipt.'};
      if(l.body.journal.length>=limits.maxJournalEntries)fail('journal limit; export and reconciled checkpoint required');
      if(l.history.length>=MAX_HISTORY_ROWS)fail('archive history limit; preserve existing history');
      const c=l.controller,checksum=c.snapshot().checksum,clock=clockOf(l.body);
      if(offline&&(!clock||pending(c,clock)))fail('offline clock requires catch-up before commands');
      if(q.kind==='dispatch'||q.kind==='bulk'||q.kind==='settle'||q.kind==='cancel'||q.kind==='fleet'){
        for(const value of q.kind==='bulk'?list(raw)(captured):[captured]){
          const row=record(value,'manual command');if(typeof row.commandId==='string'&&row.commandId.startsWith(AUTO_SETTLEMENT_PREFIX))fail('reserved automatic settlement command ID');
        }
      }
      let result:unknown;
      switch(q.kind){        case 'achievement':{
        if(c.snapshot().pendingEvents.some(e=>e.simTimeS<=c.snapshot().simTimeS))fail('process due events before achievement claim');
        const f=await c.inspectFinance(),q=claimAchievement(f.governance.missions,l.history,f.governance.policySha256,f.simTimeS,captured);if(f.governancePolicy.progression?.rewards.some(r=>r.milestoneId===q.missionId))fail('use configured earned reward command');result=q;break;
      }
      case 'finance':result=(await c.finance(captured,checksum)).result;break;
      case 'licensed-route':result=(await c.licensedRoute(captured,checksum)).result;break;
      case 'commercial-series':result=(await c.commercialSeries(captured,checksum)).result;break;
      case 'quote':result=await c.quoteTrip(captured,checksum);break;
        case 'dispatch':result=(await c.dispatch(captured,checksum)).receipt;break;
        case 'bulk':result=(await c.bulkDispatch(captured,checksum)).results;break;
        case 'fleet':{const r=await c.fleetCommand(captured,checksum);const m=await c.inspectManagement();result={receipt:r.receipt,job:m.rows.find(x=>x.trainId===r.receipt.trainId)?.maintenance.activeJob??null};break;}
        case 'settle':result=(await c.settle(captured,checksum)).receipt;break;
        case 'cancel':result=(await c.cancel(captured,checksum)).receipt;break;
        default:fail('not a management command');
      }
      return {ok:true as const,result};
    }catch(e){return {ok:false as const,reason:e instanceof Error?e.message:String(e)};}
  }
  async function execute(input:unknown,expected:unknown){
    const finishProfile=beginRailwayProfile('persistence.execute');
    try {
    const q:Request=request(input),payload=checkedFingerprint(q.input),captured:unknown=JSON.parse(payload),expectedCursor=cursor(expected);
    const l=await load(await read());
    if(l.view.recoveryRequired||l.body.schemaVersion===1)fail('recover or migrate save first');
    const old=findIdentity(l,q,payload);
    if(old)return {view:l.view,result:old.result,committedRevision:old.committedRevision,replayed:true};
    checkExpected(l.view,expectedCursor);
    if(l.body.journal.length>=limits.maxJournalEntries)fail('journal limit; export and reconciled checkpoint required');
    if(l.history.length>=MAX_HISTORY_ROWS)fail('archive history limit; preserve existing history');
    if(q.kind==='dispatch'||q.kind==='bulk'||q.kind==='settle'||q.kind==='cancel'||q.kind==='fleet'){
      for(const value of q.kind==='bulk'?list(raw)(captured):[captured]){
        const row=record(value,'manual command');
        if(typeof row.commandId==='string'&&row.commandId.startsWith(AUTO_SETTLEMENT_PREFIX))fail('reserved automatic settlement command ID');
      }
    }
    const c=l.controller,checksum=c.snapshot().checksum;
    let clock=clockOf(l.body);
    if(offline&&q.kind!=='catchup'&&(!clock||pending(c,clock)||q.kind==='advance'))fail('offline clock requires catch-up before commands; raw advance disabled');
    if(!offline&&q.kind==='catchup')fail('offline clock not configured');
    // Only explicit production commands, never a user-supplied snapshot or event.
    let result:unknown;
    switch(q.kind){
      case 'catchup':{
        const p=offline??fail('offline clock not configured'),a=catchupInput(captured),t=c.snapshot().simTimeS;
        if(!clock&&!a.sample)fail('clock anchor sample required');
        const observed=clock&&a.sample?observeClock(clock,a.sample,t):null;
        clock=observed?.clock??clock??anchorClock(p,a.sample,t);
        result={observation:observed?{creditedSimS:observed.creditedSimS,creditedWallMs:observed.creditedWallMs,discardedWallMs:observed.discardedWallMs,rollback:observed.rollback,monotonicAnomaly:observed.monotonicAnomaly}:null,...await runCatchupBatch(c,clock,p)};
        break;
      }
      case 'achievement':{
        if(c.snapshot().pendingEvents.some(e=>e.simTimeS<=c.snapshot().simTimeS))fail('process due events before achievement claim');
        const f=await c.inspectFinance(),q=claimAchievement(f.governance.missions,l.history,f.governance.policySha256,f.simTimeS,captured);if(f.governancePolicy.progression?.rewards.some(r=>r.milestoneId===q.missionId))fail('use configured earned reward command');result=q;break;
      }
      case 'finance':result=(await c.finance(captured,checksum)).result;break;
      case 'licensed-route':result=(await c.licensedRoute(captured,checksum)).result;break;
      case 'commercial-series':result=(await c.commercialSeries(captured,checksum)).result;break;
      case 'quote':result=await c.quoteTrip(captured,checksum);break;
      case 'dispatch':{const {snapshot,...r}=await c.dispatch(captured,checksum);result=r;break;}
      case 'bulk':{const {snapshot,...r}=await c.bulkDispatch(captured,checksum);result=r;break;}
      case 'settle':{const {snapshot,...r}=await c.settle(captured,checksum);result=r;break;}
      case 'cancel':{const {snapshot,...r}=await c.cancel(captured,checksum);result=r;break;}
      case 'fleet':{const {snapshot,...r}=await c.fleetCommand(captured,checksum);result=r;break;}
      case 'advance':{const a=object({target:integer,budget:pos})(captured),{snapshot,...r}=await c.advance(a.target,a.budget,checksum);result=r;break;}
    }
    const revision=checkedAdd(l.body.revision,1),journal=[...l.body.journal,{requestId:q.requestId,kind:q.kind,payload,committedRevision:revision,result}];
    if(q.kind==='achievement'){const f=await c.inspectFinance();projectAchievements(f.governance.missions,[...l.history,journal[journal.length-1]],f.governance.policySha256,f.simTimeS);}
    const body=bodyFor(l,c.snapshot(),c.persistedQuotes(),journal,clock),seal=await sealRailwaySave(body,l.read.key!.key);
    // Revalidate production state and persisted quote registry before publishing.
    await runtime.openPersisted(body.snapshot,body.quotes);
    await publish(l.read,body,seal);
    return {view:viewFor(body,seal,c),result,committedRevision:revision,replayed:false};
    } finally { finishProfile(); }
  }
  /** Explicit lossless checkpoint. Old requests remain authoritative, including
   * their exact results. No economic state, quote, clock or domain receipt changes.
   * Segments and the new authenticated head commit in one native IDB transaction. */
  async function checkpointJournal(expected:unknown):Promise<View>{
    const e=cursor(expected),l=await load(await read());checkExpected(l.view,e);
    if(l.view.recoveryRequired||l.body.schemaVersion===1)fail('recover or migrate save first');
    if(!l.body.journal.length)return l.view;
    const refs=l.body.schemaVersion===4?[...l.body.archives]:[],rows:ArchiveRow[]=[];
    for(let i=0;i<l.body.journal.length;i+=ARCHIVE_ROWS){
      const segment=l.body.journal.slice(i,i+ARCHIVE_ROWS),payload=JSON.stringify({companyId,configurationSha256,rows:segment}),hash=await archiveDigest(payload);
      refs.push({sha256:hash,count:segment.length,byteLength:bytes(payload).length,firstRevision:segment[0].committedRevision,lastRevision:segment[segment.length-1].committedRevision});
      rows.push({key:archiveKey(hash),payload});
    }
    const body:ArchiveBody={...bodyFor(l,l.body.snapshot,l.body.quotes,[]),schemaVersion:4,clock:clockOf(l.body)??null,archives:refs};
    verifyArchiveManifest(refs,[],body.revision);
    const seal=await sealRailwaySave(body,l.read.key!.key);
    await publish(l.read,body,seal,rows);
    return viewFor(body,seal,l.controller);
  }
  async function recover(expected:unknown,exported?:unknown):Promise<View>{
    const r=await read(),{head}=checkHead(r);checkExpected({revision:head.revision,tag:head.tag,snapshot:null as unknown as DispatchSnapshot,recoveryRequired:true},expected);
    const x=exported===undefined?await load(r):await decode(r,exported);
    // Restore identical latest authenticated payload only; no economic rollback,
    // duplicate reward, stale quote reactivation or silent receipt eviction.
    await db.transaction('rw',db.heads,db.slots,db.keys,async()=>{
      if(!same(await db.heads.get(companyId),r.head)||!same(await db.slots.get(slot('active')),r.active)||!same(await db.slots.get(slot('mirror')),r.mirror)||!await db.keys.get(companyId))fail('STALE_DURABLE_REVISION');
      await checkCurrentKey(await db.keys.get(companyId),x.seal);
      await db.slots.put({key:slot('active'),seal:x.seal});await db.slots.put({key:slot('mirror'),seal:x.seal});
    });
    return viewFor(x.body,x.seal,x.controller);
  }
  // Export the exact same-installation archive set, without exposing the key.
  async function exportCheckpoint(){
    const l=await load(await read()),archives:ArchiveRow[]=[];
    if(l.body.schemaVersion===4)for(const ref of l.body.archives){
      const row=await db.archives.get(archiveKey(ref.sha256));
      if(!row)fail('missing journal archive');archives.push(row!);
    }
    // Revalidate exported bytes against the authenticated head, not a caller hash.
    await decode(l.read,l.seal,new Map(archives.map(row=>[row.key,row])));
    return structuredClone({seal:l.seal,archives});
  }
  async function recoverCheckpoint(expected:unknown,input:unknown):Promise<View>{
    const e=cursor(expected),bundle=checkpointBundleDecoder(input);
    let total=0;for(const row of bundle.archives){total+=bytes(row.payload).length;if(total>MAX_ARCHIVE_BYTES)fail('archive bundle size limit');}
    const r=await read(),{head}=checkHead(r);
    if(e.revision!==head.revision||e.tag!==head.tag)fail('STALE_DURABLE_REVISION');
    const x=await decode(r,bundle.seal,new Map(bundle.archives.map(row=>[row.key,row])));
    // Only the exact latest authenticated manifest authorizes segment repair.
    // No older head, new key, user-created state or silent history replacement.
    await db.transaction('rw',db.heads,db.slots,db.keys,db.archives,async()=>{
      if(!same(await db.heads.get(companyId),r.head)||!same(await db.slots.get(slot('active')),r.active)||!same(await db.slots.get(slot('mirror')),r.mirror)||!await db.keys.get(companyId))fail('STALE_DURABLE_REVISION');
      await checkCurrentKey(await db.keys.get(companyId),x.seal);
      if(bundle.archives.length)await db.archives.bulkPut(bundle.archives);
      await db.slots.put({key:slot('active'),seal:x.seal});await db.slots.put({key:slot('mirror'),seal:x.seal});
    });
    return viewFor(x.body,x.seal,x.controller);
  }
  async function rollingStockOrders(){
    const l=await load(await read());
    const entries=[];
    for(let i=l.history.length-1;i>=0&&entries.length<100;i--){
      const row=l.history[i];
      if(row.kind!=='finance')continue;
      const result=row.result as {action?:{type:string;trainId?:string;modelId?:string;yardId?:string};atSimS?:number;cashBeforeMinor?:string;cashAfterMinor?:string}|null;
      const action=result?.action;
      if(!action?.trainId||(action.type!=='buy-train'&&action.type!=='sell-train')||
        !Number.isSafeInteger(result?.atSimS)||typeof result?.cashBeforeMinor!=='string'||typeof result?.cashAfterMinor!=='string')continue;
      entries.push({requestId:row.requestId,type:action.type,trainId:action.trainId,modelId:action.modelId??null,yardId:action.yardId??null,
        simTimeS:result.atSimS!,cashMovementMinor:String(BigInt(result.cashAfterMinor)-BigInt(result.cashBeforeMinor))});
    }
    return {revision:l.view.revision,entries} as const;
  }
  async function exportLatest(){const l=await load(await read());return structuredClone(l.seal);}
  return Object.freeze({presence,recoveryCursor,initialize,open,management,financeView,rollingStockOrders,progressionView,checkManagement,execute,reconcileRequest,checkpointJournal,recover,recoverCheckpoint,exportLatest,exportCheckpoint,close:()=>db.close()});
}
