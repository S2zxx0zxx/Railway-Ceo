import type {RunSerialized} from '../src/ui/railway/confirm-reviewed';
import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {Check,Crown,X} from 'lucide-react';
import type {createRailwayStore} from '../src/rail/persistence';
import {checklistGroups,missionCommand,missionEvidenceLabel,missionTitle} from './mission-checklist-model.mjs';
import './mission-checklist.css';

type Store=ReturnType<typeof createRailwayStore>;
type Data=Awaited<ReturnType<Store['progressionView']>>;
type Mission=Data['missions'][number];
const errorText=(error:unknown)=>error instanceof Error?error.message:String(error);
const n=(value:number)=>value.toLocaleString('en-IN');
const GROUPS=[
 ['unclaimed','Unclaimed rewards','No rewards waiting to be claimed.'],
 ['unfinished','Unfinished tasks','No unfinished tasks in this scenario.'],
 ['finished','Finished tasks','No rewards claimed yet.'],
] as const;

export function MissionChecklist({store,onExit,revision,runSerialized}:{store:Store;onExit:()=>void;revision?:number;runSerialized?:RunSerialized}){
 const [data,setData]=useState<Data|null>(null);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState<string|null>(null);
 const dialog=useRef<HTMLDialogElement>(null);
 const mounted=useRef(false);
 const lock=useRef(false);
 const reads=useRef(0);
 const titleId=useId();

 const refresh=useCallback(async()=>{
  const readId=++reads.current;
  try{
   const latest=await store.progressionView();
   if(mounted.current&&readId===reads.current)setData(old=>old&&old.view.revision>latest.view.revision?old:latest);
  }catch(cause){
   if(mounted.current&&readId===reads.current)setError(errorText(cause));
  }
 },[store]);
 useEffect(()=>{
  mounted.current=true;
  const current=dialog.current;
  if(current&&!current.open)current.showModal();
  return ()=>{mounted.current=false;reads.current++;if(current?.open)current.close();};
 },[store]);
 useEffect(()=>{if(!lock.current)void refresh();},[refresh,revision]);

 function missionForClaim(fresh:Data,id:string):Mission{
  if(fresh.view.recoveryRequired)throw Error('Recover your saved company before claiming rewards.');
  if(fresh.view.catchupPending)throw Error('Finish offline catch-up before claiming rewards.');
  const mission=fresh.missions.find(row=>row.id===id);
  if(!mission?.completed||!mission.claimable||mission.rewardClaimed||mission.claim)
   throw Error('This reward is no longer available to claim.');
  return mission;
 }
 async function claim(missionId:string){
  if(lock.current)return;
  lock.current=true;
  setBusy(missionId);setError('');setNotice('');
  const work=async()=>{
   const fresh=await store.progressionView();
   const mission=missionForClaim(fresh,missionId);
   const command=missionCommand(mission,'checklist:'+crypto.randomUUID());
   const commit=(current:Data)=>store.execute(command,{revision:current.view.revision,tag:current.view.tag});
   try{await commit(fresh);}
   catch(cause){
    if(!errorText(cause).includes('STALE_DURABLE_REVISION'))throw cause;
    const latest=await store.progressionView();
    const retryMission=missionForClaim(latest,missionId);
    if(retryMission.points!==mission.points)throw Error('The reward configuration changed. Review the checklist before retrying.');
    await commit(latest);
   }
   if(mounted.current)setNotice(mission.points===null?'Recognition saved.':n(mission.points)+' progression points claimed.');
  };
  try{await (runSerialized?runSerialized(work):work());}catch(cause){
   if(mounted.current)setError(errorText(cause));
  }finally{
   await refresh();
   lock.current=false;
   if(mounted.current)setBusy(null);
  }
 }
 const dismiss=()=>{if(!lock.current)onExit();};
 const groups=checklistGroups(data?.missions??[]);
 const blocked=data?.view.recoveryRequired===true||data?.view.catchupPending===true;
 return <dialog className="rc-checklist" ref={dialog} aria-labelledby={titleId} aria-busy={busy!==null}
  onCancel={e=>{e.preventDefault();dismiss();}} onClick={e=>{if(e.target===dialog.current)dismiss();}}>
  <section className="rc-checklist-frame">
   <header className="rc-checklist-top">
    <h2 id={titleId}>Checklist</h2>
    <button type="button" className="rc-checklist-close" aria-label="Close checklist" disabled={busy!==null} onClick={dismiss}><X aria-hidden="true"/></button>
   </header>
   <div className="rc-checklist-scroll">
    {error&&<div className="rc-checklist-error" role="alert">{error}</div>}
    {notice&&<div className="rc-checklist-notice" role="status">{notice}</div>}
    {!data&&<div className="rc-checklist-summary">{error?<button type="button" onClick={()=>{setError('');void refresh();}}>Retry loading checklist</button>:<p role="status">Loading saved missions…</p>}</div>}
    {data&&<>
     <div className="rc-checklist-summary">
      {data.earnedPoints!==null&&<span><Crown aria-hidden="true"/> <strong>{n(data.earnedPoints)} earned points</strong></span>}
      <span>{n(data.completedTrips)} completed {data.completedTrips===1?'trip':'trips'}</span>
      {blocked&&<p role="status">{data.view.recoveryRequired?'Save recovery is required before claiming rewards.':'Finish offline catch-up before claiming rewards.'}</p>}
     </div>
     {GROUPS.map(([key,label,empty])=><section className="rc-checklist-group" aria-label={label} key={key}>
      <h3>{label}</h3>
      {groups[key].length===0?<p className="rc-checklist-empty">{empty}</p>:<ul>
       {groups[key].map(mission=>{
        const title=missionTitle(mission);
        return <li className={'rc-checklist-row'+(mission.completed?' rc-checklist-row-completed':'')} key={mission.id}>
         <span className="rc-checklist-mark" aria-hidden="true">{mission.completed&&<Check/>}</span>
         <div className="rc-checklist-mission"><strong>{title}</strong>
          <span>{mission.points===null?'Recognition':n(mission.points)+' points reward'}</span>
          {key==='unfinished'&&<span>{n(mission.progress)} / {n(mission.target)} {missionEvidenceLabel(mission)}</span>}
         </div>
         {key==='finished'&&<span className="rc-checklist-claimed">Claimed</span>}
         {key==='unclaimed'&&<button type="button" className="rc-checklist-claim"
          aria-label={'Claim reward: '+title} disabled={busy!==null||blocked||!mission.claimable}
          onClick={()=>void claim(mission.id)}><Crown aria-hidden="true"/>{busy===mission.id?'Claiming…':'Claim'}</button>}
        </li>;
       })}
      </ul>}
     </section>)}
    </>}
   </div>
  </section>
 </dialog>;
}
