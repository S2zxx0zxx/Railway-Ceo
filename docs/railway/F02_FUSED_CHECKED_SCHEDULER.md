# F02 checked terminal scheduler optimization

Typical dispatch and terminal confirmation used to materialize an
authenticated intermediate snapshot after enqueue, immediately process it,
and then seal the actual result. The new compound path uses the same
validated input, bounded request list, queue limits, event sequence,
mandatory-boundary checks, pure reducer and exact enqueue/event history
hashes. The discarded intermediate snapshot never leaves the scheduler,
so its checksum need not be computed. The returned result receives the full
original sealing/verification. Existing callers that only enqueue still
get the original operation.

Tests compare canonical complete snapshots, history, RNG, heap ordering,
and authentic replay for mixed event queues and budgets. Mandatory review,
reducer failure and source validation still fail closed. No part of the
candidate raises the lifetime deadline or downgrades the throughput goal.
A distinct display correction labels the landed regional offer per 1,000
L or kWh, matching its existing unit calculation; purchase economics do
not change.

The actual 100/1,000 trains both passed at 256/1,024 budgets on the
candidate. Counts, paired metrics and canonical checksums matched the
previous downloaded C40 archive evidence. These local timings are not
a same-runner speed comparison; 5,001 remains a separately measured gate.

The regional offer confirmation also passes only the expected save cursor
(revision and tag), rather than the complete browser view with extra
snapshot fields. Changed locked price, supplier, expiry or delivery terms
must be reviewed again; clock movement alone does not silently authorize
different economic terms.
