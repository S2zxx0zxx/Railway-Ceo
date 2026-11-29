// Isolated C12/R21 candidate study only. Never a live aggregate mutation.
import {createDemandBook,decodeDemandBook,replenishDemand,recurringDemandPolicyHash} from '../../src/rail/economy/demand';
import {integer} from '../../src/domain/units';
import {digest} from '../../src/rail/routing';
import {list,sha256} from '../../src/domain/validation';
const fail=(s:string):never=>{throw Error('C31 recurring: '+s);};
/** Exact caller-provided recurring policy, ordered explicit simulation targets,
 * bounded materialization per call. Preserve source identities and historical
 * inventory. No own demand calculation or monetary effect. */
export async function observeRecurringCandidate(policy:unknown,trustedPolicyHash:unknown,targetsInput:unknown,batchInput:unknown){
 const expected=sha256(trustedPolicyHash),targets=list(integer,1,1000)(targetsInput),batch=integer(batchInput,'window batch',1,1000);
 if(await recurringDemandPolicyHash(policy)!==expected)fail('policy identity mismatch');
 if(targets.some((t,i)=>i>0&&t<=targets[i-1]))fail('targets must strictly increase');
 // Capture input before any materialization, check identity again on captured JSON.
 const captured=structuredClone(policy);
 if(await recurringDemandPolicyHash(captured)!==expected)fail('changed policy');
 let book=createDemandBook([]),calls=0;
 const observations=[];
 for(const t of targets){
  for(;;){
   if(++calls>100000)fail('candidate work bound');
   const r=await replenishDemand(book,captured,{expectedRevision:book.revision,policySha256:expected,throughSimS:t,maxNewBuckets:batch});
   book=r.book;if(r.complete)break;if(!r.added.length)fail('no progress');
  }
  let passenger=0n,freight=0n,expiredPassenger=0n,expiredFreight=0n;
  for(const {kind,bucket:b} of book.buckets){
   if(BigInt(b.available)+BigInt(b.reserved)+BigInt(b.served)!==BigInt(b.total))fail('stock conservation');
   if(kind==='passenger'){passenger+=BigInt(b.total);if(b.intervalEndS<=t)expiredPassenger+=BigInt(b.available);}
   else {freight+=BigInt(b.total);if(b.intervalEndS<=t)expiredFreight+=BigInt(b.available);}
  }
  observations.push({atSimS:t,windows:book.buckets.length,passengerTotal:String(passenger),freightTotal:String(freight),expiredPassenger:String(expiredPassenger),expiredFreight:String(expiredFreight)});
 }
 const restored=decodeDemandBook(JSON.parse(JSON.stringify(book)));
 const replay=await replenishDemand(restored,captured,{expectedRevision:restored.revision,policySha256:expected,throughSimS:targets[targets.length-1],maxNewBuckets:batch});
 if(replay.added.length||!replay.complete||JSON.stringify(replay.book)!==JSON.stringify(restored))fail('duplicate replenishment on restore');
 return {policySha256:expected,observations,calls,inventorySha256:await digest(restored.buckets),book:restored,productionAccepted:false as const,aggregateActivated:false as const};
}
