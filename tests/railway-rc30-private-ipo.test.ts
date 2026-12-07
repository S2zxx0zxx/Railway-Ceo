import {openingPassengerReturn} from './railway-opening-route-fixture';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ShareActivity} from '../src/ui/railway/FinanceVisibility';
import {privateOperatingMultiplier} from '../src/rail/economy/private-market-valuation';
import {expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {rebuildRailwayRuntime} from '../src/rail/offline/runtime';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {PRIVATE_GAME_IPO,decodeIpoEligibilityPolicy} from '../src/rail/economy/equity';
const d=86400;
it('rejects mutated game policy and issues only after actual qualifying commercial play',async()=>{
 expect(()=>decodeIpoEligibilityPolicy({...PRIVATE_GAME_IPO,minCompletedTrips:1})).toThrow();
 const seed=590,s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Private virtual IPO',
   baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
 try{
  const runtime=await rebuildRailwayRuntime(s.runtime.workerRecipe,s.runtime.configurationSha256);
  const a=await runtime.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum,trainId=s.starterTrainId;
  const issue={commandId:'rc30-ipo',action:{type:'ipo-issue',buyerId:'npc-bharat-infra',shares:100}};
  const start=sum();
  await expect(a.finance(issue,start)).rejects.toThrow('IPO_COMPANY_IMMATURE');
  expect(sum()).toBe(start);
  const openingManagement=await a.inspectManagement();
  const outward=openingManagement.templates.find(t=>t.id===s.starterTemplateId)!;
  const returnService=openingPassengerReturn(openingManagement,outward);
  const go=async(target:number,i:number)=>{
   await a.advance(target,1000,sum());
   let m=await a.inspectManagement();
   const train=m.rows.find(x=>x.trainId===trainId)!;
   const template=i%2?outward:returnService;
   expect(template.origin).toBe(train.nodeId);
   expect(template.modelId).toBe(train.model.model.id);
   let registry=m.licensedRoutes!,assigned=registry.assignments.find(x=>x.trainId===trainId);
   if(assigned&&assigned.routeId!==template.route.id){
    const prev=registry.routes.find(x=>x.routeId===assigned!.routeId)!;
    await a.licensedRoute({eventId:'ipo-unassign-'+i,type:'unassign',routeId:prev.routeId,routeVersion:prev.version,
      expectedRouteRevision:registry.revision,trainId},sum());
    registry=(await a.inspectManagement()).licensedRoutes!;
   }
   if(!registry.routes.some(x=>x.routeId===template.route.id)){
    await a.licensedRoute({eventId:'ipo-license-'+i,type:'create',templateId:template.id,expectedRouteRevision:registry.revision,
      name:'Qualified service '+i,color:'#295e99'},sum());
    registry=(await a.inspectManagement()).licensedRoutes!;
   }
   const route=registry.routes.find(x=>x.routeId===template.route.id)!;
   if(!registry.assignments.some(x=>x.trainId===trainId&&x.routeId===route.routeId)){
    await a.licensedRoute({eventId:'ipo-assign-'+i,type:'assign',routeId:route.routeId,routeVersion:route.version,
      expectedRouteRevision:registry.revision,trainId},sum());
   }
   const q=await a.quoteTrip({quoteId:'ipo-quote-'+i,trainId,templateId:template.id},sum());
   const depart=await a.dispatch({commandId:'ipo-trip-'+i,quoteId:q.quote.quote.id},sum());
   m=await a.inspectManagement();const eta=m.rows.find(x=>x.trainId===trainId)!.trip!.expectedArrivalSimS;
   await a.advance(eta,1000,sum());await a.settle({commandId:'ipo-arrival-'+i,tripId:depart.receipt.tripId},sum());
  };
  const mission={commandId:'rc35-passenger-claim',action:{type:'claim-reward',milestoneId:'paid-passenger-debut'}};
  await expect(a.finance(mission,sum())).rejects.toThrow();
  await go(0,1);
  const m0=await a.inspectFinance();
  expect(m0.governance.missions.find(x=>x.id==='paid-passenger-debut')).toMatchObject({completed:true,progress:1});
  expect(m0.governance.missions.find(x=>x.id==='first-commercial-freight')).toMatchObject({completed:false,progress:0});
  const mReward=await a.finance(mission,sum());
  expect(mReward.result.cashAfterMinor).toBe(mReward.result.cashBeforeMinor);
  const mReopen=await runtime.open(JSON.parse(JSON.stringify(mReward.snapshot)));
  expect((await mReopen.inspectFinance()).governance.progression?.earnedPoints).toBe(5);
  await expect(mReopen.finance({...mission,commandId:'rc35-duplicate'},mReopen.snapshot().checksum)).rejects.toThrow();
  await go(d,2);
  await a.advance(7*d,1000,sum());
  expect((await a.inspectFinance()).ipoEligibility.code).toBe('IPO_INSUFFICIENT_COMPLETED_TRIPS');
  await go(7*d+1,3);
  await a.advance(a.snapshot().simTimeS+1,1000,sum());
  const before=await a.inspectFinance();
  expect(before.ipoEligibility.eligible,before.ipoEligibility.code).toBe(true);
  const result=await a.finance(issue,sum()),after=await a.inspectFinance();
  expect(after.equity?.shares.issued).toBe(10100);
  expect(BigInt(result.result.cashAfterMinor)-BigInt(result.result.cashBeforeMinor)).toBe(15000000n);
  expect(after.accounting.revenueMinor).toBe(before.accounting.revenueMinor);
  expect(after.accounting.accountingProfitMinor).toBe(before.accounting.accountingProfitMinor);
  const restored=await runtime.open(JSON.parse(JSON.stringify(result.snapshot)));
  expect((await restored.inspectFinance()).equity).toEqual(after.equity);
  await a.finance({commandId:'rc31-primary-float',action:{...issue.action,shares:5000}},sum());
  const floated=await a.inspectFinance(),market=floated.stock!;
  expect(market).toMatchObject({circulatingNpcShares:5100,tradePriceMinor:expect.any(String)});
  expect(market.indicativePriceMinor).not.toBe(market.bookPerShareMinor);
  const transfer={commandId:'rc31-npc-trade',action:{type:'ipo-trade',buyerId:'npc-deccan-capital',sellerId:'npc-bharat-infra',shares:10}};
  await expect(a.finance({...transfer,action:{...transfer.action,buyerId:transfer.action.sellerId}},sum())).rejects.toThrow('self trade');
  const traded=await a.finance(transfer,sum()),closed=await a.inspectFinance();
  expect(traded.result.equityReceipt).toMatchObject({priceMinor:market.tradePriceMinor,companyContributionMinor:'0'});
  expect(traded.result.cashAfterMinor).toBe(traded.result.cashBeforeMinor);
  expect(closed.stock?.tradePriceMinor).toBe(market.tradePriceMinor);
  expect(closed.equity?.companyContributionsMinor).toBe(floated.equity?.companyContributionsMinor);
  expect(closed.equity?.shares.holdings).toContainEqual({ownerId:'npc-deccan-capital',shares:10});
  expect((await (await runtime.open(JSON.parse(JSON.stringify(traded.snapshot)))).inspectFinance()).equity).toEqual(closed.equity);
  const cap=BigInt(closed.dividendEligibility!.capMinor);
  expect(cap).toBeGreaterThan(1001n);
  const no=await a.inspectFinance(),prior=sum();
  await expect(a.finance({commandId:'rc32-over-cap',action:{type:'dividend',amountMinor:String(cap+1n)}},prior)).rejects.toThrow();
  expect(sum()).toBe(prior);
  const paid=await a.finance({commandId:'rc32-paid',action:{type:'dividend',amountMinor:'1001'}},sum());
  const receipt=paid.result.dividendReceipt!,afterPay=await a.inspectFinance();
  expect(receipt.allocations.reduce((n,x)=>n+BigInt(x.amountMinor),0n)).toBe(1001n);
  expect(BigInt(paid.result.cashBeforeMinor)-BigInt(paid.result.cashAfterMinor)).toBe(1001n);
  expect(BigInt(no.accounting.equityMinor)-BigInt(afterPay.accounting.equityMinor)).toBe(1001n);
  expect(afterPay.accounting.accountingProfitMinor).toBe(no.accounting.accountingProfitMinor);
  expect(afterPay.dividendEligibility?.capMinor).toBe('0');
  const reopenedEquity=(await (await runtime.open(JSON.parse(JSON.stringify(paid.snapshot)))).inspectFinance()).equity!;
  expect(reopenedEquity.dividends).toEqual([receipt]);
  const activity=renderToStaticMarkup(createElement(ShareActivity,{equity:reopenedEquity}));
  expect(activity).toContain('IPO issue');
  expect(activity).toContain('NPC transfer');
  expect(activity).toContain('Dividend paid');
  expect(activity).toContain('₹10.01');

 }finally{s.session.close();}
},30000);

it('bounds calibrated operating valuation without a trade-driven pump',()=>{
 expect(privateOperatingMultiplier(10000,5000,30000,'900000','100')).toBe(11500);
 expect(privateOperatingMultiplier(10000,5000,30000,'-900000','100')).toBe(8500);
 expect(privateOperatingMultiplier(10000,9900,10050,'900000','100')).toBe(10050);
});
