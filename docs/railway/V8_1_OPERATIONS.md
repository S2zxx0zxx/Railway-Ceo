# Railway CEO 8.1.0 · Private operations checkpoint

PR #94 builds on the V8 compact finance and route work. The private build uses version code 10. The opening balance stays at ₹10,00,000 with one starter. The four starting hubs are Howrah, New Delhi, Mumbai CSMT and Bengaluru.

## Playing the new services

New companies use `india-batch01-operations-v4`. Existing companies retain their saved network revision, licences, opening rules and yard policy. Keep the previous company when checking an upgrade. Use a separate new company to try the new operations.

Select a stationary passenger train and open route selection. Search its available services by station, station code or line. Pick a direction and open **Manage stops & speed**. Choose Direct or select intermediate calls on the map or list. Normal limits and an 80 km/h game cap use separate plans. Lower infrastructure and model limits still apply.

| End-to-end service | Editable stop codes |
| --- | --- |
| Howrah Chord | DKAE, KQU |
| Howrah Main | BDC, BWN |
| Bandel–Katwa corridor | NDAE, KWAE |
| Delhi–Agra | FDB, MTJ |
| Mumbai Ghat | KYN, LNL |
| Bengaluru East | WFD, MLO |
| Bengaluru North | BAW |

Both directions use precomputed directed paths. Changing the stops preserves rail distance and shares through demand. The comparison shows moving time, dwell, turns, total time, speed, seats, demand and energy bounds. Review the exact licence fee and the separate departure quote. A purchased licence remains in the company even if the later departure is unavailable. Switching assignments is atomic. Stop running repeats before switching. Existing bookings remain protected.

## Yard rights

BWN, BDC, AGC, PUNE, BWT, KGP and ROU offer four slots each. The initial base fee uses the existing ₹45,00,000 expansion price with the regional capital index. A purchase posts one operating-rights expense. The journal proves ownership after reopening. Duplicate requests, insufficient funds and purchases of models without an in-range commercial service are rejected. Rights allow delivery, parking, servicing and subsequent expansion. No route licence comes with the yard.

## Reproduction and scope

- Run `npm run build`, `npx tsc --noEmit -p tsconfig.private-play.json` and `node --test tools/private-play/*.node.mjs`.
- Run `npm test -- --maxWorkers=1 tests/railway-operations-v4.test.ts tests/railway-operations-fleet.test.ts tests/railway-route-ticket-review.test.tsx`. The single-save exercise completes nine paid trips across five models, disposes of two trains and ends with three. It covers a cold worker rebuild.
- With the approved private assets and a verified private bundle, run `node tools/private-play/verify_operations.mjs railway-private-dist ../operations-evidence`. The 360 × 800 test checks the unaffordable yard, BWN search, Dankuni call, 80 km/h cap, 94.4 km journey, live settlement and reload. Keep the screenshots private.
- For R50, inject the lost reply on the active worker, then fail the next send before execution. Require exactly one new journal entry and an unchanged head on the failed send. Finance test fixtures build the network in a separate bounded setup phase. The transaction assertions retain their original time limits.

Full-country verified track coverage, five simultaneously operating models, owner-device installation and upgrade, and release approval remain open. The private build and browser checks do not certify a signed Android release.
