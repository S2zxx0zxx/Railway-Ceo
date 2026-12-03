import {expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';

it.each([false,true])('prices a kept legacy or sale-date asset at the configured basis (%s)',async updated=>{
 const seed=440,s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,
   saleValuationRevision:updated?NEW_PRIVATE_COMPANY_POLICY.saleValuationRevision:undefined,
   companyName:'Test sale-date valuation',baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
 try{
   const a=await s.runtime.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum,trainId=s.starterTrainId;
   await a.fleetCommand({commandId:'rc27-park',action:'park',trainId,yardId:'yard-csmt-main'},sum());
   await a.advance(43200,500,sum());
   const registry=(await a.inspectManagement()).licensedRoutes!;
   const assigned=registry.assignments.find(r=>r.trainId===trainId)!;
   const route=registry.routes.find(r=>r.routeId===assigned.routeId)!;
   await a.licensedRoute({eventId:'rc27-unassign',type:'unassign',routeId:route.routeId,routeVersion:route.version,expectedRouteRevision:registry.revision,trainId},sum());
   const before=await a.inspectFinance(),view=await a.inspectManagement(),row=view.rows.find(x=>x.trainId===trainId)!;
   const posted=BigInt(row.maintenance.asset!.bookValueMinor);
   const req={commandId:'rc27-sell',action:{type:'sell-train',trainId}};
   const r=await a.finance(req,sum()),sale=r.result.sale!;
   if(sale.type!=='disposal')throw new Error('Sale result missing');
   expect(BigInt(sale.noncashExpenseMinor)).toBeGreaterThan(0n);
   const bv=BigInt(sale.bookValueMinor),proceeds=BigInt(sale.resaleProceedsMinor);
   expect(bv).toBe(posted-BigInt(sale.noncashExpenseMinor));
   expect(proceeds).toBe((updated?bv:posted)*BigInt(view.commerce!.resaleRecoveryBps)/10000n);
   expect(BigInt(sale.disposalGainLossMinor)).toBe(proceeds-bv);
   const reopened=await s.runtime.open(JSON.parse(JSON.stringify(r.snapshot)));
   const after=await reopened.inspectFinance(),b=after.accounting.balanceSheet;
   expect(BigInt(b.cashMinor)-BigInt(before.accounting.balanceSheet.cashMinor)).toBe(proceeds);
   expect(BigInt(b.totalAssetsMinor)).toBe(BigInt(b.totalLiabilitiesMinor)+BigInt(b.equityMinor));
   await expect(reopened.finance(req,reopened.snapshot().checksum)).rejects.toThrow();
 }finally{s.session.close();}
},30000);
