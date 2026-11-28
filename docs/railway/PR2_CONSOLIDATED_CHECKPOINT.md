# Railway CEO V5 — consolidated PR #2 checkpoint

Historical basis: `c17f2f745c2f4578e47566048dd457e367146fba`. PR #2 remains stacked draft, not a release candidate.

## Execution state
| C stage | R task | Preparation status | Actual acceptance | Evidence |
|---|---|---|---|---|
| C01 | R13 | BLOCKED; technical evidence retained | BLOCKED | [Review](C01_COMPLIANCE_PREFLIGHT.md) |
| C02 | R14 | ACCEPTED_IN_VERIFIED_SCOPE | NOT_STARTED | [Review](C01_C04_RECOVERY_CHECKPOINT.json) |
| C03 | R15 | ACCEPTED_IN_VERIFIED_SCOPE | NOT_STARTED | [Review](C03_SYNTHETIC_INDEPENDENT_REVIEW.json) |
| C04 | R18 | ACCEPTED_IN_VERIFIED_SCOPE | NOT_STARTED | [Review](C04_FIX_01_INDEPENDENT_REVIEW.json) |
| C05 | R19 | ACCEPTED_IN_VERIFIED_SCOPE | NOT_STARTED | [Review](C05_FIX_02_INDEPENDENT_REVIEW.json) |
| C06 | R16 | ACCEPTED_IN_VERIFIED_SCOPE | NOT_STARTED | [Review](C06_FIX_01_COORDINATOR_REVIEW.json) |
| C07 | R17 | ACCEPTED_IN_VERIFIED_SCOPE | NOT_STARTED | [Review](C07_FIX_02_COORDINATOR_REVIEW.json) |
| C08 | R20 | DESKTOP_ACCEPTED_IN_VERIFIED_SCOPE | NOT_STARTED | [Review](C08_COORDINATOR_REVIEW.json) |

Original R ledger: 14 PASS, 22 IMPLEMENTED_UNVERIFIED, 9 BLOCKED, 9 NOT_STARTED (54 including R54). Remaining C ledger: 43 IDs, 1 BLOCKED, 42 actual NOT_STARTED; synthetic readiness separate. All 60 MR and 88 historical DV entries retained. No cumulative summing of repeated tests.

## Historical snapshots and custody
| Snapshot | Historical tree | Verified source identities | Current omitted binary paths |
|---|---|---:|---:|
| verification/railway/c04-baseline | `e32763ca896ceee5c4ea687d5455718f0589e5e9` | 49/49 | 0 |
| verification/railway/c04-fix-01 | `9214f55538cbd8f44ac987b0ee0d4c452a9c80d7` | 50/50 | 0 |
| verification/railway/c05-region-install | `69f446eae0a57cd2604981900471b8df9d7d5d50` | 19/19 | 0 |
| verification/railway/c05-fix-01 | `f25632dd6274fbff2ab9b57efe2045185a339939` | 21/21 | 0 |
| verification/railway/c05-fix-02 | `6d016193a2882fba166dda8604dfcffe33ca2ba0` | 21/21 | 0 |
| verification/railway/c06-strict-oracle | `15ce13482bec85132f635a13bdeace2b65a72f86` | 21/21 | 0 |
| verification/railway/c06-fix-01 | `ea617c7f7ea30e83d70ad82cbe71cc1686cf0635` | 25/25 | 0 |
| verification/railway/c07-route-calibration | `a9108e8aca20789b62ce701b3891bb9e50759b24` | 33/33 | 1 |
| verification/railway/c07-fix-01 | `9a167ae5a5927f6ee1904bcdbba4969441d4debc` | 33/33 | 1 |
| verification/railway/c07-fix-02 | `a2b6fc386654cd8df5c7f550406b6437b25d2264` | 33/33 | 1 |
| verification/railway/c08-performance | `a98e3a44973d68d4e7309055365b65e6d182f6d4` | 46/46 | 4 |

351/351 historical source identities matched live manifest/tree before consolidation. Current branch retains 344 source blobs and all 11 unchanged historical manifests; seven exact opaque synthetic fixture paths removed from current tree in compliance with R02. Complete historical snapshot still recoverable at basis; original verified private ZIPs retained (20 Recovery Library entries observed, no fresh rehash). [Custody register](SYNTHETIC_ARTIFACT_CUSTODY.json) provides exact digests and local-only restore instructions. Do not treat intentional current-tree exclusions as corrupt historical archive. Historical Git objects are not erased.

## CI and source adoption
Historical exact-head CI 19/21 success; [audit job 1](https://github.com/S2zxx0zxx/Railway-Ceo-/actions/runs/46169578404/job/141054706643), [audit job 2](https://github.com/S2zxx0zxx/Railway-Ceo-/actions/runs/46169578323/job/141054706445) fail on seven tracked PBF/GZIP payload paths. No scanner bypass; fresh CI required. C08 optimized source is isolated: five modules differ from root and six are absent. C06/C07 root modules absent. Do not wholesale copy isolated workspace; retain single authority and perform scoped production adoption under later task and rights gates.

## Remaining gates
- C01: DST/self-certification applicability, approved civilian territory/screening, SoI and ODbL/R51; actual data local and private; no real route comparisons.
- C02–C05 actual extraction/topology/tiles/regions, actual metadata and physical storage acceptance remain pending.
- C06 live Java independent rerun pending; C07 137 scenarios and 123 genuine comparisons reported, five calibration differences (two frequency precision, two dual-mode duration, one reversal duration), tolerance approval and mandatory 100+ actual routes pending.
- C08: 393 independent regression checks, 291 reference keys visited without differences; Linux 5k mixed p95 28.97ms; reported Windows 56.849ms. 147 cold requests: 60 successes, 80 incompatible rejections, 7 SEARCH_LIMIT, 0 timeouts. Baseline not independently rerun; alternative count/first route only. Software zoom 27.1, combined 28.9, coupled 23.3 FPS below 30; desktop GPU 60 FPS reported. Strict tsc reported zero errors isolated; independent attempt timed out. Actual low-storage rejection passed, report flag C08-REPORT-QUOTA-CODE incorrect; mandatory rollback protected. True GC throughput, physical Android, browser/Java/Osmium independent live scope, root integration and C40 stress remain open.
- Existing R21–R53 historical code and status unchanged; original GP/E/UI contracts, all MR/DV, security/licensing, production identity, C40 and final package gates retained.

## Next authorized sequence
Read MASTER_RECOVERY_INDEX.md, STATE.md, OWNER_EXECUTION_PROTOCOL.md, REMAINING_IMPLEMENTATION_PLAN.md, REMAINING_IMPLEMENTATION_LEDGER.csv, EXECUTION_LEDGER.csv, DEFERRED_VERIFICATION.csv, PRE_R54_MASTER_ISSUE_REGISTER.md and RESOURCE_ADOPTION_LEDGER.csv. Reopen exact immutable V4/V5 source rows before C09. **START C09 — Source-policy and visual direction contract**, non-region-dependent preparation only on separate owner START. Owner approval required; no invented coefficients. C10–C43 original DAG, broad FIX IT and R54 HOLD. No real geography, signing, release or merge.
