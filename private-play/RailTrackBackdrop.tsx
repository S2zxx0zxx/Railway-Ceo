import {useEffect,useMemo,useState} from 'react';
import type {AtlasBounds} from '../src/rail/map/reference-atlas';
import {decodeTrackPack,visibleTrackTiles,type TrackPack} from '../src/rail/map/track-backdrop';

declare const __RAILWAY_TRACK_PACK_SHA256__:string|null;
const pin=typeof __RAILWAY_TRACK_PACK_SHA256__==='string'?__RAILWAY_TRACK_PACK_SHA256__:null;
const url=(path:string)=>new URL('track-overlay/'+path,document.baseURI).href;
let pending:Promise<TrackPack>|undefined;
async function load(){
 const res=await fetch(url('manifest.json'),{credentials:'same-origin'});
 if(!res.ok||Number(res.headers.get('content-length'))>360000)throw Error('Track layer unavailable');
 const bytes=await res.arrayBuffer();
 if(!pin||bytes.byteLength>360000)throw Error('Invalid track layer manifest');
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(sha!==pin)throw Error('Track layer manifest mismatch');
 return decodeTrackPack(JSON.parse(new TextDecoder().decode(bytes)));
}
export function useRailTrackPack(){
 const [pack,setPack]=useState<TrackPack>();
 useEffect(()=>{
  if(!pin)return;
  let alive=true;
  pending??=load().catch(e=>{pending=undefined;throw e;});
  void pending.then(value=>{if(alive)setPack(value);},()=>{/* Preserve map and gameplay if optional reference fails. */});
  return ()=>{alive=false;};
 },[]);
 return pack;
}
export function RailTrackBackdrop({pack,bounds,zoom}:{pack:TrackPack;bounds:AtlasBounds;zoom:number}){
 const tiles=useMemo(()=>visibleTrackTiles(pack,bounds,zoom),[pack,bounds,zoom]);
 if(!tiles.length)return null;
 return <g aria-hidden="true" pointerEvents="none" data-rail-satellite-overlay={tiles[0]?.tier}>
  {tiles.map(t=><image key={t.file} data-rail-reference-tile href={url(t.file)} x={t.x} y={t.y}
   width={t.width} height={t.height} preserveAspectRatio="none"/>)}
 </g>;
}
