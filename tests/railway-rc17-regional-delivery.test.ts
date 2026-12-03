import {describe,expect,it} from 'vitest';
import {createEnergyMarket,inspectEnergyMarket,decodeEnergyMarket,applyMarketAction,marketSnapshotHash,prepareMarketProcurement,type EnergyMarketBook} from '../src/rail/economy/market';
import {createIndianPlayableScenario,PRIVATE_REGIONAL_MARKET_REVISION} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_MARKET_CHOICE,decodeStoredMarketPolicy} from '../private-play/market-start-policy';

const marketRule=(unit:string)=>({unit,priceQuantity:'100',minPriceMinor:'100',meanPriceMinor:'100',maxPriceMinor:'100',initialPriceMinor:'100',
  reversionBps:10000,shockAmplitudeMinor:'0',contractDiscountBps:0});
const fixture=(v:1|2=2)=>createEnergyMarket({
  startSimS:10,periodS:10,seed:1,maxContractDurationS:120,rules:[marketRule('mL'),marketRule('Wh')],
  procurementPolicy:{policyId:'fixture',revision:1,electricityMode:'prepaid-stock',capacityUpgrades:[],consultants:[]},
  regionalDynamics:{schemaVersion:v,regionId:'fictional-test',classification:'CALIBRATED_GAME',seasonLengthTicks:10,rules:['mL','Wh'].map(unit=>({
    unit,seasonal:[{demandBps:10000,supplyBps:10000}],
    disruptions:[{id:'outage',startTick:2,endTick:3,supplyRetainedBps:5000}],
    ...(v===2?{deliveryCapacity:'100'}:{})
  }))}
},[{unit:'mL',quantity:'1000'},{unit:'Wh',quantity:'1000'}]);
const act=(b:EnergyMarketBook,action:unknown)=>applyMarketAction(b,{expectedRevision:b.revision,action});
const advance=(b:EnergyMarketBook,targetSimS:number)=>act(b,{type:'advance',targetSimS});
const buy=(lotId:string,quantity:string,contractId:string|null=null)=>({type:'purchase',lotId,unit:'mL',quantity,contractId,availableCashMinor:'10000'});
const lock={type:'contract',contractId:'locked',unit:'mL',quantity:'90',expiresAtSimS:120};
const asJson=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
const capacity=(b:EnergyMarketBook,u='mL')=>inspectEnergyMarket(b).delivery?.units.find(x=>x.unit===u);

describe('RC17 v2 regional supplier delivery ledger',()=>{
  it('counts all draws once across quantities, contracts, same-tick advances and reload',()=>{
    let b=act(act(fixture(),lock),buy('spot','60'));
    expect(capacity(b)).toEqual({unit:'mL',capacity:'100',delivered:'60',available:'40'});
    const before=b;
    expect(()=>act(b,buy('too-large','41','locked'))).toThrow('insufficient regional delivery capacity');
    expect(b).toBe(before);
    b=act(b,buy('precisely','40','locked'));
    expect(capacity(b)?.available).toBe('0');
    expect(inspectEnergyMarket(b).contracts[0]).toMatchObject({status:'active',remainingQuantity:'50',drawableQuantity:'0'});
    b=advance(b,19);
    expect(capacity(b)?.available).toBe('0');
    b=decodeEnergyMarket(asJson(b));
    expect(()=>act(b,buy('still-exhausted','1','locked'))).toThrow('insufficient regional delivery capacity');
    b=advance(b,20);
    expect(capacity(b)?.available).toBe('100');
    b=act(b,buy('next-tick','50','locked'));
    expect(inspectEnergyMarket(b).contracts[0].status).toBe('exhausted');
    expect(inspectEnergyMarket(b).inventory.lots.map(x=>x.originalCostMinor)).toEqual(['60','40','50']);
    expect(inspectEnergyMarket(decodeEnergyMarket(asJson(b)))).toEqual(inspectEnergyMarket(b));
  });

  it('halves deliveries only during the outage without preventing stock use',async()=>{
    const base=act(fixture(),buy('owned','70'));
    const reserved=act(base,{type:'reserve',reservationId:'train',requirements:[{unit:'mL',quantity:'70'}]});
    const outage=advance(reserved,30);
    expect(capacity(outage)).toMatchObject({capacity:'50',delivered:'0',available:'50'});
    expect(()=>act(outage,buy('risk','51'))).toThrow('regional delivery capacity');
    const after=act(outage,{type:'close',reservationId:'train',outcome:'consumed',actual:[{unit:'mL',quantity:'70'}]});
    expect(capacity(after)?.available).toBe('50');
    expect(inspectEnergyMarket(after).inventory.reservations[0].closed?.totalCostMinor).toBe('70');
    const prepay=(id:string,quantity:string)=>({type:'prepay-electricity',contractId:id,lotId:id,quantity,expiresAtSimS:100});
    const procure=async(i:unknown[])=>prepareMarketProcurement(after,{availableCashMinor:'1000',ledgerRevision:0},
      {expectedRevision:after.revision,expectedMarketSha256:await marketSnapshotHash(after),intents:i});
    await expect(procure([prepay('bulk-1','30'),prepay('bulk-2','21')])).rejects.toThrow('regional delivery capacity');
    expect(capacity(after,'Wh')?.available).toBe('50');
    const paid=await procure([prepay('bulk-1','30'),prepay('bulk-2','20')]);
    expect(paid.spentMinor).toBe('50');
    expect(capacity(paid.market,'Wh')?.available).toBe('0');
    expect(capacity(advance(paid.market,40),'Wh')?.available).toBe('100');
    const values=(b:EnergyMarketBook)=>{const {revision:_,...view}=inspectEnergyMarket(b);return view;};
    expect(values(advance(reserved,40))).toEqual(values(advance(advance(reserved,30),40)));
  });

  it('retains the older profile without quotas or added saved keys',()=>{
    const old=fixture(1),purchased=act(old,buy('legacy','101'));
    expect(inspectEnergyMarket(purchased).delivery).toBeUndefined();
    expect(decodeEnergyMarket(asJson(purchased))).toEqual(purchased);
    expect(decodeStoredMarketPolicy(PRIVATE_REGIONAL_MARKET_REVISION)).toEqual({marketPolicy:PRIVATE_REGIONAL_MARKET_REVISION});
  });

  it('limits a real V6 finance command atomically and reopens the paid candidate',async()=>{
    const sc=await createIndianPlayableScenario({companyName:'Regional delivery test',baseStationId:'s-hwh',starterModelId:'rc-dp-01',
      difficulty:'easy',economyStart:'starter-v2',...NEW_PRIVATE_MARKET_CHOICE});
    try {
      const a=await sc.runtime.initialize(0,20261130,sc.opening), opening=a.snapshot();
      const projection=await a.inspectFinance();
      expect(projection.market?.delivery?.units.find(x=>x.unit==='mL')).toMatchObject({capacity:'100000000',delivered:'35000000',available:'65000000'});
      await expect(a.finance({commandId:'cannot-oversell',action:{type:'purchase',unit:'mL',quantity:'65000001',contractId:null}},opening.checksum))
        .rejects.toThrow('insufficient regional delivery capacity');
      expect(a.snapshot()).toEqual(opening);
      const paid=await a.finance({commandId:'paid-within',action:{type:'purchase',unit:'mL',quantity:'1000',contractId:null}},opening.checksum);
      expect(BigInt(paid.result.cashBeforeMinor)-BigInt(paid.result.cashAfterMinor)).toBe(8900n);
      const latest=await a.inspectFinance(), reopened=await sc.runtime.open(asJson(a.snapshot()));
      expect(latest.market?.delivery?.units.find(x=>x.unit==='mL')).toMatchObject({delivered:'35001000',available:'64999000'});
      expect((await reopened.inspectFinance()).market).toEqual(latest.market);
    }finally{sc.session.close();}
  });
});
