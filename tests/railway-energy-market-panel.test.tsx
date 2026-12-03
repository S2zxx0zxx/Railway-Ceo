import {describe,expect,it} from 'vitest';
import {energyPurchaseAction,parseEnergyAmount,quoteEnergyEstimate} from '../private-play/EnergyMarketPanel';

describe('Energy market controls',()=>{
  it('converts display litres/kWh to exact mL/Wh and rejects rounding or overflow',()=>{
    expect(parseEnergyAmount('2.015')).toBe(2015n);
    expect(parseEnergyAmount('0.001')).toBe(1n);
    expect(parseEnergyAmount('0')).toBe(0n);
    for(const invalid of ['','1e3','1.0001','-1','1,000','9'.repeat(28)])expect(parseEnergyAmount(invalid)).toBeNull();
  });
  it('uses spot cash terms and the same minor-unit ceiling as the market for prepaid discounts',()=>{
    const price={priceMinor:'710',priceQuantity:'1000'};
    expect(quoteEnergyEstimate(1000000n,price)).toBe(710000n);
    expect(quoteEnergyEstimate(1234n,price,900)).toBe(798n);
    expect(quoteEnergyEstimate(0n,price,900)).toBe(0n);
  });
  it('routes Wh to the authorized prepaid-stock command and validates the real contract window',()=>{
    expect(energyPurchaseAction('mL',1000n,true,20,50)).toEqual({type:'purchase',unit:'mL',quantity:'1000',contractId:null});
    expect(energyPurchaseAction('Wh',1234n,true,20,50)).toEqual({type:'prepay-electricity',quantity:'1234',expiresAtSimS:70});
    expect(energyPurchaseAction('Wh',1234n,false,20,50)).toEqual({type:'purchase',unit:'Wh',quantity:'1234',contractId:null});
    expect(()=>energyPurchaseAction('Wh',0n,true,20,50)).toThrow(/positive/);
    expect(()=>energyPurchaseAction('Wh',1234n,true,20,0)).toThrow(/window/);
  });
});
