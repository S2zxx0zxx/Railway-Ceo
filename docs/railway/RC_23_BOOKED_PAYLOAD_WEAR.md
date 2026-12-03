# RC-23: booked-payload wear in terminal maintenance

New private companies persist `booking-load-wear-v1`. Previous versions retain
their original wear calculation and configuration hash. For every simulated
segment, only booked passengers and goods on board contribute payload. The
passenger conversion is 85 kg/person, a documented game assumption, not measured
consist mass. Goods use booked kg.

The operating wear multiplier uses booked kg-metres on the actually traversed
route prefix divided by the permitted payload kg times traversed metres.
The ratio interpolates between 10,000 bps at empty and the existing configured
load-wear ceiling at full. Exceeding the allowed payload/distance fails closed.
After a safe cancellation only the traversed part affects condition, including
booked passengers not yet delivered but assumed on board. Quote projection and
terminal events use the same formula, and the restored receipt is rechecked.
Track force, locomotive loading and axle approval are not inferred from this
wear multiplier.

Focused verification: 49 tests covering pure prefix/boundary/safety cases,
actual Mumbai–Pune booked load through condition and settlement, replay of
the same booking and operating event, rested crew, and R35/R36 maintenance
and actual-trip controls. Existing restorative maintenance behavior is retained.
