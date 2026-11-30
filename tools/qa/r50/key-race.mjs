import assert from 'node:assert/strict';
/** Actual WebCrypto + IndexedDB race, without a production test hook. */
export async function authenticationKeyRaces(page){
 const rows=await page.evaluate(async()=>{
  const database='r47-qa-r50-stress';
  async function keys(write){return new Promise((resolve,reject)=>{
   const q=indexedDB.open(database);q.onerror=()=>reject(q.error);q.onsuccess=()=>{
    const db=q.result,t=db.transaction('keys',write?'readwrite':'readonly'),s=t.objectStore('keys');let value;
    const r=write?s.put(write):s.getAll();r.onsuccess=()=>{value=r.result;};
    t.oncomplete=()=>{db.close();resolve(value);};t.onabort=()=>{db.close();reject(t.error);};
   };
  });}
  const [originalRow]=await keys(),before=await r50Qa.export(),bundle=await r50Qa.checkpointExport(),results=[];
  for(const operation of ['execute','recover','recoverCheckpoint']){
   const replacement=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign','verify']);
   const method=operation==='execute'?'sign':'verify',native=crypto.subtle[method];
   let entered,release,intercepted=false,timer;
   const arrived=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;});
   crypto.subtle[method]=async function(...args){const value=await native.apply(this,args);if(!intercepted){intercepted=true;entered();await gate;}return value;};
   let outcome;
   try{
    const pending=(operation==='execute'?r50Qa.run('key-race-noop','catchup',{sample:null}):operation==='recover'?r50Qa.recover():r50Qa.recoverCheckpoint(bundle)).then(()=>({ok:true}),e=>({ok:false,error:String(e)}));
    await Promise.race([arrived,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('key race interception deadline')),30000);})]);clearTimeout(timer);
    await keys({...originalRow,key:replacement});release();outcome=await pending;
   }finally{clearTimeout(timer);release();crypto.subtle[method]=native;await keys(originalRow);}
   const after=await r50Qa.export();
   results.push({operation,...outcome,headUnchanged:JSON.stringify(before)===JSON.stringify(after)});
  }
  return results;
 });
 for(const row of rows){assert.equal(row.ok,false);assert.match(row.error,/STALE_DURABLE_AUTHENTICATION_KEY/);assert.equal(row.headUnchanged,true);}
 return rows;
}
