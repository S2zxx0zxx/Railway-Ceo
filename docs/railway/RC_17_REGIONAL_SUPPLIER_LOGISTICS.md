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
