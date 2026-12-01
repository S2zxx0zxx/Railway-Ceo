import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {cpSync,readFileSync,writeFileSync,mkdirSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const require=createRequire(import.meta.url),esbuild=require('esbuild');
const root=process.cwd(),pkg=process.env.C04_RENDERER_PKG,out=path.resolve(process.env.MAP07_OUT||'map07-output');
if(!pkg)throw Error('C04_RENDERER_PKG required');
const nodes=path.join(pkg,'node_modules'),assets=path.join(root,'verification/railway/c04-fix-01/assets');
mkdirSync(out,{recursive:true});cpSync(assets,path.join(out,'assets'),{recursive:true});
const sha=b=>createHash('sha256').update(b).digest('hex');
const licenses=path.join(out,'licenses');mkdirSync(licenses,{recursive:true});
for(const name of ['maplibre-gl','pmtiles','@fontsource/inter','pbf','@mapbox/tiny-sdf']){
 const dir=path.join(nodes,name),file=readdirSync(dir).find(x=>/^licen[cs]e(?:\.|$)/i.test(x));
 assert.ok(file,'missing license '+name);
 const text=readFileSync(path.join(dir,file));assert.ok(text.length>100,'empty license '+name);
 writeFileSync(path.join(licenses,name.replaceAll('/','_')+'.txt'),text);
}
const manifest=JSON.parse(readFileSync('verification/railway/c04-fix-01/C04_ASSET_LICENSE_MANIFEST.json','utf8'));
for(const entry of [...manifest.fonts,...manifest.sprites]){
 const data=readFileSync(path.join(out,entry.file));
 assert.equal(data.length,entry.bytes);assert.equal(sha(data),entry.sha256);
}
for(const ratio of [1,2]){
 const base=path.join(out,'assets/sprites/railway-sprites'+(ratio===2?'@2x':''));
 const json=JSON.parse(readFileSync(base+'.json','utf8')),png=readFileSync(base+'.png');
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 const width=png.readUInt32BE(16),height=png.readUInt32BE(20);
 for(const id of ['station-major','station-selected','yard-depot','train-loco','train-selected','direction-arrow','junction-node']){
  const s=json[id];assert.ok(s&&s.pixelRatio===ratio&&s.width>0&&s.height>0&&s.x>=0&&s.y>=0&&s.x+s.width<=width&&s.y+s.height<=height,id);
 }
}
for(const f of manifest.fonts.filter(x=>x.fontstack!=='_empty'))assert.ok(f.glyphCount>=190&&f.license==='OFL-1.1');
writeFileSync(path.join(out,'asset-manifest.json'),JSON.stringify(manifest,null,2));
esbuild.buildSync({entryPoints:['tools/qa/map07/entry.tsx'],bundle:true,format:'iife',target:'es2022',jsx:'automatic',outfile:path.join(out,'app.js'),nodePaths:[nodes]});
esbuild.buildSync({entryPoints:[path.join(nodes,'maplibre-gl/dist/maplibre-gl-worker.mjs')],bundle:true,format:'iife',target:'es2022',outfile:path.join(out,'worker.js'),nodePaths:[nodes]});
cpSync(path.join(nodes,'maplibre-gl/dist/maplibre-gl.css'),path.join(out,'map.css'));
writeFileSync(path.join(out,'index.html'),'<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="./map.css"><style>body{margin:0;font:14px sans-serif}#map{position:absolute;inset:0}#panel{position:absolute;z-index:1;top:10px;left:10px;background:white;padding:8px}</style><div id="map"></div><div id="panel">SYNTHETIC QA — NOT REAL GEOGRAPHY<div id="selector"></div></div><script src="./app.js"></script></html>');
const types={'.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.pbf':'application/x-protobuf','.pmtiles':'application/octet-stream','.html':'text/html'};
const server=createServer((req,res)=>{try{const p=path.resolve(out,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html')));if(!p.startsWith(out+path.sep)||!statSync(p).isFile())throw Error('bad path');res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream'});res.end(readFileSync(p));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-precise-memory-info']});
const reports=[],screenshots=[];
try{
 for(const view of [{name:'desktop',width:1280,height:720,dpr:1},{name:'mobile',width:390,height:844,dpr:2}]){
  const context=await browser.newContext({viewport:{width:view.width,height:view.height},deviceScaleFactor:view.dpr,serviceWorkers:'block'});
  const page=await context.newPage(),external=[],failed=[],errors=[],requests=[];
  await page.route('**/*',r=>{const u=r.request().url();if(u.startsWith(origin+'/')||u.startsWith('blob:')||u.startsWith('data:'))return r.continue();external.push(u);return r.abort();});
  page.on('request',r=>requests.push(r.url()));page.on('requestfailed',r=>failed.push(r.url()));page.on('pageerror',e=>errors.push(String(e)));page.on('response',r=>{if(r.status()>=400)failed.push(r.url()+':'+r.status());});
  await page.goto(origin);await page.waitForFunction(()=>window.map07?.ready||window.map07?.error,{},{timeout:30000});
  assert.equal(await page.evaluate(()=>window.map07.error),undefined);
  await page.getByRole('combobox',{name:'Map style'}).waitFor();
  await page.evaluate(()=>window.map07.settle());
  const before=await page.evaluate(()=>window.map07.snapshot());
  await page.getByRole('combobox',{name:'Map style'}).selectOption('railway-focus');
  await page.evaluate(()=>window.map07.settle());
  assert.equal(await page.evaluate(()=>window.map07.snapshot()),before);
  assert.equal(await page.getByRole('combobox',{name:'Map style'}).inputValue(),'railway-focus');
  await page.getByRole('combobox',{name:'Map style'}).selectOption('standard');
  await page.evaluate(()=>window.map07.settle());
  const samples=[],counts=[];
  for(const z of [12,13,14]){
   await page.evaluate(z=>window.map07.zoom(z),z);
   for(const preset of ['standard','railway-focus']){
    samples.push(await page.evaluate(p=>window.map07.switchTo(p),preset));
    const f=path.join(out,view.name+'-z'+z+'-'+preset+'.png');await page.screenshot({path:f});screenshots.push({file:path.basename(f),sha256:sha(readFileSync(f))});
   }
   counts.push({zoom:z,...await page.evaluate(()=>window.map07.rendered())});
  }
  const initialHeap=await page.evaluate(()=>window.map07.memory());
  for(let i=0;i<20;i++)samples.push(await page.evaluate(p=>window.map07.switchTo(p),i%2?'railway-focus':'standard'));
  const result=await page.evaluate(async()=>({errors:window.map07.errors,archiveSha256:window.map07.archiveSha256,graphSha256:window.map07.graphSha256,missingDenied:window.map07.missingDenied,telemetry:window.map07.telemetry(),framesMs:await window.map07.frames(36),heap:window.map07.memory(),attribution:window.map07.attribution()}));
  assert.deepEqual(external,[]);assert.deepEqual(failed,[]);assert.deepEqual(errors,[]);assert.deepEqual(result.errors,[]);assert.ok(result.missingDenied);
  assert.ok(result.attribution.includes('Synthetic'));assert.ok(counts.some(c=>c.rail>0&&c.stations>0&&c.context>0),'no real rendered rail/stations/context');
  reports.push({view,samples,counts,initialHeap,requests:requests.length,externalRequests:external.length,failedRequests:failed.length,...result});
  await context.close();
 }
 const result={mode:'REAL_MAPLIBRE_SYNTHETIC_QA',releaseAllowed:false,realMap05Integrated:false,head:process.env.GITHUB_SHA||null,browser:browser.version(),appSha256:sha(readFileSync(path.join(out,'app.js'))),workerSha256:sha(readFileSync(path.join(out,'worker.js'))),reports,screenshots};
 writeFileSync(path.join(out,'browser-report.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({mode:result.mode,screenshots:screenshots.length,views:reports.map(r=>({view:r.view,samples:r.samples.length,external:r.externalRequests,counts:r.counts}))}));
}finally{await browser.close();await new Promise(r=>server.close(r));}
