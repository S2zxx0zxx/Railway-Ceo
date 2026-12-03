import type { ReactNode } from 'react';
import { isProfitAndLossAccount, type inspectAccountingBook } from '../../rail/economy/accounting';

type Accounting=Awaited<ReturnType<typeof inspectAccountingBook>>;
export const money=(s:string)=>{const n=BigInt(s),a=n<0n?-n:n;return (n<0n?'−':'')+'₹'+(a/100n).toLocaleString('en-IN')+'.'+String(a%100n).padStart(2,'0');};
export function Pair({label,children}:{label:string;children:ReactNode}){return <div className="rf-pair"><span>{label}</span><strong>{children}</strong></div>;}
export function MoneyRows({rows}:{rows:readonly (readonly [string,string])[]}){return <>{rows.map(([k,v])=><Pair key={k} label={k}>{money(v)}</Pair>)}</>;}
export function FinanceStatements({accounting:a}:{accounting:Accounting}){
 return <>
 <section className="rf-card"><h2>Balance sheet</h2><MoneyRows rows={[['Cash',a.balanceSheet.cashMinor],['Energy inventory',a.balanceSheet.energyInventoryMinor],['Gross train assets',a.balanceSheet.trainCostMinor],['Accumulated depreciation',a.balanceSheet.accumulatedDepreciationMinor],['Net train assets',a.balanceSheet.netTrainAssetsMinor],['Total assets',a.balanceSheet.totalAssetsMinor],['Principal payable',a.balanceSheet.loanPrincipalMinor],['Interest payable',a.balanceSheet.interestPayableMinor],...(a.balanceSheet.payrollPayableMinor!==undefined?[['Payroll payable',a.balanceSheet.payrollPayableMinor] as const]:[]),['Total liabilities',a.balanceSheet.totalLiabilitiesMinor],['Equity',a.balanceSheet.equityMinor],['Liabilities and equity',a.balanceSheet.totalLiabilitiesAndEquityMinor]]}/></section>
 <section className="rf-card"><h2>Recognized income & cost itemization</h2>{a.balances.filter(b=>isProfitAndLossAccount(b.accountId)).map(b=><Pair key={b.accountId} label={b.accountId}>{money(b.debitBalanceMinor.startsWith('-')?b.debitBalanceMinor.slice(1):b.debitBalanceMinor)} {b.debitBalanceMinor.startsWith('-')?'Cr':'Dr'}</Pair>)}</section>
 </>;
}
