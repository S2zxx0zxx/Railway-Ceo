import {confirmReviewed,type ClockReview,type RunSerialized} from '../src/ui/railway/confirm-reviewed';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Clock,DraftingCompass,MapPin,TrainFront,Wrench,X} from 'lucide-react';
import type {GuestSession} from '../src/rail/guest';
import type {Management} from '../src/rail/map/projection';
import {ModelArtwork} from '../src/ui/railway/ModelArtwork';
import './service-panel.css';
import './finco-energy-service.css';

type Row=Management['rows'][number];
type Store=GuestSession['store'];
type FleetCommand={requestId:string;kind:'fleet';input:{commandId:string;trainId:string;action:'service'|'park';yardId:string|null}};
type RefitCommand={requestId:string;kind:'finance';input:{commandId:string;action:{type:'fit-wear-liner';trainId:string}}};
type RefitPreview={command:RefitCommand;cursor:{revision:number;tag:string};cost:string;name:string;wearReductionBps:number};
type Job=NonNullable<Row['maintenance']['activeJob']>;
type Preview={command:FleetCommand;cursor:{revision:number;tag:string};job:Job|null;conditionBps:number;trainName:string;yardName?:string};
const availability={AVAILABLE:'Ready',REPAIR_DUE:'Repair due',SERVICE_DUE:'Scheduled service due',SERVICE:'In servicing',UNCONFIGURED:'No servicing policy',DISPOSED:'Disposed'} as const;
const due=(row:Row)=>row.maintenance.availability==='REPAIR_DUE'||row.maintenance.availability==='SERVICE_DUE';
const wearPct=(row:Row)=>(10000-row.condition.conditionBps)/100;
const money=(minor:string)=>{const n=BigInt(minor),a=n<0n?-n:n;return(n<0n?'−':'')+'₹'+(a/100n).toLocaleString('en-IN')+'.'+String(a%100n).padStart(2,'0');};
const duration=(s:number)=>{const t=Math.max(0,s);return [Math.floor(t/3600),Math.floor(t%3600/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':');};
const namedYard=(m:Management,row:Row)=>m.yards.find(y=>y.owned&&y.nodeId===row.nodeId&&y.occupied<y.capacity&&y.baseOccupied<y.base.capacity);

export function wearLinerBlockReason(m:Pick<Management,'yards'|'governance'|'liquidity'>,row:Row):string|undefined{
 if(!row.refit)return 'Modifications are not enabled under this company’s rules.';
 if(row.refit.installed)return 'Wear liner installed.';
 if(m.governance.stage!=='HEALTHY')return 'A healthy company is required before fitting.';
 if(row.tripId||row.inboundYardId||row.jobId)return 'Finish the active trip, yard move, or service first.';
 if(row.state!=='PARKED'||!row.yardId||!m.yards.some(y=>y.id===row.yardId&&y.owned))return 'Park this train at an owned yard before fitting.';
 if(row.condition.conditionBps<row.refit.policy.minimumConditionBps)return 'Repair this train to '+row.refit.policy.minimumConditionBps/100+'% condition before fitting.';
 if(BigInt(m.liquidity.availableCashMinor)<BigInt(row.refit.policy.expenseMinor))return 'Available cash is below the one-time refit cost.';
}


function ServiceArtwork({row,identity,immediate=false}:{row:Row;identity:Management['catalogIdentity'];immediate?:boolean}){
 const ref=useRef<HTMLDivElement>(null);
 const [seen,setSeen]=useState(immediate);
 useEffect(()=>{
  const el=ref.current;
  if(seen||!el||typeof IntersectionObserver==='undefined')return;
  const obs=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setSeen(true);obs.disconnect();}},{rootMargin:'80px'});
  obs.observe(el);
  return()=>obs.disconnect();
 },[seen]);
 return <div ref={ref} className="rc-service-thumb">{seen&&identity?<ModelArtwork name={row.model.name} reference={{...identity,modelId:row.model.model.id,modelRevision:row.model.modelRevision}}/>:<TrainFront size={19} aria-hidden="true"/>}</div>;
}

export function getServiceAction(m:Management,row:Row):{action:FleetCommand['input']['action'];yardId:string|null;yardName?:string}|{reason:string}{
 if(row.maintenance.activeJob)return {reason:'Servicing is already in progress.'};
 if(row.tripId||row.inboundYardId||row.jobId)return {reason:'Finish the active trip or yard move first.'};
 if(!due(row))return {reason:row.maintenance.availability==='AVAILABLE'?'No servicing or repair is due.':availability[row.maintenance.availability]};
 if(m.governance.stage==='LIQUIDATION')return {reason:'Servicing is unavailable during liquidation.'};
 if(row.state==='PARKED'&&row.yardId)return m.yards.some(y=>y.id===row.yardId&&y.owned)?{action:'service',yardId:null}:{reason:'Service requires an owned yard.'};
 if(row.state==='IDLE'||row.state==='ASSIGNED'){
  const yard=namedYard(m,row);
  return yard?{action:'park',yardId:yard.id,yardName:yard.stationName}:{reason:'An owned yard with free capacity is required at this station.'};
 }
 return {reason:'Train cannot enter servicing from its current state.'};
}

export function ServicePanel({store,management,onRefresh,onClose,runSerialized,localClock,blocked}: {
 store:Store;management:Management;onRefresh:()=>Promise<unknown>;onClose:()=>void;runSerialized?:RunSerialized;localClock?:ClockReview;blocked?:string;
}){
 const dialog=useRef<HTMLDialogElement>(null),gate=useRef(false);
 const [tab,setTab]=useState<'servicing'|'modifications'>('servicing');
 const [filter,setFilter]=useState({wear:0,dueOnly:false});
 const [selected,setSelected]=useState<string>();
 const [preview,setPreview]=useState<Preview>();
 const [refit,setRefit]=useState<RefitPreview>();
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const rows=management.rows.filter(r=>r.maintenance.availability!=='DISPOSED');
 const selectedRow=rows.find(r=>r.trainId===selected)??rows[0];
 const refitReason=selectedRow?wearLinerBlockReason(management,selectedRow):undefined;
 const visible=rows.filter(r=>wearPct(r)>=filter.wear&&(!filter.dueOnly||due(r)||!!r.maintenance.activeJob));
 const timeRun=useMemo(()=>{
  const actual=new Map<string,number>();
  for(const trip of management.trips){const reached=trip.closure?.arrivalSimS;if(reached!=null&&reached>=trip.receipt.atSimS){const id=trip.receipt.trainId;actual.set(id,(actual.get(id)??0)+reached-trip.receipt.atSimS);}}
  return actual;
 },[management.trips]);
 useEffect(()=>{const el=dialog.current;if(!el)return;el.showModal();return()=>el.close();},[]);
 async function run(work:()=>Promise<void>){
  if(gate.current)return;
  gate.current=true;setBusy(true);setError('');setNotice('');
  try{await (runSerialized?runSerialized(work):work());}catch(e){setError(e instanceof Error?e.message:String(e));}finally{gate.current=false;setBusy(false);}
 }
 function previewRefit(id:string){void run(async()=>{
  const latest=await store.management();
  if(blocked||latest.view.recoveryRequired||latest.view.catchupPending||!latest.view.clock)throw Error(blocked||'Finish catch-up first.');
  const row=latest.management.rows.find(x=>x.trainId===id);
  if(!row?.refit)throw Error('This modification is not available.');
  const reason=wearLinerBlockReason(latest.management,row);
  if(reason)throw Error(reason);
  const command:RefitCommand={requestId:'refit:'+crypto.randomUUID(),kind:'finance',input:{commandId:'refit:'+crypto.randomUUID(),action:{type:'fit-wear-liner',trainId:id}}};
  const cursor={revision:latest.view.revision,tag:latest.view.tag};
  const checked=await store.checkManagement(command,cursor);
  if(!checked.ok)throw Error(checked.reason);
  const q=checked.result as {cashBeforeMinor:string;cashAfterMinor:string};
  const cost=String(BigInt(q.cashBeforeMinor)-BigInt(q.cashAfterMinor));
  if(cost!==row.refit.policy.expenseMinor)throw Error('Wear liner cost does not match the configured offer.');
  setRefit({command,cursor,cost,name:row.model.name,wearReductionBps:row.refit.policy.wearReductionBps});
 });}
 function confirmRefit(p:RefitPreview){void run(async()=>{
  const latest=await store.management();
  if(blocked)throw Error(blocked);
  const cost=(x:{cashBeforeMinor:string;cashAfterMinor:string})=>String(BigInt(x.cashBeforeMinor)-BigInt(x.cashAfterMinor));
  const result=await confirmReviewed(store,p.command,
    {cursor:p.cursor,result:{cashBeforeMinor:p.cost,cashAfterMinor:'0'}},latest.view,(a,b)=>cost(a)===cost(b),localClock);
  if(result.kind==='review'){
   setRefit({...p,cursor:result.cursor,cost:cost(result.result)});
   setNotice('Review the refreshed modification quote before confirming.');return;
  }
  setRefit(undefined);setNotice('Wear liner installed. Future trips have reduced wear.');await onRefresh();
 });}
 function quote(id:string){void run(async()=>{
  setPreview(undefined);
  const latest=await store.management();
  if(latest.view.recoveryRequired||!latest.view.clock||latest.view.catchupPending||blocked)throw Error(blocked||'Restore or finish offline catch-up first.');
  const row=latest.management.rows.find(r=>r.trainId===id);
  if(!row)throw Error('This train is no longer in the saved fleet.');
  const step=getServiceAction(latest.management,row);
  if('reason' in step)throw Error(step.reason);
  const command:FleetCommand={kind:'fleet',requestId:'service:'+crypto.randomUUID(),input:{commandId:'service:'+crypto.randomUUID(),trainId:id,action:step.action,yardId:step.yardId}};
  const cursor={revision:latest.view.revision,tag:latest.view.tag};
  const checked=await store.checkManagement(command,cursor);
  if(!checked.ok)throw Error(checked.reason);
  const job=(checked.result as {job?:Job|null}).job??null;
  if(step.action==='service'&&!job)throw Error('The simulation did not return a service quote.');
  setPreview({command,cursor,job,conditionBps:row.condition.conditionBps,trainName:row.model.name,yardName:step.yardName});
 });}
 function confirm(confirmed:Preview){void run(async()=>{
  if(blocked)throw Error(blocked);
  try{
  const latest=await store.management();
  const currentRow=latest.management.rows.find(row=>row.trainId===confirmed.command.input.trainId);
  if(!currentRow)throw Error('This train is no longer in the saved fleet.');
  if(confirmed.job&&currentRow.condition.conditionBps!==confirmed.conditionBps){
   const cursor={revision:latest.view.revision,tag:latest.view.tag},checked=await store.checkManagement(confirmed.command,cursor);
   if(!checked.ok)throw Error(checked.reason);
   const job=(checked.result as {job?:Job|null}).job;
   if(!job)throw Error('The simulation did not return a service quote.');
   setPreview({...confirmed,cursor,job,conditionBps:currentRow.condition.conditionBps});
   setNotice('Condition changed. Review the updated service quote before confirming.');return;
  }
  const jobTerms=(j:Job|null|undefined)=>j&&[j.job.costMinor,j.job.endS-j.job.startS,j.targetConditionBps,j.repairCostMinor,j.scheduledCostMinor];
  const result=await confirmReviewed(store,confirmed.command,{cursor:confirmed.cursor,result:{job:confirmed.job}},latest.view,
    (a,b)=>JSON.stringify(jobTerms(a.job))===JSON.stringify(jobTerms(b.job)),localClock);
  if(result.kind==='review'){setPreview({...confirmed,cursor:result.cursor,job:result.result.job??null});setNotice('Service terms changed. Review the updated quote before confirming.');return;}
  setPreview(undefined);setNotice(confirmed.job?'Servicing started. See the live simulation countdown below.':'Train parked at its owned yard. It can now be reviewed for servicing.');await onRefresh();}
  catch(cause){setPreview(undefined);try{await onRefresh();}catch{/* preserve original action error */}throw cause;}
 });}
 return <dialog ref={dialog} className="rc-service-dialog" aria-labelledby="rc-service-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}} aria-busy={busy}>
  <header className="rc-service-top"><h2 id="rc-service-title"><Wrench size={19} aria-hidden="true"/> SERVICE</h2><button type="button" aria-label="Close service" disabled={busy} onClick={onClose}><X size={22}/></button></header>
  <nav className="rc-service-tabs" aria-label="Service sections"><button type="button" aria-pressed={tab==='modifications'} disabled={busy} onClick={()=>{setTab('modifications');setPreview(undefined);setRefit(undefined);}}><DraftingCompass size={16} aria-hidden="true"/>MODIFICATIONS</button><button type="button" aria-pressed={tab==='servicing'} disabled={busy} onClick={()=>{setTab('servicing');setRefit(undefined);}}><Wrench size={16} aria-hidden="true"/>SERVICING</button></nav>
  <div className="rc-service-body">
   {error&&<p role="alert" className="rc-service-error">{error}</p>}{notice&&<p role="status" className="rc-service-notice">{notice}</p>}{blocked&&<p role="status" className="rc-service-error">{blocked}</p>}
   {tab==='servicing'?<>
    {!visible.length&&<p className="rc-service-empty">No trains match this service filter.</p>}
    {visible.map(row=>{const step=getServiceAction(management,row),job=row.maintenance.activeJob,available=readyForAction(step);return <article className="rc-service-train" key={row.trainId}>
     <header><ServiceArtwork row={row} identity={management.catalogIdentity}/><div><h3>{row.model.name}</h3><small>{row.trainId.toUpperCase()} · {row.location?.[0]?.name??(row.tripId?'En route':'Location not listed')}</small></div><strong className="rc-service-status" data-availability={row.maintenance.availability}>{availability[row.maintenance.availability]}</strong></header>
     <dl><div><dt>Condition</dt><dd>{(row.condition.conditionBps/100).toFixed(2)}%</dd></div><div><dt>Wear</dt><dd>{wearPct(row).toFixed(2)}%</dd></div><div><dt>Recorded trip time</dt><dd>{duration(timeRun.get(row.trainId)??0)}</dd></div><div><dt>Cost</dt><dd>{job?money(job.job.costMinor):preview?.command.input.trainId===row.trainId&&preview.job?money(preview.job.job.costMinor):available?(step.action==='park'?'Park first':'Quote required'):'—'}</dd></div></dl>
     {job?<p className="rc-service-active"><Clock size={15} aria-hidden="true"/> {job.job.endS>management.simTimeS?duration(job.job.endS-management.simTimeS)+' sim time remaining':'Waiting for simulation completion'}</p>:available?<button type="button" className="rc-service-primary" disabled={busy||!!preview||!!blocked} onClick={()=>quote(row.trainId)}>{step.action==='park'?'REVIEW PARKING':'REVIEW SERVICE QUOTE'}</button>:<p className="rc-service-disabled">{step.reason}</p>}
    </article>;})}
   </>:<>
    {rows.length===0?<p className="rc-service-empty">No train available.</p>:<><label className="rc-service-picker">Select owned train<select disabled={busy} value={selectedRow?.trainId??''} onChange={e=>{setSelected(e.target.value);setRefit(undefined);}}>{rows.map(r=><option value={r.trainId} key={r.trainId}>{r.trainId.toUpperCase()} · {r.model.name}</option>)}</select></label>
    {selectedRow&&<article className="rc-service-train"><header><ServiceArtwork row={selectedRow} identity={management.catalogIdentity} immediate/><div><h3>{selectedRow.model.name}</h3><small><MapPin size={12} aria-hidden="true"/> {selectedRow.location?.[0]?.name??(selectedRow.tripId?'En route':'Location not listed')}</small></div></header>
    <dl className="rc-service-mod-specs"><div><dt>Condition</dt><dd>{(selectedRow.condition.conditionBps/100).toFixed(2)}%</dd></div><div><dt>Status</dt><dd>{availability[selectedRow.maintenance.availability]}</dd></div><div><dt>Speed</dt><dd>{selectedRow.model.model.maxSpeedKmh} km/h</dd></div>{'rangeM' in selectedRow.model.model&&<div><dt>Range</dt><dd>{(selectedRow.model.model.rangeM/1000).toLocaleString('en-IN')} km</dd></div>}<div><dt>Capacity</dt><dd>{selectedRow.model.model.capacitySeats>0?selectedRow.model.model.capacitySeats+' passengers':selectedRow.model.model.cargoCapacityKg+' kg'}</dd></div>{'energyPerKm' in selectedRow.model&&selectedRow.model.energyPerKm.map(rate=><div key={rate.unit}><dt>Consumption ({rate.mode})</dt><dd>{(Number(rate.quantityPerKm)/1000).toLocaleString('en-IN',{maximumFractionDigits:3})} {rate.unit==='Wh'?'kWh':rate.unit==='mL'?'L':'kg'}/km</dd></div>)}</dl>
    <p className="rc-service-disabled">Saved locomotive specifications. Speed, range, capacity and consumption cannot be modified here.</p>
    {selectedRow.refit?<section aria-label="Wear liner">
     <dl><div><dt>Wear liner</dt><dd>{selectedRow.refit.installed?'Installed':'Not installed'}</dd></div>
      <div><dt>Future wear reduction</dt><dd>{selectedRow.refit.policy.wearReductionBps/100}%</dd></div>
      {!selectedRow.refit.installed&&<div><dt>One-time fitting cost</dt><dd>{money(selectedRow.refit.policy.expenseMinor)}</dd></div>}</dl>
     {refitReason&&<p className="rc-service-disabled">{refitReason}</p>}
     {!selectedRow.refit.installed&&<button className="rc-service-primary" type="button" disabled={busy||!!blocked||!!refit||!!refitReason} onClick={()=>previewRefit(selectedRow.trainId)}>REVIEW MODIFICATION</button>}
    </section>:<p className="rc-service-disabled">{refitReason}</p>}</article>}</>}
   </>}
  </div>
  {tab==='servicing'&&!preview&&<div className="rc-service-filter"><label>Wear at least <output>{filter.wear}%</output><input type="range" min="0" max="100" value={filter.wear} disabled={busy} onChange={e=>setFilter(old=>({...old,wear:Number(e.target.value)}))}/></label><label><input type="checkbox" checked={filter.dueOnly} disabled={busy} onChange={e=>setFilter(old=>({...old,dueOnly:e.target.checked}))}/> Due or servicing only</label></div>}
  {refit&&<section className="rc-service-confirm" aria-label="Confirm modification">
   <h3>CONFIRM MODIFICATION · {refit.name}</h3><dl><div><dt>Exact debit</dt><dd>{money(refit.cost)}</dd></div><div><dt>Wear liner</dt><dd>Not installed → Installed</dd></div><div><dt>Future wear reduction</dt><dd>0% → {refit.wearReductionBps/100}%</dd></div></dl><p>Existing condition, speed, range, gauge and route licences will not change.</p>
   <div className="rc-service-buttons"><button type="button" disabled={busy} onClick={()=>setRefit(undefined)}>CANCEL</button><button type="button" className="rc-service-primary" disabled={busy||!!blocked||!!refitReason} onClick={()=>confirmRefit(refit)}>FIT WEAR LINER</button></div>
  </section>}
  {preview&&<section className="rc-service-confirm" aria-label={preview.job?'Confirm service quote':'Confirm parking'}><h3>{preview.job?'CONFIRM SERVICE':'CONFIRM PARKING'} · {preview.trainName}</h3>{preview.job?<dl><div><dt>Total cost</dt><dd>{money(preview.job.job.costMinor)}</dd></div><div><dt>Duration (sim)</dt><dd>{duration(preview.job.job.endS-preview.job.job.startS)}</dd></div><div><dt>Condition before → target</dt><dd>{preview.conditionBps/100}% → {preview.job.targetConditionBps/100}%</dd></div></dl>:<p>Park at {preview.yardName}. No servicing is started by parking.</p>}<div className="rc-service-buttons"><button type="button" disabled={busy} onClick={()=>setPreview(undefined)}>CANCEL</button><button type="button" className="rc-service-primary" disabled={busy||!!blocked} onClick={()=>confirm(preview)}>{preview.job?'START SERVICING':'PARK TRAIN'}</button></div></section>}
 </dialog>;
}

function readyForAction(step:ReturnType<typeof getServiceAction>):step is Extract<ReturnType<typeof getServiceAction>,{action:string}>{return 'action' in step;}
