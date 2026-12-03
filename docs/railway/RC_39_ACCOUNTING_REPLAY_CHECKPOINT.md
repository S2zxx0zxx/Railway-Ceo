# RC-39: exact internal accounting evidence path
**Scoped engineering checkpoint**, not 10,000-train acceptance or permission to merge. Parent is the RC-02/04/21 draft tranche. Runtime policy, financial postings, checksums, save formats and deadlines are not changed.

## Evidence and change
In [C40 first P0 CI, run 47092830570](https://github.com/S2zxx0zxx/Railway-Ceo-/actions/runs/47092830570), the 100/1,000 tiers succeeded. The 10,000-tier artifact recorded 14.439 s to all quotes, 1,224.511 s elapsed at the end of dispatch; the test then rejected the 900 s deadline before full terminal settlement or partition replay. Bulk dispatch itself was 1,210.065 s. Sampled process RSS reached approximately 3.98 GB. Inclusive overlapping profiler stages are not additive: `governance.eval.timeline` 566.869 s (20,003 calls), `accounting.canonicalEvidence` 379.527 s (10,003 calls), and `scheduler.historyHash` 239.332 s (20,000 calls). This is historical exact-workload evidence, not a new prediction.

The accounting read previously hashed the replay book and eight decoded sources even when the internal exact immutable replay seed was available; the replay already ignored these hash strings in the direct path. The narrow change checks the existing trusted-book marker and exact decoded source identities **after** existing source/catalog decoding and before whole-book structural hashing. It still constructs and validates the full view. Serialized, changed-source, foreign and unverifiable inputs take the original cold structural path. No caller flags grant trust; no persisted digest/signature/checksum scheme changes. Profiling now distinguishes decoder from canonical evidence work and counts the exact path.

New regressions verify discovery of the intended exact path, full timeline equality on cold JSON reopen, and the old source-evidence rejection when a changed but individually valid demand/price source is substituted. Focused TypeScript and 162 accounting, governance, dispatch, settlement, persistence and payroll tests passed.

## Remaining work
Take count and CPU/RSS profiles for 10,000 only on an isolated acceptance run once the size scaling warrants it. Do not raise deadline or make acceptance depend on a cosmetic code-path flag. If scheduler history hashing remains a limiting phase, test an internal structurally shared representation with unchanged canonical serialized outputs, exact event history and cold restore; do not skip archived proof or aggregate invariants. Physical-device acceptance and the broader RC-39 calibration matrix remain separate.

## Same-host before/after experiment and disposition
Test command: `C40_FLEET_TIER=1000 C40_EVIDENCE=<disposable-dir> vitest run --no-cache tests/railway-c40-scale.test.ts` once per variant on the same host. Both fixture partitions (event budgets 256 and 1,024) completed all 1,000 settlements with identical event count, config, ledger metrics and exact final checksum `bcf205e6903196a60c908bd40242267169b8059ef638dd3f14b13b8107271ec9`. The two invocations ran serially. One pair is not a statistically sound fleet speed claim.

| Budget | Bulk dispatch, before → experiment | Full scenario, before → experiment | Scheduler history hash aggregate stage time |
|---|---:|---:|---:|
| 256 | 16.971 → 16.904 s | 73.072 → 68.330 s | 9.802 → 22.565 s |
| 1,024 | 17.628 → 20.182 s | 73.193 → 75.229 s | 9.066 → 25.911 s |

Canonical evidence went from 3,003 calls to one per scenario, with 3,002 exact-identity hits; workload shifted into scheduler hashing. Peak sampled RSS in the 1,024 partition went from 1.086 GB to 1.176 GB. **Disposition: documented only, not shipped.** The 1,024 budget regressed in this pair and bulk did not materially speed up at 256. Do not promote this accounting-only experiment or extrapolate it to 10,000. Next measure final checksum-preserving scheduler state/history hashing under explicit structural sharing and authentic replay, then compare the same two partitions and budget. The code and above 162 regressions refer to the isolated experiment; the PR preserves existing accounting and scheduler code.
