import {useEffect,useState} from 'react';
import {TrainFront} from 'lucide-react';
import {resolveModelArt,loadArtwork} from '../../rail/catalog/artwork';
import type {CatalogReference} from '../../rail/catalog';
import manifest from '../../rail/catalog/release-art.json';
import {catalogReferenceKey} from '../../rail/catalog/presentation';
export function ModelArtwork({reference,name}:{reference:CatalogReference;name:string}){
 const key=catalogReferenceKey(reference),[loaded,setLoaded]=useState<{key:string;url:string}|null>(null),[failed,setFailed]=useState<string|null>(null);
 useEffect(()=>{const row=resolveModelArt(manifest,reference);if(!row)return;const ctrl=new AbortController();let url:string|undefined;
  void(async()=>{for(const v of [row.primary,row.fallback]){try{const result=await loadArtwork(v,ctrl.signal,new URL('./',document.baseURI));if(ctrl.signal.aborted){URL.revokeObjectURL(result);return;}url=result;setLoaded({key,url});return;}catch{if(ctrl.signal.aborted)return;}}setFailed(key);})();
  return()=>{ctrl.abort();if(url)URL.revokeObjectURL(url);};
 },[key]);
 if(loaded?.key===key)return <img src={loaded.url} alt={name+' approved model artwork'} style={{display:'block',width:'100%',maxHeight:280,objectFit:'contain',borderRadius:8}}/>;
 return <div className="rf-pair"><TrainFront size={36} aria-hidden="true"/><span>{failed===key?'Verified artwork unavailable offline':resolveModelArt(manifest,reference)?'Loading verified model artwork…':'Model artwork pending visual approval'}</span></div>;
}
