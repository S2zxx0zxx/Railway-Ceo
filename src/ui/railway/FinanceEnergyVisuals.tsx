import {Fuel,Zap} from 'lucide-react';
import type {CSSProperties} from 'react';
import type {createRailwayStore} from '../../rail/persistence';
import {money} from './FinanceStatements';
import './finance-energy-visuals.css';

type Finance=Awaited<ReturnType<ReturnType<typeof createRailwayStore>['financeView']>>['finance'];
type EnergyFinance=Pick<Finance,'energy'|'market'>;
type History=NonNullable<Finance['market']>['history'][number];
type Stock=Finance['energy']['inventory'][number];

export function financeEnergyQuantity(raw:string|bigint,unit:string){
 const n=BigInt(raw);
 if(unit!=='mL'&&unit!=='Wh')return n.toLocaleString('en-IN')+' '+unit;
 const abs=n<0n?-n:n,decimal=(abs%1000n).toString().padStart(3,'0').replace(/0+$/,'');
 return (n<0n?'−':'')+(abs/1000n).toLocaleString('en-IN')+(decimal?'.'+decimal:'')+' '+(unit==='mL'?'L':'kWh');
}
function instrument(unit:string){return unit==='mL'?'Diesel':unit==='Wh'?'Electricity':unit;}
function percent(q:bigint,max:bigint){
 return max<=0n||q<=0n?0:q>=max?100:Number(q*10000n/max)/100;
}
function Storage({stock,compact=false}:{stock:Stock;compact?:boolean}){
 const unit=stock.unit,title=instrument(unit),capacity=BigInt(stock.capacity),held=BigInt(stock.onHand),reserved=BigInt(stock.reserved);
 const free=capacity-held,Icon=unit==='Wh'?Zap:Fuel;
 return <article className="rf-energy-tile" data-energy-unit={unit}>
  <div className="rf-energy-heading"><h3><Icon aria-hidden="true" size={18}/>{title}</h3><span>Capacity {financeEnergyQuantity(capacity,unit)}</span></div>
  <strong className="rf-energy-held">{financeEnergyQuantity(held,unit)}</strong><span className="rf-energy-muted">on hand</span>
  <div className="rf-energy-utilisation" role="meter" aria-label={title+' storage utilisation'} aria-valuemin={0} aria-valuemax={100}
   aria-valuenow={percent(held,capacity)}
   aria-valuetext={financeEnergyQuantity(held,unit)+' held, '+financeEnergyQuantity(reserved,unit)+' reserved, '+financeEnergyQuantity(capacity,unit)+' capacity'}
   style={{'--held':percent(held,capacity)+'%','--reserved':percent(reserved,capacity)+'%'} as CSSProperties}>
    <span aria-hidden="true"/><span aria-hidden="true"/>
  </div>
  {!compact&&<dl className="rf-energy-storage-values">
   <div><dt>Available stock</dt><dd>{financeEnergyQuantity(stock.available,unit)}</dd></div>
   <div><dt>Reserved</dt><dd>{financeEnergyQuantity(reserved,unit)}</dd></div>
   <div><dt>Free storage</dt><dd>{free<0n?'Over by '+financeEnergyQuantity(-free,unit):financeEnergyQuantity(free,unit)}</dd></div>
   <div><dt>Carrying cost</dt><dd>{money(stock.carryingCostMinor)}</dd></div>
  </dl>}
 </article>;
}
const simStamp=(s:number)=>'Simulation second '+s.toLocaleString('en-IN');
function PriceTrend({history}:{history:History}){
 const points=history.points.slice(-60),name=instrument(history.unit),basis=financeEnergyQuantity(history.priceQuantity,history.unit);
 if(!points.length)return <article className="rf-energy-tile"><h3>{name} price trend</h3><p>No saved price observations yet.</p></article>;
 const prices=points.map(p=>BigInt(p.priceMinor));
 const low=prices.reduce((a,b)=>a<b?a:b),high=prices.reduce((a,b)=>a>b?a:b),spread=high-low;
 const first=points[0],latest=points.at(-1)!,span=latest.simTimeS-first.simTimeS;
 const coords=points.map((p,i)=>({
  x:span>0?8+(p.simTimeS-first.simTimeS)*304/span:160,
  y:spread>0?82-Number((prices[i]-low)*7200n/spread)/100:46,
 }));
 const path=coords.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' ');
 const movement=BigInt(latest.priceMinor)-BigInt(first.priceMinor);
 return <article className="rf-energy-tile rf-energy-trend" data-energy-unit={history.unit}>
  <div className="rf-energy-heading"><h3>{name} price trend</h3><span>{points.length} saved {points.length===1?'price':'prices'}</span></div>
  <strong className="rf-energy-held">{money(latest.priceMinor)}</strong><span className="rf-energy-muted"> per {basis} · latest recorded</span>
  <svg viewBox="0 0 320 92" role="img" aria-label={name+' saved rates per '+basis+'; '+(points.length===1?'one observation':money(first.priceMinor)+' to '+money(latest.priceMinor))}>
   <path d="M8 10H312M8 46H312M8 82H312" fill="none" stroke="currentColor" opacity=".25"/>
   {coords.length>1&&<><path d={path+' L'+coords.at(-1)!.x+' 82 H'+coords[0].x+' Z'} fill="var(--rf-energy-area)"/>
    <path d={path} fill="none" stroke="var(--rf-energy-green)" strokeWidth="2" vectorEffect="non-scaling-stroke"/></>}
   <circle cx={coords.at(-1)!.x} cy={coords.at(-1)!.y} r="3" fill="var(--rf-energy-green)"/>
  </svg>
  {points.length>1?<p className="rf-energy-trend-note"><span>Low {money(String(low))} · High {money(String(high))}</span><strong>{movement>0n?'+':''}{money(String(movement))}</strong></p>:<p className="rf-energy-trend-note">Only one observation. No trend yet.</p>}
  <details><summary>Recorded price points</summary>
   <table><caption className="rf-energy-sr">{name} price records</caption><thead><tr><th scope="col">Recorded at</th><th scope="col">Price per {basis}</th></tr></thead>
    <tbody>{points.map(p=><tr key={p.simTimeS}><td>{simStamp(p.simTimeS)}</td><td>{money(p.priceMinor)}</td></tr>)}</tbody>
   </table>
  </details>
 </article>;
}

export function FinanceEnergyVisuals({finance,mode='full'}:{finance:EnergyFinance;mode?:'full'|'compact'|'rates'}){
 const inventory=finance.energy.inventory,history=finance.market?.history??[];
 return <section className="rf-card rf-energy-deck" data-energy-view={mode} aria-label={mode==='rates'?'Finance energy prices':'Finance energy overview'}>
  <div className="rf-energy-overview"><div>{mode==='full'&&<span>OPERATING INVENTORY</span>}<h2>{mode==='rates'?'Price history':'Energy overview'}</h2></div><Fuel size={21} aria-hidden="true"/></div>
  {mode!=='rates'&&<div className="rf-energy-grid">{inventory.length?inventory.map(stock=><Storage key={stock.unit} stock={stock} compact={mode==='compact'}/>):<p>No energy storage configured.</p>}</div>}
  {mode!=='compact'&&<div className="rf-energy-grid">{history.length?history.map(row=><PriceTrend key={row.unit} history={row}/>):<p>No saved market price history.</p>}</div>}
 </section>;
}
