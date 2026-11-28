# Railway CEO — C08 Performance Benchmarking, Optimization & Android Readiness (`R20`, `MR-009`, `MR-012`, `MR-011`)

- **Coordinator Checkpoint Baseline:** `13081aacaac1cd5ad14fd6b46aedaa6227dcabab` (`feat/railway-manager-v5`, PR `#2`)
- **Execution Mode:** Production-first synthetic preparation & optimization
- **Truthfulness Flags:** `syntheticOnly: true`, `realPbfProcessed: false`, `realRouteComparisonsCompleted: 0`, `releaseAllowed: false`, `actualC08MobileAcceptanceClaimed: false`

## Quick Results Summary (Windows Desktop + Browser WebGL2 + ADB Probe)

| Benchmark / Suite | Baseline | Optimized | Target | Status |
|---|---:|---:|---:|---|
| C03 Historical 500-node Route `p95` | `478.074 ms` | **`10.132 ms`** (`47.18x`) | `<= 300 ms` | **PASS** |
| Scaled 100-node (`grid_100`, `0.34 MiB`) Cold `p95` | `102.652 ms` | **`4.164 ms`** (`24.65x`) | `<= 300 ms` | **PASS** |
| Scaled 500-node (`grid_500`, `1.79 MiB`) Cold `p95` | `717.218 ms` | **`8.667 ms`** (`82.75x`) | `<= 300 ms` | **PASS** |
| Scaled 1000-node (`grid_1000`, `3.74 MiB`) Cold `p95` | `1,828.787 ms` | **`23.366 ms`** (`78.27x`) | `<= 300 ms` | **PASS** |
| Scaled 2000-node (`grid_2000`, `7.58 MiB`) Cold `p95` | `3,481.219 ms` | **`48.613 ms`** (`71.61x`) | `<= 300 ms` | **PASS** |
| Scaled 5000-node (`grid_5000`, `19.14 MiB`) Cold `p95` | `3,639.846 ms` | **`56.849 ms`** (`64.03x`) | `<= 300 ms` | **PASS** |
| Persistent Worker Cached-Graph Query (`grid_500`) | `—` | **`4.53 ms` / `6.25 ms`** | `<= 300 ms` | **PASS** |
| Golden Route Oracle Equivalence (`291` cases) | `291 captured` | **`291/291` exact (`0` diffs)** | `100%` | **PASS** |
| MapLibre Viewport Build `p95` (`grid_500`) | `1.957 ms` | **`0.678 ms`** (`2.89x`) | `—` | **PASS** |
| Chromium SwiftShader Software WebGL2 Pan | `27.0 FPS` | **`32.3 FPS`** | `>= 30 FPS` | **PASS (Pan)** |
| Chromium SwiftShader Software WebGL2 Zoom / Coupled | `26.7 / 23.1 FPS` | **`27.1 / 23.3 FPS`** | `>= 30 FPS` | **FAIL (CPU SwiftShader Bound)** |
| Chromium ANGLE D3D11 Hardware GPU (`AMD Radeon`) | `60.0 / 61.1 FPS` | **`60.0–61.0 FPS`** (`0` drops) | `>= 30 FPS` | **PASS (Desktop GPU)** |
| Browser Incremental JS Heap (`SwiftShader / D3D11`) | `20.11 / 26.71 MiB` | **`5.19 / 14.95 MiB`** | `<= 150 MiB` | **PASS** |
| Controlled Mount/Unmount Lifecycle Heap Growth | `—` | **`0.06 MiB` (20 cycles)** | `<= 150 MiB` | **PASS** |
| Strict `tsc --noEmit --strict` | `4` errors | **`0` errors** | `0` errors | **PASS** |
| Physical Android Device Benchmark (`adb devices -l`) | `0` devices | **`BLOCKED`** (`0` devices, `android/` absent) | Physical device | **BLOCKED / NOT_RUN** |

## Verification Commands

```powershell
# C08 Suite & Lifecycle
node --experimental-transform-types --expose-gc test_c08_performance_and_lifecycle.mjs

# Reproducible Benchmarks
node --experimental-transform-types --expose-gc c08_benchmark_runner.mjs --mode optimized
node c08_browser_benchmark.mjs --mode optimized

# Physical Android Probe (fails closed when no physical device is connected)
powershell -ExecutionPolicy Bypass -File ./android_benchmark_harness.ps1 -OutJson C08_ANDROID_LIVE_PROBE.json

# Full Preserved Regressions
python -I test_c02_prefilter_synthetic.py
python -I test_c02_pipeline_synthetic.py
python -I test_c03_topology_and_stations.py
node --experimental-transform-types _run_upstream_cases.mjs
node --experimental-transform-types verify_downstream_graphpack.mjs fixtures/c03_synthetic_scale_pack.json
node --experimental-transform-types test_c03_runtime_ts.mjs
node --experimental-transform-types test_c04_contracts_and_tiles.mjs
node --experimental-transform-types test_c05_packages_install_and_portals.mjs
node --experimental-transform-types test_c06_strict_oracle.mjs
node --experimental-transform-types test_c07_calibration.mjs
node --experimental-transform-types test_c04_browser_webgl.mjs
node --experimental-transform-types test_c05_browser_persistence.mjs
```
