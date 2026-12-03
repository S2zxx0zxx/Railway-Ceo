# RC13: same-tick crossings and physical running time

The versioned continuous-v2 scenario binding keeps the existing R32 integer
scheduler and half-open track reservations. A short edge may legitimately have
two boundaries scheduled for the same second. They remain ordered phases, even
across a budget-limited save and restart. Terminal commands may not jump pending
events. Legacy and continuous-v1 recipes keep their previous meaning.

For each v2 edge, physical running time is derived from the continuous solver,
rounded outward once to integer microseconds (less than 1 μs excess per edge).
This is not another simulation clock. The associated R23 plan explicitly locks
its evidence time basis; a report cannot substitute whole seconds for microsecond
evidence. Exact integer arithmetic uses the finer duration for auxiliary energy
and speed-band checks. Route-time bounds and inventory reservations remain
conservative, and the existing calibrated nominal-distance traction coefficient
is unchanged. The same evidence is reconstructed during reopening.

Verification: synthetic 2,001 m trip with a 1 m same-tick intermediate edge,
snapshot interruption, occupied resource, authoritative arrival, exact booked
fuel, both resumed and direct settlement, and retry without duplicate posting.
The test is not an assertion of real track, field-measured engineering inputs,
or activation of continuous-v2 in the default new-company runtime. Real inputs,
calibration, continuous-versus-legacy release acceptance and traction/regen
replacements remain open.
