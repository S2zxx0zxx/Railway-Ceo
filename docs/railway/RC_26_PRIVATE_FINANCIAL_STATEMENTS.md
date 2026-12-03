# RC-26: persisted statements in private Finance
The private Finance tab reads the verified store's existing double-entry books:
cash, holds, available cash, liabilities, equity and authoritative P&L. It
does not maintain another ledger or write to the save. It distinguishes net cash
movement from accounting result and shows the exact half-open period.
The reporting cursor now comes from the scheduler, not the last posted
accounting action. This fixes delayed visibility of terminal transactions when
the clock moves past their second without another posting. Events at the
current second remain outside the half-open interval until the next tick.
The existing standalone accounting reporting completeness rule is unchanged.
The loaded game trace dispatches and settles a private starter, reconciles
cash holds and the balance sheet, and verifies the boundary and reopening.
Both TypeScript checks and 69 targeted tests passed. Final combined acceptance
and Android-device testing remain open.
