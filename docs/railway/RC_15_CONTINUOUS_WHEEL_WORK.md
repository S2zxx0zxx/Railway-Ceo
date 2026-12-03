# RC-15 / RC-16: motion-to-wheel-work evidence

The bridge calculates Joules from the analytic profile used by the continuous RC11 solver. It uses loaded effective inertia, directed grade (actual consist mass, not equivalent rotational mass), curve resistance, and Davis coefficients. Negative wheel power is isolated before integration. It is not subtracted from traction or credited to a grid. The split uses a bounded sign search followed by analytic polynomial integration of force times velocity. Results use finite binary64 SI values, not inventory quantities.

Integration contract:

* For an eligible running block, continuousMovementWork(edges) returns the matching immutable profile and signed work in one call. Use those profiles as the movement authority, with the same block splits and authorized loaded-train inputs. Do not compute a separate energy speed from rounded event time.
* dieselShaftWork applies explicit drivetrain efficiency and a specified shaft-driven auxiliary load. It returns shaft work and interval power bounds. Electrical conversion and grid receptivity are separate.
* BSFC settlement needs calibrated locomotive-specific fuel maps and explicit idle/off modes. The legacy fuel helper still expects whole-second intervals and constant shaft power; use the new variable-power contract for a continuous model. The bridge does not modify R23 settlement or authorize a change to fuel prices, regeneration credit or old saves.
* Station dwell and turn waits remain outside each running block, with explicit idle/off and auxiliary treatment in the consumer.

Synthetic analytical fixtures verify 50 kJ each of traction and braking for a lossless 1,000 kg train peaking at 10 m/s, a force sign crossing, equivalent subdivision, grade/curve resistance balance and 117.5 kJ shaft work at 80% efficiency and 500 W auxiliaries. None are real locomotive calibrations.

Variable-power consumption: continuousDieselConsumption splits running
intervals at each explicitly supplied load knot. In each bracket shaft power
is cubic in normalized velocity, and the linearly interpolated BSFC times
power is degree six. Its analytical integral is evaluated in Bernstein form.
Mass is in mg (W·s times mg/kWh divided by 3,600,000), with binary64 root
partitioning and compensated accumulation. This is not a per-edge fuel
ceiling or a sampled average. The API performs no inventory quantization:
the caller must accumulate all running and idle evidence, reserve a validated
upper bound, and apply one conservative whole-mL quantization through the
authoritative ledger. Do not use the returned raw number as a decimal ledger
quantity or as a conservative reserve without a validated numeric tolerance.

A 0%-load BSFC knot, if supported, is a supplied limiting curve value, not
an invented default or an idle fuel rate. Zero-shaft intervals use a separate
explicit idle/off policy. Out-of-envelope power rejects instead of extrapolating.
No production locomotive curve or auxiliary/running mode has been assumed.

## Versioned R23 settlement binding

A trusted scenario can opt into lifecycle.actualSettlement.energyPlans[].dieselBsfc
(schemaVersion 1, CALIBRATED_GAME, source SHA, exact catalogue model). The
configuration must provide continuous-v2 movement for an all-diesel route.
Dispatch derives per-edge work from the already accepted movement profile
once when preparing the scenario. The selected BSFC mode does not also book
the catalogue per-kilometre cost or its legacy idle/auxiliary charges.

The bound R23 plan hashes the policy and ordered per-edge running microseconds
and mass. Motion mass is quantized to the nearest microgram per physical edge;
running time is not quantized to scheduler seconds. Dwell/turn use an explicit
idle/off mode and whole authoritative seconds; idle fuel uses the supplied
mg/hour rate, which must already include any intended idle auxiliary loads.
All microgram and dwell terms are accumulated with BigInt and one ceiling
to mL is taken at the inventory boundary. Reserve uses every planned running
edge and configured maximum dwell per edge. The full physical route and all
permitted station-cancellation prefixes cannot exceed that reserve.

Settlement requires each observed travelled edge to match its locked distance
and precise time. Intermediate cancellation only consumes verified completed
edges and actual elapsed dwell. Existing market lots, cost basis, book close,
double-entry expense, and replay reconciliation remain the authorities.
No setting was added to the default scenario; older policies/book shapes are
unchanged. Locomotive-specific field calibration and production enablement
remain separate prerequisites. The generic expected-cost quote field is not
recalibrated by this patch; reserved mL and settled fuel cost are authoritative.

C25 fixtures: 322 mL reserved for a two-edge run; actual 280 mL on arrival,
137 mL if cancelled at the intermediate station after ten seconds of dwell;
246 mL on a separate continuous route containing a one-metre physical edge
with coincident scheduler ticks. The test purchases the synthetic diesel lot,
checks the carrying cost and accounting entries, and reopens before and after
settlement to check replays. Fixture values are not real locomotive data.
