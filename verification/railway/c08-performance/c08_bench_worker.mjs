import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parentPort } from 'node:worker_threads';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && !specifier.endsWith('.js')) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const tsFile = path.resolve(parentDir, specifier + '.ts');
      if (existsSync(tsFile)) return { url: pathToFileURL(tsFile).href, shortCircuit: true };
      const tsIndex = path.resolve(parentDir, specifier, 'index.ts');
      if (existsSync(tsIndex)) return { url: pathToFileURL(tsIndex).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const workerMod = await import(pathToFileURL(path.resolve('src/worker/rail-routing.ts')).href);

parentPort.on('message', async (msg) => {
  try {
    const reply = await workerMod.executeRoutingWork(msg);
    parentPort.postMessage(reply);
  } catch (err) {
    parentPort.postMessage({
      type: 'error',
      epoch: msg?.epoch ?? 0,
      sequence: msg?.sequence ?? 0,
      message: String(err?.stack || err),
    });
  }
});
