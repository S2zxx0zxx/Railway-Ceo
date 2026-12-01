import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { runStudioStartup, STUDIO_MIN_MS } from '../../private-play/studio-startup.mjs';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const turn = () => new Promise(resolve => setImmediate(resolve));

test('wordmark is local, bounded and byte-identical to approved optimization', async () => {
  const image = await readFile(new URL('../../private-play/studio-wordmark.webp', import.meta.url));
  assert.equal(image.length, 3206);
  assert.equal(image.toString('ascii', 0, 4), 'RIFF');
  assert.equal(image.toString('ascii', 8, 12), 'WEBP');
  assert.equal(createHash('sha256').update(image).digest('hex'), '7ce6f5bce8d516e988f9f537122f8a9470fd640687cacf15b0f02ba70508acfb');
  const html = await readFile(new URL('../../private-play/index.html', import.meta.url), 'utf8');
  assert.match(html, /src="\.\/studio-wordmark\.webp"/);
  assert.match(html, /id="root" inert/);
  assert.match(html, /background: #000/);
  assert.equal(STUDIO_MIN_MS, 900);
});

test('fast mount waits for the minimum visible period', async () => {
  const ready = deferred(); const calls = [];
  const done = runStudioStartup({ ready: ready.promise, mount: () => calls.push('mount'), showFailure: assert.fail, reveal: () => calls.push('reveal') });
  await turn(); assert.deepEqual(calls, ['mount']);
  ready.resolve(); await done; assert.deepEqual(calls, ['mount', 'reveal']);
});

test('slow mount never reveals a blank interactive root', async () => {
  const mounted = deferred(); const calls = [];
  const done = runStudioStartup({ ready: Promise.resolve(), mount: () => mounted.promise, showFailure: assert.fail, reveal: () => calls.push('reveal') });
  await turn(); assert.deepEqual(calls, []);
  mounted.resolve(); await done; assert.deepEqual(calls, ['reveal']);
});

test('boot error is displayed after the intro instead of leaving it permanently', async () => {
  const ready = deferred(); const calls = [];
  const done = runStudioStartup({ ready: ready.promise, mount: () => { throw Error('boot'); }, showFailure: error => calls.push(error.message), reveal: () => calls.push('reveal') });
  await turn(); assert.deepEqual(calls, ['boot']);
  ready.resolve(); await done; assert.deepEqual(calls, ['boot', 'reveal']);
});
