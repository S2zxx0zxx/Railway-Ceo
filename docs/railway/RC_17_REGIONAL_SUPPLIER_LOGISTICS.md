# RC-17 regional supplier contracts

New private games may source power and diesel from distinct fictional game
regions. The selected company hub determines the home exclusion. Approved
external counterparties have distinct price multipliers, shipping rates,
whole-unit period capacities and simulation lead times. All figures are
versioned and calibrated for gameplay, not energy-market or railway
observations. The scenario pins the exact supplier policy hash.

The player can lock an optional landed-price contract in the energy panel.
It does not yet spend cash or increase inventory. Before its exact arrival
time a draw is rejected; after arrival the player may use the outstanding
contract subject to expiry, each supplier/unit's independent per-period
delivery quota, financial status, local stock capacity and available cash.
The authoritative purchase records a single inventory lot and ledger debit
at the locked rate. Domestic spot/prepaid rules and existing saves are
unchanged. A locked option is not a prepaid or guaranteed advance-capacity
shipment: competing options can exhaust that supplier's period quota.

Verification covers distinct peer throughput, shared exhaustion across
contracts, new-period replenishment, locked landed maths, and a real
private cross-region Wh contract whose premature draw leaves the
authenticated save unchanged, followed by real cash/inventory settlement
and deterministic recovery. Physical depot-to-depot routing, multi-hop
transfer loss, overlapping producer/consumer commodity inventories, and
release integration remain open separately.

## Version 2: independently clearing supplier calendars

Only new games select the versioned balanced supplier network. West, east,
Deccan and north are fictional game regions; the selected home region is
excluded. Each remote supplier and energy unit has an explicit seasonal
demand/supply profile and a bounded disruption window. No real market input
or physical transfer measurement is claimed.

For a given market tick, normalized demand is seasonal demand times 10,000,
and supply is seasonal supply times the remaining fraction after disruption,
all in the same fixed-point scale. Available deliveries are the floor of
base capacity times supply divided by 100,000,000, minus already-delivered
units. The nonnegative capacity is bounded by the energy quantity limit.
The difference over the sum of demand and supply adjusts the supplier's
existing quote factor by at most 500 basis points. Landed prices retain
upward whole-paise rounding and the same shipping fee. The UI indication and
the actual locked offer use the same calculation. No cash is committed or
supplier capacity guaranteed before the draw; no existing quote reprices.

An outage removes only that supplier/unit's current capacity; other supplier
quotas and owned inventory continue to work. At recovery, restored capacity
becomes available according to the canonical simulation clock. The live test
exercises a locked quote, rejection without mutation above the outage quota,
a second supplier unaffected, post-recovery paid delivery and cold replay.
Version 1 remains decodable without new keys or amended prices. This does not
implement a physical depot-to-depot transfer or assert real-data calibration.
