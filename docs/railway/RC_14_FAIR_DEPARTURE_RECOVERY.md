# RC-14 fair same-second departures and bounded recovery

New private recipes arbitrate up to eight competing active-series attempts
on the same saved simulation instant. Consecutive missed departures give
a waiting credit. Equal-credit choices rotate on the canonical clock
rather than forever privileging whichever series was registered first.
Already processed tokens in that instant are single-use no-ops; older
recipes retain the prior queue rule. This is operational game fairness,
not real railway signaling or guaranteed network-wide dispatch order.

When a nominal slot conflicts with timetable window, headway, or available
track/platform capacity, the candidate may retry two legal offsets.
The offsets are constrained by headway, the certified forward reservation
limit and the next cycle's minimum turnaround. A changed time is signed
and recorded distinctly from its nominal slot. No retry circumvents cash,
crew rest, physically occupied lanes, market/accounting boundaries or
industrial stock. If every admissible attempt fails, the series records
a genuine miss and retains its next nominal occurrence.

Two actual Mumbai services contend for the same 700-second departure.
The clock's deterministic choice keeps one at 700 and rebooks the other
at 1,000. Test proof includes single-event partition and reload with an
unconsumed cohort token, batch equivalence, both actual trips completing,
all holds releasing, and exact restore. A wider real-network-style
priority policy remains a different task.
