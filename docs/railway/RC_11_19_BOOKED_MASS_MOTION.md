# Booked payload and operating physics

This version of private traction replaces the design maximum payload with
the authoritative reservation for one through itinerary. Existing private
recipes keep the same static movement, source hash construction and dispatch
receipt schema. The new recipe requires the V2 continuous solver, a precise
diesel or electric model and whole-route claims. A multi-stop service can
have dwell stops, but the configured claims must board at the first stop and
alight at the last. An incompatible manifest fails rather than silently
treating all intermediate loads as equal.

Mass is integer kilograms: certified game model tare plus booked cargo and
85 kg per booked passenger (the same fictional design base used by the
existing wear policy). The total is bounded by the exact configured
seat/volume/weight capacity. The game model keeps the existing traction power,
drag coefficients B/C and brake response; rolling coefficient A, braked mass
and maximum applied service braking force scale by the actual-to-design mass
ratio. This is calibrated gameplay, not an observation that measured trains,
vehicle load distribution or brake hardware follow these factors.

Bookings and price selection are side-effect-free candidates. Demand price
sensitivity keeps the published reference schedule; once bookings are selected,
the actual mass determines the promised time, occupancy, crew duty, physical
wheel work, energy reserve and consumed energy. The dispatched receipt records
its locked mass; the authenticated save reconstructs and cross-checks the
manifest, movement phase, promised time and energy plan. Departure, previews,
recovery and arrival cannot substitute a client-supplied mass or movement
schedule. For old recipes the new receipt field is absent. The runtime uses a
bounded cache, not a new source of persisted physics assertions.

Explicitly not closed by this version: axle-local force limits, mixed wagon
pools, varying payload across station stops, surveyed geometry, shared storage
or industry production/consumption. Do not clear those consolidated ledger rows
on the strength of this change.

The initial loaded funded freight replay completed 52 paid trips at day 365
with 443,619,405 paise in full-year accounting profit and zero debt. The
previous version's same tariff and factory fixture had 90,002,384 paise
profit. This is the observed game impact of the changed operating path, not
evidence about real-world train consumption. The focused motion test checks
empty/full phase and wheel-work differences, same-capacity full reference,
configuration bounds, live booked mass, occupancy, locked duration and
energy, exactly-once settlement, authenticated restore and prior recipe
preservation. A separate 97-test run covered existing envelope, timing,
movement, diesel and electric behavior.
