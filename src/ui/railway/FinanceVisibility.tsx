import type {createRailwayStore} from '../../rail/persistence';
import {MoneyRows, Pair, money} from './FinanceStatements';

type Finance=Awaited<ReturnType<ReturnType<typeof createRailwayStore>['financeView']>>['finance'];
export type LenderOffer=NonNullable<Finance['policy']['ordinary']>['offers'][number];

export function lenderWindow(offer:LenderOffer,simTimeS:number){
 if(simTimeS<offer.validFromSimS)return 'Not open yet';
 if(simTimeS>=offer.expiresAtSimS)return 'Expired';
 return 'Open';
}

/** UI-only proposal guard. The authenticated management review decides eligibility. */
export function principalReviewReason(offer:LenderOffer|undefined,amount:string,simTimeS:number,available:string,remainingCredit:string){
 if(!offer)return 'Select a lender offer.';
 const window=lenderWindow(offer,simTimeS);
 if(window!=='Open')return window==='Expired'?'Selected offer has expired.':'Selected offer has not opened yet.';
 if(!/^[1-9]\d*$/.test(amount))return 'Enter a positive principal in paise.';
 const requested=BigInt(amount);
 if(requested<BigInt(offer.minPrincipalMinor)||requested>BigInt(offer.maxPrincipalMinor))return 'Principal must be inside the selected offer range.';
 if(BigInt(available)<BigInt(offer.minAvailableCashMinor))return 'Available cash is below this offer’s minimum.';
 if(requested>BigInt(remainingCredit))return 'Principal exceeds the remaining credit ceiling.';
 return '';
}

const percentage=(basisPoints:number)=>(basisPoints/100).toFixed(2)+'%';
const observedDays=(seconds:number)=>(seconds/86400).toFixed(2);
export function CreditRiskCard({risk}:{risk:Finance['creditRisk']}){
 return <section className="rf-card"><h2>Game credit risk</h2>
  <Pair label="Indicative game grade">{risk.grade}</Pair>
  {risk.scoreBps===null?<p role="status">Not enough operating history for a score.</p>:<Pair label="Game score">{(risk.scoreBps/100).toFixed(2)} / 100</Pair>}
  <Pair label="Operating record">{risk.completedTrips} / {risk.minimumTrips} settlements · {observedDays(risk.observedS)} / {observedDays(risk.windowS)} simulation days</Pair>
  <Pair label="Cash coverage">{percentage(risk.coverageBps)}</Pair><Pair label="Balance-sheet leverage">{percentage(risk.leverageBps)}</Pair>
  <MoneyRows rows={ [['Estimated debt due in assessment window',risk.projectedDueMinor],['Stressed operating result after estimated debt service',risk.stressedSurplusMinor]]}/>
  <p>This fictional indicator does not create a lender offer. The bank reviews actual cash and liabilities separately.</p>
 </section>;
}

export function ShareActivity({equity}:{equity:NonNullable<Finance['equity']>}){
 return <details className="rf-sub"><summary>Posted share and dividend activity</summary>
  {!equity.receipts.length&&!equity.dividends?.length&&<p>No share issues, transfers or distributions posted.</p>}
  {equity.receipts.slice(-12).reverse().map(r=><article key={r.eventId} className="rf-sub">
   <h4>{r.type==='issue'?'IPO issue':'NPC transfer'} · {r.shares} shares</h4>
   <Pair label="Buyer">{r.buyerId}</Pair><Pair label="Simulation second">{r.atSimS}</Pair>
   <MoneyRows rows={ [['Recorded price per share',r.priceMinor],['Recorded total',r.totalMinor],['Cash raised by company',r.companyContributionMinor]]}/>
  </article>)}
  {equity.dividends?.slice(-12).reverse().map(r=><article key={r.eventId} className="rf-sub">
   <h4>Dividend paid · {money(r.amountMinor)}</h4><Pair label="Simulation second">{r.atSimS}</Pair>
   {r.allocations.map(a=><Pair key={a.ownerId} label={a.ownerId}>{money(a.amountMinor)}</Pair>)}
  </article>)}
 </details>;
}
