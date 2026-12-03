import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runStartupSequence, LOAD_STAGES } from '../../private-play/startup-progress.mjs';
import { STUDIO_MIN_MS } from '../../private-play/studio-startup.mjs';
import { verifyLoadingAssets, LOADING_ARTWORK } from './loading-assets.mjs';
const deferred = () => { let resolve, reject; const promise = new Promise((r,j) => {resolve=r;reject=j;}); return {promise,resolve,reject}; };
const turn = () => new Promise(resolve => setImmediate(resolve));
function fixture(overrides={}) {
  const values=[], calls=[], errors=[];
  const opts={studioReady:Promise.resolve(), showLoading:()=>calls.push('loading'), paint:async()=>calls.push('paint'),
    loadArtwork:async()=>{}, loadGame:async()=>({}), mountGame:async(_, stage)=>{stage('session');stage('save-check');},
    onProgress:(n)=>values.push(n),finish:()=>calls.push('finish'),fail:e=>errors.push(e.message),...overrides};
  return {values,calls,errors,opts};
}
test('approved studio WebP remains exact, local and bounded', async () => {
  const image=await readFile(new URL('../../private-play/studio-wordmark.webp',import.meta.url));
  assert.equal(image.length,3206);
  assert.equal(image.toString('ascii',0,4),'RIFF');
  assert.equal(createHash('sha256').update(image).digest('hex'),'7ce6f5bce8d516e988f9f537122f8a9470fd640687cacf15b0f02ba70508acfb');
  assert.equal(STUDIO_MIN_MS,900);
});
test('studio must finish before loader 0%, paint, and actual boot tasks', async () => {
  const studio=deferred(), {values,calls,errors,opts}=fixture({studioReady:studio.promise});
  const result=runStartupSequence(opts);
  await turn(); assert.deepEqual(values,[]); assert.deepEqual(calls,[]);
  studio.resolve(); await result;
  assert.deepEqual(values,[0,20,40,60,80,100]); assert.deepEqual(calls,['loading','paint','paint','finish']); assert.deepEqual(errors,[]);
});
test('slow game stays at real completed milestones; no time-based progress', async () => {
  const visual=deferred(),game=deferred(),entry=deferred(),{values,calls,errors,opts}=fixture({loadArtwork:()=>visual.promise,loadGame:()=>game.promise,mountGame:async(_,stage)=>{stage('session');await entry.promise;stage('save-check');}});
  const done=runStartupSequence(opts);await turn();assert.deepEqual(values,[0]);
  visual.resolve();await turn();assert.deepEqual(values,[0,20]);await turn();assert.deepEqual(values,[0,20]);
  game.resolve({});await turn();assert.deepEqual(values,[0,20,40,60]);assert.ok(!calls.includes('finish'));
  entry.resolve();await done;assert.deepEqual(values,[0,20,40,60,80,100]);assert.deepEqual(errors,[]);
});
test('duplicate signals do not inflate percent, and final screen waits for artwork', async () => {
  const visual=deferred(),{values,calls,opts}=fixture({loadArtwork:()=>visual.promise,mountGame:async(_,stage)=>{stage('session');stage('session');stage('save-check');stage('save-check');}});
  const done=runStartupSequence(opts);await turn();assert.deepEqual(values,[0,20,40,60,80]);assert.ok(!calls.includes('finish'));
  visual.resolve();await done;assert.deepEqual(values,[0,20,40,60,80,100]);assert.equal(LOAD_STAGES.length,5);
});
test('failure never reaches 100 or releases the game; late tasks ignored', async () => {
  const late=deferred(),{values,calls,errors,opts}=fixture({loadArtwork:()=>late.promise,loadGame:async()=>{throw Error('boot failed');}});
  await runStartupSequence(opts);late.resolve();await turn();
  assert.deepEqual(values,[0]);assert.deepEqual(errors,['boot failed']);assert.ok(!calls.includes('finish'));
});
test('missing save check cannot produce fake completion', async () => {
  const {values,calls,errors,opts}=fixture({mountGame:async(_,stage)=>stage('session')});
  await runStartupSequence(opts);assert.ok(!values.includes(100));assert.ok(!calls.includes('finish'));assert.match(errors[0],/save check/);
});
test('HTML has separate studio and zero-filled loader with only local art', async () => {
  const html=await readFile(new URL('../../private-play/index.html',import.meta.url),'utf8');
  const css=await readFile(new URL('../../private-play/loading-screen.css',import.meta.url),'utf8');
  assert.match(html,/id="game-loader" hidden/);assert.match(html,/aria-valuenow="0"/);assert.match(html,/LOADING GAME 0%/);
  assert.match(html,/id="root" inert/);assert.match(html,/data-src="\.\/branding\/loading-scene\.webp"/);
  assert.match(css,/scaleX\(0\)/);assert.match(css,/prefers-reduced-motion/);
  assert.equal(Object.values(LOADING_ARTWORK).reduce((n,v)=>n+v.bytes,0),68414);
});
test('private artwork validation rejects missing and tampered bytes', async () => {
  const dir=await mkdtemp(join(tmpdir(),'railway-loading-'));
  try {await assert.rejects(verifyLoadingAssets(dir),/missing/);await mkdir(join(dir,'branding'));await writeFile(join(dir,'branding','loading-scene.webp'),'bad');await assert.rejects(verifyLoadingAssets(dir),/identity mismatch/);}
  finally{await rm(dir,{recursive:true,force:true});}
});
