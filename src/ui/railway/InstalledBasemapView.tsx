import {useEffect,useRef,useState} from 'react';
import {gameplayDisplayTrains,gameplayCompanyOverlays} from '../../rail/map/gameplay-overlays';
import {buildRouteGeometryProfile} from '../../rail/geometry';
import type {Management} from '../../rail/map/projection';
import type {RollingStockCatalog} from '../../rail/catalog';
import type {RouteSuccess} from '../../rail/routing';
import type {RailGraph} from '../../rail/graph';
import type {InstalledMapLibraries} from '../../rail/map/installed-session';
import type {RegionHost} from './InstalledRegionsPanel';
import {BasemapPresetSelector} from './BasemapPresetSelector';
export type InstalledMapConfiguration={host:RegionHost;graph:RailGraph;libraries:InstalledMapLibraries};
type Opened=Awaited<ReturnType<RegionHost['open']>>;
type Props={configuration:InstalledMapConfiguration;management?:Management;catalog:RollingStockCatalog;preview?:RouteSuccess;selected:string;following:boolean;stationId:string;tracks:boolean;stations:boolean;trains:boolean;onTrain:(id:string)=>void;onStation:(id:string)=>void};
export function InstalledBasemapView({configuration,management,catalog,preview,selected,following,stationId,tracks,stations,trains,onTrain,onStation}:Props){
 const {host,graph,libraries}=configuration;
 const container=useRef<HTMLDivElement>(null);
 const callbacks=useRef({onTrain,onStation});callbacks.current={onTrain,onStation};
 const [requested,setRequested]=useState(false),[session,setSession]=useState<Opened>(),[error,setError]=useState('');
 useEffect(()=>{
  if(!requested||!container.current)return;
  let cancelled=false,opened:Opened|undefined;
  setError('');setSession(undefined);
  const dispose=(s:Opened)=>{void s.dispose().catch(e=>{if(!cancelled)setError(String(e));});};
  void host.open(graph,container.current,libraries,e=>{
   if(cancelled)return;
   if(e.type==='tile_error')setError(e.reason);
   if(e.type==='tap_train')callbacks.current.onTrain(e.trainId);
   if(e.type==='tap_station')callbacks.current.onStation(e.stationId);
  }).then(s=>{
   if(cancelled){dispose(s);return;}
   opened=s;setSession(s);
  },e=>{if(!cancelled)setError(String(e));});
  return()=>{cancelled=true;if(opened)dispose(opened);};
 },[requested,host,graph,libraries]);
 useEffect(()=>{
  if(!session)return;
  try{
   const r=session.renderer;
   r.setGameplayTrains(management?gameplayDisplayTrains(graph,management.rows):[]);
   r.selectTrain(selected||null);
   const target=following&&selected?selected:null;
   if(r.followingTrainId!==target)r.followTrain(target);
   r.selectStation(stationId||null);
   r.setPreviewRoute(preview?buildRouteGeometryProfile(graph,preview):null);
   r.setLayerGroupVisibility('railNetwork',tracks);
   r.setLayerGroupVisibility('stations',stations);
   r.setLayerGroupVisibility('trains',trains);
   r.selectRoute(management?.licensedRoutes?.assignments.find(a=>a.trainId===selected)?.routeId??null);
  }catch(e){setError(String(e));}
 },[session,management,graph,preview,selected,following,stationId,tracks,stations,trains]);
 useEffect(()=>{
  if(!session)return;
  let gone=false;
  session.renderer.setCompanyRoutes([]);session.renderer.setCompanyYards([]);
  if(management)void gameplayCompanyOverlays(graph,catalog,management).then(x=>{
   if(!gone){session.renderer.setCompanyRoutes(x.routes);session.renderer.setCompanyYards(x.yards);}
  }).catch(e=>{if(!gone)setError(String(e));});
  return()=>{gone=true;};
 },[session,management,graph,catalog]);
 return <section className="rf-card" aria-label="Installed geographic map">
  <h2>Installed geographic map</h2>
  <p>Verified region view with read-only authenticated gameplay overlays. Dispatch commands remain in the gameplay controls.</p>
  <button type="button" onClick={()=>{setSession(undefined);setError('');setRequested(v=>!v);}}>{requested?'Close geographic map':'Open installed geographic map'}</button>
  {requested&&<><div ref={container} style={{height:360,position:'relative'}} aria-label="Verified geographic viewport"/>{session?<><p>{session.syntheticOnly?'Synthetic QA — not real geography':'Verified installed package'}</p><BasemapPresetSelector key={session.versionKey} renderer={session.renderer}/></>:!error?<p role="status">Opening verified region…</p>:null}</>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
