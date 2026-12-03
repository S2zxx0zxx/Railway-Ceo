import {describe,expect,it} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';

const day=86_400;
const horizons=[1,7,30,90,365] as const;
const seed=20261130;
describe('RC-39 private starter-v2 idle-company ledger checkpoints (not balance approval)',()=>{
 it.each(['easy','realism'] as const)('measures actual idle cash, debt and accrued payroll through day 365 (%s)',async difficulty=>{
  const sc=await createIndianPlayableScenario({companyName:'Annual Idle Evidence',seed,baseStationId:'s-hwh',
    starterModelId:'rc-dp-01',difficulty,economyStart:'starter-v2'});
  try {
    let auth=await sc.runtime.initialize(0,seed,sc.opening);
    const opening=await auth.inspectFinance();
    expect(opening.accounting.liquidityView.availableCashMinor).toBe('100000000');
    let lastCash=BigInt(opening.accounting.liquidityView.cashMinor),journalIndex=opening.accounting.journal.length;
    const evidence=[];
    for(const horizon of horizons){
      const target=horizon*day;
      for(let iteration=0;auth.snapshot().simTimeS<target&&iteration<30;iteration++){
        const prior=auth.snapshot();
        await auth.advance(target,250,prior.checksum);
        expect(auth.snapshot().checksum).not.toBe(prior.checksum);
      }
      expect(auth.snapshot().simTimeS).toBe(target);
      const f=await auth.inspectFinance(),a=f.accounting,live=await auth.inspectManagement();
      const cash=BigInt(a.liquidityView.cashMinor);
      expect(cash).toBeGreaterThanOrEqual(0n);expect(cash).toBeLessThanOrEqual(lastCash);
      expect(a.liquidityView.totalDebtMinor).toBe('0');
      expect(a.balanceSheet.totalAssetsMinor).toBe(a.balanceSheet.totalLiabilitiesAndEquityMinor);
      expect(a.revenueMinor).toBe('0');
      expect(a.liquidityView.reservedCashMinor).toBe('0');
      expect(live.rows).toHaveLength(1);
      expect(f.payroll).toHaveLength(Math.floor(horizon/7));
      for(const {postings} of a.journal.slice(journalIndex)){
        expect(postings.reduce((sum,row)=>sum+BigInt(row.debitMinor)-BigInt(row.creditMinor),0n)).toBe(0n);
      }
      if(horizon>=90){
        expect(f.governance.stage).toBe('LIQUIDATION');
        expect(BigInt(a.balanceSheet.payrollPayableMinor)).toBeGreaterThan(0n);
      }
      evidence.push({day:horizon,simTimeS:target,stage:f.governance.stage,
        cashMinor:a.liquidityView.cashMinor,availableMinor:a.liquidityView.availableCashMinor,
        payrollPayableMinor:a.balanceSheet.payrollPayableMinor??'0',payrollPeriods:f.payroll.length,
        debtMinor:a.liquidityView.totalDebtMinor,accountingProfitMinor:a.accountingProfitMinor,
        assetsMinor:a.balanceSheet.totalAssetsMinor});
      lastCash=cash;journalIndex=a.journal.length;
      const snapshot=auth.snapshot();
      auth=await sc.runtime.open(JSON.parse(JSON.stringify(snapshot)));
      expect(auth.snapshot()).toEqual(snapshot);
    }
    if(process.env.RAILWAY_RC39_EVIDENCE==='1')console.log(JSON.stringify({seed,difficulty,evidence}));
  } finally {sc.session.close();}
 },60_000);
});
