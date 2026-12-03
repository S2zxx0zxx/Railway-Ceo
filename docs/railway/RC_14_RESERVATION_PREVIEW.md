# RC-14 — exact shared-resource reservation preview (partial)

Base: `2a715b2b93d5dc3169c34e317be4d4e8e7b79d2e`. This change does not create a booking, queue, automatic dispatch, real signalling model, separate clock, or new save field.

## Reproduced gap

R33 already rejects capacity conflicts atomically, including opposing routes and competing station dwell. Before this tranche the R33/R34 authorities had no read-only way to ask whether the exact current plan fits; the R34 contract can issue a financial quote and only find out at the attempted dispatch that the physical window is occupied. Four new tests fail on the missing baseline methods. Existing quote semantics and mandatory commit-time revalidation are preserved.

## Implementation and verification

- Movement evaluates the same authoritative half-open track/turn/dwell windows and existing deterministic lane allocation for both the real reducer and the read-only preview. A tentative immutable interval-index branch is discarded on conflict/preview and adopted only on existing movement reservation. A conflict identifies the first blocked phase and its requested interval; no new timetable or alternative time is guessed.
- The R33 preview takes an exact restorable scheduler snapshot, honours due movement, and shares the same train, origin, duplicate, and arithmetic checks. The R34 controller offers a serial, CAS-guarded preview at the current simulation instant against its authenticated aggregate and fleet origin. It does not register an issued quote, mutate either snapshot or money, promise future availability, or confer route/dispatch authority.
- Four regression cases cover opposing shared block and exact boundary, station dwell contention with a free track lane, duplicate/checksum/due/overflow rejection, and aggregate preview/real dispatch/quote invariants. Five focused suites (R33, R34, C25, C26 and RC-02 startup/save evidence) passed 114/114.

A nonzero clearance policy that survives trip removal still needs authenticated release history and approved per-resource inputs; this tranche intentionally preserves existing zero clearance behaviour and does not claim fairness, platform occupancy after arrival, validated real railway headway, authorized automatic repeats, or physical Android acceptance.
