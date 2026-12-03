# RC-19 Dhanbad mineral and Tatanagar steel

New private game recipes link two already configured freight corridors to one
material journal. The opening Dhanbad stock is finite, and mining obeys the
game's daily production rate and warehouse capacity. Mine departures reserve
both loaded stock and room in the plant's receiving warehouse, in the same
atomic commit as train movement, energy, staffing, ticket/cargo and cash.
No later departure can use stock or warehouse space already held.

Only measured delivery credits the Tatanagar input bin. At each explicit
daily production boundary the plant processes up to six complete batches
of 50,000 kg mineral into 36,000 kg steel each; storage is finite and the
difference is visible process waste. Unused shift time does not manufacture
steel retroactively from cargo that arrives later. Outbound finished steel
is committed against actual plant stock and counted at Bilaspur only on
arrival. Before departure, cancellation returns cargo to its source; a
non-delivered load on an underway cancellation becomes accounted transit
loss rather than teleporting back to the origin. The route contract binds
commodity and origin/destination; validation checks real freight, terminal
and dedicated industry receipts on authenticated restore.

The measure is game calibration, not Indian production statistics or
real railway operations. Each named industry yard is a playable game
siding so a freight asset can be acquired at the mine. Empty freight
movements return to the plant and mine with actual travel/consumption,
no paid cargo, and the authorized destination yard. Existing saves keep
their prior recipe, starter, cash, inventory and yard authorization.

Coverage includes stock contention, finite receiving space, no premature
processing, waste and loss, pre-departure release, actual private freight
acquisition, coal arrival, next-period steel, delivered steel, empty return,
balanced cash ledger and exact reopen. Bulk mixed commodities at intermediate
stops and broader economic release gates are separate.
