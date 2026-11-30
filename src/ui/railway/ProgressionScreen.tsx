import {useEffect,useState} from 'react';
import type {createRailwayStore} from '../../rail/persistence';
import './fleet.css';
type Store=ReturnType<typeof createRailwayStore>;
type Data=Awaited<ReturnType<Store['progressionView']>>;
export function RailwayProgressionScreen({store,onExit}:{store:Store;onExit?:()=>void}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const refresh=async()=>{try{setData(await store.progressionView());}catch(e){setError(String(e));}};
 useEffect(()=>{let live=true;store.progressionView().then(x=>{if(live)setData(x);},e=>{if(live)setError(String(e));});return()=>{live=false;};},[store]);
 async function claim(missionId:string){
  if(!data||busy)return;
  setBusy(true);setError('');
  try{const fresh=await store.progressionView();const mission=fresh.missions.find(m=>m.id===missionId);if(!mission?.claimable||fresh.view.recoveryRequired||fresh.view.catchupPending)throw Error(fresh.view.tag!==data.view.tag?'STALE_DURABLE_REVISION':'Milestone no longer claimable; refresh.');const key='r45:'+crypto.randomUUID(),command=mission.points===null?{requestId:key,kind:'achievement',input:{missionId}}:{requestId:key,kind:'finance',input:{commandId:key,action:{type:'claim-reward',milestoneId:missionId}}};try{await store.execute(command,{revision:fresh.view.revision,tag:fresh.view.tag});}catch(e){if(!String(e).includes('STALE_DURABLE_REVISION'))throw e;const latest=await store.progressionView();if(!latest.missions.some(m=>m.id===missionId&&m.claimable)||latest.view.recoveryRequired||latest.view.catchupPending)throw e;await store.execute(command,{revision:latest.view.revision,tag:latest.view.tag});}await refresh();}
  catch(e){setError(String(e));await refresh();}finally{setBusy(false);}
 }
 return <main className="rf" aria-label="Railway progression" aria-busy={busy}>
  <header><h1>Company progression</h1>{onExit&&<button disabled={busy} onClick={onExit}>Back</button>}<button disabled={busy} onClick={()=>void refresh()}>Refresh</button></header>
  {error&&<p role="alert">{error}</p>}
  {!data?<p>Loading verified milestones…</p>:<>
   <h2>Progression checklist</h2><p>Completed trips: {data.completedTrips} · Active fleet: {data.activeFleet} · Reliability: {data.reliabilityBps===null?'Not measured':data.reliabilityBps/100+'%'}</p>{data.difficulty&&<p>Difficulty: {data.difficulty} · Earned progression points: {data.earnedPoints}</p>}<h2>Achievements</h2><p>Only configured earned points or recognition; no cash grant.</p>
   {data.missions.length===0&&<p>No approved milestones configured.</p>}
   {data.missions.map(m=><section className="rf-card" key={m.id}><h3>{m.id}</h3><p>{m.metric}: {m.progress} / {m.target}</p><progress value={m.progress} max={m.target}/><button disabled={busy||!m.claimable||data.view.recoveryRequired||data.view.catchupPending===true} onClick={()=>void claim(m.id)}>{m.rewardClaimed||m.claim?'Claimed':m.completed?m.points===null?'Claim recognition':'Claim '+m.points+' earned points':'Incomplete'}</button></section>)}
   <h2>Expansion eligibility</h2>{data.unlocks.map(u=><section className="rf-card" key={u.id}><h3>{u.id}</h3><p>{u.eligible?'Eligible':u.missing.join(', ')}</p></section>)}
   <h2>Events</h2>{data.events.length===0&&<p>No approved event schedule configured.</p>}{data.events.map(e=><section key={e.id} className="rf-card"><h3>{e.id}</h3><p>{e.kind} · {e.status}</p><p>Simulation seconds {e.startSimS}–{e.endSimS}</p>{e.stationIds.length>0&&<p>Stations: {e.stationIds.join(", ")}</p>}</section>)}<p>Economic and speed effects disabled until approved.</p><h2>Offline company rankings</h2>{data.rankings?<section className="rf-card"><p>Scenario-configured simulated companies, ranked by completed trips. Not a live leaderboard.</p>{data.rankings.rows.map(r=><div className="rf-pair" key={r.id}><span>#{r.rank} {r.name} · {r.simulated?'Simulated':'You'}</span><strong>{r.completedTrips} trips</strong></div>)}</section>:<p>No configured fictional rival dataset.</p>}<p>Fictional IPO and online alliances remain disabled.</p>
  </>}
 </main>;
}
