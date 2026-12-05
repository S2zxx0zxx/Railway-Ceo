import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario,PRIVATE_REGIONAL_DELIVERY_REVISION} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {COMPACT_PRIVATE_MARKET_CHOICE,decodeStoredMarketPolicy} from '../private-play/market-start-policy';

const seed=20261205;
const encode=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const options={...NEW_PRIVATE_COMPANY_POLICY,...COMPACT_PRIVATE_MARKET_CHOICE,baseStationId:'s-hwh',companyName:'Energy acceptance',seed,difficulty:'easy'} as const;
const modes=[
 ['rc-dp-01','mL','Wh'],
 ['rc-ep-01','Wh','mL'],
] as const;

describe('private company energy meter and storage',()=>{
 it('does not default new V7 companies to the legacy compact QA ceiling',()=>{
  expect(NEW_PRIVATE_COMPANY_POLICY.marketPolicy).toBe(PRIVATE_REGIONAL_DELIVERY_REVISION);
 });
 it.each(modes)('meters %s using only %s, settles once, and persists',async(starterModelId,unit,other)=>{
  const sc=await createIndianPlayableScenario({...options,starterModelId});
  try{
   let a=await sc.runtime.initialize(0,seed,sc.opening);
   const hash=()=>a.snapshot().checksum;
   const mg=()=>a.inspectManagement();
   const read=async()=>(await mg()).inventory.find(x=>x.unit===unit)!;
   const before=await mg(),overall=await read(),quantity=BigInt(overall.onHand);
   expect(before.liquidity.cashMinor).toBe('100000000');
   expect(before.rows.length).toBe(1);
   expect(before.inventory.map(i=>[i.capacity,i.onHand])).toEqual([['30000000','24000000'],['30000000','12000000']]);
   expect(decodeStoredMarketPolicy(options.marketPolicy)).toEqual({marketPolicy:options.marketPolicy});
   const q=await a.quoteTrip({quoteId:'energy-quote',trainId:sc.starterTrainId,templateId:sc.starterTemplateId},hash());
   const trip=(await a.dispatch({commandId:'energy-dispatch',quoteId:'energy-quote'},hash())).receipt.tripId;
   const state=(await mg()).rows[0].trip!;
   const end=state.expectedArrivalSimS;
   expect((await read()).liveOnHand).toBe(String(quantity));
   let previous=0n;
   for(const fraction of [.07,.18,.4,.6,.95,1]){
    await a.advance(Math.floor(end*fraction),500,hash());
    const m=await mg(),fuel=m.inventory.find(i=>i.unit===unit)!;
    expect(fuel.onHand).toBe(String(quantity));
    const live=BigInt(fuel.inTransitUsed);
    expect(live).toBeGreaterThanOrEqual(previous);
    if(fraction<=.6)expect(live).toBeGreaterThan(previous);
    expect(quantity-BigInt(fuel.liveOnHand)).toBe(live);
    const row=m.rows.find(r=>r.trainId===sc.starterTrainId)!;
    expect(row.trip?.energyUsed).toEqual([{unit,quantity:String(live)}]);
    expect(m.inventory.find(x=>x.unit===other)).toEqual(before.inventory.find(x=>x.unit===other));
    previous=live;
    if(fraction===.4){
     a=await sc.runtime.open(encode(a.snapshot()));
     expect(await read()).toEqual(fuel);
    }
   }
   expect(previous).toBe(BigInt(q.quote.quote.energy.find(x=>x.unit===unit)!.quantity));
   const preSettlement=await read();
   await a.settle({commandId:'energy-arrival',tripId:trip},hash());
   const settled=await read();
   expect(settled.onHand).toBe(preSettlement.liveOnHand);
   expect(settled.liveOnHand).toBe(settled.onHand);
   expect(settled.inTransitUsed).toBe('0');
   a=await sc.runtime.open(encode(a.snapshot()));
   expect(await read()).toEqual(settled);
   const snap=a.snapshot();
   await expect(a.finance({commandId:'overfill',action:{type:'prepay-electricity',quantity:'30000001',expiresAtSimS:end+86400}},hash())).rejects.toThrow();
   expect(a.snapshot()).toBe(snap);
  }finally{sc.session.close();}
 },90000);
 it('keeps original legacy stock and authenticated recipe instead of trimming the balance',async()=>{
  const marketPolicy=PRIVATE_REGIONAL_DELIVERY_REVISION;
  const sc=await createIndianPlayableScenario({...options,marketPolicy,starterModelId:'rc-dp-01'});
  try{
   const a=await sc.runtime.initialize(0,seed,sc.opening);
   const snap=encode(a.snapshot());
   const restored=await sc.runtime.open(snap);
   expect(restored.snapshot().checksum).toBe(snap.checksum);
   expect((await restored.inspectManagement()).inventory.map(x=>[x.capacity,x.liveOnHand])).toEqual(
    [['1000000000','200000000'],['100000000','35000000']]);
   expect(decodeStoredMarketPolicy(marketPolicy)).toEqual({marketPolicy});
  }finally{sc.session.close();}
 },90000);
});
