// Owner-private build provenance. No asset bytes or map data leave the workspace.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,relative,sep} from 'node:path';
export const MANIFEST='private-build-integrity.json';
const hash=b=>createHash('sha256').update(b).digest('hex');
const validName=n=>typeof n==='string'&&n.length<=512&&n.split('/').every(p=>p!=='.'&&p!=='..'&&/^[a-zA-Z0-9_.-]+$/.test(p));
export function cleanSourceCommit(repo){
 const git=args=>execFileSync('git',args,{cwd:repo,encoding:'utf8'}).trim();
 const commit=git(['rev-parse','HEAD']);
 if(!/^[a-f0-9]{40}$/.test(commit)||git(['status','--porcelain','--untracked-files=no']))throw Error('Private build requires clean committed tracked source');
 return commit;
}
async function inventory(dir){
 const rows=[];
 async function walk(path){
  for(const entry of await readdir(path,{withFileTypes:true})){
   const full=resolve(path,entry.name),name=relative(dir,full).split(sep).join('/');
   if(!validName(name))throw Error('Unsafe bundle path');
   if(entry.isDirectory())await walk(full);
   else if(entry.isFile()){
    if(name===MANIFEST)continue;
    const bytes=await readFile(full);rows.push({path:name,bytes:bytes.length,sha256:hash(bytes)});
   }else throw Error('Nonregular private bundle entry');
  }
 }
 await walk(dir);return rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
async function identity(dir,commit){
 const id=JSON.parse(await readFile(resolve(dir,'build-id.json'),'utf8'));
 if(id.privatePlay!==true||id.qa===true||id.candidate===true||id.appId!=='com.railwayceo.v5.play'||id.sourceCommit!==commit||!/^[a-z0-9-]{1,48}$/.test(id.buildId))throw Error('Wrong private playable bundle or stale commit');
 return id;
}
export async function sealPrivateBundle(dir,commit){
 const id=await identity(dir,commit);
 const files=await inventory(dir);
 for(const path of ['index.html','build-id.json','railway-sw.js','private-art-manifest.json','branding/loading-scene.webp','branding/loading-emblem.webp','branding/starter-diesel.webp','branding/starter-electric.webp']){
  if(!files.some(f=>f.path===path))throw Error('Missing private bundle entry: '+path);
 }
 const record={schemaVersion:1,sourceCommit:commit,buildId:id.buildId,files};
 await writeFile(resolve(dir,MANIFEST),JSON.stringify(record)+'\n',{flag:'wx'});
 return record;
}
export async function verifyPrivateBundle(dir,commit){
 const id=await identity(dir,commit),record=JSON.parse(await readFile(resolve(dir,MANIFEST),'utf8'));
 if(record.schemaVersion!==1||record.sourceCommit!==commit||record.buildId!==id.buildId||!Array.isArray(record.files)||record.files.some(f=>!validName(f.path)))throw Error('Private bundle manifest identity mismatch');
 if(JSON.stringify(record.files)!==JSON.stringify(await inventory(dir)))throw Error('Private bundle inventory/hash mismatch');
 return record;
}
export async function verifyEmbeddedBundle(dir,expected){
 const raw=JSON.parse(await readFile(resolve(dir,MANIFEST),'utf8'));
 if(JSON.stringify(raw)!==JSON.stringify(expected))throw Error('Packaged private manifest mismatch');
 for(const f of expected.files){
  const bytes=await readFile(resolve(dir,f.path));
  if(bytes.length!==f.bytes||hash(bytes)!==f.sha256)throw Error('Packaged asset mismatch: '+f.path);
 }
}
