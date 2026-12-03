import { describe, expect, it } from 'vitest';
import { applyMarketAction, createEnergyMarket, decodeEnergyMarket, inspectEnergyMarket, type EnergyMarketBook } from '../src/rail/economy/market';
import { createIndianPlayableScenario } from '../src/rail/guest/private-indian-scenarios';
import { decodeStoredMarketPolicy, NEW_PRIVATE_MARKET_CHOICE } from '../private-play/market-start-policy';

const dayS = 86400;
const seed = 20261130;
const choice = { companyName: 'RC17 balance', baseStationId: 's-hwh', starterModelId: 'rc-dp-01', difficulty: 'easy', economyStart: 'starter-v2', seed } as const;
const newChoice = {...choice,...NEW_PRIVATE_MARKET_CHOICE};
const marketRule = {unit:'mL',priceQuantity:'1000',minPriceMinor:'500',meanPriceMinor:'1000',maxPriceMinor:'1500',initialPriceMinor:'1000',
  reversionBps:10000,shockAmplitudeMinor:'100',contractDiscountBps:0};
const balancedRule = { unit:'mL',seasonal:[{demandBps:10000,supplyBps:10000},{demandBps:20000,supplyBps:10000}],
  disruptions:[{id:'test-outage',startTick:2,endTick:3,supplyRetainedBps:0}] };
const dynamics = { schemaVersion:1,regionId:'fictional-fixture',classification:'CALIBRATED_GAME',seasonLengthTicks:2,rules:[balancedRule] };
const make = (regionalDynamics?:unknown) => createEnergyMarket({startSimS:10,periodS:10,seed:1,maxContractDurationS:100,rules:[marketRule],
  ...(regionalDynamics===undefined?{}:{regionalDynamics})},[{unit:'mL',quantity:'100000'}]);
const apply = (b:EnergyMarketBook,action:unknown)=>applyMarketAction(b,{expectedRevision:b.revision,action});
const advance = (b:EnergyMarketBook,at:number)=>apply(b,{type:'advance',targetSimS:at});
const clone = <T>(x:T):T=>JSON.parse(JSON.stringify(x));

describe('RC17 regional balance affects the live spot settlement path',()=>{
  it('derives exact price shifts for balance, full disruption, and subsequent recovery',()=>{
    const vanilla=inspectEnergyMarket(advance(make(),50));
    const regional=inspectEnergyMarket(advance(make(dynamics),50));
    const prices=(b:typeof vanilla)=>b.history[0].points.map(p=>BigInt(p.priceMinor));
    // A 100% reversion fixture makes these shifts independent of the seeded shock.
    const expected=[0n,0n,100n,33n,33n];
    expect(prices(regional).map((p,i)=>p-prices(vanilla)[i])).toEqual(expected);
    expect(regional.rngState).toBe(vanilla.rngState);
    expect(regional.history[0].points.map(p=>p.simTimeS)).toEqual([10,20,30,40,50]);
  });

  it('keeps old lots and locks immutable during disruptions and deterministically replays all events',()=>{
    const lock={type:'contract',contractId:'fixed',unit:'mL',quantity:'1000',expiresAtSimS:60};
    const buy=(lotId:string,contractId:string|null)=>({type:'purchase',lotId,unit:'mL',quantity:'1000',contractId,availableCashMinor:'10000'});
    const opening=apply(apply(make(dynamics),lock),buy('old',null));
    const mid=advance(opening,29);
    expect(inspectEnergyMarket(mid).history).not.toBe(inspectEnergyMarket(opening).history);
    const near=advance(mid,30); // exactly the second scheduled tick
    const sameTick=advance(near,31);
    expect(inspectEnergyMarket(sameTick).history).toBe(inspectEnergyMarket(near).history);
    const after=apply(apply(sameTick,buy('spot',null)),buy('locked','fixed'));
    const view=inspectEnergyMarket(after);
    const cost=(id:string)=>view.inventory.lots.find(l=>l.lot.id===id)?.originalCostMinor;
    expect(cost('old')).toBe('1000');
    expect(cost('locked')).toBe('1000');
    expect(cost('spot')).toBe(view.prices[0].priceMinor);
    expect(cost('spot')).not.toBe(cost('locked'));
    expect(inspectEnergyMarket(decodeEnergyMarket(clone(after)))).toEqual(view);
  });

  it('rejects missing unit inputs, invalid season arrays and ambiguous outage overlap',()=>{
    const override=(x:unknown)=>({...dynamics,rules:[{...balancedRule,...x as object}]});
    expect(()=>make(override({unit:'Wh'}))).toThrow('cover market units');
    expect(()=>make(override({seasonal:[{demandBps:0,supplyBps:10000}]}))).toThrow();
    expect(()=>make(override({disruptions:[...balancedRule.disruptions,{id:'another',startTick:2,endTick:4,supplyRetainedBps:1000}]}))).toThrow('overlapping');
  });

  it('gates regional genesis on the separately persisted new-company marker, not starter-v2',async()=>{
    const legacy=await createIndianPlayableScenario(choice);
    const raw=clone(newChoice);
    const fresh=await createIndianPlayableScenario({...choice,...decodeStoredMarketPolicy(raw.marketPolicy)});
    try{
      expect(decodeStoredMarketPolicy(undefined)).toEqual({});
      expect(()=>decodeStoredMarketPolicy('future-policy')).toThrow('Unsupported');
      expect(legacy.opening.market.config.regionalDynamics).toBeUndefined();
      expect(fresh.opening.market.config.regionalDynamics?.classification).toBe('CALIBRATED_GAME');
      const oldAuthority=await legacy.runtime.initialize(0,seed,legacy.opening);
      const resumed=await fresh.runtime.open(clone(oldAuthority.snapshot()));
      expect(resumed.snapshot()).toEqual(oldAuthority.snapshot());
      expect((await resumed.inspectFinance()).marketPolicy?.regionalDynamics).toBeUndefined();
    }finally{legacy.session.close();fresh.session.close();}
  });

  it.each(['easy','realism'] as const)('advances from the real %s game clock, charges cash, and reopens both book versions',async difficulty=>{
    const sc=await createIndianPlayableScenario({...newChoice,difficulty});
    try{
      const a=await sc.runtime.initialize(0,seed,sc.opening);
      expect(sc.opening.market.config.regionalDynamics).toMatchObject({classification:'CALIBRATED_GAME'});
      await a.advance(dayS-1,40,a.snapshot().checksum);
      expect((await a.inspectFinance()).market?.tick).toBe(0);
      await a.advance(dayS,40,a.snapshot().checksum);
      const before=await a.inspectFinance();
      expect(before.market?.tick).toBe(1);
      const price=before.market!.prices.find(p=>p.unit==='mL')!.priceMinor;
      const saved=a.snapshot();
      const finance = await a.finance({commandId:'paid-spot',action:{type:'purchase',unit:'mL',quantity:'1000',contractId:null}},saved.checksum);
      expect(BigInt(finance.result.cashBeforeMinor)-BigInt(finance.result.cashAfterMinor)).toBe(BigInt(price));
      const whPrice=BigInt(before.market!.prices.find(p=>p.unit==='Wh')!.priceMinor);
      const discount=BigInt(before.marketPolicy!.rules.find(r=>r.unit==='Wh')!.contractDiscountBps);
      const expectedWh=(whPrice*(10000n-discount)+9999n)/10000n;
      const prepaid=await a.finance({commandId:'paid-prepaid',action:{type:'prepay-electricity',quantity:'1000',expiresAtSimS:dayS*2}},a.snapshot().checksum);
      expect(BigInt(prepaid.result.cashBeforeMinor)-BigInt(prepaid.result.cashAfterMinor)).toBe(expectedWh);
      const reopened=await sc.runtime.open(clone(a.snapshot()));
      expect((await reopened.inspectFinance()).market).toEqual((await a.inspectFinance()).market);
      const {regionalDynamics:_,...legacyConfig}=sc.opening.market.config;
      const legacyMarket=decodeEnergyMarket({...sc.opening.market,config:legacyConfig});
      const legacy=await sc.runtime.initialize(0,seed,{...sc.opening,market:legacyMarket});
      await legacy.advance(dayS*7,80,legacy.snapshot().checksum);
      const legacyReopened=await sc.runtime.open(clone(legacy.snapshot()));
      expect((await legacyReopened.inspectFinance()).marketPolicy?.regionalDynamics).toBeUndefined();
      expect(legacyReopened.snapshot()).toEqual(legacy.snapshot());
    }finally{sc.session.close();}
  });

  it.each([1,7,30,90,365])('replays the production market profile for %i days independent of tick partition',async days=>{
    const sc=await createIndianPlayableScenario(newChoice);
    try{
      const regional=sc.opening.market, t=days*dayS;
      const batch=inspectEnergyMarket(advance(regional,t));
      let incremental=regional;
      for(let i=1;i<=days;i++)incremental=advance(incremental,i*dayS);
      const replayed=inspectEnergyMarket(clone(incremental));
      expect(replayed.history).toEqual(batch.history);
      expect(replayed.rngState).toBe(batch.rngState);
      expect(replayed.history.every(h=>h.points.length===days+1)).toBe(true);
      expect(replayed.inventory).toEqual(inspectEnergyMarket(regional).inventory);
    }finally{sc.session.close();}
  });
});
