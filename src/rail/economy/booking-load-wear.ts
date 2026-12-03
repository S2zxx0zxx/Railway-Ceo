type AxialLoadClaim=Readonly<{boardIndex:number;alightIndex:number;kg:bigint}>;

/**
 * CALIBRATED_GAME. Use average payload over the actually traversed metres,
 * normalized to the sanctioned maximum payload for this vehicle/commodity.
 * Wear, unlike movement/axle safety, is a bounded linear game response.
 */
export function bookingLoadWearBps(input:Readonly<{
 segmentsM:readonly number[]; traversedM:number; designKg:bigint;
 claims:readonly AxialLoadClaim[]; maxLoadBps:number;
}>):number{
 const {segmentsM,traversedM,designKg,claims,maxLoadBps}=input;
 if(!Number.isSafeInteger(traversedM)||traversedM<=0||!Number.isSafeInteger(maxLoadBps)||maxLoadBps<10000||maxLoadBps>100000||designKg<0n)
  throw new RangeError('Invalid wear load inputs');
 const prefix=[0n];
 for(const n of segmentsM){
  if(!Number.isSafeInteger(n)||n<=0)throw new RangeError('Invalid wear route segment');
  prefix.push(prefix.at(-1)!+BigInt(n));
 }
 const travelled=BigInt(traversedM);
 if(travelled>prefix.at(-1)!)throw new RangeError('Wear distance beyond locked route');
 const min=(a:bigint,b:bigint)=>a<b?a:b;
 let payloadMetres=0n;
 for(const c of claims){
  if(!Number.isSafeInteger(c.boardIndex)||!Number.isSafeInteger(c.alightIndex)||c.boardIndex<0||
    c.boardIndex>=c.alightIndex||c.alightIndex>=prefix.length||c.kg<0n)throw new RangeError('Invalid wear booking');
  const metres=min(travelled,prefix[c.alightIndex])-min(travelled,prefix[c.boardIndex]);
  payloadMetres+=metres*c.kg;
 }
 const capacity=designKg*travelled;
 if(payloadMetres>capacity)throw new RangeError('Wear load exceeds booked payload capacity');
 return capacity===0n?10000:10000+Number(BigInt(maxLoadBps-10000)*payloadMetres/capacity);
}
