import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const phaseIdx = process.argv.indexOf('--mode');
const phase = phaseIdx >= 0 ? process.argv[phaseIdx + 1] : 'baseline';
const pkgRoot = process.env.C04_RENDERER_PKG || path.resolve('c04_renderer_pkg');

function resolveEsbuild() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  for (const cand of [
    process.env.C04_ESBUILD_PATH,
    path.join(appData, 'npm', 'node_modules', 'vite', 'node_modules', 'esbuild'),
    path.join(pkgRoot, 'node_modules', 'esbuild'),
    'C:/omniroute/node_modules/esbuild',
  ].filter(Boolean)) {
    try {
      return require(cand);
    } catch {
      // continue
    }
  }
  return null;
}

function findBrowserExe() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const cacheRoot = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(localAppData, 'ms-playwright');
  const pw = existsSync(cacheRoot)
    ? readdirSync(cacheRoot)
        .filter((d) => d.startsWith('chromium-'))
        .sort()
        .reverse()
        .flatMap((d) => [path.join(cacheRoot, d, 'chrome-win64', 'chrome.exe'), path.join(cacheRoot, d, 'chrome-win', 'chrome.exe')])
    : [];
  return [process.env.RAILWAY_BROWSER_EXE, ...pw, 'C:/Program Files/Google/Chrome/Application/chrome.exe'].filter(Boolean).find((p) => existsSync(p));
}

function summarize(samples, targetFps = 30) {
  const s = [...samples].sort((a, b) => a - b);
  const n = s.length;
  const mean = n ? s.reduce((a, b) => a + b, 0) / n : 0;
  const at = (q) => (n ? s[Math.min(n - 1, Math.floor(n * q))] : 0);
  const dropped = s.filter((x) => x > 1000 / targetFps).length;
  return {
    frames: n,
    minMs: Math.round((s[0] ?? 0) * 100) / 100,
    meanMs: Math.round(mean * 100) / 100,
    p50Ms: Math.round(at(0.5) * 100) / 100,
    p95Ms: Math.round(at(0.95) * 100) / 100,
    p99Ms: n >= 25 ? Math.round(at(0.99) * 100) / 100 : null,
    maxMs: Math.round((s[n - 1] ?? 0) * 100) / 100,
    sustainedAvgFps: mean > 0 ? Math.round((1000 / mean) * 10) / 10 : 0,
    droppedFramesOver33_3Ms: dropped,
  };
}

const esbuild = resolveEsbuild();
if (!esbuild) throw new Error('esbuild not available for browser bundle rebuild');

const { chromium } = await import(pathToFileURL(path.join(pkgRoot, 'node_modules/playwright/index.mjs')).href);

// Rebuild C04 + C05 bundles cleanly from current source
function buildWebBundle(entryFile, outDir, isC05) {
  if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
  mkdirSync(path.join(outDir, 'assets', 'fonts'), { recursive: true });
  mkdirSync(path.join(outDir, 'assets', 'sprites'), { recursive: true });
  mkdirSync(path.join(outDir, isC05 ? 'fixtures/c05_regions' : 'fixtures'), { recursive: true });

  esbuild.buildSync({
    entryPoints: [path.resolve(entryFile)],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    outfile: path.join(outDir, 'app.js'),
    nodePaths: [path.join(pkgRoot, 'node_modules')],
  });
  esbuild.buildSync({
    entryPoints: [path.join(pkgRoot, 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs')],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    outfile: path.join(outDir, 'maplibre-gl-worker.js'),
    nodePaths: [path.join(pkgRoot, 'node_modules')],
  });
  cpSync(path.join(pkgRoot, 'node_modules/maplibre-gl/dist/maplibre-gl.css'), path.join(outDir, 'maplibre-gl.css'));
  cpSync(path.resolve('assets/fonts'), path.join(outDir, 'assets/fonts'), { recursive: true });
  cpSync(path.resolve('assets/sprites'), path.join(outDir, 'assets/sprites'), { recursive: true });
  if (isC05) {
    cpSync(path.resolve('fixtures/c05_regions'), path.join(outDir, 'fixtures/c05_regions'), { recursive: true });
  } else {
    cpSync(path.resolve('fixtures/c04_synthetic_basemap.pmtiles'), path.join(outDir, 'fixtures/c04_synthetic_basemap.pmtiles'));
    cpSync(path.resolve('fixtures/c04_synthetic_graph_bundle.json'), path.join(outDir, 'fixtures/c04_synthetic_graph_bundle.json'));
  }
  writeFileSync(
    path.join(outDir, 'index.html'),
    `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><link rel="stylesheet" href="./maplibre-gl.css"/><style>html,body,#map{margin:0;padding:0;width:100%;height:100%;overflow:hidden;}</style></head><body><div id="map"></div><div id="${isC05 ? 'c05' : 'c04'}-status">BOOT</div><div id="${isC05 ? 'c05' : 'c04'}-detail"></div><script src="./app.js"></script></body></html>`,
    'utf8',
  );
}

const c04Bundle = path.resolve('c04_web_bundle');
const c05Bundle = path.resolve('c05_web_bundle');
buildWebBundle('c04_web_entry.ts', c04Bundle, false);
buildWebBundle('c05_web_entry.ts', c05Bundle, true);

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.gz': 'application/gzip',
};

function startStaticServer(rootDir) {
  const srv = createServer((req, res) => {
    const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const full = path.resolve(rootDir, rel);
    if (!full.startsWith(rootDir) || !existsSync(full)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    res.end(readFileSync(full));
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ server: srv, baseOrigin: `http://127.0.0.1:${srv.address().port}` })));
}

async function runMapBenchmark(modeName, chromeArgs) {
  const { server, baseOrigin } = await startStaticServer(c04Bundle);
  const exe = findBrowserExe();
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: chromeArgs,
  });
  const externalBlocked = [];
  const pageErrors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(baseOrigin) || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('pmtiles:') || url.startsWith('offlinefont:')) {
        return route.continue();
      }
      externalBlocked.push(url);
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    await page.addInitScript(() => {
      window.__c08LongTasks = [];
      if (typeof PerformanceObserver === 'function') {
        try {
          const po = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              window.__c08LongTasks.push({ name: entry.name, startTime: entry.startTime, duration: entry.duration });
            }
          });
          po.observe({ entryTypes: ['longtask'] });
        } catch {
          // ignore if unsupported
        }
      }
    });

    const tNav0 = performance.now();
    await page.goto(baseOrigin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__c04Harness && (window.__c04Harness.bootError || window.__c04Harness.readyState?.() === 'READY'), { timeout: 25000 });
    const initialLoadToReadyMs = Math.round((performance.now() - tNav0) * 100) / 100;
    const bootErr = await page.evaluate(() => window.__c04Harness.bootError || null);
    if (bootErr) throw new Error(`${modeName} boot failed: ${bootErr}`);

    const firstFrameMs = await page.evaluate(() => new Promise((r) => {
      const t0 = performance.now();
      requestAnimationFrame(() => requestAnimationFrame(() => r(Math.round((performance.now() - t0) * 100) / 100)));
    }));

    const gpuInfo = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return { webgl: false };
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const unmaskedVendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null;
      const unmaskedRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null;
      return {
        webgl: true,
        contextType: gl instanceof WebGL2RenderingContext ? 'webgl2' : 'webgl',
        vendor: gl.getParameter(gl.VENDOR),
        renderer: gl.getParameter(gl.RENDERER),
        unmaskedVendor,
        unmaskedRenderer,
        isSoftwareSwiftShader: /swiftshader|llvmpipe|software/i.test(String(unmaskedRenderer || '')),
      };
    });

    const mem0 = await page.evaluate(() =>
      performance.memory ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize } : null,
    );

    const startRafRec = () =>
      page.evaluate(() => {
        window.__c08Raf = { running: true, deltas: [] };
        let prev = performance.now();
        function tick(now) {
          if (!window.__c08Raf?.running) return;
          window.__c08Raf.deltas.push(now - prev);
          prev = now;
          requestAnimationFrame(tick);
        }
        requestAnimationFrame((now) => {
          prev = now;
          if (window.__c08Raf?.running) requestAnimationFrame(tick);
        });
      });

    const stopRafRec = () =>
      page.evaluate(() => {
        if (window.__c08Raf) window.__c08Raf.running = false;
        return window.__c08Raf?.deltas ?? [];
      });

    // 1. Idle sustained rendering (60 frames inside browser rAF)
    const idleDeltas = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const deltas = [];
          let prev = 0;
          function step(now) {
            if (prev > 0) deltas.push(now - prev);
            prev = now;
            if (deltas.length >= 60) resolve(deltas);
            else requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        }),
    );

    // 2. Continuous pan via real MapLibre pointer drag while rAF records
    await startRafRec();
    await page.mouse.move(640, 360);
    await page.mouse.down();
    for (let step = 0; step < 30; step++) {
      await page.mouse.move(640 - step * 8, 360 - (step % 15) * 4);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(120);
    const panDeltas = await stopRafRec();

    // 3. Continuous zoom via real MapLibre mouse wheel while rAF records
    await startRafRec();
    await page.mouse.move(640, 360);
    for (let step = 0; step < 16; step++) {
      await page.mouse.wheel(0, step < 8 ? -140 : 140);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(150);
    const zoomDeltas = await stopRafRec();

    // 4. Combined pan + zoom interleaved
    await startRafRec();
    await page.mouse.move(700, 400);
    await page.mouse.down();
    for (let step = 0; step < 24; step++) {
      await page.mouse.move(700 - step * 6, 400 - step * 4);
      if (step % 3 === 0) await page.mouse.wheel(0, step < 12 ? -100 : 100);
      await page.waitForTimeout(20);
    }
    await page.mouse.up();
    await page.waitForTimeout(150);
    const panZoomDeltas = await stopRafRec();

    // 5. Overlay toggle & selection responsiveness + 6. Coupled moving train & pure render benchmark
    const harnessPerf = await page.evaluate(async () => {
      const tSel0 = performance.now();
      window.__c04Harness.selectRoute('route-main-el');
      window.__c04Harness.setPreview(true);
      await window.__c04Harness.locateStation('Riverbend Junction', 12);
      const overlayActionMs = Math.round((performance.now() - tSel0) * 100) / 100;

      const coupled = await window.__c04Harness.measureFramePerf(36);

      // 7. Visibility background -> foreground transition
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => requestAnimationFrame(() => r(null)));

      const mem1 = performance.memory ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize } : null;
      return {
        overlayActionMs,
        coupled,
        memAfter: mem1,
        longTasks: window.__c08LongTasks || [],
      };
    });

    // Offline reload latency + re-verification
    const tReload0 = performance.now();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__c04Harness && window.__c04Harness.readyState?.() === 'READY', { timeout: 25000 });
    const offlineReloadReadyMs = Math.round((performance.now() - tReload0) * 100) / 100;

    return {
      modeName,
      browserExecutable: path.basename(exe),
      gpuInfo,
      initialLoadToReadyMs,
      firstUsableFrameMs: firstFrameMs,
      offlineReloadReadyMs,
      idle: summarize(idleDeltas),
      continuousPan: summarize(panDeltas),
      continuousZoom: summarize(zoomDeltas),
      combinedPanZoom: summarize(panZoomDeltas),
      pureTrainProjectionRender: {
        frames: harnessPerf.coupled.pureRenderFrames,
        meanMs: harnessPerf.coupled.pureRenderAvgFrameMs,
        p95Ms: harnessPerf.coupled.pureRenderP95FrameMs,
        sustainedAvgFps: harnessPerf.coupled.pureRenderApproxFps,
      },
      coupledTrainRender: {
        frames: harnessPerf.coupled.coupledSimRenderFrames,
        meanMs: harnessPerf.coupled.coupledAvgFrameMs,
        p95Ms: harnessPerf.coupled.coupledP95FrameMs,
        sustainedAvgFps: harnessPerf.coupled.coupledApproxFps,
      },
      overlaySelectionActionMs: harnessPerf.overlayActionMs,
      longMainThreadTaskCount: harnessPerf.longTasks.length,
      longMainThreadMaxDurationMs: harnessPerf.longTasks.length ? Math.round(Math.max(...harnessPerf.longTasks.map((t) => t.duration)) * 100) / 100 : 0,
      jsHeapBefore: mem0,
      jsHeapAfter: harnessPerf.memAfter,
      externalNetworkAttemptsBlocked: externalBlocked.length,
      pageErrorsCount: pageErrors.length,
    };
  } finally {
    await browser.close();
    server.close();
  }
}

async function runC05OpfsBenchmark() {
  const { server, baseOrigin } = await startStaticServer(c05Bundle);
  const exe = findBrowserExe();
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(baseOrigin) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(baseOrigin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('c05-status')?.textContent === 'C05_HARNESS_READY');

    const insA1 = await page.evaluate(() => window.__c05Harness.installPackage('in_east_c05_v1'));
    const renderA1 = await page.evaluate(() => window.__c05Harness.renderActiveRegionMap('in-east-c05'));
    const stageA2 = await page.evaluate(() => window.__c05Harness.installPackage('in_east_c05_v2', { activateImmediately: false }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('c05-status')?.textContent === 'C05_HARNESS_READY');
    const recClean = await page.evaluate(() => window.__c05Harness.recoverInstallations());
    const actA2 = await page.evaluate(async () => {
      const t0 = performance.now();
      const res = await window.__c05Harness.activateRetainedVersion('in-east-c05--2.0.0--p2');
      return { elapsedMs: Math.round((performance.now() - t0) * 100) / 100, res };
    });
    const renderA2 = await page.evaluate(() => window.__c05Harness.renderActiveRegionMap('in-east-c05'));
    const rollbackA1 = await page.evaluate(() => window.__c05Harness.rollbackRegion('in-east-c05'));

    return {
      binaryStoreMode: renderA1.binaryStoreMode,
      physicalDeviceVerified: false,
      installV1Ms: insA1.elapsedMs,
      stageV2Ms: stageA2.elapsedMs,
      cleanReloadRecoveryMs: recClean.elapsedMs,
      activateStagedV2Ms: actA2.elapsedMs,
      rollbackToV1Ms: rollbackA1.elapsedMs,
      v1PmtilesArchiveId: renderA1.pmtilesArchiveId,
      v2PmtilesArchiveId: renderA2.pmtilesArchiveId,
      rangeReadTelemetryV1: renderA1.telemetry,
      rangeReadTelemetryV2: renderA2.telemetry,
    };
  } finally {
    await browser.close();
    server.close();
  }
}

const swiftshaderReport = await runMapBenchmark('chromium_swiftshader_software_webgl2', [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--enable-precise-memory-info',
]);

let angleD3d11Report = null;
try {
  angleD3d11Report = await runMapBenchmark('chromium_angle_d3d11_gpu_probe', [
    '--use-gl=angle',
    '--use-angle=d3d11',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--enable-precise-memory-info',
  ]);
} catch (err) {
  angleD3d11Report = { modeName: 'chromium_angle_d3d11_gpu_probe', error: String(err?.message || err) };
}

const opfsBrowserStorageReport = await runC05OpfsBenchmark();

const report = {
  schemaVersion: 1,
  task: 'C08',
  phase,
  generatedAtUtc: new Date().toISOString(),
  syntheticOnly: true,
  realPbfProcessed: false,
  actualC08MobileAcceptanceClaimed: false,
  environments: {
    swiftshaderSoftware: swiftshaderReport,
    angleD3d11GpuProbe: angleD3d11Report,
  },
  opfsIndexedDbStorage: opfsBrowserStorageReport,
};

const outPath = phase === 'baseline' ? 'C08_BASELINE_BROWSER.json' : 'C08_OPTIMIZED_BROWSER.json';
writeFileSync(path.resolve(outPath), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({
  phase,
  outPath,
  swiftshaderRenderer: swiftshaderReport.gpuInfo.unmaskedRenderer,
  swiftshaderIdleFps: swiftshaderReport.idle.sustainedAvgFps,
  swiftshaderPanFps: swiftshaderReport.continuousPan.sustainedAvgFps,
  swiftshaderZoomFps: swiftshaderReport.continuousZoom.sustainedAvgFps,
  swiftshaderCoupledFps: swiftshaderReport.coupledTrainRender.sustainedAvgFps,
  d3d11Renderer: angleD3d11Report?.gpuInfo?.unmaskedRenderer ?? angleD3d11Report?.error,
  d3d11IsSoftware: angleD3d11Report?.gpuInfo?.isSoftwareSwiftShader ?? null,
  d3d11IdleFps: angleD3d11Report?.idle?.sustainedAvgFps ?? null,
  d3d11PanFps: angleD3d11Report?.continuousPan?.sustainedAvgFps ?? null,
  d3d11ZoomFps: angleD3d11Report?.continuousZoom?.sustainedAvgFps ?? null,
  d3d11CoupledFps: angleD3d11Report?.coupledTrainRender?.sustainedAvgFps ?? null,
  opfsMode: opfsBrowserStorageReport.binaryStoreMode,
}, null, 2));
