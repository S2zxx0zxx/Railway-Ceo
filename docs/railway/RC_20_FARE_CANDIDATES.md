# RC-20 bounded fare advisory
Status: PARTIAL and not switched on for existing bookings. This compares at most 64 explicitly supplied policies for one passenger OD and service. It calls the existing fare and generalized demand engines; fare sensitivity is evaluated once. Expected bookings remain bounded by responsive demand, uncommitted passengers and seats. Contribution deducts disclosed avoidable costs but is never presented as net profit. The example rounds the reference mathematical demand ≈80.35 down to 80 passengers, so ₨120 × 80 = ₨9,600 gross. No prices or calibration were enabled in production. Freight pricing, versioned pricing/quote integration and economic calibration remain open.

## Dispatch and settlement integration

Versioned `dynamicPricing` on a trusted route template enables bounded search
over complete passenger/freight price vectors. For every candidate, E01 price
and time response supplies requested units; R21 alone allocates the actual
trip using current stock, market shares and shared segment capacities. R22
computes the exact amounts. Contribution subtracts disclosed incremental seat
and freight costs, configured passenger refunds, and non-overlapping trip
costs. A loss-making estimate is not a profit claim or an automatic dispatch.
An empty-response vector cannot prevent a different candidate from competing.
Equal contributions prefer lower aggregate gross, then stable ASCII ID.

Only the chosen allocation is booked; its original per-OD prices flow into
locked terms and the allocation verification hash. Subsequent quote/dispatch
validation rejects changed quantities or individual prices, including equal
gross but different fare mixes. Settlement, refunds, market/energy funding
and ledger reconciliation use the same existing actual-path contracts. A
manual licensed passenger fare different from the configured reference takes
precedence, preserving legacy commercial control. Templates without this
versioned policy preserve the same settings, persisted object shape and
allocation hash.

C25 checks actual quote, dispatch, save/reopen, settlement and idempotent
replay with a labelled synthetic passenger + freight route: 3,800 paise gross,
300 paise of refunds posted as expense, 3,500 paise trip net. The experimental
calibration is not real-world evidence. Existing private V6 route templates
have not opted into automatic candidate rates pending compatible private
scenario policy versioning/migration and validated tuning for supported
routes, service classes and commodity demand. This does not close RC-20.
