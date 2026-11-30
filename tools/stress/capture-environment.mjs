// Local/CI evidence only. Records bytes, never environment variables or secrets.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import os from 'node:os';
const dir=resolve(process.argv[2]??'c40-evidence');mkdirSync(dir,{recursive:true});
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const files=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard','--','src','tools','tests','scripts','.github/workflows','package.json','package-lock.json','tsconfig.json','vite.railway.config.ts'],{encoding:'utf8'}).split('\0').filter(Boolean).sort();
const rows=[...new Set(files)].map(path=>({path,sha256:sha(path)}));
writeFileSync(dir+'/source-sha256.json',JSON.stringify(rows,null,2)+'\n');
const environment={head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),dirty:execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim()!=='',node:process.version,nodeExecutable:process.execPath,nodeSha256:sha(process.execPath),npm:execFileSync('npm',['--version'],{encoding:'utf8'}).trim(),platform:process.platform,arch:process.arch,os:os.release(),cpus:os.cpus().map(x=>x.model),memoryBytes:os.totalmem(),sourceManifestSha256:sha(dir+'/source-sha256.json')};
writeFileSync(dir+'/environment.json',JSON.stringify(environment,null,2)+'\n');
console.log(JSON.stringify({files:rows.length,...environment,cpus:environment.cpus.length}));
