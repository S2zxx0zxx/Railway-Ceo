import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, cp, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { delimiter, resolve, relative, isAbsolute, sep } from 'node:path';
import { constants } from 'node:fs';
import { cleanSourceCommit, verifyPrivateBundle, verifyEmbeddedBundle, MANIFEST } from './private-bundle.mjs';
import { findWithMarker, parseCliArgs, resolvePrivatePaths } from './paths.mjs';

const cli = parseCliArgs();
if (cli.help) {
  console.log(
    'Usage: node tools/private-play/build-apk.mjs [--private-root <dir>] [--bundle-dir <dir>] [--assets-dir <dir>] [--deliverables-dir <dir>] [--android-work-dir <dir>]',
  );
  process.exit(0);
}

const isWin = process.platform === 'win32';
const paths = resolvePrivatePaths(cli);
const workDir = paths.androidWorkDir;
const bundleDir = paths.bundleDir;
const brandingDir = resolve(paths.assetsDir, 'branding');
const capBin = resolve(paths.repoRoot, 'node_modules/@capacitor/cli/bin/capacitor');
const delivDir = paths.deliverablesDir;

if (!existsSync(resolve(bundleDir, 'index.html'))) {
  throw Error(`Private play web bundle missing at ${bundleDir}; run RAILWAY_PRIVATE_PLAY=1 npx vite build --config vite.railway.config.ts first`);
}
if (!existsSync(resolve(brandingDir, 'icon-192.png'))) {
  throw Error(`Branding icons missing at ${brandingDir}; run python tools/private-play/build_assets.py first`);
}

const sourceCommit = cleanSourceCommit(paths.repoRoot);
const integrity = await verifyPrivateBundle(bundleDir, sourceCommit);
const shortSha = sourceCommit.slice(0,8);
// Never recursively erase the repo, the asset directory, or a deliverable parent.
const contains=(a,c)=>{const r=relative(a,c);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));};
for(const p of [paths.repoRoot,paths.assetsDir,bundleDir,delivDir])if(contains(workDir,p))throw Error('Unsafe Android work directory');
const version=JSON.parse(await readFile(new URL('./app-version.json',import.meta.url),'utf8'));
if(!Number.isSafeInteger(version.versionCode)||version.versionCode<2||!/^\d+\.\d+\.\d+$/.test(version.versionName)||typeof version.appName!=='string')throw Error('Invalid private Android release version');

if (existsSync(workDir)) {
  await rm(workDir, { recursive: true, force: true });
}
await mkdir(workDir, { recursive: true });
await symlink(resolve(paths.repoRoot, 'node_modules'), resolve(workDir, 'node_modules'), isWin ? 'junction' : 'dir');
await cp(resolve(paths.repoRoot, 'package.json'), resolve(workDir, 'package.json'));
await cp(bundleDir, resolve(workDir, 'www'), { recursive: true });

const config = {
  appId: 'com.railwayceo.v5.play',
  appName: version.appName,
  webDir: 'www',
  server: {
    hostname: 'railway-private-play.localhost',
    androidScheme: 'https',
    cleartext: false,
    allowNavigation: [],
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};
await writeFile(resolve(workDir, 'capacitor.config.json'), JSON.stringify(config, null, 2));

function run(cmd, args, cwd, env = process.env) {
  const r = isWin && cmd.endsWith('.bat')
    ? spawnSync('cmd.exe', ['/d', '/c', cmd, ...args], { cwd, stdio: 'inherit', env })
    : spawnSync(cmd, args, { cwd, stdio: 'inherit', env });
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error(`${cmd} ${args.join(' ')} failed with exit ${r.status}`);
}

run(process.execPath, [capBin, 'add', 'android'], workDir);
run(process.execPath, [capBin, 'sync', 'android'], workDir);

const androidMain = resolve(workDir, 'android/app/src/main');
const manifestPath = resolve(androidMain, 'AndroidManifest.xml');
let manifest = await readFile(manifestPath, 'utf8');
manifest = manifest
  .replace(/\sandroid:(?:allowBackup|usesCleartextTraffic|screenOrientation)="[^"]*"/g, '')
  .replace('<application', '<application android:allowBackup="false" android:usesCleartextTraffic="false"')
  .replace(/(<activity\b(?:(?!>).)*android:name="\.MainActivity")/s, '$1 android:screenOrientation="portrait"');
if (!manifest.includes('android:screenOrientation="portrait"')) {
  throw Error('MainActivity anchor missing in AndroidManifest.xml');
}
await writeFile(manifestPath, manifest, 'utf8');

// Install custom Railway CEO launcher icons across Android mipmap densities
const resDir = resolve(androidMain, 'res');
const densityMap = [
  ['mipmap-mdpi', 'icon-48.png'],
  ['mipmap-hdpi', 'icon-72.png'],
  ['mipmap-xhdpi', 'icon-96.png'],
  ['mipmap-xxhdpi', 'icon-144.png'],
  ['mipmap-xxxhdpi', 'icon-192.png'],
];
for (const [folder, iconFile] of densityMap) {
  const targetDir = resolve(resDir, folder);
  if (existsSync(targetDir)) {
    const srcIcon = resolve(brandingDir, iconFile);
    for (const f of await readdir(targetDir)) {
      if (f.endsWith('.png') && f.startsWith('ic_launcher')) {
        await copyFile(srcIcon, resolve(targetDir, f));
      }
    }
  }
}
const anydpi = resolve(resDir, 'mipmap-anydpi-v26');
if (existsSync(anydpi)) {
  // Remove adaptive xml so explicit raster mipmap icon renders consistently across launchers
  for (const xml of await readdir(anydpi)) {
    if (xml.endsWith('.xml')) await rm(resolve(anydpi, xml));
  }
}

const javaBinMarker = isWin ? 'bin/java.exe' : 'bin/java';
const javaHome = findWithMarker([
  process.env.JAVA_HOME,
  ...(isWin
    ? ['C:/Program Files/Android/Android Studio/jbr', 'C:/Program Files/Eclipse Adoptium/jdk-21']
    : ['/Applications/Android Studio.app/Contents/jbr/Contents/Home', '/usr/lib/jvm/java-21-openjdk-amd64']),
], javaBinMarker);
if (!javaHome) {
  throw Error(`Android JDK / Studio JBR not found (${javaBinMarker}); set JAVA_HOME.`);
}

const home = homedir();
const androidHome = findWithMarker([
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  ...(isWin
    ? [resolve(process.env.LOCALAPPDATA || '', 'Android/Sdk'), 'C:/Android/sdk']
    : [resolve(home, 'Android/Sdk'), resolve(home, 'Library/Android/sdk')]),
], 'platforms');
if (!androidHome) {
  throw Error('Android SDK not found (missing platforms/); set ANDROID_HOME or ANDROID_SDK_ROOT.');
}

const buildEnv = {
  ...process.env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: androidHome,
  ANDROID_SDK_ROOT: androidHome,
  PATH: `${resolve(javaHome, 'bin')}${delimiter}${resolve(androidHome, 'platform-tools')}${delimiter}${process.env.PATH || ''}`,
};

const androidDir = resolve(workDir, 'android');
await writeFile(resolve(androidDir, 'local.properties'), `sdk.dir=${androidHome.replace(/\\/g, '/')}\n`, 'utf8');
const appGradlePath = resolve(androidDir, 'app/build.gradle');
const template = await readFile(appGradlePath,'utf8');
const codeAnchor=/^([ \t]*versionCode )\d+\s*$/m,nameAnchor=/^([ \t]*versionName )"[^"]+"\s*$/m;
if(!codeAnchor.test(template)||!nameAnchor.test(template))throw Error('Android version template anchors missing');
await writeFile(appGradlePath,template.replace(codeAnchor,(_,lead)=>lead+version.versionCode).replace(nameAnchor,(_,lead)=>lead+JSON.stringify(version.versionName)),'utf8');
const gradleCmd = isWin ? resolve(androidDir, 'gradlew.bat') : resolve(androidDir, 'gradlew');
run(gradleCmd, ['assembleDebug', '--no-daemon'], androidDir, buildEnv);

const rawApk = resolve(androidDir, 'app/build/outputs/apk/debug/app-debug.apk');
if (!existsSync(rawApk)) throw Error('Built debug APK not found at ' + rawApk);

// Validate the raw APK before exposing a deliverable.
const jar = resolve(javaHome,'bin',isWin?'jar.exe':'jar');
if(!existsSync(jar))throw Error('JDK jar tool required');
const listing=execFileSync(jar,['tf',rawApk],{encoding:'utf8',maxBuffer:8*1024*1024}).split(/\r?\n/);
const expected=[MANIFEST,...integrity.files.map(f=>f.path)].map(p=>'assets/public/'+p);
for(const entry of expected)if(listing.filter(x=>x===entry).length!==1)throw Error('Missing or duplicate APK entry: '+entry);
const extracted=resolve(workDir,'verified-apk-assets');
await mkdir(extracted);
run(jar,['xf',rawApk,...expected],extracted,buildEnv);
await verifyEmbeddedBundle(resolve(extracted,'assets/public'),integrity);
const btDir=resolve(androidHome,'build-tools');
const signer=(await readdir(btDir)).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true})).map(v=>resolve(btDir,v,isWin?'apksigner.bat':'apksigner')).find(p=>existsSync(p));
if(!signer)throw Error('Android apksigner required');
run(signer,['verify','--print-certs',rawApk],workDir,buildEnv);
if(cleanSourceCommit(paths.repoRoot)!==sourceCommit)throw Error('Source changed during build');
await mkdir(delivDir,{recursive:true});
const outApkName=`Railway_CEO_V${version.versionName.split(".")[0]}_PRIVATE_PLAYABLE_${version.versionName}_${shortSha}.apk`;
const outApkPath=resolve(delivDir,outApkName);
await copyFile(rawApk,outApkPath,constants.COPYFILE_EXCL);
const apkBytes=await readFile(outApkPath);
const apkSha256=createHash('sha256').update(apkBytes).digest('hex');
await writeFile(outApkPath+'.sha256',apkSha256+'  '+outApkName+'\n',{flag:'wx'});
await writeFile(outApkPath+'.json',JSON.stringify({sourceCommit,buildId:integrity.buildId,versionName:version.versionName,versionCode:version.versionCode,appId:config.appId,apkSha256,apkBytes:apkBytes.length,verifiedEmbeddedFiles:expected.length,signatureVerified:true,emulatorVerified:false,productionAccepted:false},null,2)+'\n',{flag:'wx'});
console.log('PRIVATE_APK_BUILT:',outApkPath);
console.log('APK_SIZE_BYTES:',apkBytes.length);
console.log('APK_SHA256:',apkSha256);
