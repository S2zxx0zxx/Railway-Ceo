# F02 terminal drain performance

The exact-head RC40 5,001 synthetic concurrent-trip run 47177144600 failed
the existing 900,000 ms limit. It reported 119 settlements at 302.06 s,
1,143 at 492.59 s, 2,167 at 703.19 s and 3,191 at 905.65 s. There was
no completed 5,001 save/reopen proof. The 100/1,000 two-partition tiers
remain required and the 10,000 tier remains optional.

The catch-up loop formerly sorted the complete set of arrived trips and
rescanned every dispatch, closure, and fleet command for each same-second
settlement. It now uses one arrival list and one occupied-ID set for
consecutive successful settlements without advancing the clock. After a
due event or a movement advance, it rebuilds the indexes. It still submits
each canonical settlement to the same scheduler/reducer, uses the same
first-unused identity algorithm, keeps unchanged event budgets, and gives
due events and mandatory boundaries the same priority. It does not
batch history hashing into a different partition-dependent order.

The patch removes redundant work without reducing assertions, shortening
the workload, increasing timeouts, or claiming that cache reuse alone
solves 5,001 throughput. Exact source-pinned CI keeps the same lifetime
workload whenever this code changes. Record elapsed budgets and exact
checksums for both mandatory tiers separately.

Observed locally before push:

| Fleet | Settlements at 256/1024 | Matching checksum | Elapsed at 256/1024 |
|---|---:|---|---:|
| 100 | 100/100 | `17b03559c786babadbbe1986a76ada1d3a34fc6a0f1b4224196fbc8e910d83b9` | 1.996/1.469 s |
| 1,000 | 1,000/1,000 | `bcf205e6903196a60c908bd40242267169b8059ef638dd3f14b13b8107271ec9` | 75.690/90.234 s |

Both paired metric sets and checksums match. The checksums also agree
with the previously downloaded archive bytes from the unchanged accepted
test workloads. The local wall-clock values are not a same-runner A/B
comparison. Full lifetime performance is still an independent gate.
