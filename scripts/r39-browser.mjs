import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try {
 const context=await browser.newContext();
 const page=await context.newPage(),other=await context.newPage();
 await Promise.all([page.goto('http://127.0.0.1:4173/'),other.goto('http://127.0.0.1:4173/')]);
 const setup=async p=>p.evaluate(async()=>{
  const {fixture}=await import('/tests/fixtures/railway-r39.ts');
  const mod=await import('/src/rail/persistence/index.ts');
  const f=await fixture();
  const limits={maxJournalEntries:40,maxBytes:16000000},databaseName='r39-browser-evidence';
  const store=mod.createRailwayStore(f.runtime,limits,{databaseName});
  const cursor=v=>({revision:v.revision,tag:v.tag});
  const cmd=(requestId,kind,input)=>({requestId,kind,input});
  const idb=()=>new Promise((resolve,reject)=>{const q=indexedDB.open(databaseName);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
  const read=async(table,key)=>{const db=await idb();try{return await new Promise((resolve,reject)=>{const q=db.transaction(table).objectStore(table).get(key);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}finally{db.close();}};
  const mutate=async(tables,fn)=>{const db=await idb();try{await new Promise((resolve,reject)=>{const t=db.transaction(tables,'readwrite');t.oncomplete=resolve;t.onabort=()=>reject(t.error);t.onerror=()=>reject(t.error);fn(t);});}finally{db.close();}};
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const rejects=async(fn,pattern)=>{try{await fn();}catch(e){if(!pattern||String(e).includes(pattern))return;throw e;}throw Error('expected rejection '+pattern);};
  globalThis.r39={f,mod,store,limits,databaseName,cursor,cmd,read,mutate,check,rejects};
 });
 await setup(page);await setup(other);
 const initial=await page.evaluate(async()=>{const x=r39,v=await x.store.initialize(0,123,x.f.opening);await x.rejects(()=>x.store.initialize(0,123,x.f.opening),'already exists');return x.cursor(v);});
 const quote=await page.evaluate(async e=>{const x=r39;return x.store.execute(x.cmd('q-request','quote',{quoteId:'q1',trainId:'t1',templateId:'service-template'}),e);},initial);
 assert.equal(quote.view.revision,2);
 const after=await other.evaluate(async e=>{const x=r39;return x.store.execute(x.cmd('d-request','dispatch',{commandId:'c1',quoteId:'q1'}),e);},{revision:quote.view.revision,tag:quote.view.tag});
 assert.equal(after.view.snapshot.state.receipts.length,1);
 const receipt=after.result.receipt;
 await page.evaluate(async({initial,receipt})=>{const x=r39;const r=await x.store.execute(x.cmd('d-request','dispatch',{quoteId:'q1',commandId:'c1'}),initial);x.check(r.replayed&&JSON.stringify(r.result.receipt)===JSON.stringify(receipt),'dispatch replay across tab');await x.rejects(()=>x.store.execute(x.cmd('d-request','dispatch',{commandId:'different',quoteId:'q1'}),initial),'ID conflict');}, {initial,receipt});
 console.log('PASS durable quote issuance across tabs, exact dispatch replay and ID conflict');
 const e={revision:after.view.revision,tag:after.view.tag};
 const results=await Promise.all([page,other].map((p,i)=>p.evaluate(async({e,i})=>{const x=r39;try{const r=await x.store.execute(x.cmd('park-'+i,'fleet',{commandId:'park-'+i,trainId:i?'t3':'t2',action:'park',yardId:'yard-a'}),e);return {ok:true,view:x.cursor(r.view)};}catch(err){return {ok:false,error:String(err)};}},{e,i})));
 assert.equal(results.filter(x=>x.ok).length,1);assert.match(results.find(x=>!x.ok).error,/STALE_DURABLE_REVISION/);
 console.log('PASS two real tabs racing same durable revision: one winner');
 await page.evaluate(async()=>{const x=r39,v=await x.store.open(),before=await x.store.exportLatest();let sawActive=false;const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,...args){if(this.name==='slots'&&value.key==='co:active')sawActive=true;if(this.name==='slots'&&value.key==='co:mirror')throw new DOMException('injected interrupted write','AbortError');return put.call(this,value,...args);};
  try{await x.rejects(()=>x.store.execute(x.cmd('advance-abort','advance',{target:110,budget:20}),x.cursor(v)));}finally{IDBObjectStore.prototype.put=put;}
  x.check(sawActive,'active write must have been attempted');x.check(JSON.stringify(await x.store.exportLatest())===JSON.stringify(before),'atomic rollback of active/receipt/head');
  const r=await x.store.execute(x.cmd('advance-abort','advance',{target:110,budget:20}),x.cursor(v));x.check(r.view.snapshot.simTimeS===110&&!r.replayed,'aborted request retry');
 });
 console.log('PASS real IndexedDB interrupted transaction rolls back active, mirror, receipts and head');
 await other.reload();await setup(other);
 const closed=await other.evaluate(async tripId=>{const x=r39,v=await x.store.open();return x.store.execute(x.cmd('settle-request','settle',{commandId:'finish',tripId}),x.cursor(v));},receipt.tripId);
 assert.equal(closed.view.snapshot.state.closures.length,1);
 await page.evaluate(async tripId=>{const x=r39,v=await x.store.open(),r=await x.store.execute(x.cmd('settle-request','settle',{commandId:'finish',tripId}),x.cursor(v));x.check(r.replayed&&r.view.snapshot.state.closures.length===1,'terminal exactly once');await x.rejects(()=>x.store.execute(x.cmd('settle-new','settle',{commandId:'finish2',tripId}),x.cursor(v)),'already closed');},receipt.tripId);
 console.log('PASS reload, actual arrival settlement, durable terminal replay');
 await page.evaluate(async()=>{const x=r39,v=await x.store.open(),latest=await x.store.exportLatest();await x.mutate(['slots'],t=>t.objectStore('slots').put({key:'co:active',seal:{...latest,payload:'{}'}}));const bad=await x.store.open();x.check(bad.recoveryRequired&&bad.tag===v.tag,'latest mirror detected');await x.rejects(()=>x.store.execute(x.cmd('no','advance',{target:111,budget:20}),x.cursor(v)),'recover');const repaired=await x.store.recover(x.cursor(v));x.check(!repaired.recoveryRequired&&repaired.snapshot.checksum===v.snapshot.checksum,'identical latest recovery');
  await x.mutate(['slots'],t=>{t.objectStore('slots').delete('co:active');t.objectStore('slots').delete('co:mirror');});await x.rejects(()=>x.store.open(),'no valid latest');await x.store.recover(x.cursor(v),latest);x.check((await x.store.open()).tag===v.tag,'authenticated export restore');
 });
 console.log('PASS corruption detection, latest mirror repair and same-head export recovery');
 await page.evaluate(async()=>{const x=r39,v=await x.store.open(),old=await x.store.exportLatest(),r=await x.store.execute(x.cmd('advance-next','advance',{target:120,budget:20}),x.cursor(v));await x.rejects(()=>x.store.recover(x.cursor(r.view),old),'not latest');const live=await x.store.exportLatest(),body=JSON.parse(live.payload),{previousTag,...rest}=body,key=(await x.read('keys','co')).key;
  const legacy=await x.mod.sealRailwaySave({...rest,schemaVersion:1},key);
  await x.mutate(['slots','heads'],t=>{for(const suffix of ['active','mirror'])t.objectStore('slots').put({key:'co:'+suffix,seal:legacy});t.objectStore('heads').put({companyId:'co',revision:body.revision,tag:legacy.tag});});
  const migrated=await x.store.open();x.check(migrated.revision===body.revision+1&&migrated.snapshot.checksum===r.view.snapshot.checksum,'schema migration preserves exact state');const b=JSON.parse((await x.store.exportLatest()).payload);x.check(b.schemaVersion===2&&b.previousTag===legacy.tag&&JSON.stringify(b.journal)===JSON.stringify(body.journal)&&JSON.stringify(b.quotes)===JSON.stringify(body.quotes),'migration retains full receipts and quotes');
 });
 console.log('PASS rejects older valid export; authenticated v1 to v2 migration preserves journal and state');
 await page.evaluate(async()=>{const x=r39,store=x.mod.createRailwayStore(x.f.runtime,{maxJournalEntries:1,maxBytes:16000000},{databaseName:'r39-cap-evidence'}),v=await store.initialize(0,123,x.f.opening),r=await store.execute(x.cmd('q','quote',{quoteId:'q1',trainId:'t1',templateId:'service-template'}),x.cursor(v));await x.rejects(()=>store.execute(x.cmd('d','dispatch',{commandId:'c1',quoteId:'q1'}),x.cursor(r.view)),'journal limit');x.check((await store.open()).tag===r.view.tag,'journal limit must not mutate state');store.close();});
 console.log('PASS explicit journal cap fails closed without receipt eviction');
 await page.evaluate(async()=>{const x=r39,store=x.mod.createRailwayStore(x.f.runtime,x.limits,{databaseName:'r39-input-evidence'}),v=await store.initialize(0,123,x.f.opening),q={quoteId:'q1',trainId:'t1',templateId:'service-template'},e=x.cursor(v),promise=store.execute(x.cmd('q','quote',q),e);q.trainId='t2';q.quoteId='altered';e.revision=999;const issued=await promise;x.check(issued.result.quote.quote.id==='q1'&&issued.result.quote.quote.trainId==='t1','immutable command and cursor capture');
  const advanced=await store.execute(x.cmd('tick','advance',{target:30,budget:20}),x.cursor(issued.view)),before=await store.exportLatest();
  await x.rejects(()=>store.execute(x.cmd('expired','dispatch',{commandId:'c1',quoteId:'q1'}),x.cursor(advanced.view)),'expired');
  x.check(JSON.stringify(await store.exportLatest())===JSON.stringify(before),'expired persisted quote cannot mutate state');
  const other=await (await import('/tests/fixtures/railway-r39.ts')).fixture({ttl:31}),wrong=x.mod.createRailwayStore(other.runtime,x.limits,{databaseName:'r39-input-evidence'});
  await x.rejects(()=>wrong.open(),'no valid latest');wrong.close();store.close();
 });
 console.log('PASS captured input and cursor cannot be mutated while awaiting; expired quote and wrong configuration fail closed');
 // C29: checkpoint in the existing R39 store, not a second save engine.
 await page.evaluate(async()=>{const x=r39,store=x.mod.createRailwayStore(x.f.runtime,{maxJournalEntries:1,maxBytes:16000000},{databaseName:'c29-checkpoint-evidence'}),v=await store.initialize(0,123,x.f.opening),q=x.cmd('quote-old','quote',{quoteId:'q1',trainId:'t1',templateId:'service-template'}),r=await store.execute(q,x.cursor(v));
  const cp=await store.checkpointJournal(x.cursor(r.view));x.check(cp.revision===r.view.revision+1&&cp.snapshot.checksum===r.view.snapshot.checksum,'checkpoint state invariant');
  const replay=await store.execute(q,x.cursor(v));x.check(replay.replayed&&replay.committedRevision===r.committedRevision&&JSON.stringify(replay.result)===JSON.stringify(r.result),'archived replay');
  const sealed=await store.exportLatest(),conflict={...q,input:{...q.input,trainId:'t2'}};
  const checked=await store.checkManagement(conflict,x.cursor(cp));x.check(!checked.ok&&checked.reason.includes('ID conflict'),'archive conflict rejected during review');
  const duplicate=await store.checkManagement(q,x.cursor(cp));x.check(!duplicate.ok&&duplicate.reason.includes('already committed'),'already committed preview is not a new action');
  const reconciled=await store.reconcileRequest(q);x.check(reconciled?.replayed&&JSON.stringify(reconciled.result)===JSON.stringify(r.result),'receipt readback');
  await x.rejects(()=>store.reconcileRequest(conflict),'ID conflict');
  const oversized=x.cmd('too-large','quote',{quoteId:'z'.repeat(1000001),trainId:'t1',templateId:'service-template'});
  for(const invoke of [()=>store.checkManagement(oversized,x.cursor(cp)),()=>store.execute(oversized,x.cursor(cp)),()=>store.reconcileRequest(oversized)])await x.rejects(invoke,'payload limit');
  x.check(JSON.stringify(await store.exportLatest())===JSON.stringify(sealed),'rejected reviews preserve identical authenticated head');

  await x.rejects(()=>store.execute({...q,input:{...q.input,trainId:'t2'}},x.cursor(cp)),'ID conflict');
  await x.rejects(()=>store.checkpointJournal(x.cursor(r.view)),'STALE_DURABLE_REVISION');
  const next=await store.execute(x.cmd('dispatch-new','dispatch',{commandId:'c1',quoteId:'q1'}),x.cursor(cp));x.check(next.view.snapshot.state.receipts.length===1,'continued after cap');
  const before=await store.exportLatest(),add=IDBObjectStore.prototype.add,put=IDBObjectStore.prototype.put;let attempted=false;
  IDBObjectStore.prototype.add=function(...a){if(this.name==='archives')attempted=true;return add.apply(this,a);};
  IDBObjectStore.prototype.put=function(value,...a){if(this.name==='slots'&&value.key==='co:mirror')throw new DOMException('checkpoint interrupted','AbortError');return put.call(this,value,...a);};
  try{await x.rejects(()=>store.checkpointJournal(x.cursor(next.view)));}finally{IDBObjectStore.prototype.add=add;IDBObjectStore.prototype.put=put;}
  x.check(attempted&&JSON.stringify(await store.exportLatest())===JSON.stringify(before),'atomic checkpoint rollback');
  const done=await store.checkpointJournal(x.cursor(next.view));store.close();const reopened=x.mod.createRailwayStore(x.f.runtime,{maxJournalEntries:1,maxBytes:16000000},{databaseName:'c29-checkpoint-evidence'});x.check((await reopened.open()).tag===done.tag,'archive reload');reopened.close();
 });
 console.log('PASS C29 archive checkpoint cap transition, replay, stale CAS, interrupted write, reload');
 await page.evaluate(async()=>{const x=r39,v=await x.store.open(),cp=await x.store.checkpointJournal(x.cursor(v)),bundle=await x.store.exportCheckpoint(),seal=bundle.seal,body=JSON.parse(seal.payload),ref=body.archives[0],key='co:'+ref.sha256,row=await x.read('archives',key);
  await x.mutate(['archives'],t=>t.objectStore('archives').put({...row,payload:row.payload+' '}));await x.rejects(()=>x.store.open(),'no valid latest');await x.rejects(()=>x.store.recover(x.cursor(cp),seal),'archive');
  await x.rejects(()=>x.store.recoverCheckpoint(x.cursor(cp),{...bundle,archives:bundle.archives.map(z=>({...z,payload:z.payload+' '}))}));
  await x.mutate(['archives','slots'],t=>{t.objectStore('archives').delete(key);t.objectStore('slots').delete('co:active');t.objectStore('slots').delete('co:mirror');});const repaired=await x.store.recoverCheckpoint(x.cursor(cp),bundle);x.check(repaired.tag===cp.tag&&(await x.store.open()).tag===cp.tag,'exact bundle restores same head and missing archives');
  const advanced=await x.store.execute(x.cmd('after-cp-recovery','advance',{target:121,budget:20}),x.cursor(cp));await x.rejects(()=>x.store.recoverCheckpoint(x.cursor(advanced.view),bundle),'not latest');
 });
 console.log('PASS C29 corrupt archive fails closed; same-head bundle recovery; older bundle rejected');
 // Seed an authenticated synthetic journal fixture, not 50001 simulated gameplay commands.
 await page.evaluate(async()=>{const x=r39,limits={maxJournalEntries:60000,maxBytes:16000000},databaseName='c29-long-history',store=x.mod.createRailwayStore(x.f.runtime,limits,{databaseName}),v=await store.initialize(0,123,x.f.opening);
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open(databaseName);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  try{
   const key=await new Promise((resolve,reject)=>{const req=db.transaction('keys').objectStore('keys').get('co');req.onsuccess=()=>resolve(req.result.key);req.onerror=()=>reject(req.error);});
   const body=JSON.parse((await store.exportLatest()).payload);body.revision=50002;body.previousTag=v.tag;
   body.journal=Array.from({length:50001},(_,i)=>({requestId:'fixture-'+i,kind:'advance',payload:'{"budget":1,"target":0}',committedRevision:i+2,result:{fixture:i}}));
   const seal=await x.mod.sealRailwaySave(body,key);
   await new Promise((resolve,reject)=>{const t=db.transaction(['heads','slots'],'readwrite');t.oncomplete=resolve;t.onabort=()=>reject(t.error);t.onerror=()=>reject(t.error);for(const suffix of ['active','mirror'])t.objectStore('slots').put({key:'co:'+suffix,seal});t.objectStore('heads').put({companyId:'co',revision:body.revision,tag:seal.tag});});
  }finally{db.close();}
  const current=await store.open(),cp=await store.checkpointJournal(x.cursor(current)),bundle=await store.exportCheckpoint(),body=JSON.parse(bundle.seal.payload);
  x.check(body.archives.reduce((n,r)=>n+r.count,0)===50001&&body.journal.length===0&&cp.snapshot.checksum===v.snapshot.checksum,'50001 rows preserved in actual IDB');
  store.close();const reopened=x.mod.createRailwayStore(x.f.runtime,limits,{databaseName});
  for(const i of [0,25500,50000]){const replay=await reopened.execute(x.cmd('fixture-'+i,'advance',{target:0,budget:1}),x.cursor(v));x.check(replay.replayed&&replay.committedRevision===i+2&&replay.result.fixture===i,'long history exact replay');}
  await x.rejects(()=>reopened.execute(x.cmd('fixture-0','advance',{target:1,budget:1}),x.cursor(cp)),'ID conflict');
  const fresh=await reopened.execute(x.cmd('after-long-history','advance',{target:1,budget:20}),x.cursor(cp));x.check(fresh.view.revision===cp.revision+1&&!fresh.replayed,'new command after 50001 archived rows');reopened.close();
 });
 console.log('PASS C29 50001 synthetic authenticated journal rows persisted and replayed in native IndexedDB');
 await context.close();
 console.log('R39_BROWSER_ACCEPTANCE PASS');
}finally{await browser.close();}
