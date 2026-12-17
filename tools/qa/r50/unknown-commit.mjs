import assert from 'node:assert/strict';
export async function unknownCommitRecovery(page,sample){
 const report=await page.evaluate(async sample=>{
  // Intercept the next catch-up message on both warm and cold workers.
  // Constructor-only interception misses an already validated company worker.
  const proto=Worker.prototype,send=proto.postMessage,before=await r50Qa.export();let dropped=0;
  proto.postMessage=function(...args){
   if(args[0]?.configurationSha256&&args[0]?.command){
    const receive=this.onmessage;
    this.onmessage=e=>{
     if(e.data.ok){dropped++;this.onerror?.({message:'QA_RESPONSE_LOST_AFTER_COMMIT'});}
     else receive.call(this,e);
    };
   }
   return send.apply(this,args);
  };
  try{await r50Qa.worker(sample);}finally{proto.postMessage=send;}
  const after=await r50Qa.export(),a=JSON.parse(before.payload),b=JSON.parse(after.payload);
  let error;
  proto.postMessage=function(...args){
   if(!args[0]?.configurationSha256||!args[0]?.command)return send.apply(this,args);
   queueMicrotask(()=>this.onerror?.({message:'QA_FAILED_BEFORE_EXECUTE'}));
  };
  try{await r50Qa.worker(sample);}catch(e){error=String(e);}finally{proto.postMessage=send;}
  return {dropped,revisionIncrease:b.revision-a.revision,journalIncrease:b.journal.length-a.journal.length,checksumUnchanged:b.snapshot.checksum===a.snapshot.checksum,uncommittedRejected:/QA_FAILED_BEFORE_EXECUTE/.test(error??''),uncommittedHeadUnchanged:JSON.stringify(after)===JSON.stringify(await r50Qa.export())};
 },sample);
 assert.deepEqual(report,{dropped:1,revisionIncrease:1,journalIncrease:1,checksumUnchanged:true,uncommittedRejected:true,uncommittedHeadUnchanged:true});
 return report;
}
