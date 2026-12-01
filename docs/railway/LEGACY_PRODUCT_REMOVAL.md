# Owner-requested legacy product removal candidate

Basis: `d1df0059a440b56daba447575a6af43d39a8a574`. PR #1 historical commits remain in Git history; no history rewrite. Remove legacy Company Simulator source, art, workflows, tests and product metadata from the active candidate tree; retain railway implementation, synthetic verification snapshots, original historical evidence and required notices. Default web build now targets railway development shell. R40 Android replay migrated to isolated QA-only `app.railway.qa.r40`; existing replay assertions remain. R47/R53 QA identities unchanged. No production app ID or final art approved. Removed old legacy-specific signing/build helpers rather than treating them as release-ready Railway infrastructure. C09/C10 and all production dependencies unchanged. This candidate requires exact-head CI, dependency review and owner-safe merge; no PASS inferred.

## Removed paths (101)
- `.github/workflows/android-qa.yml`
- `.github/workflows/browser-smoke.yml`
- `.github/workflows/g08-save-worker.yml`
- `capacitor.config.ts`
- `docs/ASSET_PROVENANCE.md`
- `docs/EXECUTION_LEDGER.md`
- `docs/FOUNDATION_STATUS.md`
- `docs/G08_SAVE_CONTRACT.md`
- `docs/G09_MANAGEMENT_CONTRACT.md`
- `docs/G10_PLATFORM_CONTRACT.md`
- `docs/G11_RELEASE_READINESS.md`
- `docs/G12_ACCEPTANCE_REGISTER.md`
- `docs/G12_REMEDIATION.md`
- `docs/GATE_EXECUTION.md`
- `docs/MASTER_BUILD_SPEC.md`
- `docs/RESOURCE_ADOPTION.md`
- `docs/UI_STATUS.md`
- `index.html`
- `public/icon.svg`
- `public/manifest.webmanifest`
- `public/office.svg`
- `public/offices/stage-1.svg`
- `public/offices/stage-2.svg`
- `public/offices/stage-3.svg`
- `public/offices/stage-4.svg`
- `public/offices/stage-5.svg`
- `public/privacy.html`
- `scripts/android-build.mjs`
- `scripts/audit-bundle.mjs`
- `scripts/audit-native-package.py`
- `scripts/g08-browser.mjs`
- `scripts/generate-icons.mjs`
- `scripts/prepare-android.mjs`
- `scripts/sign-android.mjs`
- `src/content/scenario.ts`
- `src/engine/banking.ts`
- `src/engine/contracts.ts`
- `src/engine/costing.ts`
- `src/engine/elapsed.ts`
- `src/engine/executive.ts`
- `src/engine/finance.ts`
- `src/engine/game.ts`
- `src/engine/governance.ts`
- `src/engine/ledger.ts`
- `src/engine/managers.ts`
- `src/engine/market.ts`
- `src/engine/offline.ts`
- `src/engine/operations.ts`
- `src/engine/ordering.ts`
- `src/engine/planning.ts`
- `src/engine/reports.ts`
- `src/engine/rescue.ts`
- `src/engine/traceability.ts`
- `src/main.tsx`
- `src/persistence/codec.ts`
- `src/persistence/integrity.ts`
- `src/persistence/receipts.ts`
- `src/persistence/save.ts`
- `src/platform/pwa.ts`
- `src/ui/App.tsx`
- `src/ui/financial-export.ts`
- `src/ui/game.css`
- `src/ui/office-stages.ts`
- `src/worker/bridge.ts`
- `src/worker/protocol.ts`
- `src/worker/simulation.worker.ts`
- `tests/g01-company.test.ts`
- `tests/g01-customer.test.ts`
- `tests/g01-engineering.test.ts`
- `tests/g01-hr.test.ts`
- `tests/g01-procurement.test.ts`
- `tests/g02-elapsed.test.ts`
- `tests/g03-office.test.ts`
- `tests/g04-banking.test.ts`
- `tests/g04-costing.test.ts`
- `tests/g04-finance.test.ts`
- `tests/g04-receipts.test.ts`
- `tests/g05-cost-time.test.ts`
- `tests/g05-operations.test.ts`
- `tests/g05-planning.test.ts`
- `tests/g05-traceability.test.ts`
- `tests/g06-economy.test.ts`
- `tests/g06-market.test.ts`
- `tests/g06-regions.test.ts`
- `tests/g07-governance.test.ts`
- `tests/g07-rescue.test.ts`
- `tests/g07-restart.test.ts`
- `tests/g08-clock.test.ts`
- `tests/g08-integrity.test.ts`
- `tests/g09-managers.test.ts`
- `tests/g12-conservation.test.ts`
- `tests/g12-contracts.test.ts`
- `tests/g12-labor.test.ts`
- `tests/g12-recovery-path.test.ts`
- `tests/g12-research.test.ts`
- `tests/game.test.ts`
- `tests/management.test.ts`
- `tests/operations.test.ts`
- `tests/ordering.test.ts`
- `tests/reports-save.test.ts`
- `tests/suppliers.test.ts`

## Removed legacy asset provenance (historical)
```json
[
  {
    "path": "public/icon.svg",
    "gitBlob": "f802bb85d1a46a7813bd74d33ed39d4b44e5e669",
    "disposition": "LEGACY_ORIGINAL_RETAINED",
    "rightsEvidence": "docs/third-party/ASSET_PROVENANCE.md",
    "sourceRevision": "fefd995fd189506502ae59230b9ee9c408faa544",
    "releaseClearance": "PENDING_OWNER"
  },
  {
    "path": "public/office.svg",
    "gitBlob": "3fa95de2c098e1cee2a66e2f7403291eb4b179f7",
    "disposition": "LEGACY_ORIGINAL_RETAINED",
    "rightsEvidence": "docs/third-party/ASSET_PROVENANCE.md",
    "sourceRevision": "fefd995fd189506502ae59230b9ee9c408faa544",
    "releaseClearance": "PENDING_OWNER"
  },
  {
    "path": "public/offices/stage-1.svg",
    "gitBlob": "392c79e426cd336950650c8f49aa7bd9ef1df85b",
    "disposition": "LEGACY_ORIGINAL_RETAINED",
    "rightsEvidence": "docs/third-party/ASSET_PROVENANCE.md",
    "sourceRevision": "fefd995fd189506502ae59230b9ee9c408faa544",
    "releaseClearance": "PENDING_OWNER"
  },
  {
    "path": "public/offices/stage-2.svg",
    "gitBlob": "032e30174f21132f10bdac5df46cedb42076fb79",
    "disposition": "LEGACY_ORIGINAL_RETAINED",
    "rightsEvidence": "docs/third-party/ASSET_PROVENANCE.md",
    "sourceRevision": "fefd995fd189506502ae59230b9ee9c408faa544",
    "releaseClearance": "PENDING_OWNER"
  },
  {
    "path": "public/offices/stage-3.svg",
    "gitBlob": "d11a7af9e0e15b83781e841493b194f9a0c73e18",
    "disposition": "LEGACY_ORIGINAL_RETAINED",
    "rightsEvidence": "docs/third-party/ASSET_PROVENANCE.md",
    "sourceRevision": "fefd995fd189506502ae59230b9ee9c408faa544",
    "releaseClearance": "PENDING_OWNER"
  },
  {
    "path": "public/offices/stage-4.svg",
    "gitBlob": "848e20433f391f401825bceb97aa2e9811b7495e",
    "disposition": "LEGACY_ORIGINAL_RETAINED",
    "rightsEvidence": "docs/third-party/ASSET_PROVENANCE.md",
    "sourceRevision": "fefd995fd189506502ae59230b9ee9c408faa544",
    "releaseClearance": "PENDING_OWNER"
  },
  {
    "path": "public/offices/stage-5.svg",
    "gitBlob": "18d52db865f91538e810f5b92f40d64ce23a0846",
    "disposition": "LEGACY_ORIGINAL_RETAINED",
    "rightsEvidence": "docs/third-party/ASSET_PROVENANCE.md",
    "sourceRevision": "fefd995fd189506502ae59230b9ee9c408faa544",
    "releaseClearance": "PENDING_OWNER"
  }
]
```
