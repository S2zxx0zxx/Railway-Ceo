import assert from 'node:assert/strict';
export async function unknownCommitRecovery(page,sample){
 const report=await page.evaluate(async sample=>{
  const NativeWorker=globalThis.Worker,before=await r50Qa.export();let dropped=0;
  class LostReplyWorker extends NativeWorker{
   set onmessage(handler){super.onmessage=e=>{if(e.data.ok){dropped++;this.onerror?.({message:'QA_RESPONSE_LOST_AFTER_COMMIT'});}else handler(e);};}
  }
  globalThis.Worker=LostReplyWorker;
  try{await r50Qa.worker(sample);}finally{globalThis.Worker=NativeWorker;}
  const after=await r50Qa.export(),a=JSON.parse(before.payload),b=JSON.parse(after.payload);
  class NoCommitWorker extends NativeWorker{postMessage(){queueMicrotask(()=>this.onerror?.({message:'QA_FAILED_BEFORE_EXECUTE'}));}}
  globalThis.Worker=NoCommitWorker;let error;
  try{await r50Qa.worker(sample);}catch(e){error=String(e);}finally{globalThis.Worker=NativeWorker;}
  return {dropped,revisionIncrease:b.revision-a.revision,journalIncrease:b.journal.length-a.journal.length,checksumUnchanged:b.snapshot.checksum===a.snapshot.checksum,uncommittedRejected:/QA_FAILED_BEFORE_EXECUTE/.test(error??''),uncommittedHeadUnchanged:JSON.stringify(after)===JSON.stringify(await r50Qa.export())};
 },sample);
 assert.deepEqual(report,{dropped:1,revisionIncrease:1,journalIncrease:1,checksumUnchanged:true,uncommittedRejected:true,uncommittedHeadUnchanged:true});
 return report;
}
