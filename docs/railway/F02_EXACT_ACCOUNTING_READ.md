# Exact-source authenticated accounting reads

The pre-change 5,001-trip synthetic lifetime benchmark on candidate `277373090b4018053050545037d10c43959e482a` reached the 3,800-terminal checkpoint at 894.651 seconds, then failed its existing 900-second hard deadline. This is not a passed fleet tier. The paired 100 and 1,000 fixtures remain a separate replay gate.

A reducer-issued accounting book already retains a privately validated replay continuation. An accounting read now tries that continuation before canonical hashing only when the catalog is the exact same instance and all decoded sources are the exact identities that the continuation authorized. It still rebuilds and checks the financial projection, current reservations and unposted work. Imported books and changed sources retain full canonical/dependency validation. A view is never reused because of a caller-provided ID, digest, or revision.

Accounting's canonical and identity evidence, and governance's identity cache, now include the feeder meter. A funded round trip with an actual grid export tests that a warm valid lookup cannot make the same ledger accept a different meter history. Both exact-source and freshly decoded valid reads yield the same timeline and balances. Financial postings, book encoding, movement state and scheduler digest are unchanged.

The Verify workflow tests the exact source ref and runs both long campaign files in separate required matrix jobs, retaining the original timeout, full horizons and evidence. A legacy traction regression explicitly selects the prior recipe, including the absence of the new station/cargo markers, and retains its previously frozen configuration digest. No runtime rule is weakened to accommodate the legacy test.
