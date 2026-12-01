import {useEffect,useRef,useState} from 'react';
import type {RailGraph} from '../../rail/graph';
import type {InstalledMapLibraries} from '../../rail/map/installed-session';
import type {RegionHost} from './InstalledRegionsPanel';
import {BasemapPresetSelector} from './BasemapPresetSelector';
export type InstalledMapConfiguration={host:RegionHost;graph:RailGraph;libraries:InstalledMapLibraries};
type Opened=Awaited<ReturnType<RegionHost['open']>>;
export function InstalledBasemapView({configuration}:{configuration:InstalledMapConfiguration}){
 const {host,graph,libraries}=configuration;
 const container=useRef<HTMLDivElement>(null);
 const [requested,setRequested]=useState(false),[session,setSession]=useState<Opened>(),[error,setError]=useState('');
 useEffect(()=>{
  if(!requested||!container.current)return;
  let cancelled=false,opened:Opened|undefined;
  setError('');setSession(undefined);
  const dispose=(s:Opened)=>{void s.dispose().catch(e=>{if(!cancelled)setError(String(e));});};
  void host.open(graph,container.current,libraries,e=>{
   if(!cancelled&&e.type==='tile_error')setError(e.reason);
  }).then(s=>{
   if(cancelled){dispose(s);return;}
   opened=s;setSession(s);
  },e=>{if(!cancelled)setError(String(e));});
  return()=>{cancelled=true;if(opened)dispose(opened);};
 },[requested,host,graph,libraries]);
 return <section className="rf-card" aria-label="Installed geographic map">
  <h2>Installed geographic map</h2>
  <p>Separate read-only verified region view. Live train and dispatch controls remain in the gameplay diagram.</p>
  <button type="button" onClick={()=>{setSession(undefined);setError('');setRequested(v=>!v);}}>{requested?'Close geographic map':'Open installed geographic map'}</button>
  {requested&&<><div ref={container} style={{height:360,position:'relative'}} aria-label="Verified geographic viewport"/>{session?<><p>{session.syntheticOnly?'Synthetic QA — not real geography':'Verified installed package'}</p><BasemapPresetSelector key={session.versionKey} renderer={session.renderer}/></>:!error?<p role="status">Opening verified region…</p>:null}</>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
