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

## Opt-in commercial settlement

A trusted dispatch lifecycle can supply `electricMotion` for the exact
calibrated locomotive and ordered route, using continuous-v2. R23 derives and
locks per-edge gross draw and braking/reception evidence from the movement
profiles, then reserves the entire trip's gross import and the configured
maximum dwell/turn auxiliary allowance in whole Wh. Locomotive, traction,
route order, time basis, running power eligibility, and reception limits are
checked before use. Revised time or user-supplied regeneration cannot replace
locked physical evidence.

On arrival or allowed station cancellation, canonical reached-edge evidence
selects a physical prefix; dwell is charged from the actual timeline. The
result closes that reservation atomically, including the lot cost at the
locked unit price. Recovery is informational, with conserved
trip-scoped initial headroom and no transfer into paid stock, negative energy
bill, or player revenue. Authenticated reopen reconstructs the same plan and
checks exactly-once settlement. Policies absent from existing scenarios keep
their unchanged schemas and consumption path.

The end-to-end synthetic case reserves 40 Wh. Full arrival consumes 39 Wh;
a station cancellation consumes 20 Wh. The market mirror and accounting
postings reconcile and saved settlement replay is idempotent. Shared physical
receptivity scheduling, persistent cross-trip state of charge, actual
locomotive coefficients/tariffs, and default activation are still outside the
verified fixture; the opt-in model does not certify them.
