import {readFile,readdir,lstat,mkdir,writeFile} from 'node:fs/promises';
import {join,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {collectRailwayNotices,verifyNoticePayload} from './railway-r51-notices.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const expected=await collectRailwayNotices(),lock=JSON.parse(await readFile('package-lock.json','utf8')),registry=JSON.parse(await readFile('docs/railway/ASSET_REGISTRY.json','utf8')),review=JSON.parse(await readFile('docs/railway/R46_ART_REVIEW.json','utf8')),source=JSON.parse(await readFile('docs/railway/R03_SOURCE_LOCK.json','utf8')),licenses=JSON.parse(await readFile('docs/railway/LICENSE_REGISTER.json','utf8'));
assert.equal(source.resources.length,21);assert.equal(licenses.resources.length,21);
assert.deepEqual(source.resources.map(x=>x.id).sort(),licenses.resources.map(x=>x.id).sort());
for(const x of source.resources){const y=licenses.resources.find(y=>y.id===x.id);if(x.licenseBlob){assert.equal(y.licenseBlob,x.licenseBlob);assert.equal(y.pin,x.pin);}}
const registered=[];
for(const row of [...registry,review.previewSource]){const b=await readFile(row.path);assert.equal(blob(b),row.gitBlob);assert.ok(row.releaseClearance==='PENDING_OWNER'||(row.disposition==='LICENSED_REVIEWED'&&row.releaseClearance==='APPROVED'),'Unexpected asset release decision '+row.path);registered.push({path:row.path,sha256:sha(b),gitBlob:blob(b),bytes:b.length,releaseClearance:row.releaseClearance});}
const privateHashes=new Set(registered.filter(x=>x.releaseClearance==='PENDING_OWNER').map(x=>x.sha256));
const interFonts=new Map(registered.filter(x=>x.releaseClearance==='APPROVED'&&/^src\/ui\/railway\/fonts\/inter-latin(?:-ext)?\.woff2$/.test(x.path)).map(x=>[x.sha256,x.path.split('/').pop().replace(/\.woff2$/,'')]));
assert.equal(interFonts.size,2,'Both reviewed Inter subsets must be tracked');
const interNotice=await readFile('src/ui/railway/fonts/Inter-OFL.txt');
const isReviewedInter=(name,hash)=>/^assets\/inter-latin(?:-ext)?-[A-Za-z0-9_-]+\.woff2$/.test(name)&&name.startsWith('assets/'+(interFonts.get(hash)??'__unreviewed')+'-');
const inventory=Object.entries(lock.packages).filter(([path])=>path).map(([path,p])=>({path,version:p.version,licenseDeclared:p.license??'NOASSERTION',integrity:p.integrity??null,resolved:p.resolved??null,scope:p.dev?'development':'runtime'}));
async function walk(dir){const all=[];for(const name of (await readdir(dir)).sort()){const p=join(dir,name),s=await lstat(p);assert.ok(!s.isSymbolicLink());if(s.isDirectory())all.push(...await walk(p));else{assert.ok(s.isFile());all.push(p);}}return all;}
const scope=JSON.parse(await readFile('src/rail/optional/release-scope.json','utf8')),scopeCanonical=JSON.stringify(scope),scopeReview=JSON.parse(await readFile('docs/railway/R48_OPTIONAL_SCOPE.json','utf8'));
assert.equal(scope.disposition,'DISABLED_NO_AUTHORIZATION');assert.equal(Object.keys(scope.services).length,9);assert.ok(Object.values(scope.services).every(v=>v===false));assert.equal(scope.releasePrivacyApproval,'PENDING');
const scopeEvidence={schemaVersion:1,scopeSha256:sha(Buffer.from(scopeCanonical)),runtimePackages:scopeReview.runtimePackages,productionPrivacyApproved:false,limitations:'Build policy and dependency inventory only; not a network or final store compliance proof.'};
const {verifyReleaseRights}=await import('./railway-c41-rights.mjs');const rights=await verifyReleaseRights();
const artPaths=new Set(rights.art.flatMap(x=>[x.primarySha256,x.fallbackSha256]).map(x=>'railway-art/'+x+'.webp'));
const scenarioPaths=new Set(rights.scenarios.map(x=>'railway-scenarios/'+x.scenarioSha256+'.json'));
const {securityEvidence}=await import('./railway-c42-security.mjs');const security=await securityEvidence();
const bundles=[];
for(const root of ['railway-dist','r47-qa-dist','r50-qa-dist']){
 const qa=root!=='railway-dist',files=[];
 assert.deepEqual(JSON.parse(await readFile(join(root,'security-requirements.json'),'utf8')),security);
 assert.equal(await readFile(join(root,'release-scope.json'),'utf8'),scopeCanonical);
 assert.deepEqual(JSON.parse(await readFile(join(root,'release-scope-evidence.json'),'utf8')),scopeEvidence);
 const build=JSON.parse(await readFile(join(root,'build-id.json'),'utf8'));assert.equal(build.qa,qa);
 for(const [name,bytes] of Object.entries(expected))verifyNoticePayload(bytes,await readFile(join(root,'licenses',name)));
 assert.deepEqual(await readFile(join(root,'licenses','Inter-OFL.txt')),interNotice);
 for(const path of await walk(root)){
  const name=relative(root,path).split(sep).join('/'),bytes=await readFile(path),hash=sha(bytes);
  assert.ok(/^(?:index\.html|build-id\.json|release-scope(?:-evidence)?\.json|security-requirements\.json|railway\.webmanifest|railway-sw\.js|assets\/[^/]+\.(?:js|css)|licenses\/(?:RUNTIME_LICENSES\.txt|DEPENDENCY_INVENTORY\.json|idle-game-template\.txt|README\.txt))$/.test(name)||(qa&&/^qa-icon-(192|512)\.png$/.test(name))||name==='licenses/Inter-OFL.txt'||isReviewedInter(name,hash)||artPaths.has(name)||(!qa&&scenarioPaths.has(name)),'Unreviewed bundle payload '+path);
  if(artPaths.has(name)||scenarioPaths.has(name))assert.equal(hash,name.split('/').pop().split('.')[0],'Reviewed payload digest mismatch');
  assert.ok(!privateHashes.has(hash),'Pending-rights asset leaked '+path);
  if(/\.(js|html|css)$/.test(name)){
   assert.ok(!bytes.includes(Buffer.from('R46_DRAFT_ART_ONLY')),'R46 draft art leaked '+path);
   if(!qa)assert.doesNotMatch(bytes.toString('utf8'),/r47Qa|r49Qa|r50Qa|SYNTHETIC_NOT_REAL_DATA|r47-qa-guest|r47-qa-r50-stress/,'QA fixture leaked '+path);
  }
  files.push({name,bytes:bytes.length,sha256:hash});
 }
 for(const name of artPaths)assert.ok(files.some(x=>x.name===name),'Missing reviewed art');
 if(!qa)for(const name of scenarioPaths)assert.ok(files.some(x=>x.name===name),'Missing reviewed scenario');
 const sw=await readFile(join(root,'railway-sw.js'),'utf8'),m=sw.match(/const FILES=(\[[^\n]*?\]);/);assert.ok(m,'Missing precache list');
 assert.deepEqual(JSON.parse(m[1]).sort(),files.filter(f=>f.name!=='railway-sw.js').map(f=>'./'+f.name).sort());
 bundles.push({root,qa,files});
}
await mkdir('r51-evidence',{recursive:true});
const report={commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),productionAccepted:false,scope:'npm inventory, exact generated notices, tracked art and actual isolated web/QA bundles; native Maven and owner clearance remain blocked',inventory,registered,bundles,sourceResources:source.resources.map(x=>({id:x.id,pin:x.pin,licenseBlob:x.licenseBlob,decision:x.decision}))};
await writeFile('r51-evidence/release-inventory.json',JSON.stringify(report,null,2)+'\n');
const bom={bomFormat:'CycloneDX',specVersion:'1.5',version:1,metadata:{component:{type:'application',name:'railway-development-bundle',version:report.commit},properties:[{name:'railway:scope',value:'npm lock inventory; not exact tree-shaken/native final SBOM'},{name:'railway:productionAccepted',value:'false'}]},components:inventory.map(p=>({type:'library','bom-ref':p.path,name:p.path.split('node_modules/').pop(),version:p.version,scope:p.scope==='development'?'excluded':'required',properties:[{name:'railway:declaredLicense',value:p.licenseDeclared},{name:'railway:lockIntegrity',value:p.integrity??'NOASSERTION'}]}))};
await writeFile('r51-evidence/npm-lock.cdx.json',JSON.stringify(bom,null,2)+'\n');
console.log('R51_BUNDLE PASS '+JSON.stringify({lockPackages:inventory.length,runtimePackages:inventory.filter(x=>x.scope==='runtime').length,sourceResources:21,registeredAssets:registered.length,bundles:bundles.map(x=>({root:x.root,files:x.files.length,bytes:x.files.reduce((a,b)=>a+b.bytes,0)})),productionAccepted:false}));
