# RC-05 batch: bind private extraction reuse to review evidence

**Scope:** Source-only verified improvement. RC-05 real geographic acceptance remains **BLOCKED**. Existing MAP-02 spatial, compliance, rights, operator and reference-closure prerequisites are not waived. The test used only synthetic XML and a temporary constructed polygon and archive; no actual rails, boundaries or private evidence were processed on the hosted machine.

## Before and after

The former `extract_india_rail_pbf.py` could return an existing extract when a different local review document still set the same approval booleans. Its reuse fingerprint omitted the review documents and extractor source identity, and its output verification compared the SHA-256 but not the report's byte and record counts. The regression using the pre-change extractor failed with `DID NOT RAISE ValueError` after replacing a synthetic compliance document.

The extractor now records SHA-256 of the exact territory and compliance documents that were parsed, the exact policy bytes passed to the prefilter, and the owned extractor plus its seven directly relevant source/dependency files. This is not proof of independent approval, workspace location or installed binary versions. Existing source, territory component, exact archive-member and archive bindings remain. Reuse verifies the retained byte count, JSONL record count, output digest and positive closure report in one stream. Missing bindings (including old manifests) and changed evidence/counts cause refusal without overwriting. Retain prior artifacts for comparison; only in the authorized private workspace choose a new non-sync output directory and repeat the approved procedure rather than editing a report to assert acceptance.

Verified synthetic unchanged reuse; changed compliance and territory metadata with otherwise unchanged gates; refusal of legacy manifests and tampered output counts; and preservation of both files on refusal. Fresh extraction still sets independent civilian eligibility and MAP-02 acceptance false. Downstream contracts, map content and live game saves are unchanged.

## Remaining evidence

Before actual acceptance: run in the approved private India workspace with current pinned extractor/tool identity and exact retained source snapshot; verify scope and territory validity/rights and applicable compliance/certification with the relevant reviewers; demonstrate civilian attribute **and** spatial screening plus retained reference closure and output accounting; reconcile same-snapshot railway node/way membership and signed-off station anchors before connected topology use. No release or acceptance is implied here.
