# F01/F02 actual Work execution — 30 November 2026

Verdict: partial remediation, NOT production accepted. F01 evidence gaps and F02 scale/lifetime work remain open; F04–F12 cannot gain dependent acceptance. F03 missing inputs are reconciled separately. This supersedes stale snapshot statements only within the measured scope below.

## Source and recovery

- Remote PR4 basis: d2017137f8fc9c794c46029d0608c7247f4096d4, open/draft, stacked on protected PR3. Local implementation: 74ab61e57d9322c19c72a77b62293a16ceae8812. Main remains d1df0059a440b56daba447575a6af43d39a8a574; PR3 remains 020c58ef6fe5056124bee3b2f877c740588b05c6.
- Uploaded handoff extracted safely. 55 manifest entries and all 49 declared payload identities matched. Full CRC verification of 40 archives including nested archives passed. V4 has 3059 regular files and SHA256 ebd171202005b8a680540c7f9add297298feb69ea11acc1b36f5c86c46b9f4ea; V5 has 15 regular files and SHA256 ba177fb4ecbc7247696459e4794fec878adf2c0f0b6ebc07903339653376e41d. Standalone originals equal their nested copies. Paired V4/V5 task, economy and gameplay CSV bytes match.
- Additional private source recovery found Train_Manager.zip (100028042 bytes, SHA256 363d9e1ef8ff246af9f28fe15189e791666b36e45088c9c3c5a151b384a9960f). Its one APK is 100027910 bytes, SHA256 4d374cb737bf5d0860cb9d832546993980b9a71d2948351b4bcae98d3084023e. APK CRC passed; all 1639 V4 raw extracted files match its members byte-for-byte. It was inspected as data only, not executed, copied to product, or publicly distributed. This recovers the client binary, not the original remote backend.
- All 23 private reference screenshots were recovered as WebP, each 702x1536. Original JPEG hashes from INPUT_MANIFEST.json remain unverified; dimensions and filenames do not establish encoded-byte identity. Draft train art remains unapproved.
- Fetched both historical synthetic test commits. Independently recomputed all 564 source-hash rows across eight supplied CI manifests: 564 matches, zero mismatches. Historical runner binaries were not recovered, so their reported executable hashes are not independently reverified. Current local Node and launched Chromium executables were independently rehashed and matched captured identities.

## Existing CI failures reconciled

| Job | Actual result |
|---|---|
| C40 141713343074 / run 46379014709, 100 trains | fleetHistory decoder capacity failure, not a timeout in this run. |
| C40 141713345798, 1000 trains | TestTimeoutError at unchanged 900000 ms. |
| C40 141713343930, 10000 trains | TestTimeoutError at unchanged 900000 ms. Earlier cancellation records remain historical cancellations. |
| R47 141713342832 / run 46379014773 | Maven dependency HTTP 429 failures before package acceptance; no artifact. |
| Protected PR3 R50 141152747442 / run 46200937223 | Scaled fleet/long-horizon test timed out at 900000 ms. No protected branch modification. |

Raw retrieved logs and supplied failure artifacts are preserved in private execution evidence. The original head had 19 successful workflows and two failed workflows. No fresh CI result is inferred for unpushed local work.

## Implementation

- Exact immutable-input accounting projections share one complete validated replay/timeline. Every accounting book and each source identity, including catalog and optional market/equity/routes, participates in the cache. Null and absent inputs are distinct. Mutable/shallow-frozen/foreign inputs still take full validation; failures are evicted. Outputs remain deeply frozen; no imported checkpoint, persisted cache, HMAC shortcut, accounting reducer change, or history truncation.
- Operating read projections are reused only for deeply immutable, fully validated inputs and the exact catalog. Append paths retain a fresh replay workspace. Availability time/ownership rules remain enforced. Financial-boundary results are reused for exact internal frozen scheduler states, and failed projections are discarded.
- Fixed the stress fixture's hardcoded 100-record fleet history: a one-trip workload needs one dispatch and one closure per train. It now uses the existing bounded configuration for exactly 2*N records. Production limits and all 900000 ms test deadlines remain unchanged. Repeated/lifetime operation beyond that finite fixture remains unaccepted.
- Playwright 1.51.1 and transitive integrity are in the root npm lock; R50 uses npm ci rather than an unrecorded no-save install. Current tools and complete selected source paths (including domain schemas) are hashed by capture-environment.mjs.
- QA-only worker user-timing spans and Chromium tracing capture rebuild, execute, persistence and inner domain stages. Trace output is reset per run. The production build does not install the QA observer. Browser CPU sampling is statistical; exclusive CPU/RSS per JavaScript function is not established.

## Actual local verification

Before the patch: npm ci, build/typecheck and all 1668 tests passed. The separate 100-train baseline reproduced the fleetHistory error at 166651.603301 ms; failed evidence is retained.

On implementation commit 74ab61e: clean npm ci, build/typecheck and 1672/1672 tests in 69 suites passed. Four added regressions cover immutable-cache identity, concurrent reuse, failed validation retry, optional null sources, cold replay equivalence, tampered/mutable sources, operating availability, and frozen outputs. The ordinary unit count includes the existing gated C40 placeholder and does not substitute for actual fleet runs.

Actual 100-train production-authority workload on synthetic data:

| Event budget | Settlements | Elapsed ms | Quote ms | Bulk dispatch ms | Sampled process RSS bytes |
|---|---:|---:|---:|---:|---:|
| 256 | 100 | 218574.919745 | 237.192133 | 61047.413328 | 354709504 |
| 1024 | 100 | 204455.159277 | 128.633224 | 54916.152506 | 358354944 |

Both checksums: 436ba236b8bd86f0d46e25b96f6eec9df8486439d20494963042ed552c518bfc. Metrics match, reservations are released, and duplicate settlement/reload checks pass. Complete two-partition test: 423.41 seconds, exit 0. This is a measured 100-train synthetic result, not physical-device or real-geography acceptance.

Actual 1000-train test on the same source: exit 1, TestTimeoutError at the unchanged 900000 ms limit (900.40 s test duration). All 1000 quotes completed; bulk dispatch did not finish, and partition 1024 never started. Last profile at 899791.032728 ms: 1760 completed accounting replays, 772953.592461 ms inclusive replay wall time, 738236062 user CPU microseconds, 32007914 system CPU microseconds, sampled replay RSS peak 452988928 bytes; 110 aggregate verifications and one active bulk call. No completed fleet result or settlement acceptance is inferred. The current patch does not solve authoritative 1000-train scalability. The 10000 tier was not redundantly rerun locally while the known domain capacity architecture remains unimplemented; its historical timeout is preserved and its final acceptance stays open.

Current Chromium R50: 8 trains settled, 32 journal entries, 7 of 8 competing writers rejected, offline reload and corrupt-active/mirror recovery passed, idempotency at journal limit passed, zero external requests. Checksum ad7d0a82c07b3dc615447315fe923c5fa7dea885b47776120da80a9af181e5da. This is not >50000-request durability proof.

Per-stage Node profiles retain counts, active/unfinished calls, inclusive process CPU, wall total/min/max and endpoint RSS/heap. Worker trace summaries retain thread identities and wall latency distributions. Nested/concurrent spans overlap and must not be added. Local Node is v24.22.3; historical CI used v22.23.5. Tests shared host resources; these observations do not establish isolated hardware or physical 1x budgets.

## Unresolved work and acceptance gates

- F01: historical binary byte verification and exclusive browser inner-function CPU/RSS remain unproved. Worker spans, source-manifest rehashing, clean local checkout/build, and committed browser lock are now evidenced.
- F02: 1000/10000 fleet acceptance, authenticated lossless domain checkpoints/incremental history, quote churn and consumed identity, key replacement/CAS/migration/near-limit export, wake coalescing/unknown commit recovery, >50000 actual durable requests and separate physical 1x remain unresolved. The 10000-entry accounting/liquidity/operations histories cannot support 10000 acquisitions plus subsequent transactions merely by fixing the fixture (FA-011). Do not raise caps or discard evidence to claim acceptance.
- F03: existing rights, approved policies, roster/art/identity, geography screening and physical inputs remain as documented in F03_WORK_INPUT_RECONCILIATION.md. The private raw PBF is not available or approved for this environment.
- F04–F12: original dependencies and linked IDs remain in F01_F12_WORK_STATUS.json; no downstream acceptance, N/A or R54 PASS was manufactured.
- All 437 original master IDs/statuses/acceptance strings are retained. The ledger now contains 439 rows with FA-010 and FA-011 appended. All original 185 deferred records retain their statuses (118 open, 67 closed).

## Remote write boundary and resume

Automatic approval review rejected pushing the tested implementation to PR4, classifying it as remote publication without explicit owner authorization. No alternative write route was attempted. The remote PR4 head was reread and remains d2017137f8fc9c794c46029d0608c7247f4096d4. Main and PR3 remain unchanged. No merge, public deployment or production signing was performed.

Resume command: **RESUME RAILWAY CEO F02 from this local checkpoint; read F01_F02_WORK_EXECUTION.md and F01_F12_WORK_STATUS.json, refresh PR4 and preserve all failures. Finish authoritative scale/lifetime architecture and original 100/1000/10000 plus >50000-request acceptance before dependent batches. Obtain explicit push authorization before mutating the public remote. No signing, merging or publication.**


## Authorized development continuation — 30 November 2026

Owner explicitly authorized tested development-branch commits and pushes, preserving main and PR3. The earlier write restriction above is historical. Terminal Git has no push credentials. The connected GitHub API created commit 4d3563624c26f71f801b80a82199dc99d831066e with exactly local 74ab61e's tree (3532503b0547a0155919bab4c38429bed956180d), followed by c1ca806ff5dd73628a7fc9c94a420b8a68405592 with exactly local 607b578's tree (8ca3e062c778e103c0774ad3683136e77a076bd4). API author/date metadata differ, so these are source-equivalent commits, not preservation of the original commit object on GitHub. Both local commits remain available. Expected-head fast-forward publication succeeded; PR4 draft/open/unmerged and protected refs were reread.

Further implementation now adds scalar liquidity summaries instead of copying full histories per accounting row; exact canonical evidence reuse for fully validated replays; batched historical hash checks (all awaited, no acceptance before validation); first-match source indexes; transactional current-key verification for publish/recover; committed request reconciliation after a lost worker reply; bounded quote retirement with legacy-array migration and consumed terms retained by authoritative receipts; and archive validation reuse only for immutable verified bytes, with all referenced archive rows read again on every load.

Authentication decoding now rejects malformed UTF-16 wire strings that TextEncoder would silently alias to replacement characters. Valid JSON encoding remains unchanged. New regression verifies the HMAC alias rejection. A bounded R47 dependency retry handles only recognized Maven HTTP 429 failures (three attempts, unchanged exit failure otherwise). Root Playwright is now locked at 1.56.1 and workflows use that lock. The previous c1ca806 release audit actually failed on the old high-severity Playwright advisory; after the fix local npm audit reports zero vulnerabilities. New remote CI remains required.

Measured verification: build/typecheck PASS, 1680 tests in 72 suites PASS. Current real Chromium R50 passes all three authentication-key replacement races without changing the head, lost-commit-reply reconciliation with exactly one revision/journal increase, no-commit failure rejection unchanged, stale writer rejection and mirror repair. R39 browser regression passes including warm-cache archive corruption detection and same-head repair. The improved intermediate 100-train 256/1024 workload completed in 209.68s with the same checksum 436ba236b8bd86f0d46e25b96f6eec9df8486439d20494963042ed552c518bfc. A summary-only 1000-train run still timed out at 900000ms; a separate obsolete intermediate run was cancelled after a source change. Neither is final acceptance.

The new real IndexedDB lifetime runner executed 1014 actual commands in its 1000-main-request pilot, including quote churn, dispatch, settlement, an authenticated archive checkpoint, archived request replay, conflicting payload rejection, warm archive corruption detection and exact same-head recovery. It does not seed fake request rows. The final >50000 run is pending at this checkpoint. All 439 master rows and all 185 deferred records remain intact. FA-011 lossless domain history architecture, authoritative 1000/10000 completion, near-limit import/export, remaining F01 evidence and dependent acceptance remain OPEN. These code optimizations do not constitute authenticated domain checkpointing or full F02 acceptance.


### Authenticated incremental continuation checkpoint

Added private forkable liquidity workspaces and bounded accounting continuations. Every input source is independently decoded. Exact canonical accounting history, opening policy and catalog identity bind the prefix. An unchanged complete source key can reuse it; changed sources can do so only when the explicit read set for every supported historical action is unchanged. The supported branches are acquire/buy/reserve/settle/advance/borrow/repay/reclassify/reverse. Other action histories fall back to complete cold replay. Reserve read sets bind dispatch time, original revenue terms and binding, allocation and plan evidence; settlement read sets bind complete trip/revenue/energy closure and operating evidence. All final reconciliation checks run again against the current sources. Candidate forks clone mutable state; a failure cannot poison a prior checkpoint or sibling. No imported projection, persisted cache, caller revision or supplied hash establishes this trust.

Differential verification compares successful sibling candidates and reservation/settlement transitions against an independent cold catalog instance. Tampered history, changed referenced source and failed repayment candidates reject. Liquidity fork verification retains fractional interest, prior reservations, consumed IDs and failed-session poisoning. Build/typecheck and 1683/1683 tests pass. Chromium R50 passes with unchanged checksum ad7d0a82c07b3dc615447315fe923c5fa7dea885b47776120da80a9af181e5da, all key races reject unchanged and unknown commit recovery remains exactly once. This is actual process-local incremental replay, not the still-required persistent lossless domain checkpoint/migration format. The legacy 10000-entry domain history caps remain enforced.

Remote e7820046 CI: 20 workflows succeeded; C40 scale still running at readback. R47 Android run 46397204138 / job 141774129201 succeeded, including native prepare/audit and emulator acceptance. Downloaded artifact 15369785241, 1049972 bytes, independently SHA256 1198d0ad1ffddae7895f2bcac3cd0affeb816630bb86cfdc9d7c9a31870fb8d2 equals GitHub digest; archive CRC clean. gradle-attempts.json records first attempt exit 0 in 104287.611499ms, no 429 this run; the historical 429 remains a failure, and transient retry behavior is verified separately with child-process regression tests. Protected PR3's historical R50 timeout remains unchanged, not relabeled PASS.

## Final Session Continuity, F02 Scale & Playable Build Sync — 01 December 2026

### Commits & Scope on `feat/railway-c10-catalog-preparation` (PR #4)

1. **`79e5885`** (`perf(f01,f02,fa-011)`): Added `schemaVersion: 2` sliding-window domain compaction (`src/rail/domain-checkpoint.ts`, `DOMAIN_SEGMENT_SIZE=2048`, `DOMAIN_COMPACT_TRIGGER=8192`) with SHA-256 tamper rejection, incremental Merkle block cache (`src/rail/authenticated-state.ts`, `OBJ_BLOCK=64`), `directSeed` continuation, `CowIdxMap`, bounded 32-step `WeakRef` lineage trails across domain engines, and `tests/railway-f02-checkpoint.test.ts`.
2. **`596cce8c519d4164dc06ffcef1b730ddaae82639`** (`feat(railway): complete Indian playable scenarios, commerce/IPO/fares, C09 mobile UI, and private APK build pipeline`): Added the 18-model fictional Indian rolling stock catalog (`src/rail/catalog/fictional-indian-roster.ts`), 22-station / 32-corridor provisional India network (`src/rail/guest/private-indian-network.ts`), Easy & Realism playable scenarios (`src/rail/guest/private-indian-scenarios.ts`), `buy-train`, `sell-train`, `expand-yard`, `ipo-issue`, `ipo-trade`, and custom fares (`src/rail/dispatch/index.ts`, `src/rail/economy/{accounting,operations}.ts`, `src/rail/fleet/index.ts`), upgraded C09 navy/gold mobile UI, isolated `RAILWAY_PRIVATE_PLAY=1` entry (`private-play/`), `tools/private-play/*`, and `tests/railway-private-indian-balance.test.ts` (4 hubs x starters x modes + 200 seeded simulations). Production factory contracts (`release-rights.json`, `release-security.json`, `package-identity.json`, `release-index.json`, `release-art.json`), `main`, and PR #3 remained unmodified.
3. **Final Preservation & Portability Sync**: Refactored `tools/private-play/*` (`paths.mjs`, `render_remaining_3d.mjs`, `build_assets.py`, `finalize_manifest.mjs`, `verify_ui.mjs`, `build-apk.mjs`, `tools/private-play/README.md`) and `vite.railway.config.ts` to eliminate machine-specific hardcoded paths in favor of configurable env vars/CLI options, updated root/railway ledgers and documentation, and archived all private assets, drafts, evidence, and persistent state files into the private recovery archive outside Git.

### Actual Measured Verification Breakdown (`79e5885` / `596cce8c` / Portable Pipeline)

- **Locally verified**:
  - `npm test` (run prior to final 3-line non-logic `GuestShell.tsx` / `private-play/main.tsx` / `accounting.ts` polish): `74/74` files, `1,687/1,687` tests passed (`109.19s`).
  - `C40_FLEET_TIER=100`: PASSED in `7.44 s` (256/1024 checksum `17b03559c786babadbbe1986a76ada1d3a34fc6a0f1b4224196fbc8e910d83b9`).
  - `C40_FLEET_TIER=1000`: PASSED in `235.08 s` (`< 900,000 ms`, 256/1024 checksum `bcf205e6903196a60c908bd40242267169b8059ef638dd3f14b13b8107271ec9`).
  - On `596cce8c` + portable build scripts: `npm run typecheck`, `npm run build` (`railway-dist/`), `RAILWAY_PRIVATE_PLAY=1 vite build --config vite.railway.config.ts` (`railway-private-dist/`), `npm run audit:source`, `node tools/private-play/verify_ui.mjs` (`PRIVATE_PLAY_UI_QA PASS` across `390x844`, `702x1536`, `800x366`, zero page errors, zero external requests), and `node tools/private-play/build-apk.mjs` (`apksigner verify` debug APK `com.railwayceo.v5.play`) all PASSED.
  - Known Windows quirk preserved: `node scripts/railway-r46-art-audit.mjs` fails pre-existing git blob LF check on CRLF checkout of `tools/qa/r46/PreviewArt.tsx`.
- **Live GitHub Actions CI observed for `596cce8c`** (`2026-11-30T23:27:33Z`, 21 workflows):
  - **20 workflows PASSED (`success`)**: `C11 synthetic routing worker and quote acceptance`, `C31 bound difficulty research campaign`, `C43 unsigned factory contract`, `R39 durable railway IndexedDB acceptance`, `R40 Android WebView replay acceptance`, `R40 railway offline worker and replay acceptance`, `R41 seeded economy balance research`, `R43 railway fleet UI acceptance`, `R44 railway finance UI acceptance`, `R45 railway progression UI acceptance`, `R46 railway catalogue UI acceptance`, `R47 railway guest PWA acceptance`, `R47 separate Android guest acceptance`, `R49 integrated cross-browser gameplay QA`, `R50 railway durable stress acceptance`, `R50 railway synthetic regression and stress`, `R51 railway license and bundle audit`, `R53 isolated railway QA artifacts`, `Release dependency and license audit`, `Verify game`.
  - **1 workflow partially failed (`failure`)**: `C40 actual train fleet tiers` (run `46536791043`): `fleet (100)` PASSED (`16s`), `fleet (1000)` PASSED (`1m56s`), `fleet (10000)` (job `142264729316`) dispatched all `10,000/10,000` trains (`elapsedMs=1025835.29`, `heapUsed=1990396688 B`, `rss=3099656192 B`) and failed `F01_WORKLOAD_DEADLINE_EXCEEDED_900000MS` (`900,000 ms` threshold preserved unchanged).
- **Deferred / Blocked / Unapproved**:
  - Deferred by owner instruction: local `C40_FLEET_TIER=10000` retry, `F02_DURABLE_REQUESTS=50001`, and physical phone ADB install (`adb devices` had 0 connected devices).
  - Blocked externally (`F03`): `eastern-zone-261101.osm.pbf`, DST/SoI legal clearance, official India roster/rights/publisher/privacy inputs, Kokam/OSRD calibration inputs, physical-device 1x verification.
  - Production/store release still not approved (`R54 NOT_STARTED`; unsigned candidate factory unapproved; no production signing, merge, or Play Store release).

