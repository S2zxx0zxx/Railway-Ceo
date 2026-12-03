# RC-04: private V6 catalogue artwork build gate
Base: `b39b31f1ef52b2805ad293487025aad4efec771e` (merged RC-03 PR #25).

## Gap and repair
The existing private build copied every WebP in its artwork staging directory. In a disposable local copy of the V6 inputs, a synthetic unreferenced image-named file appeared in the baseline output despite having no catalogue binding. A stale or incomplete manifest was also not checked against the build's catalogue before packaging; the player could encounter missing art later.

The private Vite build now uses the existing catalogue and the existing manifest decoder. It requires a full, unique model inventory and exact catalogue ID, catalogue revision, digest, model ID and model revision through the canonical catalogue resolver. It checks the known private-only scope metadata, checks file length/content signature/digest for both variants, and stages the admitted bytes and original manifest only after all rows validate. Runtime decoded-dimension checking stays in place. No unreferenced artwork is read or included in the bundle or service-worker inventory. Metadata validation is not an independent rights review. There is no new code path in the public build.

## Preserve and verify
The active fictional catalogue stays at 18 entries with SHA-256 `625ecc1eaeb63dcb3335a903f6237ca7bdb684ad8b9ca29ede517f0d6a04cb08`. No roster, simulated specs, prices, identifiers, UI, save configuration or specific image bytes are changed. These engineering inputs remain game-calibrated; no actual RDSO model has been inferred from artwork. Build and tests distinguish staged inventory/byte verification from browser image decoding and physical Android acceptance.

The four owner premium identities and Horizon X master remain exactly as recorded in [the existing intake](RC_MASTER_40_RC04_ART_IDENTITY.md). A future import still needs one explicit record per artwork: approved stable model ID and revision, approved order among the four, independently reviewed use rights and source/derivative lineage, approved game parameters and prices, plus a compatibility review for retained saves. Do not convert a source/art filename into a game model ID or copy the recovered files into this PR. RC-04 remains **PARTIAL**, PZ-12 integration remains **BLOCKED**, and RC-05 real geography retains its own separate source/rights gates.
