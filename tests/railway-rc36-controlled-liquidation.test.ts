import {expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {prepareMovement} from '../src/rail/movement';
import {prepareDispatch} from '../src/rail/dispatch';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
it('reconciles and archives a liquidating company through actual private finance without minting cash',async()=>{
 const seed=92,s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Controlled rail liquidation',
   baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'realism',seed});
 try{
  const worker=structuredClone(s.runtime.workerRecipe);
  const accelerated={...worker,config:{...worker.config,governance:{...worker.config.governance,gracePeriodS:20}}};
  const m=worker.movement,movement=await prepareMovement(s.graph,s.catalog,m.infrastructure,m.plans,m.roster,m.limits);
  const runtime=await prepareDispatch(s.graph,s.catalog,movement,accelerated.config,worker.lifecycle??undefined,worker.fleet??undefined,worker.ipoEligibilityPolicy);
  const a=await runtime.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum;
  const sale={commandId:'rc36-dispose',action:{type:'liquidate-train',trainId:s.starterTrainId}};
  const archive={commandId:'rc36-archive',action:{type:'restart'}};
  await expect(a.finance(sale,sum())).rejects.toThrow();
  await a.finance({commandId:'rc36-borrow',action:{type:'borrow-offer',offerId:'bharat-rail-term-loan',principalMinor:'50000000'}},sum());
  const loan=(await a.inspectFinance()).loanPayoff.loans[0].loanId;
  await a.advance(15*86400+21,1000,sum());
  let f=await a.inspectFinance();
  expect(f.governance.stage).toBe('LIQUIDATION');
  expect(f.liquidationAssets).toMatchObject([{trainId:s.starterTrainId}]);
  await expect(a.finance(archive,sum())).rejects.toThrow();
  const sold=await a.finance(sale,sum()),saleReceipt=sold.result.sale!;
  if(saleReceipt.type!=='disposal')throw new Error('Expected a disposal sale receipt');
  expect(BigInt(sold.result.cashAfterMinor)-BigInt(sold.result.cashBeforeMinor)).toBe(BigInt(saleReceipt.resaleProceedsMinor));
  expect((await a.inspectManagement()).rows[0].state).toBe('OUT_OF_SERVICE');
  await expect(a.finance({...sale,commandId:'rc36-repeat'},sum())).rejects.toThrow();
  const stock=await a.finance({commandId:'rc36-stock',action:{type:'liquidate-stock'}},sum());
  expect(stock.result.cashAfterMinor).toBe(stock.result.cashBeforeMinor);
  await a.finance({commandId:'rc36-clear-payable',action:{type:'repay-full',loanId:loan}},sum());
  f=await a.inspectFinance();
  expect(f.governance).toMatchObject({liquidationComplete:true,activeFleet:0,stockEmpty:true});
  const out=await a.finance(archive,sum());
  expect(out.result.cashBeforeMinor).toBe(out.result.cashAfterMinor);
  expect(out.result.governance.restart).toMatchObject({archivedCashMinor:out.result.cashAfterMinor,newOpeningCashMinor:'0'});
  const open=await runtime.open(JSON.parse(JSON.stringify(out.snapshot)));
  expect((await open.inspectFinance()).governance.stage).toBe('RESTART_AUTHORIZED');
  await expect(open.finance(archive,open.snapshot().checksum)).rejects.toThrow('archived company');
 }finally{s.session.close();}
},30000);
