# RC-29: fictional risk grade from authoritative saved accounts

Game credit risk v1 uses the latest seven complete simulation days, three
verified settlements minimum, and current recorded cash after holds. The
weights are 45% stressed cash coverage, 30% inverse payoff-adjusted debt-to-assets
and 25% operating stress. Stressed revenue uses 75% rounded down and costs use
115% rounded up. Next seven-day payment estimates assume no prepayment.
Overdue installments or unpaid payroll take precedence over any grade.
An insufficient recent history is unrated, not rated good or bad.

This is game calibration, not a credit opinion, lender model or probability
of default. The private existing banking panel reads the projection from the
same authority as purchase, repayment and company state. It neither issues
loans nor silently changes pricing or loan/IPO eligibility. These thresholds
still need final long-horizon calibration against actual private play.

51 focused tests and both TypeScript checks passed, including near-due debt,
the actual installment boundary and replay, monotonic stress and sparse data.
