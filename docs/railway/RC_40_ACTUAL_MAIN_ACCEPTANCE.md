# RC-40 release evidence gate

This candidate supplies validation and a repeatable RC-38 synthetic terminal
lifetime job, not a release approval. Historical evidence is retained even
when a later candidate is green. A 50,001-row request-journal test is separate
from economic actions; the 5,001-terminal workflow above is actual aggregate
synthetic workload with restore and replay, not owner-profile production usage.

From the clean candidate checkout, resolve the live remote `main`. Workflows
on a draft can test an exact PR object or a GitHub merge-preview commit. For
every accepted result, independently record GitHub's head, actual checked-out
source SHA and tree, conclusion and immutable run/artifact IDs. Read back the
archive and compare its published SHA-256 before extracting named evidence.
Preview results are not final merged-main evidence. Repeat required checks
only where the evidence hasn't carried forward to the exact merged main.

`node scripts/rc40-evidence-check.mjs path/to/evidence-index.json` consumes
schema v1 with `head`, `tree`, `mainHead`, `checks` and `dispositions`.
Each check records `name`, `head`, `passed`, `artifactPath`, `artifactSha256`.
For economy supply the passenger and freight horizon traces as separate exact-source artifacts. For fleet provide decoded C40 `result.json` for 100 and 1,000, with both partition budgets, plus the separate `fleet-terminal-5001` result with the original 900,000 ms deadline and finished readback. A partial progress trace does not qualify. The 10,000 tier is optional. Each verified package/F record
references `id`, `kind`, `status`, `evidencePath`, `evidenceSha256`. Historical remediation batches (`remediation-batch`) and the owner’s remediation rows (`owner-remediation`) require separate evidence even where their IDs match. Index and artifacts
stay in a documented evidence folder; artifact paths cannot escape it. This
gate does not prove GitHub provenance from hand-authored JSON, replace tests,
or independently certify device/emulator logs.

A positive release gate requires the corresponding evidence plus disposition
of every open consolidated ledger row, not a draft status change. Record
any owner-data/rights or physical-device dependency separately and do not
promote provisional assumptions to reviewed facts. Keep Android guest, WebView, save cross-version, and real-device checks separate. The checker requires a distinct exact-head `android-private-physical` artifact. An emulator artifact cannot substitute for a real-device run. Only the
permissioned QA application identity may be packaged and delivered; no store
signing, upload, or publication. Development debug-signed sideload packages
are not production signatures.
