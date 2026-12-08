import {CreditRiskCard,ShareActivity,lenderWindow,principalReviewReason} from './FinanceVisibility';
import {FinanceStatements,MoneyRows,Pair,money} from './FinanceStatements';
import {confirmReviewed,type ClockReview,type RunSerialized} from './confirm-reviewed';
import {useEffect,useMemo,useRef,useState} from 'react';
import {reconcileCashOutRows,type CashCategory} from './finance-cash-drilldown';
import {Landmark,Fuel,Building2,Receipt,RefreshCw,ArrowDownLeft,ArrowUpRight,ArrowLeftRight,Users,Wallet,SlidersHorizontal} from 'lucide-react';
import type {createRailwayStore} from '../../rail/persistence';
import {bindRailwayLifecycle,type createOfflineRunner} from '../../rail/offline/lifecycle';
import './fleet.css';
import './finance.css';
import './finance-history.css';
import {FinanceBankVisual,FinanceCompanyVisual} from './FinanceBankCompanyVisuals';
import {FinanceEnergyVisuals,financeEnergyQuantity} from './FinanceEnergyVisuals';
import {FinanceExchangeVisuals} from './FinanceExchangeVisuals';
import './finance-detail-theme.css';

type Store=ReturnType<typeof createRailwayStore>;
type Runner=ReturnType<typeof createOfflineRunner>;
type Data=Awaited<ReturnType<Store['financeView']>>;
type Finance=Data['finance'];
type Action={type:'borrow-offer';offerId:string;principalMinor:string}|{type:'upgrade-capacity'|'hire-consultant';unit:string}|{type:'prepay-electricity';quantity:string;expiresAtSimS:number}|{type:'hire-staff';employeeId:string;roleId:string}|{type:'fire-staff';employeeId:string}|{type:'purchase';unit:string;quantity:string;contractId:string|null}|{type:'contract';unit:string;quantity:string;expiresAtSimS:number}|{type:'liquidate-train';trainId:string}|{type:'liquidate-stock'|'restart'}|{type:'dividend';amountMinor:string}|{type:'repay';loanId:string;amountMinor:string}|{type:'repay-full'|'repay-due';loanId:string}|{type:'rescue';principalMinor:string;offerId?:string}|{type:'refinance';loanId:string;replacementPrincipalMinor:string;offerId?:string}|{type:'pay-payroll-arrears';amountMinor:string}|{type:'ipo-issue';buyerId:string;shares:number}|{type:'ipo-trade';buyerId:string;sellerId:string;shares:number};
type Cmd={requestId:string;kind:'finance';input:{commandId:string;action:Action}};
type Result={sale?:{bookValueMinor:string;noncashExpenseMinor:string;resaleProceedsMinor:string;disposalGainLossMinor:string};dividendReceipt?:NonNullable<NonNullable<Finance['equity']>['dividends']>[number];equityReceipt?:NonNullable<Finance['equity']>['receipts'][number];cashBeforeMinor:string;cashAfterMinor:string;availableAfterMinor:string;debtBeforeMinor:string;debtAfterMinor:string;atSimS:number;lot:Finance['energy']['lots'][number]|null;contract:NonNullable<Finance['market']>['contracts'][number]|null;governance:Finance['governance'];journal:Finance['accounting']['journal']};
type Preview={cmd:Cmd;cursor:{revision:number;tag:string};result:Result};
const cursor=(d:Data)=>({revision:d.view.revision,tag:d.view.tag});
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
const amountOk=(v:string)=>/^[1-9]\d*$/.test(v);
const observedCompanyDays=(simTimeS:number,startSimS:number)=>((simTimeS-startSimS)/86400).toFixed(2);
function Disabled({label,reason}:{label:string;reason:string}){return <div className="rf-disabled"><button disabled type="button">{label}</button><small>{reason}</small></div>;}
function Postings({journal}:{journal:Finance['accounting']['journal']}){return <>{journal.map(j=><article className="rf-sub" key={j.eventId}><strong>{j.commandId}</strong><small className="rf-line">Simulation second {j.simTimeS} · {j.eventId}</small>{j.postings.map((p,i)=><Pair key={i} label={p.accountId}>{p.debitMinor!=='0'?'Dr '+money(p.debitMinor):'Cr '+money(p.creditMinor)}</Pair>)}</article>)}</>;}
type JournalEntry=Finance['accounting']['journal'][number];
type HistoryFilter='all'|'income'|'expenses'|'summary';
const historyFilters=[['all','All'],['income','Income'],['expenses','Expenses'],['summary','Summary']] as const;
const accountName=(id:string)=>id.replaceAll('-',' ').replace(/^./,c=>c.toUpperCase());
function simulationDate(seconds:number){
 const day=Math.floor(seconds/86400)+1,hour=Math.floor(seconds%86400/3600),minute=Math.floor(seconds%3600/60);
 return 'Sim day '+day.toLocaleString('en-IN')+' · '+String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
}
export function postedCashMovement(journal:JournalEntry){
 return journal.postings.reduce((minor,p)=>p.accountId==='cash'?minor+BigInt(p.debitMinor)-BigInt(p.creditMinor):minor,0n);
}
export function cashBalanceTrace(journal:readonly JournalEntry[],endCashMinor:string){
 const moves=journal.map(postedCashMovement).filter(x=>x!==0n).slice(-40),cash=BigInt(endCashMinor);
 let current=cash-moves.reduce((sum,change)=>sum+change,0n);
 return [current,...moves.map(change=>(current+=change))];
}
function BalanceFlow({journal,cashMinor}:{journal:readonly JournalEntry[];cashMinor:string}){
 const [open,setOpen]=useState(false);
 const movements=useMemo(()=>journal.map(entry=>({entry,cash:postedCashMovement(entry)})).filter(x=>x.cash!==0n).slice(-40),[journal]);
 const balances=cashBalanceTrace(journal,cashMinor);
 if(balances.length<2)return <section className="rf-card rf-finco-flow"><h2>Balance flow</h2><p>No posted cash movement yet.</p></section>;
 const first=balances[0],last=balances.at(-1)!,low=balances.reduce((a,b)=>a<b?a:b),high=balances.reduce((a,b)=>a>b?a:b),span=high-low;
 const path=balances.map((balance,i)=>{
  const x=6+i*288/(balances.length-1),y=span?88-Number((balance-low)*7600n/span)/100:50;
  return (i?'L':'M')+x+' '+y;
 }).join(' ');
 return <section className="rf-card rf-finco-flow"><div className="rf-history-heading"><div><h2>Balance flow</h2><small>Last {balances.length-1} posted cash movements</small></div><strong data-positive={last>=first}>{last>first?'+':''}{money(String(last-first))}</strong></div>
  <svg viewBox="0 0 300 100" role="img" aria-label={'Posted cash balance started at '+money(String(first))+' and ended at '+money(String(last))}>
   <path d="M6 12H294M6 50H294M6 88H294" fill="none" stroke="#333439"/>
   <path d={path+' L294 94 H6 Z'} fill="#106b5129"/>
   <path d={path} fill="none" stroke="#44c59d" strokeWidth="2.1" vectorEffect="non-scaling-stroke"/>
  </svg><small>In posting order · cash, not profit</small>
  <button className="rf-finco-drill-button" type="button" aria-expanded={open} aria-controls="rf-balance-postings" onClick={()=>setOpen(!open)}>{open?'Hide cash movements':'View cash movements'}</button>
  <div id="rf-balance-postings" hidden={!open}>{open&&[...movements].reverse().map(({entry,cash})=><TransactionRow key={entry.eventId} entry={entry} cash={cash}/>)}</div>
 </section>;
}
type CashFlow=Finance['accounting']['cashFlow'];
const categoryColours=['#34d399','#60a5fa','#fbbf73'];
function CashOutByCategory({rows,journal}:{rows:CashFlow;journal:readonly JournalEntry[]}){
 const [active,setActive]=useState<CashCategory>();
 const [limit,setLimit]=useState(12);
 const breakdown=useMemo(()=>reconcileCashOutRows(journal,rows),[journal,rows]);
 const detail=active&&breakdown?.[active];
 const segments=rows.map((r,i)=>({name:r.category,minor:BigInt(r.cashOutMinor),colour:categoryColours[i%categoryColours.length]})).filter(x=>x.minor>0n);
 const total=segments.reduce((a,x)=>a+x.minor,0n);
 let offset=0;
 return <section className="rf-card rf-finco-categories" aria-label="Cash out by category"><h2>Cash out by category</h2>
  {total<=0n?<p>No cash outflow has been posted yet.</p>:<div className="rf-finco-categories-grid">
   <figure><svg viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="42" stroke="#303036" strokeWidth="9" fill="none"/>
    {segments.map(x=>{const length=Number(x.minor*1000000n/total)/10000,start=offset;offset+=length;
     return <circle key={x.name} cx="50" cy="50" r="42" transform="rotate(-90 50 50)" pathLength="100" stroke={x.colour} strokeWidth="9" fill="none" strokeDasharray={length+' '+(100-length)} strokeDashoffset={-start}/>;})}
   </svg></figure><div><small>All posted cash out</small><strong>{money(String(total))}</strong><dl>
    {segments.map(x=><div key={x.name}><dt><i aria-hidden="true" style={{background:x.colour}}/>{breakdown?.[x.name].length?<button className="rf-finco-category-action" type="button" aria-expanded={active===x.name} aria-controls="rf-category-postings" onClick={()=>{setActive(active===x.name?undefined:x.name);setLimit(12);}}>{accountName(x.name)}<span aria-hidden="true">›</span></button>:accountName(x.name)}</dt><dd>{money(String(x.minor))}</dd></div>)}
   </dl></div>
  </div>}
  <small>Operating, investing and financing flows. Cash out is not the same as profit or expenses.</small>
  <div id="rf-category-postings" hidden={!detail}>
   {detail&&active&&<><h3>{accountName(active)} cash-out entries</h3>
    <p className="rf-history-caption">Amounts show only this category’s cash out. Open a row for the full journal entry.</p>
    {detail.slice(-limit).reverse().map(({entry,minor})=><TransactionRow key={entry.eventId} entry={entry} cash={-minor} labelCash={postedCashMovement(entry)}/>)}
    {detail.length>limit&&<button className="rf-finco-drill-button" type="button" onClick={()=>setLimit(limit+12)}>Show more entries</button>}</>}
  </div>
 </section>;
}
function SectionLinks({items}:{items:readonly (readonly [target:string,label:string])[]}){
 return <nav className="rf-finco-section-links" aria-label="Jump within this Finance section">{items.map(([target,label])=><button type="button" key={target} onClick={event=>{
  const main=event.currentTarget.closest('main'),heading=main?.querySelector<HTMLElement>('#'+target);
  heading?.focus({preventScroll:true});heading?.scrollIntoView({block:'start'});
 }}>{label}<span aria-hidden="true">↓</span></button>)}</nav>;
}
function transactionName(journal:JournalEntry,cash:bigint){
 const accounts=[...new Set(journal.postings.filter(p=>p.accountId!=='cash').map(p=>p.accountId))];
 const has=(id:string)=>accounts.includes(id);
 if(has('opening-equity'))return 'Opening equity contribution';
 if(has('issued-equity'))return 'Share issue';
 if(has('dividends-paid'))return 'Dividend paid';
 if(has('loan-principal'))return cash>0n?'Loan received':'Loan repayment';
 if(has('passenger-revenue')||has('cargo-revenue'))return 'Trip settlement';
 if(has('route-licence'))return 'Route licence';
 if(has('train-assets'))return cash>0n?'Train sale':cash<0n?'Train purchase':'Train asset adjustment';
 if(has('energy-inventory')&&cash<0n)return 'Energy purchase';
 return accounts.length===1?accountName(accounts[0]):'Journal entry';
}
function TransactionRow({entry,cash,labelCash=cash}:{entry:JournalEntry;cash:bigint;labelCash?:bigint}){
 const Icon=cash>0n?ArrowDownLeft:cash<0n?ArrowUpRight:Receipt;
 return <details className="rf-transaction" data-cash-direction={cash>0n?'in':cash<0n?'out':'none'}>
  <summary>
   <span className="rf-transaction-icon"><Icon size={17} aria-hidden="true"/></span>
   <span className="rf-transaction-label"><strong>{transactionName(entry,labelCash)}</strong><small title={'Simulation second '+entry.simTimeS}>{simulationDate(entry.simTimeS)}</small></span>
   <strong className="rf-transaction-amount">{cash>0n?'+':''}{cash===0n?'Non-cash':money(String(cash))}</strong>
  </summary>
  {entry.eventId==='r29-opening'&&<p className="rf-history-caption">Opening contribution before starter costs. The available balance above is spendable cash.</p>}
  <Postings journal={[entry]}/>
 </details>;
}
export function RailwayFinanceScreen({store,runner,runSerialized,localClock,revision,onExit,initialSection='summary'}:{store:Store;runner?:Runner;runSerialized?:RunSerialized;localClock?:ClockReview;revision?:number;onExit?:()=>void;initialSection?:'summary'|'ledger'|'energy'|'bank'|'company'|'staff'}){
 const [data,setData]=useState<Data>(),[tab,setTab]=useState<'ledger'|'energy'|'bank'|'company'|'staff'|'exchange'>(initialSection==='summary'?'ledger':initialSection),[unit,setUnit]=useState(''),[qty,setQty]=useState(''),[contract,setContract]=useState(''),[expiry,setExpiry]=useState(''),[loan,setLoan]=useState(''),[repay,setRepay]=useState(''),[rescue,setRescue]=useState(''),[account,setAccount]=useState('all'),[search,setSearch]=useState(''),[limit,setLimit]=useState(30),[preview,setPreview]=useState<Preview>(),[retry,setRetry]=useState<Preview>(),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[busy,setBusy]=useState(false);
 const [offer,setOffer]=useState(''),[recoveryOffer,setRecoveryOffer]=useState(''),[arrearsPay,setArrearsPay]=useState(''),[principal,setPrincipal]=useState(''),[role,setRole]=useState(''),[employee,setEmployee]=useState('');
 const [dividend,setDividend]=useState(''),[historyFilter,setHistoryFilter]=useState<HistoryFilter>('all');
 const [ipoBuyer,setIpoBuyer]=useState(''),[ipoSeller,setIpoSeller]=useState(''),[ipoShares,setIpoShares]=useState('100');
 const previewPanel=useRef<HTMLElement>(null);
 useEffect(()=>{if(preview){previewPanel.current?.focus();previewPanel.current?.scrollIntoView({block:'nearest'});}},[preview]);
 const gate=useRef(false),mounted=useRef(false),generation=useRef(0),wakeRef=useRef<(()=>void)|undefined>(undefined);
 const refresh=async()=>{const n=++generation.current,d=await store.financeView();if(mounted.current&&n===generation.current){setData(d);}return d;};
 useEffect(()=>{mounted.current=true;let disposed=false,cleanup:(()=>Promise<void>)|undefined;
  void refresh().catch(e=>{if(!disposed)setError(errorText(e));});
  if(runner)void bindRailwayLifecycle(runner,{canHeartbeat:()=>!gate.current&&!document.querySelector('main[aria-busy="true"],.rf-confirm'),onProgress:()=>{if(!disposed&&!document.querySelector('.rf-confirm'))void refresh().catch(e=>{if(!disposed)setError(errorText(e));});},onError:e=>{if(!disposed)setError(errorText(e));}}).then(x=>{if(disposed)void x.dispose();else{cleanup=x.dispose;wakeRef.current=x.wake;}}).catch(e=>{if(!disposed)setError(errorText(e));});
  return()=>{disposed=true;mounted.current=false;generation.current++;wakeRef.current=undefined;void cleanup?.();};
 },[store,runner]);
 useEffect(()=>{if(revision!==undefined&&!gate.current)void refresh().catch(e=>{if(mounted.current)setError(errorText(e));});},[revision]);
 const run=async(fn:()=>Promise<void>)=>{if(gate.current)return;gate.current=true;setBusy(true);setError('');try{const serial=runSerialized??runner?.runExclusive;await(serial?serial(fn):fn());}catch(e){if(mounted.current)setError(errorText(e));}finally{gate.current=false;if(mounted.current)setBusy(false);}};
 const f=data?.finance,a=f?.accounting,l=a?.liquidityView,g=f?.governance,market=f?.market;
 const blocked=!f?.supportsFinance?'Financial lifecycle unavailable':data?.view.recoveryRequired?'Recover authenticated save first':data?.view.catchupPending?'Finish offline catch-up first':runner&&!data?.view.clock?'Waiting for clock anchor':'';
 const inspect=(action:Action)=>void run(async()=>{if(!data||blocked)return;setPreview(undefined);setFeedback('');const key='finance:'+crypto.randomUUID(),cmd:Cmd={requestId:key,kind:'finance',input:{commandId:key,action}},e=cursor(await refresh());
  const r=await store.checkManagement(cmd,e);if(!r.ok){setError(r.reason);await refresh();return;}setPreview({cmd,cursor:e,result:r.result as Result});});
 const commit=(p:Preview)=>void run(async()=>{setPreview(undefined);setRetry(p);try{const latest=await refresh(),r=await confirmReviewed(store,p.cmd,p,cursor(latest),(before,after)=>{
  const terms=(v:Result)=>[v.cashBeforeMinor,v.cashAfterMinor,v.availableAfterMinor,v.debtBeforeMinor,v.debtAfterMinor,
    v.lot?.originalCostMinor,v.contract?.totalPriceMinor,v.equityReceipt?.priceMinor,v.equityReceipt?.totalMinor,v.equityReceipt?.shares,v.dividendReceipt?.allocations,v.sale?.resaleProceedsMinor,v.sale?.bookValueMinor,v.governance.stage,v.governance.currentReasons,
    v.journal.map(j=>j.postings)];
  return JSON.stringify(terms(before))===JSON.stringify(terms(after));
 },localClock??runner?.canRefreshReview);
  if(r.kind==='review'){setRetry(undefined);setPreview({...p,cursor:r.cursor,result:r.result});setFeedback('Saved terms changed. Review the updated preview before confirming.');return;}
  setRetry(undefined);setFeedback((r.receipt.replayed?'Already committed: ':'Committed: ')+p.cmd.input.action.type);await refresh();}catch(e){setError(errorText(e)+' — refresh and check durable receipt before retry.');try{await refresh();}catch{/* retain error */}}});
 const btn=(label:string,action:Action,reason='',showReason=true)=><div className="rf-action"><button type="button" disabled={busy||!!blocked||!!reason} onClick={()=>inspect(action)}>{label}</button>{reason&&showReason&&<small>{reason}</small>}</div>;
 const arrears=a?.balanceSheet.payrollPayableMinor??'0';
 const designated=f?.policy.ordinary?.offers.filter(o=>f.governancePolicy.progression?.recoveryOfferIds.includes(o.offerId))??[];
 const selectedRecovery=designated.length===1?designated[0].offerId:designated.find(o=>o.offerId===recoveryOffer)?.offerId;
 const recoveryTerms=selectedRecovery?{offerId:selectedRecovery}:{};
 const recoveryReason=g?.stage!=='GRACE'?'Available only in grace.':f?.policy.ordinary&&!selectedRecovery?'Select a designated recovery offer.':'';
 const selectedLoan=l?.loans.find(x=>x.loan.id===loan),servicing=f?.loanServicing.loans.find(x=>x.loanId===loan),stock=f?.energy.inventory.find(x=>x.unit===unit);
 const allowedContracts=market?.contracts.filter(c=>c.unit===unit&&c.status==='active')??[];
 const expiryNumber=/^\d+$/.test(expiry)?Number(expiry):NaN;
 const canExpiry=!!f&&Number.isSafeInteger(expiryNumber)&&expiryNumber>f.simTimeS&&expiryNumber-f.simTimeS<=(f.marketPolicy?.maxContractDurationS??0);
 const procureReason=g?.stage!=='HEALTHY'?'Company must be healthy.':!unit?'Choose an energy unit.':!amountOk(qty)?'Enter a positive whole quantity in the selected unit.':'';
 const filtered=tab==='ledger'&&historyFilter!=='summary'?(a?.journal??[]).flatMap(entry=>{
  if(account!=='all'&&!entry.postings.some(p=>p.accountId===account))return [];
  const cash=postedCashMovement(entry);
  if((historyFilter==='income'&&cash<=0n)||(historyFilter==='expenses'&&cash>=0n))return [];
  if(search&&![transactionName(entry,cash),entry.commandId,entry.eventId,...entry.postings.map(p=>p.accountId)].join(' ').toLowerCase().includes(search.toLowerCase()))return [];
  return [{entry,cash}];
 }).reverse():[];
 const update=(fn:()=>void)=>{setPreview(undefined);fn();};
 const eq=f?.equity??null,eqPol=f?.equityPolicy??null;
 const npcBuyer=ipoBuyer||(eqPol?.npcs[0]?.ownerId??'');
 const shareInput=/^[1-9]\d*$/.test(ipoShares.trim())?Number(ipoShares.trim()):0;
 const sharesNum=Number.isSafeInteger(shareInput)?shareInput:0;
 const ordinaryOffers=f?.policy.ordinary?.offers.filter(o=>!f.governancePolicy.progression?.recoveryOfferIds.includes(o.offerId))??[];
 const selectedOffer=ordinaryOffers.find(o=>o.offerId===offer);
 const npcBudget=eq?.npcBudgets.find(n=>n.ownerId===npcBuyer);
 const sellerHolding=eq?.shares.holdings.find(h=>h.ownerId===ipoSeller);
 const stockLimit=f?.stock?.limits.find(n=>n.ownerId===npcBuyer);
 const stockReason=!ipoSeller||!npcBuyer||ipoSeller===npcBuyer||!sharesNum?'Choose different NPC counterparties and a whole share quantity.':
  !f?.stock?'No executable stock market for this save.':f.stock.tradePriceMinor===null?'Current price is outside the game trading band.':
  !sellerHolding||sharesNum>sellerHolding.shares?'Selected seller does not hold that many shares.':
  !stockLimit||sharesNum>stockLimit.maxBuyShares?'Buyer cannot purchase that quantity at the current price.':'';
 return <main className="rf rf-finance" data-finance-tab={tab} aria-busy={busy}>
 <header className="rf-top"><div><small>RAILWAY CEO</small><h1>Finance</h1></div><button type="button" aria-label="Refresh financial state" disabled={busy} onClick={()=>void run(async()=>{await refresh();})}><RefreshCw size={20}/></button>{onExit&&<button type="button" disabled={busy} onClick={onExit}>Back</button>}</header>
 {!data||!f||!a||!l||!g?<section className="rf-card"><p role="status">{error?'Unable to read authenticated save.':'Loading financial state…'}</p>{error&&<p role="alert">{error}</p>}</section>:<>
 <section className="rf-ledger-instrument" aria-label="Company balances">
  <div className="rf-ledger-instrument-head"><Wallet size={18} aria-hidden="true"/><span>Company account</span><small title={'Simulation second '+l.simTimeS}>{simulationDate(l.simTimeS)}</small></div>
  <dl className="rf-ledger-readouts">
   <div className="rf-ledger-cash"><dt>Available balance</dt><dd>{money(l.availableCashMinor)}</dd></div>
   <div><dt>Cash balance</dt><dd>{money(l.cashMinor)}</dd></div>
   <div data-polarity={BigInt(a.accountingProfitMinor)<0n?'loss':'gain'}><dt>Accounting profit</dt><dd>{money(a.accountingProfitMinor)}</dd></div>
  </dl>
 </section>
 <nav className="rf-nav rf-finance-command" aria-label="Financial sections">{([{id:'ledger',label:'History',icon:Receipt},{id:'bank',label:'Bank',icon:Landmark},{id:'exchange',label:'Exchange',icon:ArrowLeftRight},{id:'company',label:'Company',icon:Building2},{id:'energy',label:'Energy',icon:Fuel},{id:'staff',label:'Staff',icon:Users}] as const).map(t=><button type="button" key={t.id} disabled={busy} aria-pressed={tab===t.id} onClick={()=>update(()=>setTab(t.id))}><t.icon aria-hidden="true" size={17}/>{t.label}</button>)}</nav>
 {blocked&&<p className="rf-blocked">{blocked} {runner&&data.view.catchupPending&&<button type="button" onClick={()=>wakeRef.current?.()}>Continue catch-up</button>}</p>}
 {error&&<p role="alert" className="rf-error">{error}</p>}{feedback&&<p role="status" className="rf-feedback">{feedback}</p>}
 {retry&&<button type="button" disabled={busy} onClick={()=>commit(retry)}>Retry same request (idempotent)</button>}
 {tab==='ledger'&&<>
 <section className="rf-card rf-history">
  <div className="rf-history-heading"><h2>Transactions</h2>{historyFilter!=='summary'&&<small aria-live="polite">{filtered.length.toLocaleString('en-IN')} {filtered.length===1?'entry':'entries'}</small>}</div>
  <div className="rf-history-filters" role="group" aria-label="Transaction filters">
   {historyFilters.map(([id,label])=><button key={id} type="button" aria-pressed={historyFilter===id} onClick={()=>{setHistoryFilter(id);setLimit(30);}}>{label}</button>)}
  </div>
  {historyFilter!=='summary'&&<>
   <details className="rf-history-options">
    <summary><SlidersHorizontal size={14} aria-hidden="true"/>Search and filter by account</summary>
    <p className="rf-history-caption">Newest first. Open a row for its journal. Income and Expenses filter by cash movement, not accounting profit.</p>
    <label>Account<select aria-label="Journal account" value={account} onChange={e=>{setAccount(e.target.value);setLimit(30);}}><option value="all">All accounts</option>{a.balances.map(b=><option key={b.accountId} value={b.accountId}>{accountName(b.accountId)}</option>)}</select></label>
    <label>Search<input type="search" value={search} onChange={e=>{setSearch(e.target.value);setLimit(30);}}/></label>
   </details>
   {(account!=='all'||search)&&<div className="rf-history-active"><span>Account or search filter active</span><button type="button" onClick={()=>{setAccount('all');setSearch('');setLimit(30);}}>Clear filters</button></div>}
   {filtered.slice(0,limit).map(({entry,cash})=><TransactionRow key={entry.eventId} entry={entry} cash={cash}/>)}
   {filtered.length===0&&<p>No posted entries match this view.</p>}
   {limit<filtered.length&&<button type="button" onClick={()=>setLimit(v=>v+30)}>Show more</button>}
  </>}
 </section>
 {historyFilter==='summary'&&<>
 <BalanceFlow journal={a.journal} cashMinor={l.cashMinor}/>
 <CashOutByCategory rows={a.cashFlow} journal={a.journal}/>
 <section className="rf-card"><h2>Company activity</h2><div className="rf-discovery" aria-label="Finance shortcuts">
  <div><Pair label="Credit grade">{f.creditRisk.grade}</Pair><button type="button" disabled={busy} onClick={()=>update(()=>setTab('bank'))}>Open banking and credit</button></div>
  <div><Pair label="Fictional IPO">{f.ipoEligibility.eligible?'Eligible for a reviewed offer':f.ipoEligibility.reason}</Pair><button type="button" disabled={busy} onClick={()=>update(()=>setTab('company'))}>Open IPO, shares and dividends</button></div>
  <div><Pair label="Posted transactions">{a.journal.length}</Pair><button type="button" disabled={busy} onClick={()=>setHistoryFilter('all')}>Inspect accounting entries</button></div>
 </div></section>
 <section className="rf-card"><h2>Cash is not profit</h2><MoneyRows rows={ [['Cash balance',l.cashMinor],['Reserved cash',l.reservedCashMinor],['Available cash',l.availableCashMinor],['Recognized revenue',a.revenueMinor],['Operating costs',a.operatingCostsMinor],['Operating margin',a.operatingMarginMinor],['Operating profit',a.operatingProfitMinor],['Accounting profit',a.accountingProfitMinor],['Book equity',a.equityMinor],['Debt payoff amount',l.totalPayoffMinor]]}/><p>Posted at accounting second {l.simTimeS}. Simulation second {f.simTimeS}. Reservations are not expenses.</p></section>
 <FinanceStatements accounting={a}/>
 <section className="rf-card"><h2>Cash flow by category</h2>{a.cashFlow.map(c=><div className="rf-sub" key={c.category}><h3>{c.category}</h3><MoneyRows rows={ [['Cash in',c.cashInMinor],['Cash out',c.cashOutMinor],['Net cash flow',c.netMinor]]}/></div>)}</section>
 <section className="rf-card"><h2>Trailing seven-day posted report</h2>{f.period?<><p>Simulation seconds [{f.period.startSimS}, {f.period.endSimS}) — exclusive end; excludes transactions at the current accounting second.</p><MoneyRows rows={ [['Opening cash',f.period.openingCashMinor],['Closing cash',f.period.closingCashMinor],['Cash flow',f.period.cashFlowNetMinor],['Revenue',f.period.revenueMinor],['Operating costs',f.period.operatingCostsMinor],['Depreciation',f.period.depreciationMinor],['Interest',f.period.interestMinor],['Disposal gain / loss',f.period.disposalGainLossMinor],['Accounting profit',f.period.accountingProfitMinor]]}/></>:<p>No completed reporting interval yet. Lifetime posted values above remain available.</p>}</section>
 <section className="rf-card"><h2>Account balances</h2>{a.balances.map(b=><Pair key={b.accountId} label={accountName(b.accountId)}>{money(b.debitBalanceMinor)}</Pair>)}<p>Debit balance convention; credit balances are negative.</p></section>
 </>}
 </>}
 {tab==='energy'&&<>
 <SectionLinks items={market?[['rf-energy-procurement','Refill & price lock'],['rf-energy-contracts','Contracts'],['rf-energy-storage','Storage controls']]:[['rf-energy-storage','Storage controls']]}/>
 <FinanceEnergyVisuals finance={f}/>
 <section className="rf-card"><h2 id="rf-energy-storage" tabIndex={-1}>Energy storage</h2><details><summary>Actual inventory lots</summary>{f.energy.lots.map(x=><div className="rf-sub" key={x.lot.id}><strong>{x.lot.id}</strong><Pair label="Remaining quantity">{financeEnergyQuantity(x.lot.energy.quantity,x.lot.energy.unit)}</Pair><Pair label="Reserved">{financeEnergyQuantity(x.lot.reservedQuantity,x.lot.energy.unit)}</Pair><Pair label="Remaining cost">{money(x.lot.costMinor)}</Pair><Pair label="Source">{x.source.kind}</Pair></div>)}</details>{f.marketPolicy?.procurementPolicy?.capacityUpgrades.length?f.marketPolicy.procurementPolicy.capacityUpgrades.map(rule=><div className="rf-sub" key={rule.unit}><Pair label={rule.unit+' increment / maximum'}>{financeEnergyQuantity(rule.increment,rule.unit)} / {financeEnergyQuantity(rule.maxCapacity,rule.unit)}</Pair><Pair label="Configured cost">{money(rule.costMinor)}</Pair>{btn('Preview '+rule.unit+' capacity upgrade',{type:'upgrade-capacity',unit:rule.unit},g.stage!=='HEALTHY'?'Company must be healthy.':'')}</div>):<Disabled label="Upgrade tank / capacity" reason="No configured capacity upgrade policy."/>}</section>
 {market?<><section className="rf-card"><h2 id="rf-energy-procurement" tabIndex={-1}>Spot procurement & price lock</h2><p>Fictional game market. Purchases debit actual cash; a contract locks terms but does not deliver stock until drawn.</p>{market.prices.map(p=><Pair key={p.unit} label={financeEnergyQuantity(p.priceQuantity,p.unit)}>{money(p.priceMinor)}</Pair>)}<Pair label="Next price tick">{market.secondsUntilUpdate===null?'Unavailable':market.secondsUntilUpdate+' simulation seconds'}</Pair>
 <label>Energy unit<select aria-label="Energy unit" disabled={busy} value={unit} onChange={e=>update(()=>{setUnit(e.target.value);setContract('');})}><option value="">Choose unit</option>{market.prices.map(p=><option key={p.unit}>{p.unit}</option>)}</select></label>
 <label>Quantity in selected unit<input aria-label="Energy quantity" inputMode="numeric" value={qty} disabled={busy} onChange={e=>update(()=>setQty(e.target.value))}/></label>{stock&&<small>Free capacity: {financeEnergyQuantity(BigInt(stock.capacity)-BigInt(stock.onHand),unit)}</small>}
 <label>Price source<select aria-label="Price source" disabled={busy} value={contract} onChange={e=>update(()=>setContract(e.target.value))}><option value="">Spot price</option>{allowedContracts.map(c=><option value={c.id} key={c.id}>{c.id} · {financeEnergyQuantity(c.drawableQuantity,c.unit)} available</option>)}</select></label>
 {btn('Preview energy purchase',{type:'purchase',unit,quantity:qty,contractId:contract||null},procureReason||(!stock?'No configured storage for this unit.':amountOk(qty)&&BigInt(qty)>BigInt(stock.capacity)-BigInt(stock.onHand)?'Quantity exceeds free storage.':''))}
 <label>Contract expiry (simulation second)<input aria-label="Contract expiry" inputMode="numeric" value={expiry} disabled={busy} onChange={e=>update(()=>setExpiry(e.target.value))}/></label><small>Maximum configured duration: {f.marketPolicy?.maxContractDurationS} seconds.</small>
 {btn('Preview price-lock contract',{type:'contract',unit,quantity:qty,expiresAtSimS:expiryNumber},procureReason||(!canExpiry?'Enter an expiry inside the configured duration.':''))}
 {f.marketPolicy?.procurementPolicy?.electricityMode==='prepaid-stock'&&unit==='Wh'&&btn('Preview prepaid electricity',{type:'prepay-electricity',quantity:qty,expiresAtSimS:expiryNumber},procureReason||(!canExpiry?'Enter valid expiry.':''))}
 </section><section className="rf-card"><h2 id="rf-energy-contracts" tabIndex={-1}>Energy contracts</h2>{market.contracts.length?market.contracts.map(c=><div className="rf-sub" key={c.id}><strong>{c.id} · {c.status}</strong><Pair label="Locked total">{money(c.totalPriceMinor)}</Pair><Pair label="Remaining quantity">{financeEnergyQuantity(c.remainingQuantity,c.unit)}</Pair><Pair label="Expiry">{c.expiresAtSimS}</Pair></div>):<p>No price-lock contracts.</p>}</section></>:<p className="rf-card">No configured energy market; procurement unavailable.</p>}
 {f.marketPolicy?.procurementPolicy?.consultants.length?<section className="rf-card"><h2>Energy consultants</h2>{f.marketPolicy.procurementPolicy.consultants.map(rule=><div className="rf-sub" key={rule.unit}><Pair label={rule.unit+' fee'}>{money(rule.feeMinor)}</Pair><Pair label="Duration / extra discount">{rule.durationS} s / {rule.extraDiscountBps/100}%</Pair>{btn('Preview '+rule.unit+' consultant',{type:'hire-consultant',unit:rule.unit},g.stage!=='HEALTHY'?'Company must be healthy.':'')}</div>)}{market?.procurement?.consultants.map(c=><Pair key={c.id} label={c.unit+' consultant expires'}>{c.expiresAtSimS} · {c.active?'Active':'Expired'}</Pair>)}</section>:<Disabled label="Hire energy consultant" reason="No configured consultant policy."/>}
 </>}
 {tab==='bank'&&<>
 <SectionLinks items={[[ 'rf-bank-offers','Loan offers'],['rf-bank-repayment','Repayments']]}/>
 <FinanceBankVisual f={f}/><CreditRiskCard risk={f.creditRisk}/>
 <section className="rf-card"><h2 id="rf-bank-offers" tabIndex={-1}>Banking & liabilities</h2><MoneyRows rows={ [['Remaining credit ceiling',l.remainingCreditMinor],['Principal outstanding',l.principalOutstandingMinor],['Recognized interest',l.interestOutstandingMinor],['Total recorded debt',l.totalDebtMinor],['Current payoff',f.loanPayoff.totalPayoffMinor]]}/><Pair label="Interest ceiling">{f.policy.maxInterestBps/100}% per configured period</Pair><Pair label="Period / max term">{f.policy.interestPeriodS} / {f.policy.maxTermS} s</Pair><p>Credit ceiling is not an available loan offer.</p>{ordinaryOffers.length?<><h3>Configured lender offers</h3>{ordinaryOffers.map(o=><div className="rf-sub" key={o.offerId}><strong>{o.lenderId} · {o.offerId}</strong><Pair label="Principal range">{money(o.minPrincipalMinor)} – {money(o.maxPrincipalMinor)}</Pair><Pair label="Interest / term">{o.interestBps/100}% / {o.termS} s</Pair><Pair label="Installment period">{o.installmentPeriodS} s</Pair><Pair label="Offer window">{lenderWindow(o,f.simTimeS)} · {o.validFromSimS.toLocaleString('en-IN')} to before {o.expiresAtSimS.toLocaleString('en-IN')} sim s</Pair><Pair label="Minimum available cash">{money(o.minAvailableCashMinor)}</Pair><Pair label="Early payment">{o.earlyRepayment==='allowed'?'Allowed':'Due only'}</Pair><button type="button" aria-pressed={offer===o.offerId} disabled={busy||lenderWindow(o,f.simTimeS)!=='Open'} onClick={()=>update(()=>{setOffer(o.offerId);setPrincipal(o.minPrincipalMinor);})}>Select offer</button></div>)}<Pair label="Selected offer">{selectedOffer?.lenderId??'None'}</Pair><label>Requested principal (paise)<input inputMode="numeric" maxLength={24} value={principal} disabled={busy} onChange={e=>update(()=>setPrincipal(e.target.value))}/></label>{amountOk(principal)&&<Pair label="Requested in game rupees">{money(principal)}</Pair>}{btn('Preview ordinary loan',{type:'borrow-offer',offerId:offer,principalMinor:principal},g.stage!=='HEALTHY'?'Company must be healthy.':principalReviewReason(selectedOffer,principal,f.simTimeS,l.availableCashMinor,l.remainingCreditMinor))}</>:<Disabled label="Request new ordinary loan" reason="No configured lender offers."/>}</section>
 <section className="rf-card"><h2 id="rf-bank-repayment" tabIndex={-1}>Outstanding loans</h2>{l.loans.map(x=>{const live=f.loanPayoff.loans.find(row=>row.loanId===x.loan.id),due=f.loanServicing.loans.find(row=>row.loanId===x.loan.id);return <div className="rf-sub" key={x.loan.id}><strong>{x.loan.id} · {due?.matured?'matured-unpaid':x.status}</strong><MoneyRows rows={ [['Original principal',x.loan.principalMinor],['Remaining principal',x.loan.remainingMinor],['Interest outstanding',x.interestOutstandingMinor],['Unrecognized interest',live?.unpostedInterestMinor??'0'],['Payoff',live?.payoffMinor??'0']]}/><Pair label="Interest per period">{x.loan.interestBps/100}%</Pair><Pair label="Maturity second">{x.loan.maturityS}</Pair>{due&&<><Pair label="Principal due now">{money(due.principalDueMinor)}</Pair><Pair label="Payment due including interest">{money(due.paymentDueMinor)}</Pair><Pair label="Next scheduled second">{due.nextDueSimS??'None'}</Pair></>}</div>;})}{!l.loans.length&&<p>No loans recorded.</p>}
 <label>Loan<select aria-label="Loan to repay" value={loan} disabled={busy} onChange={e=>update(()=>{setLoan(e.target.value);setRepay('');})}><option value="">Choose outstanding loan</option>{l.loans.filter(x=>x.status!=='repaid').map(x=><option key={x.loan.id}>{x.loan.id}</option>)}</select></label><label>Repayment (INR minor units / paise)<input aria-label="Repayment minor units" inputMode="numeric" disabled={busy} value={repay} onChange={e=>update(()=>setRepay(e.target.value))}/></label>{selectedLoan&&<button type="button" disabled={busy||!!blocked||selectedLoan.status==='repaid'} onClick={()=>inspect({type:'repay-full',loanId:loan})}>Preview full payoff</button>}
 {servicing&&btn('Preview installment due',{type:'repay-due',loanId:loan},servicing.paymentDueMinor==='0'?'No installment currently due.':'')}
 {btn('Preview repayment',{type:'repay',loanId:loan,amountMinor:repay},!selectedLoan||selectedLoan.status==='repaid'?'Choose an outstanding loan.':!amountOk(repay)?'Enter positive minor units.':'')}</section></>}
 {tab==='staff'&&<><section className="rf-card"><h2>Workforce & payroll</h2><Pair label="Payroll period">{f.staffPolicy.payrollPeriodS} simulation seconds</Pair>{f.staffPolicy.staff.map(x=><Pair key={x.employeeId} label={x.employeeId}>{money(x.minorPerPeriod)} / period</Pair>)}{f.staffPolicy.crew.map(x=><Pair key={x.employeeId} label={x.employeeId}>{x.roleId} · configured crew</Pair>)}{f.workforce?<><h3>Recorded employees</h3>{f.workforce.employees.map(e=><div className="rf-sub" key={e.employeeId}><strong>{e.employeeId} · {e.roleId}</strong><Pair label="Hired / ended">{e.hiredAtSimS} / {e.firedAtSimS??'Active'}</Pair>{e.firedAtSimS===null&&f.staffPolicy.workforce?.roles.some(r=>r.roleId===e.roleId&&r.kind==='staff')&&btn('Preview terminate employment',{type:'fire-staff',employeeId:e.employeeId},g.stage!=='HEALTHY'?'Company must be healthy.':'')}</div>)}<label>Staff role<select value={role} disabled={busy} onChange={e=>update(()=>setRole(e.target.value))}><option value="">Choose role</option>{f.staffPolicy.workforce?.roles.filter(r=>r.kind==='staff').map(r=><option key={r.roleId} value={r.roleId}>{r.roleId} · {money(r.minorPerPeriod)} / period</option>)}</select></label><label>Employee ID<input maxLength={80} value={employee} disabled={busy} onChange={e=>update(()=>setEmployee(e.target.value))}/></label>{btn('Preview hire staff',{type:'hire-staff',employeeId:employee.trim(),roleId:role},g.stage!=='HEALTHY'?'Company must be healthy.':!role||!employee.trim()?'Choose role and ID.':'')}<h3>Recorded crew duties</h3>{f.workforce.duties.map(d=><Pair key={d.tripId} label={d.tripId}>{d.status}</Pair>)}</>:<p>Dynamic workforce policy not configured.</p>}<Disabled label="Change train crew assignment" reason="Fixed movement configuration requires authenticated migration."/></section><section className="rf-card"><h2>Posted payroll</h2>{f.payroll.length?f.payroll.slice(-30).reverse().map(p=><div className="rf-sub" key={p.periodIndex}><Pair label={'Period '+p.periodIndex}>{money(p.totalCostMinor)}</Pair>{p.staff.map(s=><Pair key={s.employeeId} label={s.employeeId}>{money(s.costMinor)}</Pair>)}</div>):<p>No completed payroll period.</p>}</section></>}
 {tab==='company'&&<>
 <SectionLinks items={[[ 'rf-company-value','Assets & liabilities'],['rf-company-recovery','Company health']]}/>
 <FinanceCompanyVisual f={f}/>
 <section className="rf-card"><h2 id="rf-company-value" tabIndex={-1}>Company value</h2>{f.valuation?<MoneyRows rows={ [['Cash',f.valuation.cashMinor],['Energy inventory',f.valuation.energyInventoryMinor],['Gross train assets',f.valuation.grossTrainAssetsMinor],['Accumulated depreciation',f.valuation.accumulatedDepreciationMinor],['Net train assets',f.valuation.netTrainAssetsMinor],['Total assets',f.valuation.totalAssetsMinor],['Recognized liabilities',f.valuation.totalLiabilitiesMinor],['Net equity',f.valuation.netEquityMinor],['Unrecognized interest',f.valuation.unrecognizedInterestMinor],['Payoff-adjusted equity',f.valuation.payoffAdjustedEquityMinor]]}/>:<p className="rf-blocked">Valuation unavailable: {f.valuationError}</p>}</section>
 <section className="rf-card"><h2 id="rf-company-recovery" tabIndex={-1}>Solvency & recovery</h2><Pair label="Stage">{g.stage}</Pair><Pair label="Grace deadline">{g.deadline??'None'}</Pair><Pair label="Next review">{g.nextReviewSimS??'None'}</Pair><Pair label="Completed trips">{g.completedTrips}</Pair><Pair label="Reliability">{g.reliabilityBps===null?'Not measured':g.reliabilityBps/100+'%'}</Pair><MoneyRows rows={ [['Rescue budget remaining',g.rescueRemainingMinor],['Debt payoff',g.remainingDebtMinor],...(arrears!=='0'?[['Unpaid payroll',arrears] as const]:[]) ]}/>{g.currentReasons.map(r=><p key={r} className="rf-blocked">{r}</p>)}<details><summary>Governance history</summary>{g.history.map((h,i)=><Pair key={i} label={String(h.atSimS)}>{h.state} · {h.reasons.join(', ')}</Pair>)}</details>
 {arrears!=='0'&&<><label>Payroll arrears payment (paise)<input aria-label="Payroll arrears payment" inputMode="numeric" disabled={busy} value={arrearsPay} onChange={e=>update(()=>setArrearsPay(e.target.value))}/></label>
 {btn('Preview arrears payment',{type:'pay-payroll-arrears',amountMinor:arrearsPay},!amountOk(arrearsPay)?'Enter positive minor units.':BigInt(arrearsPay)>BigInt(arrears)||BigInt(arrearsPay)>BigInt(l.availableCashMinor)?'Payment exceeds payroll owed or available cash.':'')}</>}
 {designated.length>1&&<label>Recovery offer<select disabled={busy} value={recoveryOffer} onChange={e=>update(()=>setRecoveryOffer(e.target.value))}><option value="">Choose designated offer</option>{designated.map(x=><option key={x.offerId} value={x.offerId}>{x.lenderId}</option>)}</select></label>}
 <label>Rescue or replacement principal (paise)<input aria-label="Recovery principal minor units" inputMode="numeric" disabled={busy} value={rescue} onChange={e=>update(()=>setRescue(e.target.value))}/></label><Pair label="Configured rescue term / rate">{f.governancePolicy.rescueTermS} s / {f.governancePolicy.rescueInterestBps/100}%</Pair>
 {btn('Preview authorized rescue',{type:'rescue',principalMinor:rescue,...recoveryTerms},recoveryReason||(!amountOk(rescue)?'Enter positive principal.':''))}
 <label>Loan to refinance<select aria-label="Loan to refinance" value={loan} disabled={busy} onChange={e=>update(()=>setLoan(e.target.value))}><option value="">Choose outstanding loan</option>{l.loans.filter(x=>x.status!=='repaid').map(x=><option key={x.loan.id}>{x.loan.id}</option>)}</select></label>{btn('Preview authorized refinance',{type:'refinance',loanId:loan,replacementPrincipalMinor:rescue,...recoveryTerms},recoveryReason||(!selectedLoan||selectedLoan.status==='repaid'||!amountOk(rescue)?'Select loan and positive replacement principal.':''))}
 {g.stage==='LIQUIDATION'&&<>
  <p>Liquidation is irreversible. Settle unfinished trips and debts before archiving. Nothing is automatically sold or reset.</p>
  {f.liquidationAssets?.map(t=><div key={t.trainId}>{btn('Preview liquidation of '+t.trainId,{type:'liquidate-train',trainId:t.trainId})}</div>)}
  {btn('Preview remaining energy write-off',{type:'liquidate-stock'},g.stockEmpty?'Energy inventory is already empty.':'')}
  {btn('Preview archive company',{type:'restart'},g.liquidationComplete?'':'Resolve remaining assets, stock, trips and payable cash.')}
 </>}
 {g.restart&&<p>Archived company. Saved cash {money(g.restart.archivedCashMinor)} and debt {money(g.restart.archivedDebtMinor)} are retained in the record, not transferred to a new company.</p>}
 {f.commerce?.allowSellTrain==='yes'?<p>Ordinary fleet disposal is available under Operations → Fleet / Yard while healthy.</p>:<Disabled label="Liquidate assets / restart" reason="Controlled fleet disposal and new-company restart integration are deferred; no silent write-off or new cash."/>}
 </section></>}
 {(tab==='company'||tab==='exchange')&&<><section className="rf-card"><h2>{tab==='exchange'?'Stock exchange':'Progression & fictional IPO'}</h2><p>All shares and finance here are virtual game mechanics, never real securities.</p>
 {tab==='exchange'&&<>{eq&&eqPol&&<SectionLinks items={f.dividendEligibility?[[ 'rf-exchange-ipo','IPO review'],['rf-exchange-dividend','Dividends']]:[['rf-exchange-ipo','IPO review']]}/>}<FinanceExchangeVisuals finance={f}/></>}{f.fleetProgress?f.fleetProgress.tiers.map(t=><Pair key={t.id} label={t.id}>{t.eligible?'Fleet limit '+t.fleetLimit:'Locked · '+t.missing.join(', ')}</Pair>):g.unlocks.map(u=><Pair key={u.id} label={u.id}>{u.eligible?'Eligible':'Locked'}</Pair>)}
 {eq&&eqPol?<>
  <Pair label="Issued shares / cap">{eq.shares.issued} / {eqPol.maxIssued}</Pair>
  <Pair label="IPO subscription price">{money(eqPol.subscriptionPriceMinor)} / share</Pair>
  {tab!=='exchange'&&<><Pair label="Capital raised">{money(eq.companyContributionsMinor)}</Pair>
  <h4>Shareholders</h4>
  {eq.shares.holdings.map(h=><Pair key={h.ownerId} label={h.ownerId}>{h.shares} shares ({Math.round(h.shares*10000/eq.shares.issued)/100}%)</Pair>)}</>}
  {f.dividendEligibility&&<><h4 id="rf-exchange-dividend" tabIndex={-1}>Virtual dividend</h4>
  <Pair label="Maximum eligible payout">{money(f.dividendEligibility.capMinor)}</Pair>
  <Pair label="Lifetime paid">{money(eq.totalDividendsMinor??'0')}</Pair>
  <Pair label="Required cash reserve">{money(f.dividendEligibility.reserveMinor)}</Pair>
  <label>Payout in paise<input inputMode="numeric" value={dividend} disabled={busy} onChange={e=>update(()=>setDividend(e.target.value))}/></label>
  {btn('Preview virtual dividend',{type:'dividend',amountMinor:dividend},f.dividendEligibility.pendingReason??(!amountOk(dividend)||BigInt(dividend)>BigInt(f.dividendEligibility.capMinor)?'Enter an eligible amount.':''))}
  </>}{!f.dividendEligibility&&<p>Dividend distributions are not enabled by this company’s saved rules.</p>}
  <h4 id="rf-exchange-ipo" tabIndex={-1}>Issue fictional IPO equity</h4>
  <Pair label="Listing review">{f.ipoEligibility.eligible?'Eligible for a reviewed offer':f.ipoEligibility.reason}</Pair>
  {f.ipoEligibilityPolicy&&'classification' in f.ipoEligibilityPolicy&&<p>Game policy: minimum {f.ipoEligibilityPolicy.minCompanyAgeSimS/86400} simulation days, {f.ipoEligibilityPolicy.minCompletedTrips} completed trips, positive 7-day operating margin, no debt or payroll arrears, and existing cash and equity floors.</p>}
  {f.ipoEligibilityPolicy&&<div className="rf-sub" role="group" aria-label="Listing inputs">
   <Pair label="Operating age / minimum">{observedCompanyDays(f.simTimeS,eqPol.startSimS)} / {f.ipoEligibilityPolicy.minCompanyAgeSimS/86400} sim days</Pair>
   <Pair label="Completed trips / minimum">{g.completedTrips} / {f.ipoEligibilityPolicy.minCompletedTrips}</Pair>
   <Pair label="Available cash / issuance floor">{money(l.availableCashMinor)} / {money(eqPol.minAvailableCashMinor)}</Pair>
   <Pair label="Payoff-adjusted equity / issuance floor">{f.valuation?money(f.valuation.payoffAdjustedEquityMinor):'Unavailable'} / {money(eqPol.minPayoffEquityMinor)}</Pair>
   <Pair label="Unpaid payroll / allowance">{money(arrears)} / {money(f.ipoEligibilityPolicy.maxUnpaidPayrollMinor)}</Pair>
  </div>}
  <label>Investor syndicate<select value={npcBuyer} disabled={busy} onChange={e=>update(()=>setIpoBuyer(e.target.value))}>{eqPol.npcs.map(n=>{const b=eq.npcBudgets.find(x=>x.ownerId===n.ownerId);return <option key={n.ownerId} value={n.ownerId}>{n.ownerId} · budget {money(b?.availableMinor??n.openingBudgetMinor)}</option>;})}</select></label>
  <label>Share quantity<input inputMode="numeric" maxLength={16} value={ipoShares} disabled={busy} onChange={e=>update(()=>setIpoShares(e.target.value))}/></label>
  {btn('Preview IPO share issue',{type:'ipo-issue',buyerId:npcBuyer,shares:sharesNum},!f.ipoEligibility.eligible?f.ipoEligibility.reason:!npcBuyer||sharesNum<1?'Select investor and share quantity.':eq.shares.issued+sharesNum>eqPol.maxIssued?'Exceeds maximum issued cap.':npcBudget&&BigInt(eqPol.subscriptionPriceMinor)*BigInt(sharesNum)>BigInt(npcBudget.availableMinor)?'Investor budget is below the proposed consideration.':'',f.ipoEligibility.eligible)}
  {f.stock&&<div className="rf-sub"><h4>Fictional stock valuation</h4>
   {tab!=='exchange'&&<><Pair label="Book value per share">{money(f.stock.bookPerShareMinor)}</Pair>
   <Pair label="Indicative game valuation">{money(f.stock.indicativePriceMinor)}</Pair>
   <Pair label="Executable price per share">{f.stock.tradePriceMinor===null?'Outside the game trading band':money(f.stock.tradePriceMinor)}</Pair>
   <Pair label="Circulating NPC shares">{f.stock.circulatingNpcShares}</Pair></>}
   <Pair label="Buyer capacity across eligible sellers">{stockLimit?.maxBuyShares??'Unavailable'}</Pair>
  </div>}
  {eq.shares.holdings.some(h=>eqPol.npcs.some(n=>n.ownerId===h.ownerId))&&<>
   <h4>Secondary NPC share transfer</h4>
   <label>Seller syndicate<select value={ipoSeller} disabled={busy} onChange={e=>update(()=>setIpoSeller(e.target.value))}><option value="">Select NPC seller</option>{eq.shares.holdings.filter(h=>eqPol.npcs.some(n=>n.ownerId===h.ownerId)).map(h=><option key={h.ownerId} value={h.ownerId}>{h.ownerId} ({h.shares} shares)</option>)}</select></label>
   {btn('Preview NPC share trade',{type:'ipo-trade',buyerId:npcBuyer,sellerId:ipoSeller,shares:sharesNum},g.stage!=='HEALTHY'?'Company must be healthy.':stockReason)}
  </>}{!eq.shares.holdings.some(h=>eqPol.npcs.some(n=>n.ownerId===h.ownerId))&&<p>No NPC shares have been issued yet. A completed eligible issue supplies secondary-market holdings.</p>}
  <ShareActivity equity={eq}/>
 </>:<p role="status">Share issuance and trading are unavailable under this company’s saved rules. Your existing financial records are unchanged.</p>}
 </section></>}
 {preview&&<section ref={previewPanel} tabIndex={-1} className="rf-card rf-confirm" aria-label="Confirm financial action"><h2>Confirm {preview.cmd.input.action.type}</h2><p>Validated against saved revision {preview.cursor.revision}; nothing committed yet.</p><MoneyRows rows={ [['Cash before',preview.result.cashBeforeMinor],['Cash after',preview.result.cashAfterMinor],['Available after',preview.result.availableAfterMinor],['Debt before',preview.result.debtBeforeMinor],['Debt after',preview.result.debtAfterMinor]]}/>{preview.result.sale&&<MoneyRows rows={ [['Carrying value',preview.result.sale.bookValueMinor],['Liquidation proceeds',preview.result.sale.resaleProceedsMinor],['Disposal gain or loss',preview.result.sale.disposalGainLossMinor]]}/>}{preview.result.dividendReceipt?.allocations.map(x=><Pair key={x.ownerId} label={x.ownerId}>{money(x.amountMinor)}</Pair>)}{preview.result.equityReceipt&&<MoneyRows rows={ [['Share price',preview.result.equityReceipt.priceMinor],['Fictional consideration',preview.result.equityReceipt.totalMinor]]}/>}{preview.result.lot&&<Pair label="Actual purchase cost">{money(preview.result.lot.originalCostMinor)}</Pair>}{preview.result.contract&&<Pair label="Contract locked total">{money(preview.result.contract.totalPriceMinor)}</Pair>}<Pair label="Resulting solvency">{preview.result.governance.stage}</Pair><Postings journal={preview.result.journal}/><button className="rf-primary" type="button" disabled={busy||!!blocked} onClick={()=>commit(preview)}>Confirm financial commit</button><button className="rf-danger" type="button" disabled={busy} onClick={()=>setPreview(undefined)}>Cancel preview</button></section>}
 <footer>Saved revision {data.view.revision} · Company {f.companyId} · Fictional currency · Source: actual ledger and simulation.</footer>
 </>}
 </main>;
}
