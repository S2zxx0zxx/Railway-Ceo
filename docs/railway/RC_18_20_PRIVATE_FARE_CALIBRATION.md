# Private route demand/price calibration v1

Classification: **CALIBRATED_GAME**, not measured Indian Railways traffic,
seasonal patterns, willingness to pay, taxes, or legal tariffs.

* The price reference and initial request volume come from the existing route
  policy and authorised service capacity. The reference duration is the
  scenario's deterministic route-time estimate, including scheduled dwell.
* Passenger candidates are 95%, 100%, and 105% of the nominal paid fare,
  rounded down to paise once, bounded by the original cap and the authorised
  per-paid-passenger refund. Freight candidates are 96%, 100%, and 104% of
  the original paise per tonne-km rate, with the service multiplier intact.
* Default easy and realism passenger price elasticities are −1 and −1.2;
  freight is −0.7 and −0.85. At a hypothetical +10% price, the sensitivity
  equation admits roughly 9–11 fewer passengers and 6–8% less freight before
  the real quota/capacity limits. These are design anchors for conservative
  sensitivity and congestion management, not estimates. Time elasticity is
  lower (passenger −0.35/−0.5 and cargo −0.15/−0.25); price/time ratios are
  bounded to [0.85, 1.2]. No real deployment depends on these game values.
* The yearly cycle uses 365 simulation days with twelve deterministic
  equal-length intervals and separate zero-mean seasonal profiles. The
  single authoritative clock selects the interval. Current operating
  condition scales service quality on [0.85, 1] for passenger and [0.95, 1]
  for freight. Neither adds stock or advances time.
* The quote optimizer evaluates at most nine price vectors using the same
  authoritative market reservation allocator, active cohort, segment seats,
  and freight mass constraints. The original trip-cost estimate and the
  configured passenger refund are represented in its objective; neutral
  modeled per-seat/tonne variable cost avoids duplicate accounting.
* Winning quantities and exact rates are sealed with the booking. No
  re-pricing occurs on settlement or reopening. A manually edited licensed
  passenger fare takes precedence and uses the established manual path.
  Repositioning, markerless pre-existing recipes, and snapshots do not change.

Verification covers constrained/high-capacity optima, season and condition
boundaries, locked refund floor, two difficulty profiles starting at ₹10 lakh
and one train, freight ownership/licensing/booking/arrival/settlement, owner
fare editing through licensing, old recipe opening, restart, and idempotent
settlement. This does not establish empirical passenger gravity, station
catchment counts, a complete mixed-wagon economy, or a year-long production
balance on its own.
