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
