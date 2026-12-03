# RC-11 continuous envelope: implementation checkpoint
Status: PARTIAL. No production dynamics policy or save identity was changed.

The previous movement planner computes a separate rest-to-rest trapezoid per edge, including ordinary graph vertices. RC-11 now computes one boundary speed per connected edge junction. A declared operational stop forces zero speed independently of dwell. Forward acceleration and backward braking bounds use squared integer mm/s and exact force-to-inertia ratios; the analytical peak is rounded down. Submillimetre-per-second peak quantization can leave a small cruise leg on an otherwise triangular profile. Each edge partitions its distance into acceleration, cruise and braking. Continuous time is returned in seconds, without integer per-edge rounding.

The solver reuses the RC-09 adhesion, power, Davis and signed grade bounds. Equivalent rotating mass affects inertia only. This conservative solver assumes piecewise constant track and guaranteed force bounds over each edge's full operating speed range; it is not an optimal-control, brake-build-up or safety-signalling model. It does not infer cant, reaction time, traction curves or actual infrastructure limits. Reference methods: [FRA train performance simulator](https://railroads.dot.gov/elibrary/us-dottsc-train-performance-simulator) and [ERA braking curves](https://www.era.europa.eu/domains/european-rail-traffic-management-system/braking-curves). No real parameter is imported from either source. All fixtures are analytical and synthetic.

Tests: `vitest run tests/railway-rc11-continuous-envelope.test.ts tests/railway-rc09-physics-envelope.test.ts` (21 passed), `tsc --noEmit -p tsconfig.json` (passed). New cases measure short/long profiles, ordinary junction continuity and analytic position/velocity sampling, operational stops, upstream speed restriction propagation, signed gradients, rotating inertia, infeasible downhill braking and 120 deterministic varied routes.

Remaining: canonical fractional-time binding and event-boundary handling, production route/catalogue integration, versioned source-bound parameter policies, brake response/margin, curvature/cant inputs and load-aware integration. Keep legacy movement and save identities unchanged until there is a verified production policy.

## Fractional crossing checkpoint

The shared running-block timeline now projects distance and speed from the continuous solution and exposes cumulative crossings plus outward, half-open whole-second occupancy bounds. A synthetic 2,100 m path took 109 simulation seconds whether split by 100 consecutive one-metre edges or left as one edge. Those 100 edges each cross in 0.04 s at cruise. A second synthetic case reaches the destination physically at 67.04 s and uses tick 68 as its earliest scheduler handover. Both are exact fixture scenarios, not measured track or timetable data. This remains a calculation contract only: scheduler, reservation union, journey settlement and production wiring remain unchanged. Three focused suites passed (23 tests), plus TypeScript.

## Brake response and directed cant

An exact millimetre stopping-distance budget accepts separately supplied reaction time, brake build-up, upper free-running acceleration, lower braking deceleration, and explicit margin. It credits no braking until full build-up and checks the higher brake-entry speed. At 90 km/h, 0.7 m/s² and two seconds' reaction, the upper rounded result is 496.429 m. A directed cant speed cap is applied to the continuous solver only if supplied as explicit radius, effective cant and permitted imbalance. These analytical fixtures do not validate production geometry or tune a train, and the stopping-budget helper is not yet used for route safety policy. Focused RC-09/11 suites: 26 passed; both TypeScript projects passed.

### Explicit brake response in the trajectory

An edge may supply its own reviewed integer `brakeResponse.reactionMs` and
`brakeResponse.buildUpMs`. The backward pass constrains incoming speed before
the braking edge, and peak selection allocates the response distance before
established service braking. In SI units the extra distance is
`v_peak × (t_reaction + t_build-up)`, added to the exact acceleration and
braking distance terms. Both speed searches use BigInt inequalities and
retain the highest feasible whole mm/s. The existing cruise duration contains
the pre-brake speed hold, so sampled time, track reservations and downstream
continuous wheel work share one trajectory. No additional scheduler or energy
clock is introduced.

This **conservative response envelope** credits zero brake force throughout the
two delays. It does not simulate the actual progressive increase in force
during build-up. The hold requires an admissible throttle policy: the route's
conservative passive-resistance lower bound cannot be negative, and established
traction under the speed bound can sustain the hold. An unsupported downgrade
fails closed instead of assuming brakes are available during uncredited time.
If fitted per edge, the delay is accounted for separately on each braking edge;
a future policy could carry already-applied brake state across edges only with
validated evidence. Virtual hold time, force and slack are not signal clearance.

The synthetic 100 m test has one-second-per-m/s acceleration/braking and a 5 s
combined delay: the peak is 7.807 m/s, compared with 10 m/s previously. A 60 m
station approach also caps incoming speed on the prior edge at 7.041 m/s.
Tests check the sampled response interval and work/energy conservation. This
option is not enabled by any default scenario or default save format.

### Linear-force response policy

Using `brakeResponse.mode: 'linear-force-v1'` explicitly opts in to
progressive net service force. After reaction time passes at held speed, net
deceleration grows from zero to the established bound `b` over `T` seconds.
During build-up, `v(t)=v₀−bt²/(2T)` and `s(t)=v₀t−bt³/(6T)`. If a stop or
junction cap is reached early, `t=√(2T(v₀−v_exit)/b)`. Otherwise the trajectory
continues with established braking after the ramp. The search compares exact
integer/rational distances (squared for partial ramps) before choosing whole
mm/s, and sampling uses the piecewise closed-form trajectory. The same safe
hold condition applies before and at engagement. It is a simulation
controller model, not signal clearance or inferred brake test data.

Wheel force is computed from that same velocity and inertia:
`F_wheel=m_eff·dv/dt+A+Bv+Cv²+F_curve+mg·sin(θ)`. The ramp uses polynomial
integration with sign-separated traction/braking; existing linear phases keep
their original path. The diesel adapter integrates the load × BSFC polynomial
over supplied power knots, and electric recovery clips exact ramp energy against
generator, grid and storage limits. Neither route replans nor the electricity
ledger infer permission to use rejected energy. Tests independently check
the full/partial ramp distances, delayed position and speed, work balance,
variable-phase fuel, and electrical conservation.

Without the explicit mode, the previously accepted conservative hold behavior
and profile shape remain unchanged. No fictional production calibration,
default activation, or cross-edge brake-pressure state is introduced.
