import { Landmark, Scale, Wallet } from 'lucide-react';
import type { createRailwayStore } from '../../rail/persistence';
import { money } from './FinanceStatements';
import './finance-bank-company.css';

type Finance=Awaited<ReturnType<ReturnType<typeof createRailwayStore>['financeView']>>['finance'];
type Metric={label:string;minor:string;tone:'asset'|'liability'};
const maximum=(left:bigint,right:bigint)=>left>right?left:right;

function ComparableBalances({label,metrics}:{label:string;metrics:readonly [Metric,Metric]}){
 const scale=maximum(BigInt(metrics[0].minor),BigInt(metrics[1].minor));
 return <dl className="rf-finance-comparison" aria-label={label}>
  {metrics.map(({label,minor,tone})=>{
   const amount=BigInt(minor);
   // Ratio is bounded before conversion, so even very large ledger values retain exact currency text.
   const percent=scale>0n?Number(amount*10000n/scale)/100:0;
   return <div key={label} className={'rf-finance-comparison-line is-'+tone}>
    <dt>{label}</dt><dd>{money(minor)}</dd>
    <span className="rf-finance-comparison-track" aria-hidden="true"><span style={{inlineSize:percent+'%'}}/></span>
   </div>;
  })}
 </dl>;
}

export function FinanceBankVisual({f,compact=false}:{f:Finance;compact?:boolean}){
 const liquid=f.accounting.liquidityView;
 const payoff=f.loanPayoff.totalPayoffMinor;
 const exposure=BigInt(payoff);
 const activeLoans=liquid.loans.filter(({status})=>status!=='repaid').length;
 const gap=exposure-BigInt(liquid.availableCashMinor);
 if(compact)return <section className="rf-card rf-fin-hero" aria-label="Bank balance overview">
  <div><Landmark size={18} aria-hidden="true"/><h2>Bank position</h2></div>
  <small>Loan payoff</small><strong>{money(payoff)}</strong>
  <dl><div><dt>Open loans</dt><dd>{activeLoans.toLocaleString('en-IN')}</dd></div><div><dt>Credit limit</dt><dd>{money(liquid.remainingCreditMinor)}</dd></div></dl>
 </section>;
 return <section className="rf-card rf-finance-profile" aria-label="Bank balance overview">
  <header className="rf-finance-profile-head"><Landmark size={18} aria-hidden="true"/><h2>Bank position</h2></header>
  <p className="rf-finance-profile-hero"><span>Current loan payoff</span><strong>{money(payoff)}</strong></p>
  <ComparableBalances label="Spendable cash and current loan payoff, same scale" metrics={[
   {label:'Available cash',minor:liquid.availableCashMinor,tone:'asset'},
   {label:'Loan payoff',minor:payoff,tone:'liability'},
  ]}/>
  <dl className="rf-finance-profile-facts">
   <div><dt>Outstanding loans</dt><dd>{activeLoans.toLocaleString('en-IN')}</dd></div>
   <div><dt>Remaining credit limit</dt><dd>{money(liquid.remainingCreditMinor)}</dd></div>
  </dl>
  <p className="rf-finance-profile-note">{exposure===0n?'No outstanding loan payoff.':gap>0n?`Payoff exceeds available cash by ${money(String(gap))}.`:'Available cash covers the current payoff.'} The credit limit is not a lender offer.</p>
 </section>;
}

export function FinanceCompanyVisual({f,compact=false}:{f:Finance;compact?:boolean}){
 const {accounting,valuation}=f;
 const balances=accounting.balanceSheet;
 const worth=BigInt(accounting.equityMinor);
 if(compact)return <section className="rf-card rf-fin-hero" aria-label="Company financial overview">
  <div><Scale size={18} aria-hidden="true"/><h2>Net worth</h2></div>
  <small>Book equity</small><strong data-negative={worth<0n}>{money(accounting.equityMinor)}</strong>
  <dl><div><dt>Assets</dt><dd>{money(balances.totalAssetsMinor)}</dd></div><div><dt>Liabilities</dt><dd>{money(balances.totalLiabilitiesMinor)}</dd></div></dl>
 </section>;
 return <section className="rf-card rf-finance-profile" aria-label="Company financial overview">
  <header className="rf-finance-profile-head"><Scale size={18} aria-hidden="true"/><h2>Net worth</h2></header>
  <p className={'rf-finance-profile-hero '+(worth<0n?'is-liability':'is-asset')}><span>Book equity</span><strong>{money(accounting.equityMinor)}</strong></p>
  <ComparableBalances label="Recognized assets and liabilities, same scale" metrics={[
   {label:'Recognized assets',minor:balances.totalAssetsMinor,tone:'asset'},
   {label:'Recognized liabilities',minor:balances.totalLiabilitiesMinor,tone:'liability'},
  ]}/>
  <dl className="rf-finance-profile-facts">
   <div><dt><Wallet size={13} aria-hidden="true"/> Cash</dt><dd>{money(balances.cashMinor)}</dd></div>
   <div><dt>Payoff-adjusted equity</dt><dd>{valuation?money(valuation.payoffAdjustedEquityMinor):'Unavailable'}</dd></div>
  </dl>
  <p className="rf-finance-profile-note">Book equity is recognized assets minus recognized liabilities. It is not spendable cash.</p>
 </section>;
}
