# RC16: line energy on a continuous wheel-work trajectory

`src/rail/movement/continuous-electric.ts` accepts the same directed analytic
trajectory used for position, ETA, and arrival. It does not solve a second
movement model and keeps fractions of a second for auxiliaries. The position
profile supplies wheel work; configuration supplies motor/generator efficiency,
generator power, explicit per-edge allocated grid/storage reception, sink
priority, auxiliary power, and initial storage headroom. Missing reception
is not inferred from route electrification. Stationary auxiliary time is a
separate input in microseconds from the authoritative journey chronology.

Wheel braking availability follows the signed force curve with a linear
velocity ramp. The adapter integrates its cubic power polynomial at derivative
and capacity crossings; a generator with a 4 kW rating cannot recover
4 kW throughout a 10 s braking interval whose final instantaneous mechanical
power is below that. The tests use an analytic example in which a linear
10 kW to zero ramp recovers 32 kJ, not 40 kJ. It then applies finite
concurrent sink power allocations. In storage-first mode the grid takes
priority after the available storage is filled, even inside a single ramp.
Accepted storage and grid recovery never exceed potential, and rejected
recovery is explicit. Import is never netted against export or storage.
The arithmetic conservatively quantizes positive imports up and credits down
to integer microjoules from the binary64 trajectory, then rounds the gross
import once to whole Wh. All coefficients in tests are fictional examples.

This is a deterministic physics-to-electric-energy adapter, not a new tariff,
operator settlement, shared network electricity simulation, or permission
to credit exports. A production caller should reuse the trajectory generated
inside movement, provide project-validated calibration and grid capacity
allocations, bind the calculated gross import to reservation and settlement,
and verify restart parity before enabling the policy. Storage discharge and
commercial export are not modeled.
