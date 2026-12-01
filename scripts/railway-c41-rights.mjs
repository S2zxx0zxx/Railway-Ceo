import {readFile,readdir,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=v=>assert.match(v,/^[a-f0-9]{64}$/);
const exact=(x,keys)=>assert.deepEqual(Object.keys(x).sort(),keys.split(' ').sort());
export async function verifyReleaseRights(){
 const rights=JSON.parse(await readFile('src/rail/compliance/release-rights.json','utf8')),art=JSON.parse(await readFile('src/rail/catalog/release-art.json','utf8')),scenario=JSON.parse(await readFile('src/rail/guest/release-index.json','utf8'));
 exact(rights,'schemaVersion projectLicense brandApproval art scenarios regions productionAccepted');assert.equal(rights.schemaVersion,1);assert.equal(rights.productionAccepted,false);assert.equal(rights.projectLicense,'PENDING_OWNER');assert.equal(rights.brandApproval,'PENDING_OWNER');
 const evidence=new Set();for(const [key,max,id] of [['art',100,'assetId'],['scenarios',100,'scenarioSha256'],['regions',1024,'manifestSha256']]){const rows=rights[key];assert.ok(Array.isArray(rows)&&rows.length<=max);assert.equal(new Set(rows.map(x=>x[id])).size,rows.length);for(const row of rows){digest(row.evidenceSha256);evidence.add(row.evidenceSha256);assert.ok(typeof row.approvalId==='string'&&row.approvalId.trim());}}
 assert.equal(rights.art.length,art.assets.length);
 for(const a of art.assets){const row=rights.art.find(x=>x.assetId===a.assetId);assert.ok(row,'Artwork rights clearance missing');exact(row,'assetId approvalId sourceSha256 primarySha256 fallbackSha256 license evidenceSha256');assert.equal(row.approvalId,a.approvalId);assert.equal(row.sourceSha256,a.sourceSha256);assert.equal(row.primarySha256,a.primary.sha256);assert.equal(row.fallbackSha256,a.fallback.sha256);assert.equal(row.license,a.license);for(const x of [row.sourceSha256,row.primarySha256,row.fallbackSha256])digest(x);}
 assert.equal(rights.scenarios.length,scenario.scenarioSha256===null?0:1);
 for(const row of rights.scenarios){exact(row,'scenarioSha256 approvalId graphSha256 regionId evidenceSha256');assert.equal(row.scenarioSha256,scenario.scenarioSha256);digest(row.scenarioSha256);digest(row.graphSha256);const bytes=await readFile(join('railway-scenarios-approved',row.scenarioSha256+'.json'));const p=JSON.parse(bytes);assert.equal(sha(JSON.stringify(p)),row.scenarioSha256);assert.equal(p.approvalId,row.approvalId);assert.equal(p.graphSha256,row.graphSha256);assert.equal(p.regionId,row.regionId);assert.ok(rights.regions.some(r=>r.regionId===row.regionId&&r.graphSha256===row.graphSha256),'Scenario graph distribution clearance missing');}
 for(const row of rights.regions){exact(row,'manifestSha256 regionId graphSha256 tilesSha256 sourceSha256 license attribution databaseOfferSha256 evidenceSha256 approvalId');for(const k of ['manifestSha256','graphSha256','tilesSha256','sourceSha256','databaseOfferSha256'])digest(row[k]);assert.equal(row.license,'ODbL-1.0');assert.ok(row.attribution.includes('OpenStreetMap contributors'));evidence.add(row.databaseOfferSha256);}
 const dir='railway-rights-evidence';let entries=[];try{entries=await readdir(dir);}catch(e){if(e.code!=='ENOENT')throw e;}
 assert.deepEqual(entries.sort(),[...evidence].map(x=>x+'.txt').sort(),'Missing or unregistered private rights evidence');
 for(const hash of evidence){const p=join(dir,hash+'.txt'),stat=await lstat(p);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0&&stat.size<=1048576);assert.equal(sha(await readFile(p)),hash,'Rights evidence hash mismatch');}
 return rights;
}
