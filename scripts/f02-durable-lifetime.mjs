import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
const count=Number(process.env.F02_DURABLE_REQUESTS??50001),dir=process.env.F02_EVIDENCE??'f02-lifetime-evidence';
if(!Number.isSafeInteger(count)||count<1||count>60000)throw Error('Invalid actual durable workload');
mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true}),context=await browser.newContext(),page=await context.newPage();
const started=performance.now(),source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
await page.exposeFunction('f02Progress',row=>{const value={...row,elapsedMs:performance.now()-started};appendFileSync(dir+'/progress.jsonl',JSON.stringify(value)+'\n');console.log('F02_DURABLE_PROGRESS '+JSON.stringify(value));});
try{
 let ready=false;for(let i=0;i<30;i++){try{if((await fetch('http://127.0.0.1:4173/@vite/client')).ok){ready=true;break;}}catch{}await delay(100);}
 if(!ready)throw Error('Local fixture server is not ready');
 await page.goto('http://127.0.0.1:4173/');
 const report=await page.evaluate(async count=>{
  const {fixture}=await import('/tests/fixtures/railway-r39.ts'),mod=await import('/src/rail/persistence/index.ts');
  const f=await fixture({ttl:1,maxQuotes:4}),databaseName='f02-actual-durable-lifetime',limits={maxJournalEntries:512,maxBytes:16000000};
  let store=mod.createRailwayStore(f.runtime,limits,{databaseName}),view=await store.initialize(0,123,f.opening),committed=0,checkpoints=0,quotes=0;
  const cursor=v=>({revision:v.revision,tag:v.tag});
  async function execute(requestId,kind,input){
   if(view.journalCheckpointRequired){view=await store.checkpointJournal(cursor(view));checkpoints++;}
   const result=await store.execute({requestId,kind,input},cursor(view));view=result.view;
   if(result.replayed)throw Error('Fresh workload request unexpectedly replayed');committed++;return result;
  }
  await execute('first-quote','quote',{quoteId:'first',trainId:'t1',templateId:'service-template'});
  const dispatch=await execute('first-dispatch','dispatch',{commandId:'first-dispatch',quoteId:'first'});
  await execute('first-arrival','advance',{target:110,budget:20});
  await execute('first-settlement','settle',{commandId:'first-settlement',tripId:dispatch.result.receipt.tripId});
  const samples=[];let time=110;
  for(let i=0;i<count;i++){
   if(i%100===0){await execute('churn-request-'+i,'quote',{quoteId:'churn-'+i,trainId:'t2',templateId:'service-template'});quotes++;time++;}
   const input={target:time,budget:20},result=await execute('actual-'+i,'advance',input);
   if(i===0||i===Math.floor(count/2)||i===count-1)samples.push({requestId:'actual-'+i,kind:'advance',input,result:result.result,committedRevision:result.committedRevision});
   if((i+1)%100===0||i===count-1)await globalThis.f02Progress({completed:i+1,actualCommittedRequests:committed,checkpoints,quotes,revision:view.revision});
  }
  const final=await store.exportLatest();store.close();
  store=mod.createRailwayStore(f.runtime,limits,{databaseName});view=await store.open();
  for(const sample of samples){const result=await store.execute({requestId:sample.requestId,kind:sample.kind,input:sample.input},{revision:1,tag:'0'.repeat(64)});if(!result.replayed||result.committedRevision!==sample.committedRevision||JSON.stringify(result.result)!==JSON.stringify(sample.result))throw Error('Archived idempotency mismatch');}
  const beforeConflict=await store.exportLatest();let conflict=false;
  try{await store.execute({requestId:samples[0].requestId,kind:samples[0].kind,input:{target:time+1,budget:20}},cursor(view));}catch(e){conflict=/ID conflict/.test(String(e));}
  if(!conflict||JSON.stringify(beforeConflict)!==JSON.stringify(await store.exportLatest()))throw Error('Changed request did not fail unchanged');
  const bundle=await store.exportCheckpoint(),body=JSON.parse(bundle.seal.payload),rows=(body.archives??[]).reduce((n,r)=>n+r.count,0)+body.journal.length;
  if(rows!==committed)throw Error('Durable request count differs from actual commits');
  const fileBytes=new TextEncoder().encode(JSON.stringify(bundle)).length;
  if(fileBytes>64000000)throw Error('Export envelope limit exceeded');
  // Corrupt an archive after caches have warmed. The exact bytes must still
  // be read and checked; only the authentic same-head bundle may repair it.
  const row=bundle.archives[0];
  await new Promise((resolve,reject)=>{const q=indexedDB.open(databaseName);q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result,t=db.transaction('archives','readwrite');t.objectStore('archives').put({...row,payload:row.payload+' '});t.oncomplete=()=>{db.close();resolve();};t.onabort=()=>reject(t.error);};});
  let rejected=false;try{await store.open();}catch{rejected=true;}if(!rejected)throw Error('Warm archive cache hid corruption');
  view=await store.recoverCheckpoint(cursor(view),bundle);
  if(JSON.stringify(final)!==JSON.stringify(await store.exportLatest()))throw Error('Recovery changed the committed head');
  const result={scope:'ACTUAL_INDEXEDDB_COMMANDS_SYNTHETIC_DOMAIN; NOT_PHYSICAL_ACCEPTANCE',requested:count,actualCommittedRequests:committed,actualStoredRequests:rows,checkpoints,quoteChurn:quotes,settlements:view.snapshot.state.closures.length,revision:view.revision,checksum:view.snapshot.checksum,archivedReplaySamples:samples.length,changedPayloadRejected:true,warmCacheCorruptionRejected:true,sameHeadBundleRecovered:true,exportBytes:fileBytes,productionAccepted:false};store.close();return result;
 },count);
 assert.ok(report.actualCommittedRequests>=count);assert.equal(report.actualStoredRequests,report.actualCommittedRequests);assert.equal(report.settlements,1);
 writeFileSync(dir+'/result.json',JSON.stringify({source,node:process.version,browser:browser.version(),elapsedMs:performance.now()-started,...report},null,2)+'\n');
 console.log('F02_DURABLE_PASS '+JSON.stringify(report));
}catch(error){writeFileSync(dir+'/failure.json',JSON.stringify({source,error:String(error),elapsedMs:performance.now()-started},null,2));throw error;}
finally{await context.close();await browser.close();}
