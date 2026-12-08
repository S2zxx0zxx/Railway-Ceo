import privateAppVersion from './tools/private-play/app-version.json';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';

const stress = process.env.R50_QA === '1';
const qa = stress || process.env.R47_QA === '1';
const privatePlay = process.env.RAILWAY_PRIVATE_PLAY === '1';
const buildId = process.env.R47_BUILD_ID ?? (privatePlay ? privateAppVersion.buildId : 'development');
if (!/^[a-z0-9-]{1,48}$/.test(buildId)) throw Error('Invalid build ID');
const privateSourceCommit = privatePlay ? (await import('./tools/private-play/private-bundle.mjs')).cleanSourceCommit(process.cwd()) : null;
const candidate = process.env.RAILWAY_UNSIGNED_CANDIDATE === '1';
if (candidate && (qa || privatePlay)) throw Error('C43 candidate cannot use QA or private-play');
if (privatePlay && qa) throw Error('Private play cannot combine with QA harness');
const candidateIdentity = candidate ? await (await import('./scripts/railway-c43-identity.mjs')).preflight() : null;
if (candidate && !process.env.RAILWAY_CANDIDATE_OUT) throw Error('C43 isolated output required');

const atlasPath=process.env.RAILWAY_REVIEWED_ATLAS_DIR;
const atlasPin=process.env.RAILWAY_REVIEWED_ATLAS_MANIFEST_SHA256;
if((atlasPath||atlasPin)&&(!privatePlay||!atlasPath||!atlasPin||process.env.CI||
    process.env.RAILWAY_ATLAS_CONFIRMED_PRIVATE_INDIA!=='1'||!/^[a-f0-9]{64}$/.test(atlasPin))){
  throw Error('Reviewed real atlas requires an owner-private, non-CI India build and exact manifest pin');
}
const privateAssetsDir = resolve(process.env.RAILWAY_PRIVATE_ASSETS || 'private-play-assets');
const satellitePin=process.env.RAILWAY_SATELLITE_MANIFEST_SHA256;
if(satellitePin&&(!privatePlay||!/^[a-f0-9]{64}$/.test(satellitePin)))throw Error('Private satellite pack requires an exact manifest pin');
async function stageSatellite(input:string,destination:string,pin:string){
  const source=resolve(input,'satellite'),target=resolve(destination,'satellite');
  const manifest=await readFile(resolve(source,'manifest.json'));
  if(manifest.length>65536||createHash('sha256').update(manifest).digest('hex')!==pin)throw Error('Satellite pack pin mismatch');
  const {decodeSatellitePack}=await import('./src/rail/map/satellite-backdrop');
  const {world,tiles}=decodeSatellitePack(JSON.parse(manifest.toString('utf8')));
  await mkdir(target,{recursive:true});
  for(const tile of [world,...tiles]){
    const data=await readFile(resolve(source,tile.file));
    if(data.length!==tile.bytes||data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WEBP'||
       createHash('sha256').update(data).digest('hex')!==tile.sha256)throw Error('Satellite tile mismatch: '+tile.file);
    await writeFile(resolve(target,tile.file),data);
  }
  await writeFile(resolve(target,'manifest.json'),manifest);
}
const trackPin=process.env.RAILWAY_TRACK_PACK_MANIFEST_SHA256;
if(trackPin&&(!privatePlay||!satellitePin||!/^[a-f0-9]{64}$/.test(trackPin)))throw Error('Track imagery requires a pinned private satellite build');
async function stageTrackOverlay(input:string,destination:string,pin:string){
  const source=resolve(input,'track-overlay'),target=resolve(destination,'track-overlay');
  const manifest=await readFile(resolve(source,'manifest.json'));
  if(manifest.length>360000||createHash('sha256').update(manifest).digest('hex')!==pin)throw Error('Track overlay pin mismatch');
  const {decodeTrackPack}=await import('./src/rail/map/track-backdrop');
  const {tiles}=decodeTrackPack(JSON.parse(manifest.toString('utf8')));
  await mkdir(target,{recursive:true});
  for(const tile of tiles){
    const data=await readFile(resolve(source,tile.file));
    if(data.length!==tile.bytes||data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WEBP'||
       createHash('sha256').update(data).digest('hex')!==tile.sha256)throw Error('Track overlay tile mismatch: '+tile.file);
    await writeFile(resolve(target,tile.file),data);
  }
  await writeFile(resolve(target,'manifest.json'),manifest);
}
const out = resolve(
  candidate
    ? process.env.RAILWAY_CANDIDATE_OUT!
    : privatePlay
      ? process.env.RAILWAY_PRIVATE_OUT || 'railway-private-dist'
      : stress
        ? 'r50-qa-dist'
        : qa
          ? 'r47-qa-dist'
          : 'railway-dist',
);

async function walk(dir: string): Promise<string[]> {
  const result: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = resolve(dir, e.name);
    if (e.isDirectory()) result.push(...(await walk(p)));
    else if (e.isFile()) result.push(p);
    else throw Error('Unexpected build entry');
  }
  return result;
}

async function stagePrivateGeography(input:string,destination:string){
  const source=resolve(input,'geography'),target=resolve(destination,'geography');
  let bytes:Buffer;
  try { bytes=await readFile(resolve(source,'index.json')); }
  catch(error) { if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error; }
  const index=JSON.parse(bytes.toString('utf8'));
  if(bytes.length>48_000||index.schema!==1||index.credit!=='Made with Natural Earth'||!Array.isArray(index.tiles)||index.tiles.length!==100)throw Error('Invalid private geographic tile index');
  const names=new Set<string>(['index.json']);
  for(const tile of index.tiles){
    if(!tile||typeof tile.id!=='string'||!/^\d{2,3}_-?\d{1,2}$/.test(tile.id))throw Error('Invalid private geographic tile name');
    const name='tile-'+tile.id+'.json';
    if(names.has(name))throw Error('Duplicate private geographic tile');
    names.add(name);
  }
  const contents=await readdir(source,{withFileTypes:true});
  if(contents.length!==names.size||contents.some(entry=>!entry.isFile()||!names.has(entry.name)))throw Error('Invalid private geographic tile inventory');
  await mkdir(target,{recursive:true});
  let total=0;
  for(const name of names){
    const data=await readFile(resolve(source,name));
    total+=data.length;
    if(data.length>196_608||total>2_000_000)throw Error('Private geographic tiles exceed size budget');
    await writeFile(resolve(target,name),data);
  }
}

function offline(): Plugin {
  return {
    name: 'railway-isolated-offline',
    apply: 'build',
    enforce: 'post',
    async closeBundle() {
      const { writeRailwayNotices } = await import('./scripts/railway-r51-notices.mjs');
      if (privatePlay) {
        const { verifyLoadingAssets } = await import('./tools/private-play/loading-assets.mjs');
        await verifyLoadingAssets(privateAssetsDir);
        const {verifyStarterAssets}=await import('./tools/private-play/starter-assets.mjs');
        await verifyStarterAssets(privateAssetsDir);
        const { stagePrivateCatalogArt } = await import('./tools/private-play/catalog-art-staging');
        await stagePrivateCatalogArt(privateAssetsDir, out);
        const brandSrc = resolve(privateAssetsDir, 'branding');
        const brandDest = resolve(out, 'branding');
        await mkdir(brandDest, { recursive: true });
        for (const f of await readdir(brandSrc)) {
          await copyFile(resolve(brandSrc, f), resolve(brandDest, f));
        }
        await stagePrivateGeography(privateAssetsDir,out);
        if(satellitePin)await stageSatellite(privateAssetsDir,out,satellitePin);
        if(trackPin)await stageTrackOverlay(privateAssetsDir,out,trackPin);
        if(atlasPath&&atlasPin){
          const {stageReviewedAtlas}=await import('./tools/private-play/stage-reviewed-atlas');
          await stageReviewedAtlas(process.cwd(),out,atlasPath,atlasPin);
        }
        await writeRailwayNotices(out);
        await writeFile(resolve(out, 'build-id.json'), JSON.stringify({ buildId, privatePlay: true, appId: 'com.railwayceo.v5.play', sourceCommit: privateSourceCommit }));
        await writeFile(
          resolve(out, 'railway.webmanifest'),
          JSON.stringify({
            name: privateAppVersion.appName,
            short_name: 'Railway CEO',
            id: './railway-private-play',
            start_url: './',
            scope: './',
            display: 'standalone',
            orientation: 'portrait',
            background_color: '#17263b',
            theme_color: '#17263b',
            icons: [192, 512].map(n => ({
              src: `branding/icon-${n}.png`,
              sizes: `${n}x${n}`,
              type: 'image/png',
              purpose: 'any',
            })),
          }),
        );
      } else {
        const { stageSecurityEvidence } = await import('./scripts/railway-c42-security.mjs');
        await stageSecurityEvidence(out);
        const { verifyReleaseRights } = await import('./scripts/railway-c41-rights.mjs');
        await verifyReleaseRights();
        if (!qa) {
          const { stageApprovedScenario } = await import('./scripts/railway-c37-scenario.mjs');
          await stageApprovedScenario(out);
        }
        const { stageDisabledScope } = await import('./scripts/railway-c38-scope.mjs');
        await stageDisabledScope(out);
        const { stageApprovedArt } = await import('./scripts/railway-c36-art.mjs');
        await stageApprovedArt(out);
        await writeRailwayNotices(out);
        await writeFile(
          resolve(out, 'build-id.json'),
          JSON.stringify({
            buildId,
            qa,
            ...(candidateIdentity
              ? {
                  candidate: true,
                  appId: candidateIdentity.appId,
                  versionCode: candidateIdentity.versionCode,
                  versionName: candidateIdentity.versionName,
                }
              : {}),
          }),
        );
        if (candidateIdentity) {
          await writeFile(resolve(out, 'approved-icon.png'), await readFile('railway-brand-approved/' + candidateIdentity.iconSha256 + '.png'));
        }
        if (qa) {
          const { qaIcon } = await import('./tools/qa/r47/icon.mjs');
          for (const n of [192, 512]) await writeFile(resolve(out, 'qa-icon-' + n + '.png'), qaIcon(n));
        }
        await writeFile(
          resolve(out, 'railway.webmanifest'),
          JSON.stringify({
            name: candidateIdentity?.appName ?? (qa ? 'Railway QA only' : 'Railway development shell'),
            short_name: candidateIdentity?.appName ?? (qa ? 'Rail QA' : 'Railway'),
            id: './railway-guest',
            start_url: './',
            scope: './',
            display: 'standalone',
            orientation: 'portrait',
            background_color: '#211513',
            theme_color: '#211513',
            icons: candidateIdentity
              ? [{ src: 'approved-icon.png', sizes: 'any', type: 'image/png' }]
              : qa
                ? [192, 512].map(n => ({ src: 'qa-icon-' + n + '.png', sizes: n + 'x' + n, type: 'image/png', purpose: 'any' }))
                : [],
          }),
        );
      }
      // Inter is shared by Finance; Open Runde is used only in private play.
      // Distribute the OFL notice alongside them, before cache/seal inventory.
      await mkdir(resolve(out,'licenses'),{recursive:true});
      await copyFile(resolve('src/ui/railway/fonts/Inter-OFL.txt'),resolve(out,'licenses/Inter-OFL.txt'));
      if (privatePlay) await copyFile(resolve('src/ui/railway/fonts/Open-Runde-OFL.txt'),resolve(out,'licenses/Open-Runde-OFL.txt'));
      const paths = (await walk(out)).sort();
      const hash = createHash('sha256');
      const files: string[] = [];
      for (const p of paths) {
        const name = relative(out, p).split(sep).join('/');
        if (name === 'railway-sw.js') continue;
        hash.update(name + '\0');
        hash.update(await readFile(p));
        files.push('./' + name);
      }
      const version = hash.digest('hex');
      const source =
        'const VERSION=' +
        JSON.stringify(version) +
        ';const FILES=' +
        JSON.stringify(files) +
        ';\n' +
        `const SCOPE=self.registration.scope,PREFIX='railway-guest-v1:'+SCOPE+':',CACHE=PREFIX+VERSION;
 const url=p=>new URL(p,SCOPE).href;const known=new Set(FILES.map(url));
 self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);try{await c.addAll(FILES.map(p=>new Request(url(p),{cache:'reload'})));for(const p of FILES)if(!await c.match(url(p)))throw Error('Missing asset');}catch(err){await caches.delete(CACHE);throw err;}})()));
 self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith(PREFIX)&&k!==CACHE)await caches.delete(k);})()));
 self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==self.location.origin||!u.href.startsWith(SCOPE))return;
 if(r.mode==='navigate'&&(u.href===SCOPE||u.href===url('./index.html'))){e.respondWith(caches.open(CACHE).then(c=>c.match(url('./index.html'))).then(x=>x||Response.error()));return;}
 if(known.has(u.href))e.respondWith(caches.open(CACHE).then(c=>c.match(r)).then(x=>x||Response.error()));
 });`;
      await writeFile(resolve(out, 'railway-sw.js'), source);
      if (privatePlay) {
        const { sealPrivateBundle } = await import('./tools/private-play/private-bundle.mjs');
        await sealPrivateBundle(out, privateSourceCommit);
      }
    },
  };
}

export default defineConfig({
  root: resolve(privatePlay ? 'private-play' : stress ? 'tools/qa/r50' : qa ? 'tools/qa/r47' : 'railway-app'),
  publicDir: false,
  base: './',
  plugins: [react(), offline()],
  define: {__RAILWAY_ATLAS_SHA256__:JSON.stringify(atlasPin??null),__RAILWAY_SATELLITE_SHA256__:JSON.stringify(satellitePin??null),__RAILWAY_TRACK_PACK_SHA256__:JSON.stringify(trackPin??null)},
  build: { outDir: out, emptyOutDir: true, target: 'esnext' },
});
