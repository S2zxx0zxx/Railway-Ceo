import {readFile,readdir,lstat,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
export async function stageApprovedScenario(out){
 const index=JSON.parse(await readFile('src/rail/guest/release-index.json','utf8'));assert.equal(index.schemaVersion,1);assert.deepEqual(Object.keys(index).sort(),['scenarioSha256','schemaVersion']);
 const dir=resolve('railway-scenarios-approved');let entries=[];try{entries=await readdir(dir);}catch(e){if(e.code!=='ENOENT')throw e;}
 if(index.scenarioSha256===null){assert.deepEqual(entries,[],'Unregistered scenario files');return;}
 const hash=index.scenarioSha256;assert.match(hash,/^[a-f0-9]{64}$/);const name=hash+'.json';assert.deepEqual(entries,[name]);const path=join(dir,name),stat=await lstat(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=64000000);
 const data=JSON.parse(await readFile(path,'utf8')),canonical=JSON.stringify(data);assert.equal(createHash('sha256').update(canonical).digest('hex'),hash);assert.equal(data.scope,'APPROVED_PRODUCTION');for(const k of ['approvalId','rightsEvidence','companyId','regionId'])assert.ok(typeof data[k]==='string'&&data[k].trim());assert.doesNotMatch(data.regionId,/synthetic|fixture|(^|[-:])qa([-:]|$)/i);
 await mkdir(join(out,'railway-scenarios'),{recursive:true});await writeFile(join(out,'railway-scenarios',name),canonical);console.log('C37 staged reviewed scenario '+hash);
}
