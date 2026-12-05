import {createHash} from 'node:crypto';
import {lstat,mkdir,readFile,readdir,realpath,writeFile} from 'node:fs/promises';
import {isAbsolute,join,relative,sep} from 'node:path';
import {decodeAtlasAdmin,decodeAtlasManifest,verifyReferenceGraph} from '../../src/rail/map/reference-atlas';

const limit={ 'manifest.json':8192,'admin.json':18_000_000,'rail.json':52_428_800 } as const;
const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const json=(b:Buffer):unknown=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
function inside(parent:string,child:string){
 const r=relative(parent,child);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));
}
/** Optional owner-private inputs only. These are never read by a default or hosted CI build. */
export async function stageReviewedAtlas(repo:string,destination:string,input:string,pinned:string){
 if(!isAbsolute(input)||!/^[a-f0-9]{64}$/.test(pinned))throw Error('Atlas requires a private absolute path and reviewed manifest SHA-256');
 if((await lstat(input)).isSymbolicLink())throw Error('Atlas input may not be an alias');
 const source=await realpath(input);
 if(inside(await realpath(repo),source)||inside(source,destination))throw Error('Atlas inputs must stay outside the source repository and build output');
 const names=(await readdir(source)).sort();
 if(names.join(',')!==Object.keys(limit).sort().join(','))throw Error('Unexpected atlas files');
 async function get(name:keyof typeof limit){
  const p=join(source,name),s=await lstat(p);
  if(!s.isFile()||s.size<1||s.size>limit[name])throw Error('Atlas file invalid: '+name);
  return readFile(p);
 }
 const manifestBytes=await get('manifest.json');
 if(sha(manifestBytes)!==pinned)throw Error('Atlas review identity mismatch');
 const m=decodeAtlasManifest(json(manifestBytes));
 const [rail,admin]=await Promise.all([get('rail.json'),get('admin.json')]);
 if(m.rail.bytes!==rail.length||m.admin.bytes!==admin.length||m.rail.sha256!==sha(rail)||m.admin.sha256!==sha(admin))
   throw Error('Atlas payload hash or size mismatch');
 await verifyReferenceGraph(json(rail));decodeAtlasAdmin(json(admin));
 const dir=join(destination,'reference-atlas');
 await mkdir(dir,{recursive:true});
 await Promise.all([writeFile(join(dir,'manifest.json'),manifestBytes),writeFile(join(dir,'rail.json'),rail),writeFile(join(dir,'admin.json'),admin)]);
}
