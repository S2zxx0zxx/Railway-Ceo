import {describe,expect,it} from 'vitest';
import {energyQuantity} from '../src/domain/units';
import {affordableEnergy,energyFillState,energyPurchaseAction,parseEnergyAmount,quoteEnergyEstimate,reviewedEnergyDelivery,sliderEnergyQuantity} from '../private-play/EnergyMarketPanel';

describe('Energy market controls',()=>{
  it('uses authoritative delivery quantity/rate and posted storage for the post-purchase review',()=>{
    const review={lot:{lot:{energy:{unit:'mL'}},source:{priceMinor:'8700',priceQuantity:'1000'},originalQuantity:'1505'}} as unknown as Parameters<typeof reviewedEnergyDelivery>[0];
    expect(reviewedEnergyDelivery(review,{onHand:energyQuantity('5000'),capacity:energyQuantity('10100')})).toEqual({unit:'mL',quantity:'1505',rateMinor:'8700',rateQuantity:'1000',after:'6505',capacity:'10100'});
    expect(reviewedEnergyDelivery(review,undefined)).toMatchObject({after:null,capacity:null});
    expect(reviewedEnergyDelivery({...review,lot:null},{onHand:energyQuantity('5000'),capacity:energyQuantity('10100')})).toBeNull();
  });
  it('maps keyboard and touch rail exactly to the purchase limit, not full live capacity',()=>{
    const limit=832495956n,max=1000;
    expect(sliderEnergyQuantity(0,max,limit)).toBe(0n);
    expect(sliderEnergyQuantity(789,max,limit)).toBe(limit*789n/1000n);
    expect(sliderEnergyQuantity(1000,max,limit)).toBe(limit);
    expect(sliderEnergyQuantity(1010,max,limit)).toBe(limit);
    const stock=energyFillState(30000000n,10000000n,5000000n,5000000n);
    expect(stock).toMatchObject({actual:33.33,preview:50,selection:5000000n,total:15000000n,fraction:100});
  });
  it('moves only draft track and prospective tank; holds current inventory constant',()=>{
    expect(energyFillState(100000n,35000n,26000n)).toEqual({
      actual:35,preview:61,fraction:40,selection:26000n,total:61000n,max:1000,value:400,
    });
    expect(energyFillState(100000n,35000n,null)).toMatchObject({actual:35,preview:35,fraction:0});
    expect(energyFillState(100000n,35000n,1000000n)).toMatchObject({actual:35,preview:100,fraction:100,total:100000n});
  });
  it('does not snap a controlled slider backwards for uneven free stock and supports tiny inventory increments',()=>{
    const unevenFree=832495956n;
    for(const index of [1,26,412,999]){
      expect(energyFillState(1000000000n,167504044n,unevenFree*BigInt(index)/1000n).value).toBe(index);
    }
    expect(energyFillState(100n,98n,1n)).toMatchObject({value:1,max:2,preview:99,fraction:50});
    expect(energyFillState(100n,100n,1n)).toMatchObject({value:0,max:1,preview:100,fraction:0});
  });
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

it('limits a purchase to exact affordable raw quantity rounded against the displayed price',()=>{
 const price={priceMinor:'8900',priceQuantity:'1000'};
 expect(affordableEnergy(65000000n,100000000n,price)).toBe(11235955n);
 expect(quoteEnergyEstimate(11235955n,price)).toBe(100000000n);
 expect(quoteEnergyEstimate(11235956n,price)).toBeGreaterThan(100000000n);
 expect(affordableEnergy(5n,0n,price,10000)).toBe(5n);
});

it('limits a purchase by current regional supply without applying legacy market limits',()=>{
 const price={priceMinor:'100',priceQuantity:'100'};
 expect(affordableEnergy(120n,100n,price)).toBe(100n);
 expect(affordableEnergy(120n,100n,price,0,30n)).toBe(30n);
 expect(affordableEnergy(120n,100n,price,10000,0n)).toBe(0n);
 expect(affordableEnergy(20n,100n,price,0,30n)).toBe(20n);
});
