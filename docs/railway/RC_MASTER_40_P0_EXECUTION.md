# Railway CEO V6 | RC-MASTER-40 P0 execution ledger
Owner-approved P0-A→E only. Phase Zero remains **PARTIAL**. Baseline `main`: `7b67dd1c3a7213d1348c0b208e59ed4712f3b490` (tree `2aedca5840491697ea3ae93badcc6ecdaa2cceab`). Dedicated development branch `fix/rc-master-40-p0`; do not merge, sign, deploy or publish. The full prior C/R/F/MAP/UI evidence and owner RC-MASTER-40 scope remain in force. This is an additive checkpoint, not a new master scope or release approval.

| Work | Execution and invariant | Scope |
|---|---|---|
| P0-A: one clock | Introduced one serial host lane shared by bounded timer/resume wakes and short mutating UI actions. Confirmed actions sample the same host clock before commit, so a new departure cannot borrow elapsed time from before the click. Menu presentation no longer withholds foreground clock credit; each host wake projects once, with view-specific work. Durable time high-water marks, deterministic queue ordering, remainder, backlog caps and 300×/180× unchanged. CAS is still the authority across tabs/processes. | Chromium/worker and synthetic fixtures; device work and time-policy choice open. |
| P0-B: payroll/recovery | Old failure reproduced on baseline: Howrah diesel Easy day 42, Realism day 28. Keep the original cash-paid payroll ledger where funded; when unaffordable post Dr staff / Cr payroll payable once from the exact operating receipt. Regain liquid capacity through existing valid operation/authorized funding and explicitly pay arrears from unreserved cash. Partial/full payment is Dr payroll payable / Cr cash, never a second expense. Arrears trigger existing grace/liquidation, ordinary borrow/expansion/procurement remain guarded. Designated lender `offerId` is decoded and validated on both rescue/refinance; retain repay-first credit constraints. | All 12 private UI combinations reached day 90 in controller probes, plus four nonselectable scenario variants. Existing active reserves retained. No currency mint, reset, second wallet, automatic write-off or open-ended borrowing. |
| P0-C: IPO | Exact pre-P0 day-zero issue historically accepted 15,000 shares for ₹2.25 crore proceeds. New issue now requires an expressly approved policy; no production policy ships. Shared decision used by gateway and Company projection; checks trusted age and completed trips, governance, equity/available cash thresholds from existing book where applicable, IPO-specific arrears and exact maturity/overdue defaults at canonical time. Positive approved test fixtures exercised an issue after real settlement and worker recipe roundtrip. | All 12 production openings rejected direct issue, retained ₹10L and one train with unchanged ledger/checksum/NPC/ownership; existing historical issues/secondary NPC transfers valid. Config digest unchanged without explicit future policy. |
| P0-D: save contract | No persistence schema, installation key, package identity, money representation, graph, art, durable limits, or migration schema changed. Old funded payroll replay kept byte-compatible; authenticated historical issued shares and balances remain. No key regeneration/reconstruction or weakened auth. Active/mirror, request fingerprint, CAS and archive restore preserved. | Real Chromium IndexedDB interruption, stale CAS, duplicate, replay, wrong configuration, prior valid restore and cross-tab checks. No physical Android acceptance. |
| P0-E: integrated | Exact V6 browser and module-worker evidence is separate from physical Android. Mumbai→Pune remains provisional 192,000 m single edge; no certification of real rail data. Old Mumbai–Delhi report remains open until original build/save/route telemetry. | Existing UI style, navigation, layouts and all assets unmodified; preview/confirm/honest reason text changed where appropriate. No build publication. |

## Before / after checks
- Exact-head Phase Zero found a fresh no-trade/no-trip company could not pass the first unaffordable payroll. Focused after-checks advance 16 scenarios from exact pre-boundary snapshot through payday, reload/advance same simulation instant, and to day 90. The original asset, any reserved cash, opening policy/clock identity, and genuinely paid payroll remain. Whole journal balances; no double debit, negative cash, duplicate payable or fabricated earnings.
- Production 12 IPO attempts use a direct gateway command (not only disabled button), assert unchanged balance, shares, NPC budget and configuration SHA. The positive explicit test policy is not the release policy. An actual legacy historical V6 issued snapshot loaded with unchanged checksum and 10,100 shares (₹1,50,000 original contributed); only subsequent issues are gated.
- Current clock policy literature: [W3C High Resolution Time](https://www.w3.org/TR/hr-time/) for wall vs monotonic timing; [Chrome Page Lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) for possible suspended/background work; no continuous timer promised while killed. Payroll accrual rationale: [IAS 19, paragraph 11](https://www.ifrs.org/content/dam/ifrs/publications/pdf-standards/english/2021/issued/part-a/ias-19-employee-benefits.pdf), used as a conceptual accounting reference for fictional game mechanics, not a declaration of legal or accounting compliance.

## Clock policy sensitivity: not adopted
Actual Mumbai controller: 6,329 sim seconds (Easy/diesel) and 6,056 (Realism/electric), first metre at sim second 2 for both. Below: simulation arithmetic plus 200 equally stepped phases of a 5 s observation cadence; not phone frame-time or a production policy proposal.

| Easy / Realism | Nominal arrival, wall | 5 s observation P50 / P95 (Easy; Realism) | 1-hour sim quote TTL, wall | 30 sim days, wall |
|---|---|---|---|---|
| 300× / 180×, unchanged | 21.10 / 33.64 s | 23.58 / 25.83; 36.13 / 38.38 s | 12 / 20 s | 2h24m / 4h |
| 120× / 90×, candidate | 52.74 / 67.29 s | 55.23 / 57.48; 69.78 / 72.03 s | 30 / 40 s | 6h / 8h |
| 60× / 45×, candidate | 105.48 / 134.58 s | 107.98 / 110.23; 137.07 / 139.33 s | 60 / 80 s | 12h / 16h |

Contemporary real Chromium worker/IDB harness (not physical Android) with suppressed visual projection made the first durable wake advance 1,505 Easy / 902 Realism sim seconds. First observed positive motion ~5.009 / 5.117 wall s from command request, arrival 24.939 / 35.106 s, exact elapsed 6,329 / 6,056 sim s. A slower rate alone cannot remove initial feedback lag: observation phase P50 ≈2.5 s and P95 ≈4.75 s before worker latency. Recommend separate projection/cadence measurement on target handset and test 120×/90× as a comparison, **not** a production rate change. Approve route wall experience and menu/quote turnaround first; preserve legacy clock policy when versioning. Set IPO age/history/default policy only after runway and solvency calibration, not from the synthetic test thresholds.

## Retained acceptance gates
- Production IPO remains deliberately closed to new issues until the owner approves a calibrated policy and, for existing saves, any versioned compatibility plan. No game thresholds inferred from real capital market rules.
- The synthetic R35 out-of-policy **trip settlement** overrun still rolls back by design. P0 proves mandatory payroll no longer deadlocks and tested Mumbai settlements post exactly once. It does not silently skip a terminal liability or convert trip cash shortages into a new payable without a defined priority/credit policy; trip overrun policy/verification remains RC-21/25/37.
- No old-incident forensic match; no real rail geodata admission, approved physics values, broader economy thresholds, premium artwork hash binding, actual 10,000-train benchmark or physical Android sign-off. Preserve the approved four originals; no replacement, spec binding or asset edit was done. No release artifact is proposed.
- `RC_MASTER_40_PZ_LEDGER.md` retains all 15 original defects and records P0 deltas. `RC_MASTER_40_P0_MAPPING.tsv` retains all 40 IDs and dependency order. No master completion promotion.

## Reproducibility
Executable candidate originally built locally at `5f9a915c7a1fc8a026a9ddef1bd5d7221fb7b198`. A later type annotation does not change runtime behavior; the verification script initially had to dismiss the starter prompt before selecting the Company menu. These local build stamps are distinct from GitHub-generated commit metadata.

1. `tsc --noEmit -p tsconfig.private-play.json` and `tsc --noEmit`: both passed with the final TypeScript annotation.
2. `vitest run --no-cache tests/railway-p0-clock.test.ts tests/railway-p0-payroll.test.ts tests/railway-p0-ipo.test.ts tests/railway-r35.test.ts tests/railway-r39.test.ts tests/railway-r40.test.ts tests/railway-c21.test.ts tests/railway-private-starter-cash.test.ts`: 100/100 across 8 suites. Separate expanded verification: actual combined Indian lifecycle + P0 IPO + C21, 15/15. See also the focused transaction-preview and canonical loan amount tests.
3. `node scripts/r39-browser.mjs` and `node scripts/r40-browser.mjs`, served by local Vite on port 4173 with Chromium: both acceptance harnesses passed. Native IDB saw real interrupted write rollback, cross-tab CAS one winner, duplicate receipts, old and incompatible configuration handling, same installation mirror/archive recovery, worker/direct deterministic replay, and partition-equivalent 90-day synthetic catch-up. No physical-device inference.
4. `node tools/private-play/verify_p0.mjs <original-exact-main-private-web-bundle> <P0-private-web-bundle>`: real disposable Chromium profile, actual V6 private bundle upgraded in place. Mumbai Realism/Copper Skylark: starting cash 100,000,000 paise and configuration `d7266663448f9d7cb9a464a54c0eac00689af67e664b0828a4647823fd3c89fb` preserved; issue control denied; first observed movement 4.578 wall s; two Company-menu commits advanced 1,800 sim s; process closed and reopened same origin/profile; observed arrival 36.577 wall s from click, authoritative trip duration 6,056 sim s and 192,000 provisional metres; one terminal settlement and one accounting settlement, unchanged after retry/reload. This is one browser observation, not a guaranteed device latency.
5. Production clock tuning remains uncommitted: 300× and 180× retained, no new threshold for production IPO. No CSS, artwork, map data, manifest, signing or release change.

6. `vitest run --no-cache tests/railway-c19.test.ts tests/railway-p0-review.test.ts`: 15/15; tests include correct default as of installment/maturity without advancing the accounting clock and rejection of changed financial terms without unauthorized retries.

### Changed paths and candidate line ranges
| Path | Current-side diff ranges |
|---|---|
| `private-play/EnergyMarketPanel.tsx` | 1, 94, 106, 116, 140, 154–159 |
| `private-play/MissionChecklist.tsx` | 1, 19, 59, 73–74 |
| `private-play/PrivateGameplay.tsx` | 8, 48–49, 51, 69, 73, 86–89, 91–92, 136–145, 182–183, 242–243, 245 |
| `private-play/ServicePanel.tsx` | 1, 47–48, 64, 68, 88–94 |
| `src/rail/dispatch/index.ts` | 17, 21, 23, 56–60, 77–79, 190–191, 606, 794–804, 850–851, 900–901, 906, 933–936, 1491, 1610 |
| `src/rail/economy/accounting.ts` | 80, 95–96, 110, 216, 395, 402, 525–526, 566, 701, 706–716, 800, 802, 974, 978 |
| `src/rail/economy/company.ts` | 7, 195–198, 212, 243–245, 252 |
| `src/rail/economy/equity.ts` | 11–61 |
| `src/rail/economy/governance.ts` | 74, 77, 484, 486, 488 |
| `src/rail/economy/liquidity.ts` | 657–674 |
| `src/rail/offline/lifecycle.ts` | 4, 20–22, 48, 50, 79, 81–116, 125, 128–134 |
| `src/rail/offline/runtime.ts` | 12 |
| `src/rail/offline/wake-coalescer.ts` | 18–31 |
| `src/ui/railway/FinanceScreen.tsx` | 1, 13, 33, 35, 38, 44–45, 48, 50–57, 59–63, 108–111, 113–114, 126 |
| `src/ui/railway/FleetScreen.tsx` | 1, 25–51, 105, 111, 117–118, 131, 133–135 |
| `src/ui/railway/confirm-reviewed.ts` | 1–26 |
| `tests/railway-c19.test.ts` | 2, 25–34 |
| `tests/railway-p0-clock.test.ts` | 1–137 |
| `tests/railway-p0-ipo.test.ts` | 1–98 |
| `tests/railway-p0-payroll.test.ts` | 1–95 |
| `tests/railway-p0-review.test.ts` | 1–45 |
| `tests/railway-private-indian-balance.test.ts` | 2–3, 71–78, 161 |
| `tests/railway-r35.test.ts` | 115–129 |
| `tools/private-play/verify_p0.mjs` | 1–149 |
| `tools/private-play/verify_ui.mjs` | 479, 487–491 |

## P0 cross-tab QA correction
At PR #22's first head `6ef9e6c9dd4842a5b748fcdf4a2d7e563357434f`, [R43](https://github.com/S2zxx0zxx/Railway-Ceo-/actions/runs/47092830460) and [R44](https://github.com/S2zxx0zxx/Railway-Ceo-/actions/runs/47092831055) each timed out at the expected stale-revision alert after a second tab changed the saved head. The prior UI compared terms on any newer revision, which was too permissive even when the terms matched. The correction only allows a re-preview after an unbroken chain of this live runner's own authenticated clock or no-economic-change journal checkpoint commits. Missing proof, a second-tab win, restart, unknown/duplicate commit ambiguity or outside CAS change fails closed; changed economic terms still require explicit new consent. No persistence format or market/economy rules changed.

Evidence: both existing workflow-equivalent local Chromium scripts (`tools/qa/r43/browser.mjs`, `tools/qa/r44/browser.mjs`) completed their stale-CAS assertions and printed browser acceptance PASS. The focused P0 clock/review and R39/R40 tests passed 34/34; private and full TypeScript passed. This is a correction to P0, not broader RC-MASTER-40 acceptance.
