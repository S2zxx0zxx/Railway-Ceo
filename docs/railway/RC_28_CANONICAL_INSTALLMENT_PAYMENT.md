# RC-28: repay the installment due from the canonical clock

The bank projects the scheduled principal due, accrued interest and exact
payment at the authoritative simulation second, not at the last posted clock
boundary. Outstanding principal uses the existing cumulative installment
floor less previously paid principal, capped by remaining principal. Maturity
uses all outstanding principal. Interest is exact, with the existing remainder.

The private banking screen can preview a due installment; confirm uses normal
stale-cursor review and the existing interest-first accounting repayment. No
automatic deductions, duplicate posting, interest changes or new save schema.
New collateral products and final long-horizon credit calibration remain open.

Both TypeScript checks and 62 targeted tests passed, including an actual
private loan at its first installment boundary, stale rejection, exact
12,500,000 principal / 1,625,000 interest, cash reconciliation and reopen.
