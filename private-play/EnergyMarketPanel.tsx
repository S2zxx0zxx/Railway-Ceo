import {confirmReviewed,type ClockReview,type RunSerialized} from '../src/ui/railway/confirm-reviewed';
import {useEffect,useId,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {Fuel, Zap} from 'lucide-react';
import type {Management} from '../src/rail/map/projection';
import type {GuestSession} from '../src/rail/guest';
import {GameOverlay, OverlayBand} from './GameOverlay';
import './energy-market.css';
import './finco-energy-service.css';

type Store=GuestSession['store'];
type Data=Awaited<ReturnType<Store['financeView']>>;
type Finance=Data['finance'];
type Unit='mL'|'Wh';
type Action={type:'purchase';unit:Unit;quantity:string;contractId:string|null}|{type:'contract';supplierId:string;unit:Unit;quantity:string;expiresAtSimS:number}|{type:'prepay-electricity';quantity:string;expiresAtSimS:number}|{type:'upgrade-capacity'|'hire-consultant';unit:Unit};
type Command={requestId:string;kind:'finance';input:{commandId:string;action:Action}};
type Cursor={revision:number;tag:string};
type Result={cashBeforeMinor:string;cashAfterMinor:string;availableAfterMinor:string;lot:Finance['energy']['lots'][number]|null;contract?:NonNullable<Finance['market']>['contracts'][number]|null};
type Stock=Finance['energy']['inventory'][number];
type Preview={command:Command;cursor:Cursor;result:Result;label:string;storage:Pick<Stock,'capacity'|'onHand'>|undefined};
type History=NonNullable<Finance['market']>['history'][number];

const unitLabel=(u:Unit)=>u==='mL'?'L':'kWh';
const textError=(e:unknown)=>e instanceof Error?e.message:String(e);
export function parseEnergyAmount(input:string):bigint|null{
  const m=/^(\d{1,27})(?:\.(\d{1,3}))?$/.exec(input.trim());
  return m?BigInt(m[1])*1000n+BigInt((m[2]??'').padEnd(3,'0')):null;
}
function rawText(raw:bigint|string,localized=false){
  const n=BigInt(raw),whole=n/1000n,fraction=(n%1000n).toString().padStart(3,'0').replace(/0+$/,'');
  return (localized?whole.toLocaleString('en-IN'):whole.toString())+(fraction?'.'+fraction:'');
}
export const amount=(v:bigint|string,u:Unit)=>rawText(v,true)+' '+unitLabel(u);
function AmountLabel({value,unit}:{value:bigint|string;unit:Unit}){
  return <span className="rc-energy-amount"><span>{rawText(value,true)}</span><span>{unitLabel(unit)}</span></span>;
}
export function energyFillState(capacity:bigint,holding:bigint,draft:bigint|null,budgetMax?:bigint){
  const clamp=(n:bigint,max:bigint)=>n<0n?0n:n>max?max:n;
  const cap=capacity>0n?capacity:0n,stock=clamp(holding,cap),free=cap-stock;
  const limit=budgetMax===undefined?free:clamp(budgetMax,free);
  const selection=clamp(draft??0n,limit);
  const basis=(n:bigint,d:bigint)=>d>0n?Number(n*10000n/d)/100:0;
  const max=Number(limit<1000n?limit:1000n)||1;
  const value=limit>0n?Number((selection*BigInt(max)+limit/2n)/limit):0;
  return {actual:basis(stock,cap),preview:basis(stock+selection,cap),fraction:basis(selection,limit),selection,total:stock+selection,max,value};
}
function money(v:bigint|string){
  const n=BigInt(v),a=n<0n?-n:n;
  return (n<0n?'−':'')+'₹'+(a/100n).toLocaleString('en-IN')+'.'+(a%100n).toString().padStart(2,'0');
}
export function quoteEnergyEstimate(quantity:bigint,price:{priceMinor:string;priceQuantity:string},discountBps=0){
  const d=BigInt(price.priceQuantity)*10000n,n=quantity*BigInt(price.priceMinor)*(10000n-BigInt(discountBps));
  return (n+d-1n)/d;
}
export function affordableEnergy(freeStorage:bigint,cash:bigint,price:{priceMinor:string;priceQuantity:string},discountBps=0,availableDelivery?:bigint){
  const free=availableDelivery!==undefined&&availableDelivery<freeStorage?availableDelivery:freeStorage;
  const unitCost=BigInt(price.priceMinor)*(10000n-BigInt(discountBps));
  if(free<=0n||cash<0n)return 0n;
  if(unitCost<=0n)return free;
  const affordable=cash*BigInt(price.priceQuantity)*10000n / unitCost;
  return affordable<free?affordable:free;
}
export function energyPurchaseAction(unit:Unit,quantity:bigint,prepaid:boolean,simTimeS:number,maxContractDurationS:number):Action{
  if(quantity<=0n)throw new Error('Enter a positive energy quantity.');
  if(unit!=='Wh'||!prepaid)return {type:'purchase',unit,quantity:String(quantity),contractId:null};
  if(!Number.isSafeInteger(simTimeS+maxContractDurationS)||maxContractDurationS<=0)throw new Error('Prepaid stock window is unavailable.');
  return {type:'prepay-electricity',quantity:String(quantity),expiresAtSimS:simTimeS+maxContractDurationS};
}
function energyPurchaseTerms(f:Finance|undefined,unit:Unit){
  const market=f?.market,policy=f?.marketPolicy?.procurementPolicy;
  const price=market?.prices.find(p=>p.unit===unit),stock=f?.energy.inventory.find(i=>i.unit===unit);
  const rule=f?.marketPolicy?.rules.find(r=>r.unit===unit),active=market?.procurement?.consultants.find(r=>r.unit===unit&&r.active);
  const free=stock?BigInt(stock.capacity)-BigInt(stock.onHand):0n;
  const prepaid=unit==='Wh'&&policy?.electricityMode==='prepaid-stock';
  const discount=prepaid?(rule?.contractDiscountBps??0)+(active?.extraDiscountBps??0):0;
  const available=BigInt(f?.accounting.liquidityView.availableCashMinor??0);
  const delivery=market?.delivery?.units.find(d=>d.unit===unit);
  const deliveryAvailable=delivery?BigInt(delivery.available):undefined;
  const limit=price?affordableEnergy(free,available,price,discount,deliveryAvailable):0n;
  return {price,stock,free,prepaid,discount,deliveryAvailable,limit,prepaidDuration:f?.marketPolicy?.maxContractDurationS??0};
}
export function sliderEnergyQuantity(value:number,max:number,limit:bigint){
  if(!Number.isSafeInteger(max)||max<=0||!Number.isSafeInteger(value)||limit<=0n)return 0n;
  return limit*BigInt(Math.max(0,Math.min(max,value)))/BigInt(max);
}
const displayTime=(s:number)=>{
  const whole=Math.max(0,s),seconds=whole%60,min=Math.floor(whole/60)%60,h=Math.floor(whole/3600);
  return [h,min,seconds].map(n=>String(n).padStart(2,'0')).join(':');
};
const priceFor1000=(v:string,quantity:string)=>quoteEnergyEstimate(1000000n,{priceMinor:v,priceQuantity:quantity});
function Pair({label,children}:{label:string;children:ReactNode}){return <div className="rc-energy-pair"><dt>{label}</dt><dd>{children}</dd></div>;}

export function reviewedEnergyDelivery(result:Result,storage:Preview['storage']){
 const lot=result.lot;
 if(!lot)return null;
 const {unit}=lot.lot.energy;
 if(unit!=='mL'&&unit!=='Wh')return null;
 const quantity=lot.originalQuantity;
 return {unit,quantity,rateMinor:lot.source.priceMinor,rateQuantity:lot.source.priceQuantity,
   after:storage?String(BigInt(storage.onHand)+BigInt(quantity)):null,capacity:storage?.capacity??null};
}
function previewStorage(f:Finance,action:Action){
 const u=action.type==='prepay-electricity'?'Wh':action.unit;
 const item=f.energy.inventory.find(i=>i.unit===u);
 return item?{onHand:item.onHand,capacity:item.capacity}:undefined;
}

function PriceHistory({history,unit}:{history:History;unit:Unit}){
  const fillId=useId();
  const points=history.points.slice(-60);
  if(!points.length)return <p>No saved price observations yet.</p>;
  const prices=points.map(p=>BigInt(p.priceMinor)),lo=prices.reduce((a,b)=>a<b?a:b),hi=prices.reduce((a,b)=>a>b?a:b),span=hi-lo;
  const first=points[0].simTimeS,range=points.at(-1)!.simTimeS-first;
  const coords=points.map((p,i)=>({x:range?18+(p.simTimeS-first)*280/range:158,y:span?103-Number((prices[i]-lo)*9000n/span)/100:57}));
  const label=unit==='mL'?'Diesel':'Electricity';
  return <>
    <svg className="rc-energy-chart" viewBox="0 0 318 170" role="img" aria-label={label+' saved price history'}>
      <defs><linearGradient id={fillId} x2="0" y2="1"><stop stopColor="var(--energy-fill)" stopOpacity=".72"/><stop offset="1" stopColor="var(--energy-fill)" stopOpacity=".04"/></linearGradient></defs>
      <g transform="translate(0 5) scale(1 1.24)">
      {[12,42,72,102].map(y=><path key={y} d={`M18 ${y}H300`} stroke="var(--deck-edge)" fill="none"/>)}
      <path d="M18 12 V105 H300" fill="none" stroke="var(--deck-muted)"/>
      {coords.length===1?<circle cx={coords[0].x} cy={coords[0].y} r="4" fill="var(--energy-tone)"/>:<polyline points={coords.map(p=>p.x+','+p.y).join(' ')} fill="none" stroke="var(--energy-tone)" strokeWidth="2.5"/>}
      {coords.length>1&&<path d={'M'+coords[0].x+' 105 L'+coords.map(p=>p.x+' '+p.y).join(' L')+' L'+coords.at(-1)!.x+' 105 Z'} fill={'url(#'+fillId+')'}/>}
      {coords.map((p,i)=><circle key={points[i].simTimeS} cx={p.x} cy={p.y} r="2.4" fill="var(--energy-tone)"/>)}
      </g><text x="18" y="159" fill="var(--deck-muted)" fontSize="9">{displayTime(first)}</text><text x="300" y="159" textAnchor="end" fill="var(--deck-muted)" fontSize="9">{displayTime(points.at(-1)!.simTimeS)}</text>
    </svg>
    <p className="rc-energy-chart-caption">{points.length} saved observation{points.length!==1?'s':''} · {money(priceFor1000(String(lo),history.priceQuantity))}–{money(priceFor1000(String(hi),history.priceQuantity))} per 1,000 {unitLabel(unit)}</p>
  </>;
}

export function EnergyMarketPanel({store,onClose,initialUnit='mL',inventory,revision,runSerialized,localClock,onPurchase}:{store:Store;onClose:()=>void;initialUnit?:Unit;inventory?:Management['inventory'];revision?:number;runSerialized?:RunSerialized;localClock?:ClockReview;onPurchase?:()=>void}){
  const [unit,setUnit]=useState<Unit>(initialUnit),[data,setData]=useState<Data>(),[qty,setQty]=useState('0'),[preview,setPreview]=useState<Preview>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [supplier,setSupplier]=useState(''),[contractQty,setContractQty]=useState(''),[drawDrafts,setDrawDrafts]=useState<Record<string,string>>({});
  const lock=useRef(false),live=useRef(false),generation=useRef(0),review=useRef<HTMLElement>(null),noticeRef=useRef<HTMLParagraphElement>(null);
  async function refresh(){
    const n=++generation.current,d=await store.financeView();
    if(live.current&&n===generation.current)setData(d);
    return d;
  }
  useEffect(()=>{
    live.current=true;
    void refresh().catch(e=>{if(live.current)setError(textError(e));});
    return()=>{live.current=false;generation.current++;};
  },[store]);
  useEffect(()=>{if(revision!==undefined&&!lock.current&&!preview&&data&&data.view.revision!==revision)void refresh().catch(e=>{if(live.current)setError(textError(e));});},[revision]);
  useEffect(()=>{
    if(!preview)return;
    review.current?.scrollIntoView({block:'nearest'});
    review.current?.focus({preventScroll:true});
  },[preview]);
  useEffect(()=>{
    if(notice.startsWith('Saved:')||notice.startsWith('Already recorded:'))noticeRef.current?.scrollIntoView({block:'nearest'});
  },[notice]);
  async function run(action:()=>Promise<void>){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{await (runSerialized?runSerialized(action):action());}
    catch(e){
      if(live.current){
        setError(textError(e));
        try{await refresh();}catch{/* Keep the first actionable error. */}
      }
    }
    finally{lock.current=false;if(live.current)setBusy(false);}
  }
  const f=data?.finance,market=f?.market,policy=f?.marketPolicy?.procurementPolicy;
  const {price,stock,free,prepaid,discount,deliveryAvailable,limit,prepaidDuration}=energyPurchaseTerms(f,unit);
  const picked=parseEnergyAmount(qty),history=market?.history.find(h=>h.unit===unit);
  const upgrade=policy?.capacityUpgrades.find(r=>r.unit===unit),consultant=policy?.consultants.find(r=>r.unit===unit),active=market?.procurement?.consultants.find(r=>r.unit===unit&&r.active);
  const liveStock=inventory?.find(i=>i.unit===unit&&i.capacity===stock?.capacity&&i.onHand===stock?.onHand);
  const held=BigInt(liveStock?.liveOnHand??stock?.onHand??0);
  const pendingDraw=BigInt(liveStock?.inTransitUsed??0);
  const estimate=picked!==null&&price?quoteEnergyEstimate(picked,price,discount):null;
  const blocked=!f?.supportsFinance||data?.view.recoveryRequired||data?.view.catchupPending||f?.governance.stage!=='HEALTHY';
  const waitingForClock=!!data?.view.catchupPending&&!data.view.recoveryRequired;
  const unavailable=data?.view.recoveryRequired?'Recover the authenticated save before making changes.':data?.view.catchupPending?'Finish offline catch-up before making changes.':f?.governance.stage!=='HEALTHY'?'Energy purchases and upgrades require a healthy company.':'';
  const overCap=!!(upgrade&&stock&&BigInt(stock.capacity)+BigInt(upgrade.increment)>BigInt(upgrade.maxCapacity));
  const canBuy=!!price&&!!stock&&picked!==null&&picked>0n&&picked<=limit&&!blocked
    &&(!prepaid||(!!f&&prepaidDuration>0&&Number.isSafeInteger(f.simTimeS+prepaidDuration)));
  const supplierRows=market?.suppliers?.filter(s=>s.offers.some(o=>o.unit===unit))??[];
  const selectedSupplier=supplierRows.find(s=>s.supplierId===supplier)??supplierRows[0];
  const offer=selectedSupplier?.offers.find(x=>x.unit===unit),contractAmount=parseEnergyAmount(contractQty);
  const regionalContracts=market?.contracts.filter(c=>c.supplierId&&c.unit===unit&&c.status==='active')??[];
  const labelSupplier=(name:string)=>name.replace(/-supply$/,'').replace(/^./,c=>c.toUpperCase());
  const fill=energyFillState(BigInt(stock?.capacity??0),held,picked,limit);
  const step=unit==='mL'?50000n:250000n;
  const addStep=()=>{const next=(picked??0n)+step;setQty(rawText(next<limit?next:limit));setPreview(undefined);};
  const maxFill=()=>{setQty(rawText(limit));setPreview(undefined);};
  const clear=(newUnit:Unit)=>{setUnit(newUnit);setQty('0');setContractQty('');setDrawDrafts({});setPreview(undefined);setError('');setNotice('');};
  function check(draft:Action|((latest:Data)=>Action|null),label:string){void run(async()=>{
    if(!data||blocked)return;
    setPreview(undefined);
    const latest=await refresh(),cursor={revision:latest.view.revision,tag:latest.view.tag},key='energy-ui:'+crypto.randomUUID();
    const action=typeof draft==='function'?draft(latest):draft;
    if(!action)return;
    const command:Command={requestId:key,kind:'finance',input:{commandId:key,action}};
    const checked=await store.checkManagement(command,cursor);
    if(!checked.ok){await refresh();throw new Error(checked.reason);}
    if(live.current)setPreview({command,cursor,result:checked.result as Result,label,storage:previewStorage(latest.finance,action)});
  });}
  function checkPurchase(quantity:bigint){
    check(latest=>{
      const fresh=energyPurchaseTerms(latest.finance,unit);
      if(quantity>fresh.limit){
        setQty(rawText(fresh.limit));
        setNotice('Available quantity changed to '+amount(fresh.limit,unit)+'. Review the new amount before buying.');
        return null;
      }
      return energyPurchaseAction(unit,quantity,fresh.prepaid,latest.finance.simTimeS,fresh.prepaidDuration);
    },'Purchase '+amount(quantity,unit));
  }
  function confirm(p:Preview){void run(async()=>{
    setPreview(undefined);
    const finish=(replayed:boolean)=>{
      if(!live.current)return;
      if(p.command.input.action.type==='purchase'||p.command.input.action.type==='prepay-electricity'){setQty('0');onPurchase?.();}
      setNotice((replayed?'Already recorded: ':'Saved: ')+p.label);
    };
    try{
      const latest=await refresh();
      const currentStorage=previewStorage(latest.finance,p.command.input.action);
      if(p.result.lot&&(p.storage?.onHand!==currentStorage?.onHand||p.storage?.capacity!==currentStorage?.capacity)){
        const cursor={revision:latest.view.revision,tag:latest.view.tag},checked=await store.checkManagement(p.command,cursor);
        if(!checked.ok)throw new Error(checked.reason);
        setPreview({...p,cursor,result:checked.result as Result,storage:currentStorage});
        setNotice('Storage changed. Review the updated transaction before confirming.');return;
      }
      const terms=(x:Result)=>JSON.stringify([
        x.cashBeforeMinor,x.cashAfterMinor,x.availableAfterMinor,x.lot?.lot.id,x.lot?.lot.energy,x.lot?.source,x.lot?.originalCostMinor,
        x.contract?.supplierId,x.contract?.unit,x.contract?.quantity,x.contract?.totalPriceMinor,x.contract?.expiresAtSimS,
        x.contract?.readyAtSimS===undefined?null:x.contract.readyAtSimS-x.contract.issuedAtSimS,
      ]);
      const cursor={revision:latest.view.revision,tag:latest.view.tag};
      const result=await confirmReviewed(store,p.command,p,cursor,(a,b)=>terms(a)===terms(b),localClock);
      if(result.kind==='review'){setPreview({...p,cursor:result.cursor,result:result.result,storage:currentStorage});setNotice('Market terms changed. Review the updated amounts before confirming.');return;}
      finish(result.receipt.replayed);
    }catch(e){
      const receipt=await store.reconcileRequest(p.command).catch(()=>null);
      if(receipt){finish(true);return;}
      throw new Error(textError(e)+' Refresh and check your saved inventory before submitting another purchase.');
    }
    finally{try{await refresh();}catch{/* Do not mask the committed or rejected command. */}}
  });}
  const reviewed=preview?reviewedEnergyDelivery(preview.result,preview.storage):null;
  return <GameOverlay title={unit==='mL'?'FUEL':'SPOT MARKET'} onClose={onClose} busy={busy}
    tabs={<nav className="rc-overlay-tabs rc-energy-segments" aria-label="Energy market">
      <button type="button" aria-pressed={unit==='mL'} disabled={busy} onClick={()=>clear('mL')}>Fuel <span aria-hidden="true">Diesel · L</span></button>
      <button type="button" aria-pressed={unit==='Wh'} disabled={busy} onClick={()=>clear('Wh')}>Spot <span aria-hidden="true">Electric · kWh</span></button>
    </nav>}>
    <div className="rc-energy" data-unit={unit}>
      {!data&&!error&&<p role="status">Reading energy inventory…</p>}
      {error&&<p className="rc-energy-error" role="alert">{error}</p>}
      {notice&&<p ref={noticeRef} className="rc-energy-notice" role="status">{notice}</p>}
      {data&&unavailable&&blocked&&<p className={waitingForClock?'rc-energy-notice':'rc-energy-error'} role="status">{waitingForClock?'Updating your local save. No internet is needed.':unavailable}</p>}
      {waitingForClock&&<button type="button" disabled={busy} className="rc-energy-soft" onClick={()=>void run(async()=>{await refresh();})}>Update local save</button>}
      {(!data||!market)&&<button type="button" disabled={busy} className="rc-energy-soft" onClick={()=>void run(async()=>{await refresh();})}>Refresh saved market</button>}
      {data&&(!market||!stock||!price)&&<p>This unit has no configured market or storage.</p>}
      {stock&&price&&market&&f&&<>
        <section className="rc-energy-card" aria-label="Energy capacity">
          <OverlayBand>{unit==='mL'?'FUEL CAPACITY':'KWH CAPACITY'}</OverlayBand>
          <div className="rc-energy-capacity-table">
            <dl><Pair label="Total capacity">{amount(stock.capacity,unit)}</Pair></dl>
            <button type="button" className="rc-energy-add" disabled={busy||blocked||limit===0n||fill.selection>=limit} onClick={addStep}>+{amount(step,unit)}</button>
            {upgrade&&!overCap&&<><strong>Capacity upgrade · +{amount(upgrade.increment,unit)}</strong><button className="rc-energy-hire" type="button" disabled={busy||blocked} onClick={()=>check({type:'upgrade-capacity',unit},'Increase capacity by '+amount(upgrade.increment,unit))}>{money(upgrade.costMinor)}</button></>}
          </div>
          <div className="rc-energy-capacity">
            <div className="rc-energy-gauge" data-preview-quantity={String(fill.selection)} role="meter" aria-label="Storage utilisation" aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill.actual} aria-valuetext={amount(held,unit)+' of '+amount(stock.capacity,unit)} style={{'--energy-actual':fill.actual+'%','--energy-preview':fill.preview+'%'} as CSSProperties}>
             <div className="rc-energy-gauge-preview" aria-hidden="true"/>
             <div className="rc-energy-gauge-actual" aria-hidden="true"/>
             <span aria-hidden="true">{unit==='mL'?<Fuel/>:<Zap/>}</span>
             <strong aria-hidden="true">{fill.actual}%</strong>
            </div>
            <dl><Pair label="Current holding"><AmountLabel value={held} unit={unit}/></Pair>
             {held!==BigInt(stock.onHand)&&<Pair label="Posted holding"><AmountLabel value={stock.onHand} unit={unit}/></Pair>}
             <Pair label="Free to refill"><AmountLabel value={free} unit={unit}/></Pair>
             {fill.selection>0n&&<Pair label="Holding with selection"><AmountLabel value={fill.total} unit={unit}/></Pair>}
             <Pair label="Reserved inventory"><AmountLabel value={BigInt(stock.reserved)} unit={unit}/></Pair></dl>
          </div>
        </section>
        <section className="rc-energy-card" aria-label="Energy purchase">
          <OverlayBand>PURCHASE</OverlayBand>
          <div className="rc-energy-picker"><span>0</span><label className="rc-energy-quantity"><span><input aria-label={'Purchase quantity in '+unitLabel(unit)} inputMode="decimal" value={qty} maxLength={31} disabled={busy} onChange={e=>{setQty(e.target.value);setPreview(undefined);}}/> {unitLabel(unit)}</span></label><button className="rc-energy-soft" disabled={busy||blocked||limit===0n} onClick={maxFill} aria-label="Set maximum purchasable quantity">MAX</button></div>
          <label className="rc-energy-range" style={{'--energy-selection':fill.fraction+'%'} as CSSProperties}><span className="rc-energy-range-fill" aria-hidden="true"/><span className="rc-energy-range-label" aria-hidden="true">{fill.selection>0n?amount(fill.selection,unit):'Drag to select amount'}</span><input type="range" aria-label="Drag to set purchase amount" aria-valuetext={amount(fill.selection,unit)} min={0} max={fill.max} value={fill.value} disabled={busy||blocked||limit===0n} onInput={e=>{setQty(rawText(sliderEnergyQuantity(e.currentTarget.valueAsNumber,fill.max,limit)));setPreview(undefined);}} onChange={e=>{setQty(rawText(sliderEnergyQuantity(e.currentTarget.valueAsNumber,fill.max,limit)));setPreview(undefined);}}/></label>
          {free===0n?<p className="rc-energy-chart-caption" role="status">{pendingDraw>0n?'No refill space until active use is posted.':'Tank is full.'}</p>:limit===0n?<p className="rc-energy-chart-caption" role="status">{deliveryAvailable===0n?'No supply in this market period.':'No purchasable amount within available cash.'}</p>:<p className="rc-energy-chart-caption">Can buy now: {amount(limit,unit)}{limit<free?' · limited by cash or supply, not tank capacity.':''}</p>}
          {picked===null?<p className="rc-energy-error">Enter up to three decimal places.</p>:picked>free?<p className="rc-energy-error">Purchase exceeds free capacity.</p>:deliveryAvailable!==undefined&&picked>deliveryAvailable?<p className="rc-energy-error">Purchase exceeds regional supply this market period.</p>:picked>limit?<p className="rc-energy-error">Purchase exceeds your available balance.</p>:null}
          <dl className="rc-energy-split"><Pair label={unit==='mL'?'Current fuel price':'Current spot price'}>{money(quoteEnergyEstimate(1000n,price))} / {unitLabel(unit)}</Pair><Pair label="Total estimate">{estimate===null?'—':money(estimate)}</Pair></dl>
          {prepaid&&discount>0&&<p className="rc-energy-chart-caption">Includes {discount/100}% prepaid discount.</p>}
          {pendingDraw>0n&&<p className="rc-energy-chart-caption">Trip usage frees purchase capacity when the trip settles.</p>}
          <button className="rc-energy-buy" type="button" disabled={busy||!canBuy} onClick={()=>{if(canBuy&&picked!==null)checkPurchase(picked);}}>REVIEW PURCHASE</button>
        </section>
        <section className="rc-energy-card" aria-label="Energy price history">
          <OverlayBand>PRICE PER 1,000 {unitLabel(unit).toUpperCase()}</OverlayBand>
          <dl className="rc-energy-split"><Pair label="Current price">{money(priceFor1000(price.priceMinor,price.priceQuantity))}</Pair><Pair label="Next price change">{market.secondsUntilUpdate===null?'No further tick configured':displayTime(market.secondsUntilUpdate)+' sim time'}</Pair></dl>
          {history?<PriceHistory history={history} unit={unit}/>:<p>No saved price observations yet.</p>}
          {(active||consultant)&&<details className="rc-energy-box"><summary>Consultant</summary>
          {active?<p className="rc-energy-notice">Consultant active · {active.extraDiscountBps/100}% extra contract discount · {displayTime(active.expiresAtSimS-f.simTimeS)} sim time left.</p>:consultant?<><p>{money(consultant.feeMinor)} · {consultant.extraDiscountBps/100}% extra contract discount for {displayTime(consultant.durationS)} sim time.</p><button className="rc-energy-hire" type="button" disabled={busy||blocked} onClick={()=>check({type:'hire-consultant',unit},'Hire '+(unit==='mL'?'fuel':'spot')+' consultant')}>HIRE CONSULTANT</button></>:null}
          {unit==='mL'&&consultant&&<p className="rc-energy-chart-caption">The consultant affects configured fuel contracts, not an immediate fuel spot purchase.</p>}
          </details>}
        </section>
      </>}
      {unit==='Wh'&&f?.gridMeter&&<details className="rc-energy-box" aria-label="Shared feeder meter">
       <summary>Shared feeder meter</summary>
       <dl className="rc-energy-split">
        <Pair label="Stored">{amount(BigInt(f.gridMeter.latest?.storedWh??'0'),'Wh')}</Pair>
        <Pair label="Capacity">{amount(BigInt(f.gridMeter.policy.capacityWh),'Wh')}</Pair>
        <Pair label="Last export">{amount(BigInt(f.gridMeter.latest?.exportedWh??'0'),'Wh')}</Pair>
        <Pair label="Last export credit">{money(f.gridMeter.latest?.exportCreditMinor??'0')}</Pair>
       </dl>
       <p>Export credits settle separately. The import bill is not reduced a second time.</p>
      </details>}
      {market&&!offer&&<p className="rc-energy-notice">No regional supplier configured for {unitLabel(unit)}.</p>}
      {f&&offer&&selectedSupplier&&<details className="rc-energy-box rc-regional-live" aria-label="Regional contracts">
       <summary>Regional contracts</summary>
       <p>Lock a landed price, then draw into inventory after the logistics lead time. No stock or payment is recorded until a draw.</p>
       <label>Supply region<select value={selectedSupplier.supplierId} disabled={busy} onChange={e=>{setSupplier(e.currentTarget.value);setPreview(undefined);}}>
        {supplierRows.map(s=><option key={s.supplierId} value={s.supplierId}>{labelSupplier(s.supplierId)}</option>)}
       </select></label>
       <dl className="rc-energy-split">
        <Pair label="Landed price">{money(priceFor1000(offer.landedIndicativePriceMinor,offer.priceQuantity))} per 1,000 {unitLabel(unit)}</Pair>
        <Pair label="Logistics lead">{displayTime(selectedSupplier.leadTimeS)} simulation time</Pair>
        <Pair label="Available this period">{amount(offer.availableThisTick,unit)}</Pair>
       </dl>
       {BigInt(offer.availableThisTick)===0n&&<p role="status">No dispatchable supply in this market period. Existing prices stay locked.</p>}
       <label>Regional contract quantity ({unitLabel(unit)})<input inputMode="decimal" value={contractQty} disabled={busy} onChange={e=>{setContractQty(e.currentTarget.value);setPreview(undefined);}}/></label>
       <button type="button" disabled={busy||blocked||contractAmount===null||contractAmount<=0n||prepaidDuration<=selectedSupplier.leadTimeS+60}
        onClick={()=>{if(contractAmount!==null)check({type:'contract',supplierId:selectedSupplier.supplierId,unit,quantity:String(contractAmount),expiresAtSimS:f.simTimeS+prepaidDuration-60},'Lock regional price for '+amount(contractAmount,unit));}}>REVIEW REGIONAL CONTRACT</button>
       {regionalContracts.map(c=>{
        const max=BigInt(c.drawableQuantity)<free?BigInt(c.drawableQuantity):free;
        const draw=parseEnergyAmount(drawDrafts[c.id]??'');
        return <div key={c.id} className="rc-energy-notice">
         <p>{labelSupplier(c.supplierId!)} · {amount(c.remainingQuantity,unit)} remaining · {
          c.readyAtSimS!==undefined&&c.readyAtSimS>f.simTimeS?'Available in '+displayTime(c.readyAtSimS-f.simTimeS)+' sim time':amount(c.drawableQuantity,unit)+' drawable'}</p>
         <p>Locked price for full contract: {money(c.totalPriceMinor)} · Available to draw into storage now: {amount(max,unit)}</p>
         <label>Draw quantity from {labelSupplier(c.supplierId!)} ({unitLabel(unit)})<input inputMode="decimal" value={drawDrafts[c.id]??''}
          disabled={busy||max<=0n} onChange={e=>{const value=e.currentTarget.value;setDrawDrafts(old=>({...old,[c.id]:value}));setPreview(undefined);}}/></label>
         <button type="button" disabled={busy||blocked||draw===null||draw<=0n||draw>max}
          onClick={()=>{if(draw!==null)check({type:'purchase',unit,contractId:c.id,quantity:String(draw)},'Draw '+amount(draw,unit)+' from '+labelSupplier(c.supplierId!));}}>REVIEW CONTRACT DRAW</button>
        </div>;
       })}
      </details>}
      {preview&&<section ref={review} tabIndex={-1} className="rc-energy-card rc-energy-confirm" aria-label="Confirm energy transaction"><OverlayBand>CONFIRM TRANSACTION</OverlayBand><p><strong>{preview.label}</strong></p><dl>{reviewed&&<><Pair label="Delivery quantity">{amount(reviewed.quantity,reviewed.unit)}</Pair><Pair label="Reviewed rate">{money(reviewed.rateMinor)} / {amount(reviewed.rateQuantity,reviewed.unit)}</Pair>{reviewed.after!==null&&reviewed.capacity!==null&&<Pair label="Posted holding after purchase">{amount(reviewed.after,reviewed.unit)} / {amount(reviewed.capacity,reviewed.unit)}</Pair>}</>}<Pair label="Exact debit">{money(BigInt(preview.result.cashBeforeMinor)-BigInt(preview.result.cashAfterMinor))}</Pair><Pair label="Available cash after">{money(preview.result.availableAfterMinor)}</Pair>{preview.result.contract?.supplierId&&<Pair label="Locked full-draw price">{money(preview.result.contract.totalPriceMinor)}</Pair>}</dl><div><button className="rc-energy-buy" type="button" disabled={busy} onClick={()=>confirm(preview)}>CONFIRM TRANSACTION</button><button className="rc-energy-soft" type="button" disabled={busy} onClick={()=>setPreview(undefined)}>CANCEL</button></div></section>}
    </div>
  </GameOverlay>;
}
