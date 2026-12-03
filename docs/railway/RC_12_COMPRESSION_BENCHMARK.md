# RC-12: fixed-journey clock-compression benchmark

Measured with `tests/railway-rc12-compression-benchmark.test.ts` against the private V6 starter-v2 controller using the provisional corridor map, Easy game inputs, the same diesel starter (`rc-dp-01`) and fixed seed 20261130. For each route, reset to the exact same post-departure state and change only the test clock's seconds-per-wall-second rate. The 300× and 180× rates come from the existing Easy and Realism registry; 120× is a comparison input, not a policy decision. This isolates compression: 180× here does not imply production Realism fees, dynamics or journeys were compared.

The timestamp generator supplies 5,000 ms wall and monotonic increments to `observeClock`, then drains the real `runCatchupBatch` function used by the durable catch-up path. An independent uncompressed controller advances directly to the movement plan's arrival second and settles there. At every rate the batch's terminal tick, arrival second, distance and terminal posting match that authoritative result. The benchmark reopens the validated domain snapshot after the settlement and applies another tick without a duplicate. No credit is discarded. This is a simulation-timestamp benchmark using provisional data. It does **not** measure CPU/runtime latency, browser rendering, Android device timing, scientifically calibrated physics, real track distance, hardware power consumption or save authentication.

| Fixed provisional service | Canonical simulation time | 300×: first settled wall tick | 180×: first settled wall tick | 120×: first settled wall tick |
|---|---:|---:|---:|---:|
| CSMT–Pune, 192 km | 6,329 s | 25 s | 40 s | 55 s |
| Howrah–DDU (via chord), 674 km | 22,869 s | 80 s | 130 s | 195 s |
| New Delhi–DDU (via Prayagraj), 783 km | 26,708 s | 90 s | 150 s | 225 s |

The last-column figures are observed synthetic ticks, not ideal arrivals. Each matches `ceil(simulation_seconds × 1000 / (rate × 5000)) × 5000` milliseconds; measured cadence-only offsets range from 0.973 s to 4.839 s. The benchmark does not introduce a gameplay timer, save/schema change or recalibrate the fixed 300×/180× production settings. Choosing new rates still requires owner-approved gameplay/economy calibration and actual physical device measurement.
