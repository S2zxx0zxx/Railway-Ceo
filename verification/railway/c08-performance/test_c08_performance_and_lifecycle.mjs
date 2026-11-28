import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { gunzipSync } from 'node:zlib';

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

const { RailGraph, getRailGraphFastIndex } = await import(pathToFileURL(path.resolve('src/rail/graph/index.ts')).href);
const { RailCompatibility, createFastCompatibilityEvaluator } = await import(pathToFileURL(path.resolve('src/rail/compatibility/index.ts')).href);
const {
  canonicalRequest,
  findRoute,
  findRouteAlternatives,
  policyHash,
  profileHash,
} = await import(pathToFileURL(path.resolve('src/rail/routing/index.ts')).href);
const { RailSpatialIndex } = await import(pathToFileURL(path.resolve('src/rail/spatial/index.ts')).href);
const { RoutingClient } = await import(pathToFileURL(path.resolve('src/worker/rail-routing.ts')).href);
const { RailwayMapRenderer } = await import(pathToFileURL(path.resolve('src/rail/map/renderer.ts')).href);
const { DEFAULT_UNACQUIRED_BOUNDARY_CONTRACT } = await import(pathToFileURL(path.resolve('src/rail/map/contracts.ts')).href);
const {
  MemoryRegionStorageBackend,
  RegionInstallationManager,
  decodeTrustedRegionAuthority,
} = await import(pathToFileURL(path.resolve('src/rail/regions/index.ts')).href);

function createNodeWorkerPort() {
  const w = new Worker(new URL('./c08_bench_worker.mjs', import.meta.url), {
    execArgv: ['--experimental-transform-types'],
  });
  const port = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage(v) { w.postMessage(v); },
    terminate() { void w.terminate(); },
  };
  w.on('message', (data) => { port.onmessage?.({ data }); });
  w.on('error', (err) => { port.onerror?.(err); });
  w.on('messageerror', (err) => { port.onmessageerror?.(err); });
  return port;
}

const results = [];
async function runCase(name, fn) {
  const t0 = performance.now();
  try {
    const details = await fn();
    const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
    results.push({ case: name, passed: true, elapsedMs, ...(details || {}) });
  } catch (err) {
    const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
    results.push({ case: name, passed: false, elapsedMs, error: String(err && err.stack ? err.stack : err) });
  }
}

const baseProfile = {
  id: 'loco-dual-bg',
  traction: 'dual',
  gaugesMm: [1676],
  voltagesV: [25000],
  frequenciesHz: [50],
  maxSpeedKmh: 120,
  rangeM: 500000,
  massKg: 120000,
};
const basePolicy = {
  schemaVersion: 1,
  mode: 'Realism',
  allowReversal: false,
  inferences: [],
  modeChanges: [],
};
const pSha = await profileHash(baseProfile);
const polSha = await policyHash(basePolicy);

function mkReq(graph, id, stopIds, objective = 'time', mode = 'electric') {
  return {
    routeId: id,
    graphSha256: graph.graphSha256,
    trainProfileSha256: pSha,
    policySha256: polSha,
    profile: baseProfile,
    policy: basePolicy,
    stopIds,
    objective,
    initialOperating: mode === 'electric'
      ? { mode: 'electric', gaugeMm: 1676, voltageV: 25000, frequencyHz: 50 }
      : { mode: 'diesel', gaugeMm: 1676, voltageV: null, frequencyHz: null },
    maxLabels: 10000,
    maxWork: 50000,
  };
}

function fingerprint(res) {
  if (!res || !res.ok) return { ok: false, code: res?.code ?? 'UNKNOWN' };
  return {
    ok: true,
    stopIds: [...res.route.stopIds],
    edgeIds: [...res.route.edgeIds],
    distanceM: res.route.distanceM,
    expectedDurationS: res.route.expectedDurationS,
    stopAnchors: [...res.stopAnchors],
    steps: res.steps.map((s) => ({
      edgeId: s.edgeId,
      from: s.from,
      to: s.to,
      operating: s.operating,
      distanceM: s.distanceM,
      travelS: s.travelS,
      turnPenaltyS: s.turnPenaltyS,
      reversal: s.reversal,
      modeChanged: s.modeChanged,
    })),
    inferences: [...res.inferences],
  };
}

await runCase('c08_01_golden_route_equivalence_and_fast_compat_parity', async () => {
  const ref = JSON.parse(readFileSync(path.resolve('c08_oracle_reference_snapshot.json'), 'utf8'));
  const opt = JSON.parse(readFileSync(path.resolve('C08_OPTIMIZED_ROUTING_AND_STORAGE.json'), 'utf8'));
  assert.equal(opt.equivalenceVerification.failuresCount, 0);
  assert.equal(opt.equivalenceVerification.exactParity, true);
  assert.ok(opt.equivalenceVerification.referenceCheckedCount >= 250);

  // Live parity check: compare createFastCompatibilityEvaluator vs public RailCompatibility.evaluateEdge & evaluateTurn
  const pack500 = JSON.parse(readFileSync(path.resolve('fixtures/c03_synthetic_scale_pack.json'), 'utf8')).graphPack;
  const g500 = new RailGraph(pack500);
  const compat = new RailCompatibility(g500, baseProfile, basePolicy);
  const fastGraph = getRailGraphFastIndex(g500);
  const testModes = [
    { mode: 'electric', gaugeMm: 1676, voltageV: 25000, frequencyHz: 50 },
    { mode: 'diesel', gaugeMm: 1676, voltageV: null, frequencyHz: null },
  ];
  const fastCompat = createFastCompatibilityEvaluator(compat, testModes);

  let edgesChecked = 0;
  let turnsChecked = 0;
  for (let ei = 0; ei < Math.min(250, fastGraph.edgeCount); ei++) {
    const e = fastGraph.edges[ei];
    for (let mi = 0; mi < testModes.length; mi++) {
      const pubEdge = compat.evaluateEdge({ edgeId: e.id, from: e.from, to: e.to, operating: testModes[mi] });
      const fastEdge = fastCompat.evalEdgeIdx(ei, mi, testModes[mi]);
      assert.equal(fastEdge.ok, pubEdge.ok);
      if (pubEdge.ok && fastEdge.ok) {
        assert.equal(fastEdge.speedLimitKmh, pubEdge.speedLimitKmh);
      } else if (!pubEdge.ok && !fastEdge.ok) {
        assert.equal(fastEdge.code, pubEdge.code);
        assert.equal(fastEdge.reason, pubEdge.reason);
      }
      edgesChecked++;
    }
  }
  const outBuf = { ok: true, code: 'INCOMPATIBLE_PROFILE', reason: '', penaltyS: 0, reversal: false, modeChanged: false, speedLimitKmh: 1, notices: [] };
  for (let ei = 0; ei < Math.min(80, fastGraph.edgeCount); ei++) {
    const eIn = fastGraph.edges[ei];
    const inFast = fastCompat.evalEdgeIdx(ei, 0, testModes[0]);
    if (!inFast.ok) continue;
    const toIdx = fastGraph.edgeToIdx[ei];
    for (const nextIdx of fastGraph.outEdgeIndicesByNodeIdx[toIdx]) {
      const eOut = fastGraph.edges[nextIdx];
      const pubTurn = compat.evaluateTurn({
        incoming: { edgeId: eIn.id, from: eIn.from, to: eIn.to, operating: testModes[0] },
        outgoing: { edgeId: eOut.id, from: eOut.from, to: eOut.to, operating: testModes[0] },
      });
      fastCompat.evalTurnInto(ei, testModes[0], nextIdx, 0, testModes[0], outBuf);
      assert.equal(outBuf.ok, pubTurn.ok);
      if (pubTurn.ok) {
        assert.equal(outBuf.penaltyS, pubTurn.penaltyS);
        assert.equal(outBuf.speedLimitKmh, pubTurn.speedLimitKmh);
        assert.equal(outBuf.reversal, pubTurn.reversal);
      } else {
        assert.equal(outBuf.code, pubTurn.code);
        assert.equal(outBuf.reason, pubTurn.reason);
      }
      turnsChecked++;
    }
  }

  // Verify live 500-node route + k=3 alternative match captured baseline reference entries
  const stIds = pack500.stations.map((s) => s.id);
  const stride = Math.max(1, Math.floor((stIds.length - 16) / 50));
  const liveSamples = [];
  for (let i = 0; i < 10; i++) {
    const aIdx = (i * stride) % Math.max(1, stIds.length - 1);
    const bIdx = Math.min(stIds.length - 1, aIdx + 10 + (i % 12));
    const finalA = aIdx === bIdx ? 0 : aIdx;
    const req = canonicalRequest(mkReq(g500, `cold-${i}`, [stIds[finalA], stIds[bIdx]], i % 2 === 0 ? 'distance' : 'time', i % 5 === 0 ? 'diesel' : 'electric'));
    const actual = await findRoute(g500, req);
    assert.deepEqual(fingerprint(actual), ref.routes[`grid_500::cold::${i}`]);
    liveSamples.push(actual.ok ? 'OK' : actual.code);
  }
  const altReq = mkReq(g500, 'alt-0', [stIds[0], stIds[Math.min(stIds.length - 1, 10)]], 'time', 'electric');
  const altRes = await findRouteAlternatives(g500, altReq, 3);
  assert.deepEqual({ count: altRes.routes.length, first: fingerprint(altRes.routes[0]) }, ref.routes['grid_500::alt::0']);

  return { referenceCheckedCount: opt.equivalenceVerification.referenceCheckedCount, edgesChecked, turnsChecked, liveSamplesMatched: liveSamples.length };
});

await runCase('c08_02_live_scaling_thresholds_and_before_after_speedups', async () => {
  const base = JSON.parse(readFileSync(path.resolve('C08_BASELINE_ROUTING_AND_STORAGE.json'), 'utf8'));
  const opt = JSON.parse(readFileSync(path.resolve('C08_OPTIMIZED_ROUTING_AND_STORAGE.json'), 'utf8'));
  const packManifest = JSON.parse(readFileSync(path.resolve('fixtures/c08_benchmarks/c08_fixture_manifest.json'), 'utf8'));

  // Confirm every scaling fixture stays under 50 MB raw size and route p95 <= 300ms
  for (const fx of [packManifest.reference500NodeFixture, ...packManifest.generatedFixtures]) {
    assert.ok(fx.rawGraphPackBytes <= 50 * 1024 * 1024, `${fx.id} exceeds 50 MB`);
    const optBench = opt.scalingBenchmarks[fx.id];
    const baseBench = base.scalingBenchmarks[fx.id];
    assert.ok(optBench.coldRoutes.p95Ms <= 300, `${fx.id} p95 ${optBench.coldRoutes.p95Ms} exceeds 300ms`);
    assert.ok(optBench.coldRoutes.p95Ms < baseBench.coldRoutes.p95Ms, `${fx.id} not faster than baseline`);
  }

  // Re-run a live bounded check on 500-node and 5000-node packs
  const g5000 = new RailGraph(JSON.parse(gunzipSync(readFileSync(path.resolve('fixtures/c08_benchmarks/c08_grid_5000.json.gz'))).toString('utf8')));
  const st5000 = g5000.snapshot().stations.map((s) => s.id);
  const tStart = performance.now();
  const res5000 = await findRoute(g5000, mkReq(g5000, 'live-5000-0', [st5000[0], st5000[17]], 'time', 'electric'));
  const live5000Ms = Math.round((performance.now() - tStart) * 100) / 100;
  assert.ok(live5000Ms <= 300, `Live 5000-node route ${live5000Ms}ms exceeded 300ms`);
  assert.ok(res5000.ok || res5000.code === 'NO_ROUTE' || res5000.code === 'INCOMPATIBLE_PROFILE' || res5000.code === 'SEARCH_LIMIT', `Unexpected 5000-node code: ${res5000.ok ? 'OK' : res5000.code}`);

  return {
    grid500BaselineP95Ms: base.scalingBenchmarks.grid_500.coldRoutes.p95Ms,
    grid500OptimizedP95Ms: opt.scalingBenchmarks.grid_500.coldRoutes.p95Ms,
    grid5000BaselineP95Ms: base.scalingBenchmarks.grid_5000.coldRoutes.p95Ms,
    grid5000OptimizedP95Ms: opt.scalingBenchmarks.grid_5000.coldRoutes.p95Ms,
    live5000SampleMs: live5000Ms,
  };
});

await runCase('c08_03_worker_lifecycle_cancellation_version_switch_and_session_reuse', async () => {
  const pack500 = JSON.parse(readFileSync(path.resolve('fixtures/c03_synthetic_scale_pack.json'), 'utf8')).graphPack;
  const g1 = new RailGraph(pack500);
  const g2 = new RailGraph(pack500);
  const st = g1.snapshot().stations.map((s) => s.id);

  // Find a guaranteed ok pair
  let validReq = null;
  for (let i = 0; i < st.length - 4; i++) {
    const r = mkReq(g1, `wk-ok-${i}`, [st[i], st[i + 3]], 'time', 'electric');
    const direct = await findRoute(g1, r);
    if (direct.ok) { validReq = r; break; }
  }
  assert.ok(validReq, 'Expected at least one connected electric pair on grid_500');

  // 1. Default strict per-query mode
  const spawnedPerQuery = [];
  const strictClient = new RoutingClient(() => {
    const p = createNodeWorkerPort();
    spawnedPerQuery.push(p);
    return p;
  }, 30000);
  strictClient.activate(g1);
  const firstRes = await strictClient.route(validReq);
  assert.equal(firstRes.ok, true);
  assert.equal(spawnedPerQuery.length, 1);

  // Cancel test
  const pendingCancel = strictClient.route({ ...validReq, routeId: 'cancel-probe' });
  strictClient.cancel();
  const cancelRes = await pendingCancel;
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.code, 'CANCELLED');

  // Reactivating new RailGraph with same declared hash invalidates cache
  strictClient.activate(g2);
  const afterSwitchRes = await strictClient.route({ ...validReq, routeId: 'after-switch' });
  assert.equal(afterSwitchRes.ok, true);
  strictClient.dispose();

  // 2. Persistent session mode (reuseWorker: true) avoids 20MB JSON re-transfer & thread spawn per query
  let sessionSpawns = 0;
  const sessionClient = new RoutingClient(() => {
    sessionSpawns++;
    return createNodeWorkerPort();
  }, 30000, { reuseWorker: true });
  sessionClient.activate(g1);

  const tWarm0 = performance.now();
  const s1 = await sessionClient.route(validReq);
  const firstSessionMs = Math.round((performance.now() - tWarm0) * 100) / 100;
  assert.equal(s1.ok, true);

  const reqDifferentStop = mkReq(g1, 'wk-s2', [validReq.stopIds[1], validReq.stopIds[0]], 'distance', 'electric');
  const tQ2 = performance.now();
  const s2 = await sessionClient.route(reqDifferentStop);
  const secondCachedGraphQueryMs = Math.round((performance.now() - tQ2) * 100) / 100;
  assert.equal(s2.ok || s2.code === 'NO_ROUTE', true);
  assert.equal(sessionSpawns, 1, 'Expected persistent worker session to spawn only once');
  sessionClient.dispose();

  return { firstSessionMs, secondCachedGraphQueryMs, persistentSessionSpawns: sessionSpawns };
});

await runCase('c08_04_memory_mount_unmount_cache_eviction_and_listener_cleanup', async () => {
  const pack500 = JSON.parse(readFileSync(path.resolve('fixtures/c03_synthetic_scale_pack.json'), 'utf8')).graphPack;
  const g500 = new RailGraph(pack500);
  const spatial = new RailSpatialIndex(g500);

  // Verify mount/unmount renderer lifecycle disposes listeners and clears internal state cleanly across 20 cycles
  const mockManifests = JSON.parse(readFileSync(path.resolve('fixtures/c04_synthetic_graph_bundle.json'), 'utf8'));
  const fakeTileManifest = {
    schemaVersion: 1,
    regionId: g500.regionId,
    tilesSha256: mockManifests.regionManifest.tilesSha256,
    styleVersion: 'c04-rail-style-v1',
    minZoom: 5,
    maxZoom: 16,
    bounds: [85.0, 21.0, 87.5, 23.5],
    attribution: 'Synthetic QA',
    vectorLayers: ['water', 'waterway', 'landuse', 'transportation', 'place', 'poi_rail'],
  };
  const fakeRegionManifest = { ...mockManifests.regionManifest, regionId: g500.regionId, id: g500.regionId, graphSha256: g500.graphSha256, stationCount: g500.stationCount, edgeCount: g500.edgeCount };

  // Build valid minimal C04 bundle pair using existing verified C04 fixtures for renderer lifecycle stress
  const c04Graph = new RailGraph(mockManifests.graphPack);
  const c04Spatial = new RailSpatialIndex(c04Graph);

  let removedCount = 0;
  let canvasListenerCount = 0;
  const setDataCounts = new Map();
  let mapListenersCount = 0;

  class MockMapLibreMap {
    #listeners = new Map();
    #sources = new Map();
    #canvas = {
      addEventListener() { canvasListenerCount++; },
    };
    constructor() {
      for (const s of ['c03-rail-network', 'c03-stations', 'c03-junctions', 'c03-route-preview', 'c03-company-routes', 'c03-route-selected', 'c03-company-yards', 'c03-station-selected', 'c03-feedback', 'c03-trains', 'c03-train-selected']) {
        this.#sources.set(s, {
          setData: () => { setDataCounts.set(s, (setDataCounts.get(s) ?? 0) + 1); },
        });
      }
      queueMicrotask(() => this.#emit('load', {}));
    }
    #emit(type, ev) { for (const fn of this.#listeners.get(type) ?? []) fn(ev); }
    on(type, arg2, arg3) {
      const fn = typeof arg2 === 'function' ? arg2 : arg3;
      const arr = this.#listeners.get(type) ?? [];
      arr.push(fn);
      this.#listeners.set(type, arr);
      mapListenersCount++;
    }
    once(type, fn) { this.on(type, fn); }
    getSource(id) { return this.#sources.get(id); }
    getLayer() { return {}; }
    setLayoutProperty() {}
    getBounds() { return { getWest: () => 85.9, getSouth: () => 21.9, getEast: () => 86.2, getNorth: () => 22.2 }; }
    getZoom() { return 11; }
    getCenter() { return { lng: 86.05, lat: 22.05 }; }
    getBearing() { return 0; }
    getPitch() { return 0; }
    jumpTo() {}
    easeTo() {}
    zoomIn() {}
    zoomOut() {}
    resize() {}
    getCanvas() { return this.#canvas; }
    remove() { removedCount++; this.#listeners.clear(); this.#sources.clear(); }
    triggerMoveEnd() { this.#emit('moveend', {}); }
  }

  let latestMock = null;
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      getContext: (kind) => (kind === 'webgl2' || kind === 'webgl' ? {} : null),
    }),
  };
  try {
    for (let i = 0; i < 20; i++) {
      const r = new RailwayMapRenderer({
        container: {},
        maplibregl: {
          Map: class extends MockMapLibreMap {
            constructor() {
              super();
              latestMock = this;
            }
          },
        },
        graph: c04Graph,
        spatialIndex: c04Spatial,
        regionManifest: mockManifests.regionManifest,
        tileManifest: mockManifests.tileBuildManifest,
        pmtilesSourceUrl: 'pmtiles://synthetic',
        spriteUrl: 'http://127.0.0.1:4100/assets/sprites/railway-sprites',
        glyphsUrl: 'offlinefont://{fontstack}/{range}.pbf',
        allowedOrigin: 'http://127.0.0.1:4100',
        allowedArchiveIds: new Set(['synthetic']),
        boundaryContract: DEFAULT_UNACQUIRED_BOUNDARY_CONTRACT,
      });
      const st = await r.waitUntilReady(2000);
      assert.equal(st, 'READY');

      // Selecting only station must NOT churn unrelated company routes/yards/trains
      const prevRoutesUpdates = setDataCounts.get('c03-company-routes') ?? 0;
      const prevTrainsUpdates = setDataCounts.get('c03-trains') ?? 0;
      r.selectStation(c04Graph.snapshot().stations[0].id);
      assert.equal(setDataCounts.get('c03-company-routes') ?? 0, prevRoutesUpdates, 'selectStation should not churn c03-company-routes');
      assert.equal(setDataCounts.get('c03-trains') ?? 0, prevTrainsUpdates, 'selectStation should not churn c03-trains');

      // Stationary pan signature should skip redundant GeoJSON setData
      const prevNetUpdates = setDataCounts.get('c03-rail-network') ?? 0;
      latestMock.triggerMoveEnd();
      assert.equal(setDataCounts.get('c03-rail-network') ?? 0, prevNetUpdates, 'unchanged viewport signature should skip redundant setData');

      r.dispose();
      assert.equal(r.state, 'DISPOSED');
      r.selectStation(c04Graph.snapshot().stations[0].id); // post-dispose must no-op cleanly
    }
  } finally {
    if (hadDoc) globalThis.document = prevDoc;
    else delete globalThis.document;
  }
  assert.equal(removedCount, 20);

  // Measure controlled GC memory stability across 5 load/spatial cycles on 500 nodes
  const heapSamples = [];
  for (let c = 0; c < 5; c++) {
    const tmpG = new RailGraph(pack500);
    const tmpSp = new RailSpatialIndex(tmpG);
    tmpSp.queryMapLibreFeatures([85.9, 21.9, 86.2, 22.2], 9);
    global.gc?.();
    heapSamples.push(process.memoryUsage().heapUsed);
  }
  const heapGrowthBytes = Math.max(...heapSamples) - heapSamples[0];
  assert.ok(heapGrowthBytes < 150 * 1024 * 1024, `Retained heap growth ${heapGrowthBytes} exceeded 150 MB`);
  void spatial;
  void fakeTileManifest;
  void fakeRegionManifest;

  return { mountUnmountCycles: 20, mapRemoveCalls: removedCount, mapListenersRegisteredTotal: mapListenersCount, heapGrowthMb: Math.round((heapGrowthBytes / 1048576) * 100) / 100 };
});

await runCase('c08_05_storage_gc_quota_recovery_and_opfs_evidence', async () => {
  const idxJson = JSON.parse(readFileSync(path.resolve('fixtures/c05_regions/trusted_region_index.json'), 'utf8'));
  const auth = decodeTrustedRegionAuthority(idxJson.authority);
  const loadRegionSource = (slug) => {
    const base = path.resolve('fixtures/c05_regions', slug);
    const envelope = JSON.parse(readFileSync(path.join(base, 'package_envelope.json'), 'utf8'));
    return {
      envelope,
      async getEntryBytes(rel) {
        return new Uint8Array(readFileSync(path.join(base, rel)));
      },
    };
  };
  const srcV1 = loadRegionSource('in_east_c05_v1');
  const srcV2 = loadRegionSource('in_east_c05_v2');

  const backend = new MemoryRegionStorageBackend({ totalQuotaBytes: 128 * 1024 * 1024 });
  const mgr = new RegionInstallationManager({
    backend,
    authority: auth,
    expectedStyleVersion: 'c04-rail-style-v1',
    safetyReserveBytes: 512 * 1024,
  });

  const i1 = await mgr.installPackage(srcV1, { activateImmediately: true });
  assert.equal(i1.ok, true);
  const s2 = await mgr.installPackage(srcV2, { activateImmediately: false });
  assert.equal(s2.ok, true);
  assert.equal(s2.finalState, 'READY_FOR_ACTIVATION');
  const a2 = await mgr.activateRetainedVersion(s2.versionKey);
  assert.equal(a2.ok, true);
  // V1 is mandatory rollback -> protected from deletion
  const gcProtected = await mgr.removeUnusedVersion(i1.versionKey);
  assert.equal(gcProtected.ok, false);
  // Pin V1 explicitly, unpin V1, then verify rollback + protection works
  await mgr.pinVersionReference(i1.versionKey, 'activeRoutes', 'r-keep');
  const rb = await mgr.rollbackRegion('in-east-c05');
  assert.equal(rb.ok, true);
  await mgr.unpinVersionReference(i1.versionKey, 'activeRoutes', 'r-keep');

  // Low storage preflight fails closed
  const lowBackend = new MemoryRegionStorageBackend({ totalQuotaBytes: 4096 });
  const lowMgr = new RegionInstallationManager({
    backend: lowBackend,
    authority: auth,
    expectedStyleVersion: 'c04-rail-style-v1',
    safetyReserveBytes: 512 * 1024,
  });
  const lowRes = await lowMgr.installPackage(srcV1, { activateImmediately: true });
  assert.equal(lowRes.ok, false);
  assert.ok((lowRes.preflight.reason || '').includes('INSUFFICIENT_STORAGE_QUOTA'));

  await backend.close();
  await lowBackend.close();

  const browserReport = JSON.parse(readFileSync(path.resolve('C08_OPTIMIZED_BROWSER.json'), 'utf8'));
  assert.equal(browserReport.opfsIndexedDbStorage.binaryStoreMode, 'opfs');
  assert.equal(browserReport.opfsIndexedDbStorage.physicalDeviceVerified, false);

  return {
    mandatoryRollbackProtected: !gcProtected.ok,
    rollbackOk: rb.ok,
    lowStoragePreflightRejected: !lowRes.ok,
    browserOpfsMode: browserReport.opfsIndexedDbStorage.binaryStoreMode,
  };
});

await runCase('c08_06_browser_webgl_separation_and_android_honesty', async () => {
  const bOpt = JSON.parse(readFileSync(path.resolve('C08_OPTIMIZED_BROWSER.json'), 'utf8'));
  assert.equal(bOpt.actualC08MobileAcceptanceClaimed, false);
  assert.equal(bOpt.realPbfProcessed, false);

  const sw = bOpt.environments.swiftshaderSoftware;
  const d3d = bOpt.environments.angleD3d11GpuProbe;
  assert.equal(sw.gpuInfo.isSoftwareSwiftShader, true);
  assert.equal(sw.externalNetworkAttemptsBlocked, 0);
  assert.equal(sw.pageErrorsCount, 0);
  assert.equal(d3d.gpuInfo.isSoftwareSwiftShader, false);
  assert.equal(d3d.externalNetworkAttemptsBlocked, 0);
  assert.equal(d3d.pageErrorsCount, 0);
  assert.ok(d3d.continuousPan.sustainedAvgFps >= 30);
  assert.ok(d3d.coupledTrainRender.sustainedAvgFps >= 30);

  const adbProbe = JSON.parse(readFileSync(path.resolve('C08_ANDROID_LIVE_PROBE.json'), 'utf8'));
  assert.equal(adbProbe.status, 'BLOCKED');
  assert.equal(adbProbe.actualC08MobileAcceptanceClaimed, false);

  return {
    swiftshaderPanFps: sw.continuousPan.sustainedAvgFps,
    swiftshaderZoomFps: sw.continuousZoom.sustainedAvgFps,
    d3d11PanFps: d3d.continuousPan.sustainedAvgFps,
    d3d11CoupledFps: d3d.coupledTrainRender.sustainedAvgFps,
    androidPhysicalDeviceStatus: adbProbe.status,
  };
});

const failed = results.filter((r) => !r.passed).length;
const out = {
  suite: 'c08_performance_and_lifecycle',
  nodeVersion: process.version,
  total: results.length,
  passed: results.length - failed,
  failed,
  realPbfProcessed: false,
  actualC08MobileAcceptanceClaimed: false,
  results,
};
writeFileSync(path.resolve('C08_TEST_OUTPUT.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
if (failed > 0) process.exit(1);
