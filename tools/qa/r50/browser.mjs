import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,appendFileSync,readFileSync,readlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {authenticationKeyRaces} from './key-race.mjs';
import {unknownCommitRecovery} from './unknown-commit.mjs';
const b=await chromium.launch({headless:true}),ctx=await b.newContext(),p=await ctx.newPage(),errors=[],external=[];
ctx.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&u.origin!=='http://127.0.0.1:4190')external.push(r.url());});
p.on('pageerror',e=>errors.push(String(e)));mkdirSync('r50-durable-evidence',{recursive:true});
const profiling=process.env.F01_PROFILE==='1';
const cdp=profiling?await ctx.newCDPSession(p):null;if(cdp)await cdp.send('Performance.enable');
const trace=profiling?await b.newBrowserCDPSession():null;
if(trace){writeFileSync('r50-durable-evidence/browser-trace.json','');await trace.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,disabled-by-default-v8.cpu_profiler',transferMode:'ReturnAsStream'});}
function processTreeSample(identifyExecutables=false){
 // Linux runner: CPU ticks and RSS for live browser/driver descendants;
 // endpoint samples, shared pages may be double-counted, not renderer-exclusive.
 const rows=execFileSync('ps',['-eo','pid=,ppid=,rss=,times='],{encoding:'utf8'}).trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
 const ids=new Set([process.pid]);for(let i=0;i<rows.length;i++){let changed=false;for(const [pid,ppid] of rows)if(ids.has(ppid)&&!ids.has(pid)){ids.add(pid);changed=true;}if(!changed)break;}
 const descendants=rows.filter(([pid])=>pid!==process.pid&&ids.has(pid));
 const executables=new Map();
 if(identifyExecutables)for(const [pid] of descendants){
  let path;try{path=readlinkSync('/proc/'+pid+'/exe');}catch{continue;}
  if(!/(?:chrome|chromium|headless_shell)/i.test(path)||executables.has(path))continue;
  executables.set(path,{path,sha256:createHash('sha256').update(readFileSync('/proc/'+pid+'/exe')).digest('hex')});
 }
 return {rssBytes:descendants.reduce((n,r)=>n+r[2]*1024,0),cpuSeconds:descendants.reduce((n,r)=>n+r[3],0),processes:descendants.length,...(identifyExecutables?{executables:[...executables.values()]}:{})};
}
const rawCall=(name,...args)=>p.evaluate(([k,a])=>r50Qa[k](...a),[name,args]);
const call=async(name,...args)=>{
 if(!profiling)return rawCall(name,...args);
 const started=performance.now(),before=processTreeSample(),metricsBefore=await cdp.send('Performance.getMetrics');
 try{return await rawCall(name,...args);}finally{
  const wallMs=performance.now()-started,after=processTreeSample(),metricsAfter=await cdp.send('Performance.getMetrics');
  const value=(m,n)=>m.metrics.find(x=>x.name===n)?.value??null;
  const a=value(metricsBefore,'TaskDuration'),z=value(metricsAfter,'TaskDuration');
  appendFileSync('r50-durable-evidence/f01-profile.jsonl',JSON.stringify({command:name,wallMs,processTreeBefore:before,processTreeAfter:after,rendererTaskSeconds:a===null||z===null||z<a?null:z-a,rendererHeapBytes:value(metricsAfter,'JSHeapUsedSize'),pageStages:await rawCall('profile')})+'\n');
 }
},backup=()=>call('export'),read=()=>call('read');
const samples=[];
try{
 await p.goto('http://127.0.0.1:4190/');await p.locator('body[data-cache-ready="yes"]').waitFor();
 if(profiling){const identity=processTreeSample(true);assert.ok(identity.executables.length,'actual browser executable identity missing');writeFileSync('r50-durable-evidence/browser-executables.json',JSON.stringify(identity.executables,null,2)+'\n');}
 const t=performance.now();await call('init');await call('run','anchor','catchup',{sample:{wallMs:1000,sessionId:'r50',monotonicMs:0}});
 for(let i=1;i<=8;i++)await call('run','quote'+i,'quote',{quoteId:'q'+i,trainId:'t'+i,templateId:'service-template'});
 const cmds=Array.from({length:8},(_,i)=>({commandId:'d'+(i+1),quoteId:'q'+(i+1)}));
 const bulk=await call('run','bulk','bulk',cmds);assert.equal(bulk.result.results.filter(r=>r.ok).length,8);
 if(profiling){const before=await read(),motion=await call('movement');assert.equal(motion.trips.length,8);assert.equal((await read()).snapshot.checksum,before.snapshot.checksum);}
 const sample={wallMs:121000,sessionId:'r50',monotonicMs:120000};
 let v=await read();for(let i=0;i<16&&(i===0||v.catchupPending);i++){const start=performance.now();v=await call('worker',sample);samples.push(performance.now()-start);}
 assert.equal(v.catchupPending,false);assert.equal(v.snapshot.state.closures.length,8);
 const settled=await call('finance');assert.equal(settled.finance.accounting.liquidityView.reservedCashMinor,'0');
 const head=await read(),race=await p.evaluate(async expected=>Promise.allSettled(Array.from({length:8},(_,i)=>r50Qa.runAt('race-'+i,expected))).then(rs=>rs.map(r=>r.status==='rejected'?{status:r.status,reason:String(r.reason)}:{status:r.status})),{revision:head.revision,tag:head.tag});
 assert.equal(race.filter(x=>x.status==='fulfilled').length,1);assert.equal(race.filter(x=>x.status==='rejected'&&/STALE_DURABLE_REVISION/.test(x.reason)).length,7);
 const unknownCommit=await unknownCommitRecovery(p,sample);
 const a=await backup(),body=JSON.parse(a.payload);assert.equal(body.snapshot.state.closures.length,8);assert.equal(new Set(body.journal.map(j=>j.requestId)).size,body.journal.length);
 const keyRaces=await authenticationKeyRaces(p);assert.deepEqual(await backup(),a);
 // Exhaust explicit journal budget with bounded zero-credit checkpoint commands.
 for(let i=body.journal.length;i<32;i++)await call('run','fill-'+i,'catchup',{sample:null});
 const full=await backup();assert.equal(JSON.parse(full.payload).journal.length,32);
 await assert.rejects(call('run','over-cap','catchup',{sample:null}),/journal limit/);assert.deepEqual(await backup(),full);
 const replay=await call('run','bulk','bulk',cmds);assert.equal(replay.replayed,true);assert.deepEqual(await backup(),full);
 await assert.rejects(call('run','bulk','bulk',cmds.slice(1)),/command ID conflict/);assert.deepEqual(await backup(),full);
 // Cold page reopen while offline from local precache; authentic save must remain.
 await p.reload();await p.locator('body[data-cache-ready="yes"]').waitFor();for(let i=0;i<60;i++){if(await p.evaluate(()=>!!navigator.serviceWorker.controller))break;await new Promise(r=>setTimeout(r,250));}
 assert.equal(await p.evaluate(()=>!!navigator.serviceWorker.controller),true);await ctx.setOffline(true);await p.reload();await p.getByText('R50 SYNTHETIC QA ONLY').waitFor();assert.deepEqual(await backup(),full);
 await p.evaluate(()=>new Promise((resolve,reject)=>{const q=indexedDB.open('r47-qa-r50-stress');q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result,t=db.transaction('slots','readwrite'),s=t.objectStore('slots'),all=s.getAll();all.onsuccess=()=>{const a=all.result.find(x=>x.key.endsWith(':active'));if(!a){reject(Error('no active'));return;}s.put({...a,seal:{...a.seal,payload:'corrupt'}});};t.oncomplete=()=>{db.close();resolve(true);};t.onerror=()=>reject(t.error);};}));
 assert.equal((await read()).recoveryRequired,true);await call('recover');assert.deepEqual(await backup(),full);assert.equal((await read()).recoveryRequired,false);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 const report={trains:8,settlements:8,journalEntries:32,sealPayloadBytes:Buffer.byteLength(full.payload),workerWakeMs:samples,elapsedMs:performance.now()-t,checksum:JSON.parse(full.payload).snapshot.checksum,offlineReload:true,limitRejected:true,idempotentAtLimit:true,competingWriters:8,staleRejected:7,mirrorRecovered:true,keyRaces,unknownCommit,externalRequests:0};
 writeFileSync('r50-durable-evidence/durable.json',JSON.stringify(report,null,2)+'\n');console.log('R50_DURABLE PASS '+JSON.stringify(report));
}finally{
 if(trace){
  const completed=new Promise(resolve=>trace.once('Tracing.tracingComplete',resolve));await trace.send('Tracing.end');
  const {stream}=await completed;let eof=false;
  while(!eof){const chunk=await trace.send('IO.read',{handle:stream});appendFileSync('r50-durable-evidence/browser-trace.json',chunk.base64Encoded?Buffer.from(chunk.data,'base64'):chunk.data);eof=chunk.eof;}
  await trace.send('IO.close',{handle:stream});await trace.detach();
 }
 await ctx.close();await b.close();
}
