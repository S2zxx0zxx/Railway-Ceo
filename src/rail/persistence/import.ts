import {object,text,sha256,record} from '../../domain/validation';
// Preserve the existing outer envelope size cap; validate before calling the save authority.
export const MAX_RECOVERY_FILE_BYTES=64000000;
const envelope=object({payload:text(64000000),tag:sha256});
async function readRecoveryJson(file:Pick<File,'size'|'arrayBuffer'>){
 if(!Number.isSafeInteger(file.size)||file.size<1||file.size>MAX_RECOVERY_FILE_BYTES)throw Error('Recovery file exceeds envelope limit or is empty');
 const bytes=await file.arrayBuffer();if(bytes.byteLength!==file.size||bytes.byteLength>MAX_RECOVERY_FILE_BYTES)throw Error('Recovery file size mismatch');
 let decoded:string;try{decoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('Recovery file is not valid UTF-8');}
 let input:unknown;try{input=JSON.parse(decoded);}catch{throw Error('Recovery file is not valid JSON');}
 // No execution, object merging or trust of payload here. HMAC and current head checked by store.recover.
 return input;
}
export async function readRecoveryEnvelope(file:Pick<File,'size'|'arrayBuffer'>){return envelope(await readRecoveryJson(file),'recovery envelope');}
// The outer file is bounded before parsing; the R39 authority alone validates
// every segment, its company/config binding, HMAC and same-head CAS.
export async function readRecoveryFile(file:Pick<File,'size'|'arrayBuffer'>){
 const input=await readRecoveryJson(file),r=record(input,'recovery file');
 if(Object.hasOwn(r,'seal')||Object.hasOwn(r,'archives'))return {kind:'checkpoint' as const,value:object({seal:envelope,archives:(v:unknown)=>v})(input,'checkpoint bundle')};
 return {kind:'legacy' as const,value:envelope(input,'recovery envelope')};
}
export function encodeRecoveryFile(bundle:{seal:unknown;archives:readonly unknown[]}){
 const content=JSON.stringify(bundle.archives.length?bundle:bundle.seal);
 if(new TextEncoder().encode(content).length>MAX_RECOVERY_FILE_BYTES)throw Error('Recovery file exceeds envelope limit; archive export requires additional approved storage policy');
 return content;
}
