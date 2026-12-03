# RC-17: market availability uses the authoritative game clock

Before this change, if a fuel lock or a consultant expired between spot-price ticks or purchases, the finance read model still reported it active against the last market journal timestamp. The command gateway already advanced its candidate market to the authoritative simulation time and enforced expiry, so the displayed status and accepted command could disagree.

Market availability now projects from the saved market at the current authoritative simulation second. It shares exclusive expiry rules with market replay and the procurement gate. The finance and private energy screens consume the projection instead of recomputing the countdown or guessing from another clock. `availabilityAsOfSimS` records the read-side timestamp; `simTimeS` remains the last recorded market event. Prices, RNG, price history, inventory, commitments and locked price bases are not recomputed. No events, journal writes, financial terms, saved configuration or existing save/receipt identity change.

Private V6 regressions exercised the actual company finance authority: register a short lock, advance between spot ticks, reload a serialized state, observe no drawable quantity at expiry, and reject the matching draw without a write. A consultant hired one second after a day boundary loses its benefit at the exact expiry second; the resulting contract retains the preexisting base discount. Both assertions failed against the previous implementation before the fix.

## Regional spot policy, version 1

New private company creation persists the explicit `regional-market-v1` choice
and uses regional balance in the authenticated opening market book. Historical
choices, including `starter-v2` without that distinct marker, keep their exact
original genesis.
The existing dispatch financial boundary advances the market on the global
simulation clock, and that same market supplies the spot diesel purchase price
and the prepaid-electricity contract's price basis. No second timer, UI calculation
or background service is used. Older saved books without the field still use the
same original RNG sequence and recurrence, including when reopened under the new
scenario recipe. Existing price locks and booked lot carrying costs are not repriced.

For a unit with normalized demand `D > 0` and effective supply `S >= 0`, the
mean shifts by `shockAmplitude * (D-S)/(D+S)`. A scheduled disruption reduces
effective supply through a bounded multiplier on the half-open tick window.
The target and final price are each constrained to the existing market bounds;
signed integer division truncates toward zero. A new tick still draws exactly
one xorshift sample per unit in canonical order. Catch-up and snapshot replay
use the same tick routine, and advancing inside one tick shares the immutable
history rather than cloning it.

The provisional India scenario deliberately labels its one regional profile
`CALIBRATED_GAME`, not measured India demand/tariffs. Its four 90-day seasons
use balanced baseline 10000 bps and demand deviations of ±2000 bps, phase-shifted
between diesel and electricity. Explicit fictional stress windows are electric
days [45,47) and diesel days [135,138), with 50% modeled supply retained. Existing
Easy/Realism shock amplitudes provide the response scale; the stress changes the
price target, not the quantity of already owned stock. These profiles are first
production gameplay inputs, not external econometric acceptance.

The regression suite covers the exact normalized response to a full supply
disruption, expiry and recovery, legacy golden RNG sequence and saved-book
restore, opening cash, paid diesel/Wh through real private finance, immutable
prior cost bases, and 1/7/30/90/365-day market trajectory and replay equality.
The market-only horizon test is not an annual end-to-end company simulation.

Remaining RC-17 calibration inputs include reviewed retail/wholesale benchmarks
and independently licensed regional demand/supply or rail procurement datasets.
[PPAC metro diesel retail series](https://ppac.gov.in/retail-selling-price-rsp-of-petrol-diesel-and-domestic-lpg/rsp-of-petrol-and-diesel-in-metro-cities-since-16-6-2017)
and [CERC short-term electricity market reports](https://cercind.gov.in/report_MM.html)
are comparison sources, not railway contract prices or published values used by
this policy. Multi-region trading, empirical coefficients and the original
10,000-tick history budget remain separate requirements; RC-17 is not complete.

## Regional physical delivery, version 2

New private companies persist a separate `regional-market-v2` choice. When
set, the scenario derives baseline daily supply for each unit from one initial
depot fill: 100,000,000 mL diesel and 1,000,000,000 Wh electricity. These are
fictional playability limits, not regional supplier quotations. The simulation
applies each unit's existing supply index and outage-retained fraction to that
baseline, rounding once to a whole raw energy unit. For example, a 50% outage
allows half the baseline delivery for that unit without destroying existing stock.

Spot purchases, contract draws and electricity prepayments all debit this same
per-unit supplier quota. Buying in split lots, reopening an authenticated book,
or advancing inside a price period does not reset it. A successful purchase
posts the original inventory and accounting events; rejected over-capacity
attempts leave the immutable candidate and cash untouched. An ordinary
price-lock contract holds price, not promised supplier throughput. Availability
and the purchase slider show usable supply headroom; consumption of owned
stock does not use it. One scheduled tick replenishes availability; skipped
periods do not accrue spare quotas. No new clock or volatile state is required:
warm and cold replay reconstruct the quota from the existing journal.

Legacy and regional v1 books retain their exact historical policy bytes and
have no delivery restrictions. This version adds actual regional scarcity to
procurement on the existing active command path. It is still a single-region
company market; interregional logistics and empirical calibration are not
covered.
