import {spawnSync} from 'node:child_process';
import {mkdir,writeFile,readFile,cp,symlink} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {runGradle} from '../r47/gradle-retry.mjs';
const dir=resolve('r40-native-qa'),bundle=resolve('r40-qa-dist'),cap=resolve('node_modules/@capacitor/cli/bin/capacitor');
if(existsSync(dir))throw Error('QA workspace exists; inspect rather than overwrite');
if(!existsSync(bundle+'/index.html'))throw Error('R40 QA web bundle required');
await mkdir(dir);await symlink(resolve('node_modules'),dir+'/node_modules','junction');await cp('package.json',dir+'/package.json');await cp(bundle,dir+'/www',{recursive:true});
const config={appId:'app.railway.qa.r40',appName:'Railway QA R40',webDir:'www',server:{hostname:'railway-r40-qa.localhost',androidScheme:'https',cleartext:false,allowNavigation:[]},android:{allowMixedContent:false,webContentsDebuggingEnabled:false}};
await writeFile(dir+'/capacitor.config.json',JSON.stringify(config));
function run(cmd,args,cwd){const r=spawnSync(cmd,args,{cwd,stdio:'inherit'});if(r.status!==0)throw Error(cmd+' failed '+r.status);}
run(process.execPath,[cap,'add','android'],dir);run(process.execPath,[cap,'sync','android'],dir);
const root=dir+'/android/app/src/main',mp=root+'/AndroidManifest.xml';let manifest=await readFile(mp,'utf8');
manifest=manifest.replace(/\sandroid:(?:allowBackup|usesCleartextTraffic|screenOrientation)="[^"]*"/g,'').replace('<application','<application android:allowBackup="false" android:usesCleartextTraffic="false"').replace(/(<activity\b(?:(?!>).)*android:name="\.MainActivity")/s,'$1 android:screenOrientation="portrait"');
if(!manifest.includes('android:screenOrientation="portrait"'))throw Error('MainActivity anchor missing');await writeFile(mp,manifest);
const native=JSON.parse(await readFile(root+'/assets/capacitor.config.json','utf8'));if(native.appId!==config.appId||native.server?.url||native.server?.hostname!==config.server.hostname||native.server?.cleartext!==false)throw Error('Native configuration mismatch');
const gradle=await readFile(dir+'/android/app/build.gradle','utf8');if(!gradle.includes(config.appId))throw Error('QA application ID mismatch');
await runGradle(['gradlew','assembleDebug','--no-daemon'],dir+'/android',{evidenceDirectory:'r40-evidence'});
