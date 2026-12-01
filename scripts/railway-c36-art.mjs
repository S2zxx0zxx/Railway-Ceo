import {readFile,readdir,lstat,mkdir,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
export async function stageApprovedArt(out){
 const m=JSON.parse(await readFile('src/rail/catalog/release-art.json','utf8'));
 assert.equal(m.schemaVersion,1);assert.ok(Array.isArray(m.assets)&&m.assets.length<=100);
 const ids=new Set(),refs=new Set(),expected=new Map();
 for(const r of m.assets){assert.equal(r.disposition,'APPROVED_RELEASE');for(const k of ['assetId','creator','license','rightsEvidence','approvalId'])assert.ok(typeof r[k]==='string'&&r[k].trim());assert.match(r.sourceSha256,/^[a-f0-9]{64}$/);assert.match(r.reference.catalogSha256,/^[a-f0-9]{64}$/);for(const k of ['catalogId','modelId'])assert.ok(typeof r.reference[k]==='string'&&r.reference[k]);for(const k of ['catalogRevision','modelRevision'])assert.ok(Number.isSafeInteger(r.reference[k])&&r.reference[k]>0);
 const ref=JSON.stringify([r.reference.catalogSha256,r.reference.catalogId,r.reference.catalogRevision,r.reference.modelId,r.reference.modelRevision]);assert.ok(!ids.has(r.assetId)&&!refs.has(ref));ids.add(r.assetId);refs.add(ref);
 assert.ok(r.primary.sha256!==r.fallback.sha256&&r.primary.width>=r.fallback.width&&r.primary.height>=r.fallback.height);
 for(const v of [r.primary,r.fallback]){assert.match(v.sha256,/^[a-f0-9]{64}$/);assert.ok(Number.isInteger(v.bytes)&&v.bytes>0&&v.bytes<=1048576);for(const n of [v.width,v.height])assert.ok(Number.isInteger(n)&&n>0&&n<=1600);const previous=expected.get(v.sha256);if(previous)assert.deepEqual(v,previous);expected.set(v.sha256,v);}
 }
 const dir=resolve('railway-art-approved');let entries=[];try{entries=await readdir(dir);}catch(e){if(e.code!=='ENOENT')throw e;}
 assert.deepEqual(entries.sort(),[...expected.keys()].map(h=>h+'.webp').sort(),'unregistered or missing release artwork');
 for(const [hash,v] of expected){const name=hash+'.webp',p=join(dir,name),stat=await lstat(p);assert.ok(stat.isFile()&&!stat.isSymbolicLink());const b=await readFile(p);assert.equal(b.length,v.bytes);assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.toString('ascii',8,12),'WEBP');assert.equal(createHash('sha256').update(b).digest('hex'),hash);if(out){await mkdir(join(out,'railway-art'),{recursive:true});await copyFile(p,join(out,'railway-art',name));}}
 console.log('C36 approved model artwork: '+m.assets.length+' entries, '+expected.size+' verified local WebP files');
}
