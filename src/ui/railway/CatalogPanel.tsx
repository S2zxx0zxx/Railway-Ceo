import {useState,type ReactNode} from 'react';
import {ModelArtwork} from './ModelArtwork';
import {catalogCard,stockCategory,catalogReferenceKey,type CatalogIdentity,type StockCategory} from '../../rail/catalog/presentation';
import './catalog-orders.css';
import type {CatalogEntry} from '../../rail/catalog';
const tractionFilters=[['all','All'],['diesel','Diesel'],['electric','Electric']] as const;
const categories:readonly StockCategory[]=['diesel','electric','steam','dual','passenger-coach','freight-wagon'];
const pageSize=24; // UI presentation bound, not a roster or economy limit.
export function RailwayCatalogPanel({models,identity,preview,actions,priceMinor,onSelectionChange,deliveryOptions,busy=false}:{models:readonly CatalogEntry[];identity:CatalogIdentity;preview?:(entry:CatalogEntry)=>ReactNode;actions?:(entry:CatalogEntry)=>ReactNode;priceMinor?:(entry:CatalogEntry)=>string;onSelectionChange?:()=>void;deliveryOptions?:ReactNode;busy?:boolean}){
 const [search,setSearch]=useState(''),[category,setCategory]=useState('all'),[page,setPage]=useState(0),[selected,setSelected]=useState('');
 const [sort,setSort]=useState('catalogue');
 const price=(entry:CatalogEntry)=>priceMinor?.(entry)??entry.model.purchasePriceMinor;
 const reset=()=>{setPage(0);setSelected('');onSelectionChange?.();};
 const choose=(key:string)=>{setSelected(key);onSelectionChange?.();};
 const key=(e:CatalogEntry)=>catalogReferenceKey({...identity,modelId:e.model.id,modelRevision:e.modelRevision});
 const query=search.trim().toLowerCase();
 const filtered=models.filter(e=>(category==='all'||stockCategory(e)===category)&&(!query||(e.name+' '+e.model.id).toLowerCase().includes(query)));
 if(sort!=='catalogue')filtered.sort((a,b)=>{const x=BigInt(price(a)),y=BigInt(price(b));return (x<y?-1:x>y?1:0)*(sort==='asc'?1:-1);});
 const maxPage=Math.max(0,Math.ceil(filtered.length/pageSize)-1),p=Math.min(page,maxPage),visible=filtered.slice(p*pageSize,(p+1)*pageSize);
 const entry=visible.find(e=>key(e)===selected)??visible[0],card=entry?catalogCard(identity,entry):null;
 return <div className="rf-orders" aria-label="Validated catalogue">
  <header className="rf-orders-title"><h2>Orders</h2><span>{filtered.length} models</span></header><div className="rf-order-filters" aria-label="Filter orders by traction">{tractionFilters.map(([value,label])=><button key={value} type="button" disabled={busy} aria-pressed={category===value} onClick={()=>{setCategory(value);reset();}}>{label}</button>)}</div>
  <details className="rf-order-options"><summary>Search, sort &amp; delivery</summary><div className="rf-order-tools"><div className="rf-form"><label>Search catalogue<input value={search} disabled={busy} onChange={e=>{setSearch(e.target.value);reset();}}/></label>
  <label>Stock category<select value={category} disabled={busy} onChange={e=>{setCategory(e.target.value);reset();}}><option value="all">All categories</option>{categories.map(x=><option key={x} value={x}>{x}</option>)}</select></label></div><label>Sort by price<select aria-label="Sort by price" value={sort} disabled={busy} onChange={e=>{setSort(e.target.value);reset();}}><option value="catalogue">Catalogue order</option><option value="asc">Low to high</option><option value="desc">High to low</option></select></label></div>{deliveryOptions}</details>
  {maxPage>0&&<p>Page {p+1} of {maxPage+1}</p>}
  {maxPage>0&&<div><button disabled={busy||p===0} onClick={()=>{setPage(p-1);choose('');}}>Previous models</button><button disabled={busy||p===maxPage} onClick={()=>{setPage(p+1);choose('');}}>Next models</button></div>}
  {!entry||!card?<p role="status">No matching validated models.</p>:<>
   <div className="rf-order-grid" aria-label="Available rolling stock">{visible.map(x=>{const ref={...identity,modelId:x.model.id,modelRevision:x.modelRevision},amount=BigInt(price(x));return <article className="rf-order-card" key={key(x)}>
    <div className="rf-order-art"><ModelArtwork reference={ref} name={x.name}/></div><h3>{x.name}</h3><div className="rf-order-speed"><span className="rf-order-kind">{stockCategory(x).replaceAll('-',' ')}</span><small>{x.model.maxSpeedKmh} km/h max</small></div>
    <small className="rf-order-range">{'energyPerKm' in x?(x.model.rangeM/1000).toLocaleString('en-IN')+' km range · ':''}{x.model.capacitySeats>0?x.model.capacitySeats+' seats':x.model.cargoCapacityKg>0?x.model.cargoCapacityKg/1000+' t cargo':'energyPerKm' in x?'Locomotive':'Non-powered stock'}</small>
    <strong>₹{(amount/100n).toLocaleString('en-IN')}.{String(amount%100n).padStart(2,'0')}</strong><button type="button" disabled={busy} aria-pressed={key(entry)===key(x)} onClick={()=>{choose(key(x));document.getElementById('rc-order-specifications')?.scrollIntoView({block:'start',behavior:'instant'});}}>Select<span className="rf-order-sr"> {x.name}</span></button></article>;})}</div>
   <label className="rf-order-preview">Preview model<select aria-label="Preview model" value={key(entry)} disabled={busy} onChange={e=>choose(e.target.value)}>{visible.map(x=><option key={key(x)} value={key(x)}>{x.name}</option>)}</select></label>
   <section className="rf-sub" id="rc-order-specifications" aria-label="Model specifications">
    <h3>{entry.name}</h3>
    {preview?preview(entry):<ModelArtwork key={card.key} reference={card.reference} name={entry.name}/>}
    <p>{card.identity==='fictional'?'Fictional / game-balanced model':'Real-reference model with field-level review'} · {card.category}</p>
    {card.rows.map(x=><div key={x.field} className="rf-pair"><span>{x.label}<small style={{display:'block'}}>{x.classification==='verified-fact'?'Reviewed fact: '+x.evidenceId:'Game-balanced'}</small></span><strong>{x.value}</strong></div>)}
    {actions&&<div className="rf-sub">{actions(entry)}</div>}
    <details><summary>Model identity and provenance</summary><p>Model: {card.reference.modelId} · revision {card.reference.modelRevision}</p><p>Catalogue: {card.reference.catalogId} · revision {card.reference.catalogRevision}</p><code>{card.reference.catalogSha256}</code><p>Source: {card.source.sourceId} · {card.source.sourceVersion}</p><p>License record: {card.source.license}</p><p>{card.source.qualityFlags.join(', ')}</p></details>
   </section>
  </>}
 </div>;
}
