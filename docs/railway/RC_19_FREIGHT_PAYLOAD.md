# RC-19 — volume-constrained homogeneous freight (partial)

Base: `2a715b2b93d5dc3169c34e317be4d4e8e7b79d2e`. The historical R21 OD book already conserves mass per segment and expires windows without invalidating in-transit deliveries. The dispatch plan previously enforced only the catalogue's rated mass. An opt-in freight load declaration could not be represented and was rejected as an unknown template field, so a light bulk cargo could not be limited by occupied space.

## Exact capacity boundary

A trusted scenario may bind one homogeneous freight load to an explicit dispatch template: usable volume in integer litres; representative bulk density in integer g/m³; a commodity ID; and a source digest classified as `CALIBRATED_GAME` or `REVIEWED_INPUT`. Usable volume is not gross container dimensions. Evidence classification and hash are inputs to be independently audited, not independent validation by this module. The template must include freight demand claims. Passenger volume and seat allocation are not changed.

`effective payload kg = min(catalogue mass rating kg, floor(usable litres × bulk density g/m³ ÷ 1,000,000))`.

The volume and gram conversions follow the [BIPM SI Brochure](https://doi.org/10.59161/AUEZ1291). The arithmetic stays in BigInt until the smaller bounded integer is chosen; no default density/volume is inferred. This effective mass replaces the catalogue-only input to the existing authoritative per-segment freight allocator, which then drives R22 freight terms, delivery proofs and cash postings. Its opt-in configuration digest and recorded demand capacity are checked on reopen; legacy templates omit the new field and retain exact startup, worker and save identity. No second scheduler or demand book is introduced.

## Evidence and boundaries

Two pre-change synthetic aggregate tests failed on the unrecognized template declaration. Six focused suites passed after the change (196/196). A synthetic 49 L × 100,000 g/m³ load limited the actual quoted and settled consignment from 10 kg to 4 kg. Cargo revenue was 400 paise; passenger allocation/revenue remained 20 seats/2,000 paise. The test reopened from reconstructed worker recipe, rejected mismatched configuration, reconciled the original 100 kg bucket to 96 available plus 4 served, and replayed settlement without a second posting. Independent C12 synthetic seasonal windows proved that a late delivery remains in its original 10 kg window while the subsequent 5 kg window is separately reserved and unchanged by that delivery.

## Private V6 setup activation

New private-play companies persist the `bulk-v1` freight profile revision. Existing choices have no such flag and reconstruct identical opening state, dispatch recipes and configuration IDs. The immutable revision is hashed into the template evidence. All model volumes and route commodity densities in `private-freight-load-policy.ts` are declared fictional game coefficients, not real capacities, material surveys or wagon/axle approvals. Dense fictional flows remain constrained by the existing mass rating; the explicit light loads can be volume-bound. Example: the private Mumbai–Nagpur diesel template binds `2,100,000 L × 550,000 g/m³` to a `1,155,000 kg` limit, below the catalogue's `2,400,000 kg`. The actual private quote, demand allocation, settlement and restart were exercised with this bound. The saved legacy identity and ₹10,00,000 single-starter opening were independently checked. No map, UI, rolling stock or pricing coefficient is changed.

No private V6 real source data, wagon value, route-level commodity demand, density, terminal throughput, live tariff, or geography is asserted. A single effective homogeneous load does not model mixed commodity densities, container geometry, axle loads, packing/securement, or terminal handling. Full RC-19 still needs approved commodity-specific OD/seasonal/terminal evidence, trusted runtime publication boundary and economics calibration.


## Private recurring freight windows

The new `industrial-cohorts-v1` choice opts into the production dispatch
configuration's canonical, hashed anchor allowlist. Only supported industrial
services register an OD: Dhanbad–Tatanagar, Tatanagar–Bilaspur, Mumbai–Nagpur
and Nagpur–Bengaluru. Other services on the same authorized OD use the same
cohort, not a second source of kilograms. Existing choices without this
revision reconstruct their original recipe. Passenger cohort IDs and
calculation remain unchanged.

The existing game-calibrated opening kg budget and its 120-simulation-day
window are reused. At dispatch time, the authenticated simulation second
selects a half-open window; natural passage of time does not mutate stock.
Quote preview derives a fresh ID without committing it. Successful dispatch
materializes it once inside the regular demand and accounting transaction.
Unbooked old stock expires by the interval guard, is never carried over and
cannot create revenue. In-flight consignments still settle against the exact
earlier bucket, including late arrival after rollover. Independent live kg
balances survive JSON restoration and exact-once receipt replay. The funded
QA fixture exercises real private gameplay through day 120; it does not
change the one-train, ₹10,00,000 production opening.

This is deterministic renewal of the already configured game allowance, not
a claim about industrial output. Industry production, input consumption,
contracts, seasonal/commodity volume calibration and mixed wagon or axle
physics remain separate.

## Consistent commodity on shared industrial OD stock

The new `bulk-od-v2` policy resolves one commodity per directed industrial
OD before constructing dispatch templates. Previously the Nagpur–Bengaluru
mixed service treated shared container stock as parcels, while the dedicated
freight service treated it as containers. A shared window now has the same
commodity and density regardless of the booking template; each train retains
its own usable L and rated kg. Unrelated routes and the reverse direction
still use existing game rules. A duplicated or inconsistent directed
industrial authority is rejected at configuration preparation.

The actual private gameplay test licenses and runs an electric freight train
and a mixed train from Nagpur to Bengaluru. Their respective capacities are
1,430,000 kg and 302,500 kg using the same 550,000 g/m³ container density. Both
claims reserve from one stock and, after settlement, their delivered kg sum
equals the original reservation total; money postings and reopen are verified.
The old `bulk-v1` choice still produces its earlier policy, with unchanged
opening resources and authenticated configuration identity. This aligns
already authored game profiles; it does not assert physical composition,
measured density, axle load, use of separate wagon compartments, or real
industry statistics.
