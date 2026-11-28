# C08 — Performance & Optimization Architecture (`R20`, `MR-009`, `MR-012`, `MR-011`)

## 1. Execution Scope & Honesty Boundaries

- **Coordinator Checkpoint Baseline:** `13081aacaac1cd5ad14fd6b46aedaa6227dcabab` (`feat/railway-manager-v5`, PR `#2`)
- **Mode:** Production-first synthetic preparation and optimization (`syntheticOnly: true`, `realPbfProcessed: false`, `realRouteComparisonsCompleted: 0`, `releaseAllowed: false`, `actualC08MobileAcceptanceClaimed: false`)
- **Targets Under Test:**
  - `graphMaxSizeMb <= 50 MB`
  - `routeP95TargetMs <= 300 ms`
  - `mapMinFps >= 30 FPS`
  - `mapIncrementalMemoryMaxMb <= 150 MB`
  - `C40` large-scale multi-train (`100 / 1,000 / 10,000` trains) stress remains deferred to `C40` (`MR-011`).

## 2. Controlled Profiling Findings

Baseline phase profiling on the untouched 500-node synthetic network (`fixtures/c03_synthetic_scale_pack.json`) showed:
- `canonicalRequest` (25 calls): `1.534 ms`
- `profileHash + policyHash` (25 calls): `7.25 ms`
- `RailCompatibility` constructor (25 calls): `0.495 ms`
- `findRoute` search execution (25 calls): `4,453.778 ms` (`478.074 ms` p95)

Over `99.7%` of end-to-end routing time sat inside the inner Dijkstra expansion loop due to:
1. Per-expansion `JSON.stringify([node, nextStop, edgeId, modeKey, excludedPrefix])` and duplicate `JSON.stringify` inside `modeKey()`.
2. Full schema re-decoding (`transition(input)`), duplicate incoming-edge validation (`#edge(t.incoming)`), and `graph.turn()` ID regex re-validation (`this.edge(incoming); this.edge(outgoing)`) on every outgoing candidate turn inside `RailCompatibility.evaluateTurn()`.
3. Per-candidate `BigInt` ratio division allocations in `secondsForDistance()` / `checkedAdd()` (`src/domain/units.ts`).
4. Eager `RouteStep` object allocation on every explored candidate edge instead of reconstructing steps on the final winning label path.
5. `f.filter(...)` array allocations in Pareto dominance front updates and duplicate `canonicalizeGraphPack()` inside `verifyGraphPackSha256()`.

On map rendering and spatial indexing (`src/rail/spatial/index.ts`, `src/rail/map/renderer.ts`):
1. `RailwayMapRenderer.syncViewportLayers()` scanned all `snap.nodes` linearly per `moveend`, creating two `Set` objects per node to detect degree `>= 3` junctions.
2. `RailSpatialIndex.queryMapLibreFeatures()` re-simplified edge polylines and allocated fresh frozen GeoJSON feature trees on every pan/zoom frame.
3. `RailwayMapRenderer.syncDynamicOverlays()` re-uploaded all 7 GeoJSON sources even on single-selection changes (`selectStation`, `selectRoute`), and `syncTrainLayers()` reset `c03-train-selected` even with no train selected.

## 3. Bounded Optimizations Implemented

1. **Rational Arithmetic Fast Path (`src/domain/units.ts`):**
   - Added exact safe-integer arithmetic fast paths in `secondsForDistance`, `metresAtSpeed`, and `checkedAdd` preserving identical rounding (`floor`, `ceil`, `toward-zero`) and falling back to `BigInt` `roundRatio` cleanly for large ranges.
2. **Dense Graph Adjacency & Precomputed Junction Index (`src/rail/graph/index.ts`):**
   - Added internal `RailGraphFastIndex` via `WeakMap` (`getRailGraphFastIndex`) exposing dense `nodeIndexById`, `edgeFromIdx`/`edgeToIdx`, `outEdgeIndicesByNodeIdx`, integer-keyed `turnMapByInEdgeIdx`, and precomputed `junctions` (`degree >= 3`) without changing `RailGraph`'s immutable public contract.
3. **Cached Compatibility Evaluator (`src/rail/compatibility/index.ts`):**
   - Added `createFastCompatibilityEvaluator` sharing exact policy/profile rules with `RailCompatibility.evaluateEdge`/`evaluateTurn`, memoizing edge acceptance per `(edgeIdx, modeIdx)` without re-decoding schemas or re-checking already-validated incoming edges on every transition.
4. **Allocation-Light Dijkstra Loop (`src/rail/routing/index.ts`):**
   - Replaced `JSON.stringify` keys with collision-free 1-to-1 numeric keys (`(slot * 33 + nextStop) * 64 + modeIdx`) for non-exclusion search, in-place front dominance pruning, deferred `RouteStep` allocation on final path reconstruction, concurrent `Promise.all` hash checks without double canonicalization, and single-pass setup across `findRouteAlternatives`.
   - Kept `maxLabels`, `maxWork`, cancellation frequency, Pareto dominance, and tie-breaking semantics 100% identical (verified against 291/291 captured baseline golden routes with `0` discrepancies).
5. **Canonical SHA-256 Deduplication (`src/rail/topology/index.ts`):**
   - Eliminated duplicate `canonicalizeGraphPack()` inside `verifyGraphPackSha256()`.
6. **Worker Protocol Session Reuse Option (`src/worker/rail-routing.ts`):**
   - Preserved default per-query `RoutingClient` worker spawn/termination for strict isolation tests (`tests/railway-r09.worker-cases.ts`), while adding optional `{ reuseWorker: true }` (`route_cached`) so interactive apps avoid re-cloning and re-decoding the full `GraphSnapshot` on every route click (`6.25 ms` / `4.53 ms` vs `484.5 ms`).
7. **Spatial Feature Caching & Granular Overlay Updates (`src/rail/spatial/index.ts`, `src/rail/map/renderer.ts`):**
   - Indexed junctions directly in `QuadNode`, cached immutable station features and per-tolerance-tier simplified edge features in `RailSpatialIndex`, added viewport GeoJSON signature deduplication, split overlay dirtiness into independent groups, disabled `fadeDuration`, and verified clean `dispose()` cleanup across 20 mount/unmount cycles.
8. **Strict TypeScript Fixes (`tsc 6.0.3 --strict --noEmit`):**
   - Fixed `OfflineProtocolRegistrar.pmtilesProtocol.tile` type alignment (`src/rail/map/pmtiles-adapter.ts`), 4-tuple `decodeBBox` return type (`src/rail/map/contracts.ts` + `src/rail/map/renderer.ts`), `RoutingResult` import (`src/rail/regions/portals.ts`), and missing `type GraphEdge` import (`src/rail/topology/index.ts`).

## 4. Environment Separation & Android Readiness

- Desktop Node (`v24.10.0`), Chromium SwiftShader (`software WebGL2`), and Chromium ANGLE D3D11 (`AMD Radeon (TM) Graphics`) are benchmarked and reported separately (`C08_PERFORMANCE_ACCEPTANCE_MATRIX.json`).
- Physical Android device execution is currently `BLOCKED` / `NOT_RUN` (`NO_PHYSICAL_ANDROID_DEVICE_CONNECTED`; `android/` native project not generated). Android SDK emulators detected via `emulator -list-avds` are explicitly excluded from physical device acceptance. Reproducible physical-device capture is prepared in `android_benchmark_harness.ps1`.
