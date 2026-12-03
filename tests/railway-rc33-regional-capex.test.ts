import {expect,it} from 'vitest';
import {regionalCapitalIndex,indexedCapexMinor} from '../src/rail/economy/region-index';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
const d=86400;
it('scales only at a stable regional game boundary, with integer paise and a finite cap',()=>{
 expect(regionalCapitalIndex('s-csmt',30*d-1).indexBps).toBe(10000);
 expect(regionalCapitalIndex('s-csmt',30*d).indexBps).toBe(10080);
 expect(regionalCapitalIndex('s-hwh',30*d).indexBps).not.toBe(10080);
 expect(regionalCapitalIndex('s-csmt',3650*d).indexBps).toBe(12000);
 expect(indexedCapexMinor('101',10080)).toBe('102');
 expect(()=>indexedCapexMinor('1',12001)).toThrow();
});
it.each([false,true])('matches private acquisition asset cost and real yard posting across reopen (%s)',async current=>{
 const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,capexIndexRevision:current?NEW_PRIVATE_COMPANY_POLICY.capexIndexRevision:undefined,
   companyName:'Regional capex boundary',baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed:23});
 try{
  const a=await s.runtime.initialize(0,23,s.opening),sum=()=>a.snapshot().checksum;
  expect((await a.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe('100000000');
  await a.advance(30*d-1,1000,sum());
  const stale=sum();await a.advance(30*d,1000,sum());
  const m=await a.inspectManagement(),yardId='yard-csmt-main';
  const index=current?m.capexIndexByYard![yardId].indexBps:10000;
  const x={commandId:'rc33-buy',action:{type:'buy-train',trainId:'rc33-fleet-2',modelId:'rc-dp-01',yardId}};
  await expect(a.finance(x,stale)).rejects.toThrow();
  await a.finance({commandId:"rc33-capital-loan",action:{type:"borrow-offer",offerId:"bharat-rail-term-loan",principalMinor:"1000000000"}},sum());
  await a.finance({commandId:"rc33-capital-bond",action:{type:"borrow-offer",offerId:"deccan-infra-bond",principalMinor:"1000000000"}},sum());
  const buy=await a.finance(x,sum()),base=m.models.find(x=>x.model.id==='rc-dp-01')!.model.purchasePriceMinor,price=indexedCapexMinor(base,index);
  expect(BigInt(buy.result.cashBeforeMinor)-BigInt(buy.result.cashAfterMinor)).toBe(BigInt(price));
  expect(buy.result.capex?.priceMinor).toBe(current?price:undefined);
  const yard=await a.finance({commandId:'rc33-expand',action:{type:'expand-yard',yardId}},sum());
  expect(BigInt(yard.result.cashBeforeMinor)-BigInt(yard.result.cashAfterMinor)).toBe(BigInt(indexedCapexMinor(m.commerce!.yardExpandCostMinor,index)));
  const reopened=await s.runtime.open(JSON.parse(JSON.stringify(yard.snapshot)));
  const row=(await reopened.inspectManagement()).rows.find(x=>x.trainId==='rc33-fleet-2');
  expect(row?.maintenance.asset?.purchaseMinor).toBe(price);
 }finally{s.session.close();}
},30000);
