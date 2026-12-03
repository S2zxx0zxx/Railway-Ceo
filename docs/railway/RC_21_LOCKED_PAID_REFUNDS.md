# RC-21: locked paid-ticket refunds

## Production path and compatibility

A new private company persists `locked-paid-refunds-v1` in its scenario choice.
The dispatcher binds the refund policy to each priced passenger class when it
seals the allocation, including licensed manual fares. The active quote includes
the total booked refund ceiling in its configured cost estimate and checks the
liquidity hold against that estimate. It does not collect advance revenue.
Existing save recipes omit the revision and preserve their digest, prior
quotes, dispatch receipts and terminal policy.

For a locked fare (p), configured per-paid allowance (r), booked (q),
and delivered paid tickets (n), the booked ceiling is
`min(p,r) × q` paise and the actual refund is `min(p,r) × n` paise. All sums
use exact integer arithmetic. Seats that were not paid or not delivered earn
no refund or revenue; pre-departure cancellation releases the reservations.
When only some destinations are reached, dispatch uses the authenticated
stop occurrence, bills only delivered bookings, and posts the resulting
refund once through the existing double-entry terminal transaction. A reload
validates the locked allowance, amount, movement evidence and receipt.
The legacy configuration still fails closed on partial refunds lacking a
locked policy. The existing trip receipt shows actual refund and net revenue.
No passenger prepayments or deferred revenue were introduced.

## Executed verification

82 focused tests across C25, R35, the real private starter matrix, and opening
cash: includes ordinary settlement for all 16 private starts through the
rebuilt runtime, exact refund expense and net revenue, a safe-station partial
refund and a 150%-of-fare allowance capped at paid value, fully cancelled trips,
unsafe cancellation rejection, reopened receipts, duplicate replay and the
opening ₹10 lakh / one starter invariants. Preserve CI and cumulative
campaign verification for final merged acceptance.

## Consolidated ledger

`RC_MASTER_40_CONSOLIDATED_REMEDIATION.csv` carries all 40 packages,
the 15 owner remediation families from the prior TXT, the 12 historical V5
remediation batches as a separate namespace, all 439 historical defect
records and 185 deferred verification records, and 9 explicit current
residuals. Historical status is not overwritten. Required load tiers remain
100/1,000; the owner makes 10,000 optional irrespective of original records.
