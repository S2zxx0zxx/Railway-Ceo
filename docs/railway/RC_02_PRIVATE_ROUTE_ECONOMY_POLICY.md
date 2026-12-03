# RC-02: preserve and centralize private V6 route economics
**Scope completed:** the existing private V6 OD demand inputs, passenger and cargo rates, quote reserves and delay terms, and railway licence parameters now resolve from one immutable/versioned route-economy registry. This is not a pricing, demand, physical-routing or clock rebalance.

## Why and what stayed exact
The prior factory repeated two price/reserve formulas and multiple embedded rate and limit literals. `private-route-economy-policy.ts` gives their units and tags them `CALIBRATED_GAME`. The runtime still emits the same numeric/string fields in the same original order. Registry metadata does not become a save or worker field. Distance remains the validated route in metres, with the original rounded whole-kilometre/minimum-one rule used **only for those legacy quote calculations**. The hold remains unavailable cash, not an expense. No rules for real track, assets, banking, actual tariffs or IPO were inferred or retuned.

## Verification
Before touching the factory, the test fixture captured the exact merged main `b23d35a62112b9146b7262931b45d5170fd1a094` for three selectable hubs × two starters × two difficulties × legacy and starter-v2 policy versions (24 combinations). Each candidate must equal the saved baseline for configuration digest, full worker recipe hash, opening-books hash, initial scheduler checksum and actual available cash. All 24 matched. New companies still begin with 100,000,000 paise; legacy values stay exactly as before. Local private and full TypeScript checks and six focused Vitest suites passed **108/108**, including route quote, movement/settlement and the existing private timing registry. No new test data alleges actual Indian operating costs.

## Owner CI instruction
The owner waived the 10,000-train tier for ordinary delivery. The existing C40 workflow continues to require both ordinary 100/1,000 tiers on PRs. The 10,000 code, invariant checks, artifacts, and historical result are unchanged; it is now isolated behind an explicit manual checkbox, default off. [GitHub Actions expression reference](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions). No branch protection is bypassed and this does not claim a 10,000-train acceptance or fill real data/device/IPO gates.

Next independent acceptance packages still retain their original gates in the RC-MASTER-40 mapping. No APK signing, deployment or publication.
