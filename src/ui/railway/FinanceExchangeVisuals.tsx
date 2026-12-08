import type {createRailwayStore} from '../../rail/persistence';
import './finance-exchange-visuals.css';

type Finance=Awaited<ReturnType<ReturnType<typeof createRailwayStore>['financeView']>>['finance'];
const colours=['#62d69b','#72baf8','#e8c477','#b5a3f4','#ebaa95','#83d1cc','#d5df83','#dd9fcd'];
const count=(n:number)=>n.toLocaleString('en-IN');
const money=(paise:string)=>{
 const n=BigInt(paise),m=n<0n?-n:n;
 return (n<0n?'−':'')+'₹'+(m/100n).toLocaleString('en-IN')+'.'+String(m%100n).padStart(2,'0');
};
const percentage=(amount:number,issued:number)=>{
 const scaled=(BigInt(amount)*10000n+BigInt(issued)/2n)/BigInt(issued);
 if(scaled===0n&&amount>0)return '<0.01%';
 if(scaled===10000n&&amount<issued)return '>99.99%';
 return (Number(scaled)/100).toLocaleString('en-IN',{maximumFractionDigits:2})+'%';
};

export function FinanceExchangeVisuals({finance}:{finance:Finance}){
 const equity=finance.equity,stock=finance.stock;
 if(!equity)return null;
 const {issued,holdings}=equity.shares;
 const balanced=Number.isSafeInteger(issued)&&issued>0&&holdings.every(row=>Number.isSafeInteger(row.shares)&&row.shares>0)
  &&holdings.reduce((sum,row)=>sum+BigInt(row.shares),0n)===BigInt(issued);
 const rows=balanced?[...holdings].sort((a,b)=>b.shares-a.shares||a.ownerId.localeCompare(b.ownerId)):[];
 let start=0;
 return <div className="rf-exchange-visuals" role="group" aria-label="Exchange snapshot">
  <section className="rf-exchange-panel" aria-label="Share ownership">
   <header><p>Ownership</p><h3>Issued shares</h3></header>
   {balanced?<div className="rf-exchange-ownership">
    <figure className="rf-exchange-ring">
     <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="43" className="rf-exchange-track"/>
      {rows.map((row,i)=>{
       const share=row.shares/issued*100;
       const offset=start;start+=share;
       return <circle key={row.ownerId} cx="50" cy="50" r="43" pathLength="100" transform="rotate(-90 50 50)"
        fill="none" stroke={colours[i%colours.length]} strokeWidth="8"
        strokeDasharray={share+' '+(100-share)} strokeDashoffset={-offset}/>;
      })}
     </svg>
     <figcaption><strong>{count(issued)}</strong><span>shares issued</span></figcaption>
    </figure>
    <ul className="rf-exchange-owners" aria-label="Exact shareholder balances">
     {rows.map((row,i)=><li key={row.ownerId}>
      <span className="rf-exchange-owner"><span style={{background:colours[i%colours.length]}} aria-hidden="true"/><span>{row.ownerId}</span></span>
      <strong>{count(row.shares)} shares</strong><small>{percentage(row.shares,issued)}</small>
     </li>)}
    </ul>
   </div>:<p role="status">No reconciled issued-share balances are available for this save.</p>}
  </section>
  <section className="rf-exchange-panel" aria-label="Virtual share valuation">
   <header><p>Current saved snapshot</p><h3>Virtual share valuation</h3></header>
   <dl className="rf-exchange-metrics">
    <div><dt>Capital raised</dt><dd>{money(equity.companyContributionsMinor)}</dd></div>
    {stock&&<>
     <div><dt>Book value per share</dt><dd data-negative={BigInt(stock.bookPerShareMinor)<0n}>{money(stock.bookPerShareMinor)}</dd></div>
     <div><dt>Indicative game value per share</dt><dd>{money(stock.indicativePriceMinor)}</dd></div>
     <div><dt>Circulating NPC shares</dt><dd>{count(stock.circulatingNpcShares)}</dd></div>
     <div className="rf-exchange-trade"><dt>Game trade price per share</dt><dd>{stock.tradePriceMinor===null?'Outside trading band':money(stock.tradePriceMinor)}</dd></div>
    </>}
   </dl>
   {!stock?<p>This save has no stock valuation or trading policy.</p>:stock.circulatingNpcShares===0?<p>No NPC shares are in circulation.</p>:null}
  </section>
 </div>;
}
