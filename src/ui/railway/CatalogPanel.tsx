import {useId,useState,type ReactNode} from 'react';
import {ChevronDown,SlidersHorizontal} from 'lucide-react';
import {ModelArtwork} from './ModelArtwork';
import {money} from './FinanceStatements';
import {catalogCard,stockCategory,catalogReferenceKey,type CatalogIdentity,type StockCategory} from '../../rail/catalog/presentation';
import './catalog-orders.css';
import type {CatalogEntry} from '../../rail/catalog';

const tractionFilters=[['all','All'],['diesel','Diesel'],['electric','Electric']] as const;
const categories:readonly StockCategory[]=['diesel','electric','steam','dual','passenger-coach','freight-wagon'];
const pageSize=24; // UI presentation bound, not a roster or economy limit.

export function RailwayCatalogPanel({models,identity,preview,actions,priceMinor,onSelectionChange,deliveryOptions,busy=false}:{models:readonly CatalogEntry[];identity:CatalogIdentity;preview?:(entry:CatalogEntry)=>ReactNode;actions?:(entry:CatalogEntry)=>ReactNode;priceMinor?:(entry:CatalogEntry)=>string;onSelectionChange?:()=>void;deliveryOptions?:ReactNode;busy?:boolean}){
 const [search,setSearch]=useState(''),[category,setCategory]=useState('all'),[page,setPage]=useState(0),[selected,setSelected]=useState('');
 const [sort,setSort]=useState('catalogue');
 const uid=useId();
 const price=(entry:CatalogEntry)=>priceMinor?.(entry)??entry.model.purchasePriceMinor;
 const reset=()=>{setPage(0);setSelected('');onSelectionChange?.();};
 const choose=(id:string)=>{setSelected(id);onSelectionChange?.();};
 const ref=(e:CatalogEntry)=>({...identity,modelId:e.model.id,modelRevision:e.modelRevision});
 const key=(e:CatalogEntry)=>catalogReferenceKey(ref(e));
 const query=search.trim().toLowerCase();
 const filtered=models.filter(e=>(category==='all'||stockCategory(e)===category)&&(!query||(e.name+' '+e.model.id).toLowerCase().includes(query)));
 if(sort!=='catalogue')filtered.sort((a,b)=>{const x=BigInt(price(a)),y=BigInt(price(b));return (x<y?-1:x>y?1:0)*(sort==='asc'?1:-1);});
 const maxPage=Math.max(0,Math.ceil(filtered.length/pageSize)-1),p=Math.min(page,maxPage),visible=filtered.slice(p*pageSize,(p+1)*pageSize);
 // The isolated artwork review mounts its first reference immediately; gameplay starts with compact closed rows.
 const entry=visible.find(e=>key(e)===selected)??(preview&&selected===''?visible[0]:undefined);
 return <div className="rf-orders" aria-label="Validated catalogue">
  <header className="rf-orders-title"><h2>Orders</h2><span>{filtered.length} models</span></header>
  <div className="rf-order-filters" role="group" aria-label="Filter orders by traction">{tractionFilters.map(([value,label])=><button key={value} type="button" disabled={busy} aria-pressed={category===value} onClick={()=>{setCategory(value);reset();}}>{label}</button>)}</div>
  <details className="rf-order-options"><summary><SlidersHorizontal size={15} aria-hidden="true"/>{preview?'More filters':'Search, sort & delivery'}</summary>
   <div className="rf-order-tools"><label>Search catalogue<input value={search} disabled={busy} onChange={e=>{setSearch(e.target.value);reset();}}/></label>
    <label>Stock category<select value={category} disabled={busy} onChange={e=>{setCategory(e.target.value);reset();}}><option value="all">All categories</option>{categories.map(x=><option key={x} value={x}>{x.replaceAll('-',' ')}</option>)}</select></label>
    <label>Sort by price<select value={sort} disabled={busy} onChange={e=>{setSort(e.target.value);reset();}}><option value="catalogue">Catalogue order</option><option value="asc">Low to high</option><option value="desc">High to low</option></select></label>
   </div>
  </details>
  {preview&&visible.length>0&&<label className="rf-order-preview">Preview model<select value={entry?key(entry):''} disabled={busy} onChange={e=>choose(e.target.value||'closed')}><option value="">Show details for a model</option>{visible.map(x=><option key={key(x)} value={key(x)}>{x.name}</option>)}</select></label>}
  {visible.length===0?<p role="status">No matching validated models.</p>:<div className="rf-order-grid" aria-label="Available rolling stock">{visible.map((x,i)=>{
   const category=stockCategory(x).replaceAll('-',' '),powered='energyPerKm' in x,open=entry===x;
   const panelId=uid+'-model-'+i;
   const card=open?catalogCard(identity,x):null;
   return <article className="rf-order-card" key={key(x)}>
    <button type="button" className="rf-order-row" disabled={busy} aria-expanded={open} aria-controls={panelId} aria-label={'Select '+x.name} onClick={()=>choose(open?'closed':key(x))}>
     <span className="rf-order-art">{preview?<span aria-hidden="true">Rail</span>:<ModelArtwork compact reference={ref(x)} name={x.name}/>}</span>
     <span className="rf-order-row-label"><strong>{x.name}</strong><small>{category} · {x.model.maxSpeedKmh} km/h max</small></span>
     <span className="rf-order-row-amount"><strong>{money(price(x))}</strong><ChevronDown size={15} aria-hidden="true"/></span>
    </button>
    <section className="rf-order-specifications" id={panelId} aria-label="Model specifications" hidden={!open}>
    {card&&<>
     <h3>{x.name}</h3>
     {preview&&preview(x)}
     <div className="rf-order-spec-head"><span className="rf-order-kind">{category}</span><strong>{priceMinor?'Order price: ':''}{money(price(x))}</strong></div>
     <p>{card.identity==='fictional'?'Fictional / game-balanced model':'Real-reference model with field-level review'}{powered?'':' · Non-powered stock'}</p>
     {deliveryOptions&&actions&&powered&&deliveryOptions}
     {actions&&<div className="rf-order-action">{actions(x)}</div>}
     <details open={!!preview}><summary>Technical specifications</summary>{card.rows.map(row=><div key={row.field} className="rf-pair"><span>{row.label}<small>{row.classification==='verified-fact'?'Reviewed fact: '+row.evidenceId:'Game-balanced'}</small></span><strong>{row.value}</strong></div>)}</details>
     <details><summary>Model identity and provenance</summary><p>Model: {card.reference.modelId} · revision {card.reference.modelRevision}</p><p>Catalogue: {card.reference.catalogId} · revision {card.reference.catalogRevision}</p><code>{card.reference.catalogSha256}</code><p>Source: {card.source.sourceId} · {card.source.sourceVersion}</p><p>License record: {card.source.license}</p><p>{card.source.qualityFlags.join(', ')}</p></details>
    </>}
    </section>
   </article>;
  })}</div>}
  {maxPage>0&&<div className="rf-order-pagination" aria-label="Catalogue pagination"><button type="button" disabled={busy||p===0} onClick={()=>{setPage(p-1);choose('');}}>Previous models</button><small>Page {p+1} of {maxPage+1}</small><button type="button" disabled={busy||p===maxPage} onClick={()=>{setPage(p+1);choose('');}}>Next models</button></div>}
 </div>;
}
