# Private V6 production calibration

## Identity and activation

New companies carry the persisted `calibrated-traction-v1` and
`contribution-fares-v2` choices. Existing unversioned and previously versioned
choices rebuild their prior recipe; authenticated balances, history and the
₹10,00,000 / one starter train opening rule are not migrated. No public signing
or asset replacement is part of these changes.

The private game builds the route and selected consist in
`createIndianPlayableScenario`, then `prepareMovement` and `prepareDispatch`
share that graph, timetable and simulation clock. `continuous-v2` supplies
progressive braking, position, ETA, and wheel work. R23's bound calibrated diesel
or electric plan reserves owned inventory and measures/settles from verified
arrival or cancellation. The quote uses the same stock lot allocation and
operations reducer as settlement, for anticipated access, terminals, crew and
energy carrying cost; fixed company overhead and depreciation remain separate.
No candidate posting or reservation mutates the saved state. The quote is
recomputed through the verified command gate before committing.

## Formation assumptions and checks

This is a `CALIBRATED_GAME` profile for named fictional vehicles, not a published
specification of their real-world counterparts. It covers the explicitly
configured single-mode passenger and freight families. Mixed-mode and
uncalibrated services retain their old model. The provisional India corridor
uses a nominal flat profile where measured gradient/cant data are unavailable;
it must not be described as surveyed track. Passenger weight is 85 kg per
design seat; homogeneous freight uses its configured volume/mass limit as the
design load, not weight telemetered for an individual trip. Actual per-journey
weight variation, wagon axle distribution and mixed consists require further
policy and validation.

Take the existing game's nominal Wh/km or convert nominal mL/km by fuel density
and reference BSFC. Multiply by the reference speed in km/h to get watts;
subtract auxiliaries and map through traction efficiency. Divide wheel watts
by reference m/s to obtain resistance in N. The 70/15/15 share at reference
speed fixes the constant, velocity and velocity-squared terms. Units are
N, N/(m/s), and N/(m/s)^2. Reference speed is capped at 90 km/h (passenger)
and 65 km/h (freight). Rated power, adhesion, progressive service brake response,
and vehicle masses are bounded game model parameters; no extrapolation of BSFC
outside the rated load domain is permitted. The measured effective braking
profile is the simulation curve, not an RDSO field result.

Comparison sources: [USDOT train simulation and Davis decomposition](https://railroads.dot.gov/elibrary/us-dottsc-train-performance-simulator),
[RDSO WAP-7 power/tractive performance](https://rdso.indianrailways.gov.in/uploads/files/20250501_128_Rev1_Approved%20Specification_WAP7_To%20be%20uploaded%20on%20RDSO%20website.pdf#page=28),
[RDSO WDP4D diesel comparison](https://rdso.indianrailways.gov.in/works/uploads/File/Pamphlet%20on%20WDP4D%20Locomotive.pdf#page=2),
and [US EPA BSFC method](https://nepis.epa.gov/Exe/ZyPURL.cgi?Dockey=P10102U0.TXT).
They bound the interpretation of the model; their coefficients were not
relabelled as measurement of a fictional train. The electrical receptivity
allocation is a bounded per-trip game assumption. Gross payable electricity
is never netted against simulated export, and no sale or persisted storage
capacity is invented.

## Retained gates

Commercial cadence admission now enforces a configured recurring departure
window using the current clock, but the existing private release has no
unattended future commerce reservation across crew, cash, capacity and energy.
The active campaign tests must log terminal blocked conditions, market
purchases, trips, balanced ledgers and save/reopen, not infer profitability from
an idle clock. Compression remains 300× Easy and 180× Realism pending a
player-cadence decision informed by measured scenarios, not a new clock.
Regional delivery quotas operate within the current game market; shared
cross-region imports, empirical forecasts and independently supplied OD
coefficients are not certified by this change.

### Clock calibration decision

On a fixed 5-second wake cadence, the new Easy diesel profile settles the
three benchmark routes at 25/80/95 wall seconds with 300×; the same journeys
would take 40/130/155 at 180× and 55/195/230 at 120×. The new Realism electric
profile settles at 35/120/135 seconds with 180×, versus 25/70/85 with 300× and
55/175/205 with 120×. The three routes are Mumbai–Pune, Howrah–DDU and
Delhi–DDU, with mode-specific topology where applicable. Direct/reopened
authority agreed on duration and exactly-once postings at each rate.
Keep the shipped 300× and 180× time policies: they already distinguish the
two interaction cadences without a save migration. These wall samples model
fixed observation ticks, not a handset benchmark or a player study.

### Return container services

New companies opt into the versioned `container-returns-v1` opening recipe at
creation. Nagpur–Mumbai allows both supported freight locomotive models;
Bengaluru–Nagpur is wired for the compatible electric freight model. Both
directions use canonical container claims and shared demand rather than an
empty teleport or an extra train grant. The previous recipe remains
reconstructible and keeps its existing opening, demand and authenticated saves.
These are game services, not published freight schedules. The funded freight
verification performs successive complete commercial loops with locked prices,
electricity purchases, service jobs and settled cargo across the horizon. A separate
starter-ledger check finances the first freight trip with two genuine in-game loans.
Neither case proves debt service sustainability for a full year at starter capital.

### Weekly passenger gravity

New companies use `passenger-gravity-v1`: weekly directed OD inventory
proportional to fictional origin and destination catchment indices and
`(200 km + great-circle distance)^-2`. The scale is 14,000 seats (Easy)
or 8,400 (Realism) for a 200 km reference with weights 1000/800. Other
endpoints use named game weights 1000, 800 or 500 and bounded positive
counts. These are gameplay parameters, not real station traffic data.
Each week opens on the authoritative simulation clock. A quote can preview
an unmaterialized weekly cohort; only dispatch writes its directional stock
and reservations. Locked fares, bookings and settlement keep their original
cohort ID. A reopened save verifies the anchor and derived cohort identities.
Previous saves keep their old windows and checksums.

### Freight monetary scale

The [Indian Railways FY2024–25 statistical summary](https://rb.indianrailways.gov.in/public/cms/pdf/reports/Indian_Railways_Annual_Statistical_Statements%2C_2024-25_%28Bilingual%29/Statistical_Summary_Sheet%2C_2024-25_%28English%29/2026/06/1782387175503STATISTICAL_SUMMARY_SHEET%2C_2024-25_ENGLISH.pdf#page=1)
reports 173 paise per net tonne-km for the national average. The new Realism
baseline uses 173 and Easy uses a rounded 25% game uplift to 216, versus
historical game baselines of 18,500 and 24,000 respectively. These are not
claimed local tariffs. Candidate fares retain the bounded freight band and
write actual rates into the locked contract. An initial tariff-only test was
loss-making with the old 113 tonne allotment; the new outside-option calibration
targets 280 tonnes at opening in Easy and 230 in Realism before adjustments.
This is a fictional OD-market calibration, not measured load share.
It does not change mass/volume caps or interpret these amounts as measured
trip weight. Route competition, pooled booking and stock depletion still bound
actual loaded quantities. The old policy is reconstructed unchanged when
reopening existing companies.

### Starter service selection

The exact default opening matrix exposed Bengaluru diesel selecting a
catalogue candidate that the routing authority had rejected. The newest
recipe picks the first locally originated passenger template actually
accepted for the starter out of the existing corridor list, and sponsors a
compatible return if present. Bengaluru diesel now starts on the existing
Bengaluru–Pune branch and not the unavailable Bengaluru–Nagpur path. The
regression checks all 4 hubs × 2 starters × 2 modes, ₹10 lakh and a single
train, licensed assignment, worker reconstruction, paid energy, a balanced
ledger and replay-safe terminal settlement. Earlier versions keep their
historical recipe rather than mutating authenticated opening ledgers.
