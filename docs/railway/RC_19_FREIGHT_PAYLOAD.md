# RC-19 — volume-constrained homogeneous freight (partial)

Base: `2a715b2b93d5dc3169c34e317be4d4e8e7b79d2e`. The historical R21 OD book already conserves mass per segment and expires windows without invalidating in-transit deliveries. The dispatch plan previously enforced only the catalogue's rated mass. An opt-in freight load declaration could not be represented and was rejected as an unknown template field, so a light bulk cargo could not be limited by occupied space.

## Exact capacity boundary

A trusted scenario may bind one homogeneous freight load to an explicit dispatch template: usable volume in integer litres; representative bulk density in integer g/m³; a commodity ID; and a source digest classified as `CALIBRATED_GAME` or `REVIEWED_INPUT`. Usable volume is not gross container dimensions. Evidence classification and hash are inputs to be independently audited, not independent validation by this module. The template must include freight demand claims. Passenger volume and seat allocation are not changed.

`effective payload kg = min(catalogue mass rating kg, floor(usable litres × bulk density g/m³ ÷ 1,000,000))`.

The volume and gram conversions follow the [BIPM SI Brochure](https://doi.org/10.59161/AUEZ1291). The arithmetic stays in BigInt until the smaller bounded integer is chosen; no default density/volume is inferred. This effective mass replaces the catalogue-only input to the existing authoritative per-segment freight allocator, which then drives R22 freight terms, delivery proofs and cash postings. Its opt-in configuration digest and recorded demand capacity are checked on reopen; legacy templates omit the new field and retain exact startup, worker and save identity. No second scheduler or demand book is introduced.

## Evidence and boundaries

Two pre-change synthetic aggregate tests failed on the unrecognized template declaration. Six focused suites passed after the change (196/196). A synthetic 49 L × 100,000 g/m³ load limited the actual quoted and settled consignment from 10 kg to 4 kg. Cargo revenue was 400 paise; passenger allocation/revenue remained 20 seats/2,000 paise. The test reopened from reconstructed worker recipe, rejected mismatched configuration, reconciled the original 100 kg bucket to 96 available plus 4 served, and replayed settlement without a second posting. Independent C12 synthetic seasonal windows proved that a late delivery remains in its original 10 kg window while the subsequent 5 kg window is separately reserved and unchanged by that delivery.

No private V6 source data, wagon value, route-level commodity demand, density, terminal throughput, live tariff, or geography is asserted; no production scenario opts into this source slice. A single effective homogeneous load does not model mixed commodity densities, container geometry, axle loads, packing/securement, or terminal handling. Full RC-19 still needs approved commodity-specific OD/seasonal/terminal evidence, trusted runtime publication boundary and economics calibration.
