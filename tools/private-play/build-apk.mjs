import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, cp, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const workDir = resolve('private-play-android');
const bundleDir = resolve('railway-private-dist');
const brandingDir = resolve('private-play-assets/branding');
const capBin = resolve('node_modules/@capacitor/cli/bin/capacitor');
const delivDir = resolve('C:/RailwayCEO_Private/deliverables');

if (!existsSync(resolve(bundleDir, 'index.html'))) {
  throw Error('Private play web bundle missing; run RAILWAY_PRIVATE_PLAY=1 vite build first');
}

const shortSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const pkg = JSON.parse(await readFile('package.json', 'utf8'));

if (existsSync(workDir)) {
  await rm(workDir, { recursive: true, force: true });
}
await mkdir(workDir, { recursive: true });
await symlink(resolve('node_modules'), resolve(workDir, 'node_modules'), 'junction');
await cp('package.json', resolve(workDir, 'package.json'));
await cp(bundleDir, resolve(workDir, 'www'), { recursive: true });

const config = {
  appId: 'com.railwayceo.v5.play',
  appName: 'Railway CEO V5',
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
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', env, shell: cmd.endsWith('.bat') });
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
    const anydpi = resolve(resDir, 'mipmap-anydpi-v26');
    if (existsSync(anydpi)) {
      // Remove adaptive xml so explicit raster mipmap icon renders consistently on all launchers
      for (const xml of await readdir(anydpi)) {
        if (xml.endsWith('.xml')) await rm(resolve(anydpi, xml));
      }
    }
  }
}

const jbrCandidates = [
  process.env.JAVA_HOME,
  'C:/Program Files/Android/Android Studio/jbr',
  'C:/Program Files/Microsoft/jdk-17.0.14.7-hotspot',
].filter(Boolean);
const javaHome = jbrCandidates.find(p => existsSync(resolve(p, 'bin/java.exe')));
if (!javaHome) throw Error('Android JDK / Studio JBR not found');

const sdkCandidates = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  'C:/Android/sdk',
  resolve(process.env.LOCALAPPDATA || '', 'Android/Sdk'),
].filter(Boolean);
const androidHome = sdkCandidates.find(p => existsSync(resolve(p, 'platforms')));
if (!androidHome) throw Error('Android SDK not found');

const buildEnv = {
  ...process.env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: androidHome,
  ANDROID_SDK_ROOT: androidHome,
  PATH: `${resolve(javaHome, 'bin')};${resolve(androidHome, 'platform-tools')};${process.env.PATH}`,
};

await writeFile(resolve(workDir, 'android/local.properties'), `sdk.dir=${androidHome.replace(/\\/g, '/')}\n`, 'utf8');
run('gradlew.bat', ['assembleDebug', '--no-daemon'], resolve(workDir, 'android'), buildEnv);

const rawApk = resolve(workDir, 'android/app/build/outputs/apk/debug/app-debug.apk');
if (!existsSync(rawApk)) throw Error('Built debug APK not found at ' + rawApk);

await mkdir(delivDir, { recursive: true });
const outApkName = `Railway_CEO_V5_PRIVATE_PLAYABLE_${pkg.version}_${shortSha}.apk`;
const outApkPath = resolve(delivDir, outApkName);
await copyFile(rawApk, outApkPath);

const apkBytes = await readFile(outApkPath);
const apkSha256 = createHash('sha256').update(apkBytes).digest('hex');
await writeFile(resolve(delivDir, outApkName + '.sha256'), `${apkSha256}  ${outApkName}\n`, 'utf8');

console.log('PRIVATE_APK_BUILT:', outApkPath);
console.log('APK_SIZE_BYTES:', apkBytes.length);
console.log('APK_SHA256:', apkSha256);

// Verify via apksigner if available in build-tools
const btDir = resolve(androidHome, 'build-tools');
if (existsSync(btDir)) {
  const vers = (await readdir(btDir)).sort();
  const latestBt = vers.at(-1);
  if (latestBt) {
    const apksigner = resolve(btDir, latestBt, 'apksigner.bat');
    if (existsSync(apksigner)) {
      run(apksigner, ['verify', '--print-certs', outApkPath], workDir, buildEnv);
    }
  }
}
