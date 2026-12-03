import {describe,it,expect} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {applyMarketAction,createEnergyMarket,inspectEnergyMarket} from '../src/rail/economy/market';

const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const seed=20261203;
describe('regional procurement options',()=>{
 it('shares supplier-period throughput across contracts, not the domestic or peer quotas',()=>{
  const rule={unit:'mL',priceQuantity:'1000',minPriceMinor:'900',meanPriceMinor:'1000',maxPriceMinor:'1500',
   initialPriceMinor:'1000',reversionBps:0,shockAmplitudeMinor:'0',contractDiscountBps:0};
  const source=(supplierId:string)=>({supplierId,leadTimeS:30,priceMultiplierBps:10000,shippingMinorPerPriceQuantity:'100',capacity:[{unit:'mL',quantity:'1000'}]});
  let m=createEnergyMarket({startSimS:0,periodS:60,seed,maxContractDurationS:600,rules:[rule],
   supplierNetwork:{schemaVersion:1,homeRegionId:'domestic',suppliers:[source('alpha'),source('beta')]}},[{unit:'mL',quantity:'20000'}]);
  const apply=(action:unknown)=>applyMarketAction(m,{expectedRevision:m.revision,action});
  const buy=(contractId:string,lotId:string,quantity:string)=>({type:'purchase',contractId,lotId,unit:'mL',quantity,availableCashMinor:'100000'});
  m=apply({type:'contract',supplierId:'alpha',contractId:'a',unit:'mL',quantity:'2400',expiresAtSimS:600});
  m=apply({type:'contract',supplierId:'beta',contractId:'b',unit:'mL',quantity:'1000',expiresAtSimS:600});
  expect(inspectEnergyMarket(m).contracts[0]).toMatchObject({readyAtSimS:30,drawableQuantity:'0',totalPriceMinor:'2640'});
  expect(()=>apply(buy('a','too-early','1'))).toThrow('not arrived');
  m=apply({type:'advance',targetSimS:30});m=apply(buy('a','alpha-first','1000'));
  expect(()=>apply(buy('a','quota','1'))).toThrow('quota exceeded');
  m=apply(buy('b','beta-first','1000'));
  m=apply({type:'advance',targetSimS:60});m=apply(buy('a','alpha-next','1000'));
  expect(inspectEnergyMarket(clone(m)).contracts.find(x=>x.id==='a')).toMatchObject({remainingQuantity:'400',drawableQuantity:'0'});
 });
 it('locks a true remote Wh option and charges actual local delivered inventory only after lead',async()=>{
  const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Regional import verification',difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',seed});
  try{
   let a=await s.runtime.initialize(0,seed,s.opening);
   const sum=()=>a.snapshot().checksum, f0=await a.inspectFinance();
   const supplier=f0.market?.suppliers?.find(x=>x.supplierId==='east-supply');
   expect(f0.market?.suppliers?.some(x=>x.supplierId==='west-supply')).toBe(false);
   expect(supplier?.offers.some(x=>x.unit==='Wh')).toBe(true);
   const open=await a.finance({commandId:'regional-electric-option',action:{type:'contract',supplierId:'east-supply',unit:'Wh',quantity:'1000000',expiresAtSimS:172800}},sum());
   const term=open.result.contract!;
   expect(term?.supplierId).toBe('east-supply');
   expect(term?.drawableQuantity).toBe('0');
   expect(open.result.cashAfterMinor).toBe(open.result.cashBeforeMinor);
   const buy={type:'purchase',unit:'Wh',quantity:'1000000',contractId:term.id};
   const booked=a.snapshot();
   await expect(a.finance({commandId:'still-in-transit',action:buy},sum())).rejects.toThrow('not arrived');
   expect(a.snapshot()).toEqual(booked);
   a=await s.runtime.open(clone(booked));
   await a.advance(term.readyAtSimS,500,sum());
   const bought=await a.finance({commandId:'regional-electric-draw',action:buy},sum());
   const f=await a.inspectFinance();
   expect(bought.result.lot?.originalCostMinor).toBe(term.totalPriceMinor);
   expect(BigInt(bought.result.cashBeforeMinor)-BigInt(bought.result.cashAfterMinor)).toBe(BigInt(term.totalPriceMinor));
   expect(f.accounting.balanceSheet.totalAssetsMinor).toBe(f.accounting.balanceSheet.totalLiabilitiesAndEquityMinor);
   expect((await s.runtime.open(clone(a.snapshot()))).snapshot()).toEqual(a.snapshot());
  }finally{s.session.close();}
 },30000);
});

it('keeps separate supplier calendars and locked prices during shortages, recovery, and replay',async()=>{
 const choice={...NEW_PRIVATE_COMPANY_POLICY,companyName:'Regional balancing proof',difficulty:'easy',baseStationId:'s-csmt',starterModelId:'rc-dp-01',seed} as const;
 const s=await createIndianPlayableScenario(choice);
 const old=await createIndianPlayableScenario({...choice,supplierImportRevision:'regional-supplier-logistics-v1'});
 const hour=3600,day=24*hour;
 try{
  const a=await s.runtime.initialize(0,seed,s.opening), legacy=await old.runtime.initialize(0,seed,old.opening);
  const pinned=await old.runtime.open(clone(legacy.snapshot()));
  expect(pinned.snapshot()).toEqual(legacy.snapshot());
  expect(s.opening.market.config.supplierNetwork?.schemaVersion).toBe(2);
  expect(old.opening.market.config.supplierNetwork?.schemaVersion).toBe(1);
  const options=async()=>{const f=await a.inspectFinance();return {f,get:(id:string)=>f.market!.suppliers!
   .find(y=>y.supplierId===id)!.offers.find(y=>y.unit==='mL')!};};
  await a.advance(31*day,500,a.snapshot().checksum);
  const normal=await options();
  expect(normal.get('east-supply').availableThisTick).toBe('25200000');
  expect(normal.f.market?.suppliers?.map(x=>x.supplierId)).toEqual(['deccan-supply','east-supply','north-supply']);
  const lock=await a.finance({commandId:'before-shortage',action:{type:'contract',supplierId:'east-supply',unit:'mL',quantity:'14000000',expiresAtSimS:40*day}},a.snapshot().checksum);
  const term=lock.result.contract!;
  expect(term.totalPriceMinor).toBe(((BigInt(normal.get('east-supply').landedIndicativePriceMinor)*14000000n+BigInt(normal.get('east-supply').priceQuantity)-1n)/BigInt(normal.get('east-supply').priceQuantity)).toString());
  await a.advance(32*day,500,a.snapshot().checksum);
  const outage=await options(),before=a.snapshot();
  expect(outage.get('east-supply').availableThisTick).toBe('12600000');
  expect(outage.get('deccan-supply').availableThisTick).toBe(normal.get('deccan-supply').availableThisTick);
  expect(outage.f.market!.contracts.find(x=>x.id===term.id)).toMatchObject({totalPriceMinor:term.totalPriceMinor,drawableQuantity:'12600000'});
  // Isolate the supply premium from the independently moving common index.
  const indicative=(f:typeof outage)=>{
   const p=BigInt(f.f.market!.prices.find(x=>x.unit==='mL')!.priceMinor);
   return BigInt(f.get('east-supply').landedIndicativePriceMinor)-(p*9070n+9999n)/10000n-710n;
  };
  expect(indicative(outage)).toBeGreaterThan(indicative(normal));
  await expect(a.finance({commandId:'blocked-oversize',action:{type:'purchase',unit:'mL',quantity:'12600001',contractId:term.id}},before.checksum)).rejects.toThrow('quota exceeded');
  expect(a.snapshot()).toEqual(before);
  await a.advance(36*day,500,a.snapshot().checksum);
  expect((await options()).get('east-supply').availableThisTick).toBe('25200000');
  const current=a.snapshot().state.market!;
  const config=current.config;
  const net=config.supplierNetwork!;
  if(net.schemaVersion!==2)throw Error('expected dynamic supplier network');
  const withFirstRules=(rules:unknown[])=>({...net,suppliers:[{...net.suppliers[0],rules},...net.suppliers.slice(1)]});
  const rules=net.suppliers[0].rules;
  expect(()=>createEnergyMarket({...config,supplierNetwork:withFirstRules([...rules.slice(1)])},current.capacity)).toThrow('cover supplier units');
  const outages=rules[0].disruptions;
  const overlap=[{...rules[0],disruptions:[...outages,{...outages[0],id:'second-same-window'}]},...rules.slice(1)];
  expect(()=>createEnergyMarket({...config,supplierNetwork:withFirstRules(overlap)},current.capacity)).toThrow('overlapping supplier');
  const draw=await a.finance({commandId:'after-recovery',action:{type:'purchase',unit:'mL',quantity:'1000000',contractId:term.id}},a.snapshot().checksum);
  expect(BigInt(draw.result.cashBeforeMinor)-BigInt(draw.result.cashAfterMinor)).toBe(BigInt(draw.result.lot!.originalCostMinor));
  const reopened=await s.runtime.open(clone(a.snapshot()));
  expect(reopened.snapshot()).toEqual(a.snapshot());
  expect((await reopened.inspectFinance()).market).toEqual((await options()).f.market);
 }finally{s.session.close();old.session.close();}
},30000);
