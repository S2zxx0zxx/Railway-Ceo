import {createContext,useContext,useEffect,useState} from 'react';
import {TrainFront} from 'lucide-react';
import {resolveModelArt,loadArtwork} from '../../rail/catalog/artwork';
import type {CatalogReference} from '../../rail/catalog';
import releaseManifest from '../../rail/catalog/release-art.json';
import {catalogReferenceKey} from '../../rail/catalog/presentation';
export const PrivateArtManifestContext=createContext<unknown>(null);
export function ModelArtwork({reference,name,manifestOverride,onVisualReady,compact=false}:{reference:CatalogReference;name:string;manifestOverride?:unknown;onVisualReady?:()=>void;compact?:boolean}){
 const ctxManifest=useContext(PrivateArtManifestContext);
 const manifest=manifestOverride??ctxManifest??releaseManifest;
 const key=catalogReferenceKey(reference),[loaded,setLoaded]=useState<{key:string;url:string}|null>(null),[failed,setFailed]=useState<string|null>(null);
 useEffect(()=>{const row=resolveModelArt(manifest,reference);if(!row)return;const ctrl=new AbortController();let url:string|undefined;
  void(async()=>{for(const v of [row.primary,row.fallback]){try{const result=await loadArtwork(v,ctrl.signal,new URL('./',document.baseURI));if(ctrl.signal.aborted){URL.revokeObjectURL(result);return;}url=result;setLoaded({key,url});return;}catch{if(ctrl.signal.aborted)return;}}setFailed(key);})();
  return()=>{ctrl.abort();if(url)URL.revokeObjectURL(url);};
 },[key,manifest]);
 // A verified visual or explicit existing fallback is an actual completed initial render.
 useEffect(()=>{if(onVisualReady&&(!resolveModelArt(manifest,reference)||failed===key))onVisualReady();},[manifest,key,failed,onVisualReady]);
 if(loaded?.key===key)return <img onLoad={onVisualReady} onError={()=>{setLoaded(null);setFailed(key);}} src={loaded.url} alt={name+' approved model artwork'} decoding={compact?'async':undefined} loading={compact?'lazy':undefined} className={compact?'rf-model-art-compact':undefined} style={compact?undefined:{display:'block',width:'100%',maxHeight:260,objectFit:'cover',borderRadius:10,border:'1px solid rgba(242,196,76,.32)'}}/>;
 if(compact)return <span className="rf-model-art-placeholder" title={failed===key?'Verified artwork unavailable offline':resolveModelArt(manifest,reference)?'Loading verified model artwork':'Model artwork pending visual approval'}><TrainFront size={21} aria-hidden="true"/></span>;
 return <div className="rf-pair"><TrainFront size={36} aria-hidden="true"/><span>{failed===key?'Verified artwork unavailable offline':resolveModelArt(manifest,reference)?'Loading verified model artwork…':'Model artwork pending visual approval'}</span></div>;
}
