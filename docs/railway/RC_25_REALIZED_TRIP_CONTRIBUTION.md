# RC-25: realized variable cost and contribution reconciliation

The production receipt projection groups the existing terminal journal's
access, terminal, crew, paid refunds, delay and consumed inventory costs.
Subsidy and inspection fines are attributed by the transaction's
authoritative trip ID rather than a time/date heuristic. The existing
receipt surface now distinguishes operational contribution from cash and
from the pre-dispatch estimate. There is no second charge or payment path.

`Contribution = gross paid sales + actual subsidy + actual fines −
actual access, terminal, crew, refund, delay and consumed stock value`.
As an independent identity it equals settlement cash change minus used
inventory value, measured at carrying cost, not a spot-price guess.
Company overhead, financing, maintenance, tax and depreciation are not
claimed as per-trip variable costs. Expense and signed forecast variance
use exact paise. Each statement is reproducible after reopening.

Both TypeScript checks and 30 tests passed, including the live Easy and
Realism accounting routes, subsidy attribution, ledger replay, optional
penalties and rejection of an unreconciled projection.
