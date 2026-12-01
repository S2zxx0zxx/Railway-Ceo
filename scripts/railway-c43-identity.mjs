import assert from 'node:assert/strict';
import {readFile,lstat,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
const keys=["appId","appName","approvalId","bundletoolSha256","compileSdk","iconBytes","iconSha256","minSdk","nativeResourcesSha256","releaseApproved","releaseEvidenceSha256","schemaVersion","scope","targetSdk","uploadCertificateSha256","versionCode","versionName"];
export function validateIdentity(p){
 assert.deepEqual(Object.keys(p).sort(),keys);assert.equal(p.schemaVersion,1);assert.equal(p.scope,'UNSIGNED_ONLY');assert.equal(p.releaseApproved,false);
 for(const k of ['approvalId','appId','appName','versionName'])assert.ok(typeof p[k]==='string'&&p[k].trim(),'C43 identity pending: '+k);
 assert.match(p.appId,/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/);assert.doesNotMatch(p.appId,/\b(?:qa|debug|test|legacy|example)\b|manufacturing|idle.?game/i);assert.doesNotMatch(p.appName,/\b(?:qa|debug|development|legacy)\b/i);assert.match(p.versionName,/^\d+\.\d+\.\d+$/);
 for(const k of ['versionCode','minSdk','targetSdk','compileSdk','iconBytes'])assert.ok(Number.isSafeInteger(p[k])&&p[k]>0,'C43 invalid '+k);assert.ok(p.versionCode<=2100000000&&p.minSdk<=p.targetSdk&&p.targetSdk<=p.compileSdk&&p.iconBytes<=1048576);
 for(const k of ['bundletoolSha256','uploadCertificateSha256','releaseEvidenceSha256','iconSha256','nativeResourcesSha256'])assert.match(p[k],/^[a-f0-9]{64}$/);return p;
}
export async function readIdentity(){return validateIdentity(JSON.parse(await readFile('src/rail/compliance/package-identity.json','utf8')));}
export async function preflight(){
 const p=await readIdentity(),security=JSON.parse(await readFile('src/rail/compliance/release-security.json','utf8')),rights=JSON.parse(await readFile('src/rail/compliance/release-rights.json','utf8')),scenario=JSON.parse(await readFile('src/rail/guest/release-index.json','utf8'));
 assert.equal(security.nativeAppId,p.appId);assert.ok(security.nativeOrigin&&security.webOrigin&&security.publisher&&security.privacyUrl&&security.privacyContact,'C43 security/publisher incomplete');
 assert.ok(scenario.scenarioSha256&&rights.scenarios.some(x=>x.scenarioSha256===scenario.scenarioSha256),'C43 approved playable scenario missing');
 // Existing C41/C42 contracts intentionally cannot assert final approval. A future reviewed contract revision is required.
 assert.equal(rights.productionAccepted,false);assert.equal(security.releaseApproved,false);
 assert.ok(rights.art.length&&rights.regions.length,'C43 approved asset and real region evidence missing');
 const evidencePath='railway-package-evidence/'+p.releaseEvidenceSha256+'.txt',stat=await lstat(evidencePath);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=1048576);assert.equal(sha(await readFile(evidencePath)),p.releaseEvidenceSha256);
 const approval=JSON.parse(await readFile(evidencePath,'utf8'));assert.deepEqual(approval,{approvalId:p.approvalId,appId:p.appId,appName:p.appName,versionName:p.versionName,versionCode:p.versionCode,scenarioSha256:scenario.scenarioSha256,iconSha256:p.iconSha256,nativeResourcesSha256:p.nativeResourcesSha256,scope:'UNSIGNED_ONLY'});
 const icon=await readFile('railway-brand-approved/'+p.iconSha256+'.png');assert.equal(icon.length,p.iconBytes);assert.equal(sha(icon),p.iconSha256);assert.equal(icon.subarray(0,8).toString('hex'),'89504e470d0a1a0a');return p;
}

export async function verifyNativeResources(p){const root='railway-brand-approved/android-res',rows=[];async function walk(dir,prefix=''){for(const name of (await readdir(dir)).sort()){const path=dir+'/'+name,rel=prefix+name,st=await lstat(path);assert.ok(!st.isSymbolicLink());if(st.isDirectory())await walk(path,rel+'/');else{assert.ok(st.isFile()&&st.size<=1048576);assert.match(rel,/^mipmap(?:-[a-z0-9-]+)?\/ic_launcher(?:_round|_foreground|_background)?\.(?:png|xml|webp)$/);rows.push([rel,sha(await readFile(path))]);}}}await walk(root);assert.ok(rows.length);assert.equal(sha(JSON.stringify(rows)),p.nativeResourcesSha256);return rows;}
