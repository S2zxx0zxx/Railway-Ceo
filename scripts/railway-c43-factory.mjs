// Explicit unsigned package factory. No deployment, signing or secret access.
import {spawnSync} from 'node:child_process';
import {mkdir,writeFile,readFile,cp,symlink,rm,lstat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {preflight,verifyNativeResources} from './railway-c43-identity.mjs';
const p=await preflight();await verifyNativeResources(p);const bundletool=resolve(process.env.RAILWAY_BUNDLETOOL_JAR??'missing-bundletool.jar');
assert.equal(createHash('sha256').update(await readFile(bundletool)).digest('hex'),p.bundletoolSha256,'Bundletool pin mismatch');
const root=resolve('railway-unsigned-candidate');assert.ok(!existsSync(root),'Refusing to overwrite prior candidate');await mkdir(root);
function run(cmd,args,cwd=process.cwd(),env=process.env){const r=spawnSync(cmd,args,{cwd,env,stdio:'inherit'});if(r.status!==0)throw Error(cmd+' failed '+r.status);}
const cap=resolve('node_modules/@capacitor/cli/bin/capacitor'),security=JSON.parse(await readFile('src/rail/compliance/release-security.json','utf8'));
for(const pass of ['first','second']){
 const dir=root+'/'+pass,bundle=dir+'/web';await mkdir(dir);
 run(process.execPath,[resolve('node_modules/vite/bin/vite.js'),'build','--config','vite.railway.config.ts'],process.cwd(),{...process.env,R47_QA:'0',R50_QA:'0',RAILWAY_UNSIGNED_CANDIDATE:'1',RAILWAY_CANDIDATE_OUT:bundle,R47_BUILD_ID:'candidate-'+p.versionCode});
 const build=JSON.parse(await readFile(bundle+'/build-id.json','utf8'));assert.equal(build.qa,false);assert.equal(build.candidate,true);assert.equal(build.appId,p.appId);
 await symlink(resolve('node_modules'),dir+'/node_modules','junction');await cp('package.json',dir+'/package.json');await cp(bundle,dir+'/www',{recursive:true});await rm(dir+'/www/railway-sw.js');
 await writeFile(dir+'/capacitor.config.json',JSON.stringify({appId:p.appId,appName:p.appName,webDir:'www',server:{hostname:new URL(security.nativeOrigin).hostname,androidScheme:'https',cleartext:false,allowNavigation:[]},android:{allowMixedContent:false,webContentsDebuggingEnabled:false}}));
 run(process.execPath,[cap,'add','android'],dir);run(process.execPath,[cap,'sync','android'],dir);
 const android=dir+'/android',app=android+'/app',mp=app+'/src/main/AndroidManifest.xml';let manifest=await readFile(mp,'utf8');manifest=manifest.replace(/\sandroid:(?:allowBackup|usesCleartextTraffic|screenOrientation)="[^"]*"/g,'').replace('<application','<application android:allowBackup="false" android:usesCleartextTraffic="false"').replace(/(<activity\b(?:(?!>).)*android:name="\.MainActivity")/s,'$1 android:screenOrientation="portrait"');assert.ok(manifest.includes('android:screenOrientation="portrait"'));await writeFile(mp,manifest);
 const gp=app+'/build.gradle';let gradle=await readFile(gp,'utf8');assert.ok(gradle.includes(p.appId));for(const [key,value] of [['versionCode',p.versionCode],['versionName','"'+p.versionName+'"']]){const pattern=new RegExp('(^\\s*'+key+'\\s+)[^\\n]+','m');assert.match(gradle,pattern);gradle=gradle.replace(pattern,(_,prefix)=>prefix+value);}
 assert.doesNotMatch(gradle,/signingConfig\s+signingConfigs\./,'Signing config not permitted');await writeFile(gp,gradle);
 const vars=android+'/variables.gradle';let variables=await readFile(vars,'utf8');for(const [key,v] of [['minSdkVersion',p.minSdk],['targetSdkVersion',p.targetSdk],['compileSdkVersion',p.compileSdk]]){const pattern=new RegExp('('+key+'\\s*=\\s*)\\d+');assert.match(variables,pattern);variables=variables.replace(pattern,(_,prefix)=>prefix+v);}await writeFile(vars,variables);
 // Final native launcher resources require separately reviewed Android resource pack; never ship default Capacitor icon.
 const icons=resolve('railway-brand-approved/android-res');const st=await lstat(icons);assert.ok(st.isDirectory()&&!st.isSymbolicLink());for(const row of await verifyNativeResources(p)){const dest=app+'/src/main/res/'+row[0];await mkdir(resolve(dest,'..'),{recursive:true});await cp(icons+'/'+row[0],dest);}
 // Reject remaining template launcher assets not covered by the reviewed resource pack.
 const {readdir}=await import('node:fs/promises');const expected=new Set((await verifyNativeResources(p)).map(x=>x[0]));for(const dir of await readdir(app+'/src/main/res'))if(dir.startsWith('mipmap'))for(const file of await readdir(app+'/src/main/res/'+dir))assert.ok(expected.has(dir+'/'+file),'Unreviewed native launcher resource');
 run('bash',['gradlew','assembleRelease','bundleRelease','--no-daemon'],android);
}
run('python',['tools/release/railway-c43-verify.py',root,bundletool,JSON.stringify(p)]);
