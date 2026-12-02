import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,cp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sealPrivateBundle,verifyPrivateBundle,verifyEmbeddedBundle} from './private-bundle.mjs';
const commit='a'.repeat(40);
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'railway-private-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 await mkdir(join(dir,'branding'));
 await writeFile(join(dir,'build-id.json'),JSON.stringify({privatePlay:true,appId:'com.railwayceo.v5.play',buildId:'private-test',sourceCommit:commit}));
 for(const f of ['index.html','railway-sw.js','private-art-manifest.json','branding/loading-scene.webp','branding/loading-emblem.webp','branding/starter-diesel.webp','branding/starter-electric.webp'])await writeFile(join(dir,f),'synthetic '+f);
 return dir;
}
test('exact private source and packaged inventory',async t=>{const d=await fixture(t),m=await sealPrivateBundle(d,commit);assert.deepEqual(await verifyPrivateBundle(d,commit),m);await verifyEmbeddedBundle(d,m);});
test('stale source is rejected',async t=>{const d=await fixture(t);await sealPrivateBundle(d,commit);await assert.rejects(verifyPrivateBundle(d,'b'.repeat(40)),/stale commit/);});
test('modified and extra entries are rejected',async t=>{const d=await fixture(t),m=await sealPrivateBundle(d,commit);await writeFile(join(d,'extra.js'),'extra');await assert.rejects(verifyPrivateBundle(d,commit),/inventory/);await rm(join(d,'extra.js'));await writeFile(join(d,'index.html'),'stale');await assert.rejects(verifyEmbeddedBundle(d,m),/asset mismatch/);await assert.rejects(verifyPrivateBundle(d,commit),/inventory/);});
test('QA and missing art cannot seal',async t=>{const d=await fixture(t);await rm(join(d,'branding/starter-diesel.webp'));await assert.rejects(sealPrivateBundle(d,commit),/Missing/);await writeFile(join(d,'build-id.json'),JSON.stringify({qa:true,sourceCommit:commit}));await assert.rejects(sealPrivateBundle(d,commit),/Wrong private/);});
