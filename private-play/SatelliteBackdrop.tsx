import {useEffect,useMemo,useState} from 'react';
import type {AtlasBounds} from '../src/rail/map/reference-atlas';
import {decodeSatellitePack,visibleSatelliteTiles,type SatellitePack} from '../src/rail/map/satellite-backdrop';

declare const __RAILWAY_SATELLITE_SHA256__:string|null;
const pin=typeof __RAILWAY_SATELLITE_SHA256__==='string'?__RAILWAY_SATELLITE_SHA256__:null;
const url=(name:string)=>new URL('satellite/'+name,document.baseURI).href;
let pending:Promise<SatellitePack>|undefined;
async function openPack(){
 const response=await fetch(url('manifest.json'),{credentials:'same-origin'});
 if(!response.ok||Number(response.headers.get('content-length'))>65536)throw Error('Satellite pack unavailable');
 const bytes=await response.arrayBuffer();
 if(bytes.byteLength>65536||!pin)throw Error('Invalid satellite pack');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!==pin)throw Error('Wrong satellite pack');
 return decodeSatellitePack(JSON.parse(new TextDecoder().decode(bytes)));
}

export function SatelliteBackdrop({bounds,zoom,onStatus,visible=true,lightTerrain=false}:{bounds:AtlasBounds;zoom:number;visible?:boolean;lightTerrain?:boolean;onStatus:(active:boolean)=>void}){
 const [pack,setPack]=useState<SatellitePack>();
 const [baseReady,setBaseReady]=useState(false);
 useEffect(()=>{
  if(!pin)return;
  let active=true;
  pending??=openPack().catch(e=>{pending=undefined;throw e;});
  void pending.then(value=>{if(active)setPack(value);},()=>{/* Keep the offline vector map. */});
  return ()=>{active=false;};
 },[]);
 useEffect(()=>{onStatus(baseReady);return ()=>onStatus(false);},[baseReady,onStatus]);
 const detail=useMemo(()=>pack&&baseReady&&visible?visibleSatelliteTiles(pack,bounds,zoom):[],[pack,baseReady,bounds,zoom,visible]);
 if(!pack)return null;
 return <g aria-hidden="true" pointerEvents="none" visibility={visible?'visible':'hidden'} data-satellite-backdrop={baseReady?'ready':'loading'}
  data-light-terrain={lightTerrain||undefined} opacity={lightTerrain ? .40 : 1}
  style={lightTerrain?{filter:'saturate(.72) brightness(1.13) contrast(.79)'}:undefined}>
  {[pack.world,...detail].map(t=><image key={t.file} data-satellite-tile={t.file} data-satellite-tier={t.tier}
    href={url(t.file)} x={t.x} y={t.y} width={t.width} height={t.height} preserveAspectRatio="none"
    onLoad={t.tier==='world'?()=>setBaseReady(true):undefined}
    onError={t.tier==='world'?()=>setBaseReady(false):undefined}/>)}
 </g>;
}
