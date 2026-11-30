// C36: only reviewed, content-addressed local WebP derivatives. No artwork supplied by save data.
import {object,list,distinct,id,sha256,version1,text,enumeration,refine} from '../../domain/validation';
import {integer} from '../../domain/units';
import {catalogReferenceKey} from './presentation';
import type {CatalogReference} from './index';
const positive=(v:unknown,p?:string)=>integer(v,p,1);
const variant=object({sha256,bytes:(v,p)=>integer(v,p,1,1048576),width:(v,p)=>integer(v,p,1,1600),height:(v,p)=>integer(v,p,1,1600)});
const reference=object({catalogId:id,catalogRevision:positive,catalogSha256:sha256,modelId:id,modelRevision:positive});
const row=refine(object({assetId:id,reference,sourceSha256:sha256,creator:text(160),license:text(160),rightsEvidence:text(240),approvalId:id,disposition:enumeration(['APPROVED_RELEASE']),primary:variant,fallback:variant}),r=>r.primary.width>=r.fallback.width&&r.primary.height>=r.fallback.height&&r.primary.sha256!==r.fallback.sha256,'invalid fallback dimensions or identity');
export const decodeArtManifest=object({schemaVersion:version1,assets:distinct(distinct(list(row,0,100),r=>r.assetId),r=>catalogReferenceKey(r.reference))});
export type ArtRow=ReturnType<typeof row>;
export type ArtVariant=ReturnType<typeof variant>;
export function resolveModelArt(input:unknown,ref:CatalogReference){return decodeArtManifest(input).assets.find(r=>catalogReferenceKey(r.reference)===catalogReferenceKey(ref))??null;}
export const artFilename=(v:ArtVariant)=>v.sha256+'.webp';
export async function verifyArtworkBytes(input:Uint8Array,v:ArtVariant){
 if(input.byteLength!==v.bytes||input.length<12||String.fromCharCode(...input.slice(0,4))!=='RIFF'||String.fromCharCode(...input.slice(8,12))!=='WEBP')throw Error('C36 invalid WebP bytes');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(input))),b=>b.toString(16).padStart(2,'0')).join('');
 if(hash!==v.sha256)throw Error('C36 artwork hash mismatch');
}
export async function loadArtwork(v:ArtVariant,signal:AbortSignal,base:URL){
 const url=new URL('railway-art/'+artFilename(v),base);
 if(url.origin!==base.origin||url.origin!==location.origin)throw Error('C36 foreign origin');
 const response=await fetch(url,{signal,redirect:'error',credentials:'same-origin'});
 if(!response.ok||!response.body)throw Error('C36 artwork unavailable');
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let length=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>v.bytes)throw Error('C36 artwork size exceeded');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
 await verifyArtworkBytes(bytes,v);
 const blob=new Blob([bytes],{type:'image/webp'}),bitmap=await createImageBitmap(blob);
 try{if(bitmap.width!==v.width||bitmap.height!==v.height)throw Error('C36 artwork dimensions mismatch');}finally{bitmap.close();}
 if(signal.aborted)throw Error('C36 cancelled');return URL.createObjectURL(blob);
}
