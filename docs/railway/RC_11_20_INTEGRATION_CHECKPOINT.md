# RC11–20 production integration checkpoint

This is a scoped integration candidate, not RC-MASTER-40 acceptance. No signing,
publication, new recurring infrastructure or default production physics switch.

- RC11/12: retain the accepted braking and one-clock foundations. Calibration
  remains open; current compression rates are unchanged.
- RC13/14: versioned continuous subsecond evidence, track reservations and
  future timetable booking through the existing movement scheduler. Commercial
  future bookings still need atomic cash, energy, crew and capacity together.
- RC15/16: derive mechanical work from the same continuous motion model. Keep
  traction, braking, electrical import, local reuse and grid export separate.
  Trusted versioned fixtures settle actual stock and carrying cost on arrival or
  safe station cancellation with exactly-once replay. Measured synthetic examples:
  322 mL diesel reserved, 280 mL drawn on arrival or 137 mL on cancellation;
  40 Wh electric reserved, 39 Wh drawn on arrival or 20 Wh on cancellation.
  Recovery remains bounded and does not credit paid inventory. The real private
  fleet still requires reviewed locomotive/line and tariff evidence.
- RC17–19: new-company market and freight profiles are separately versioned.
  Older profiles preserve the original configuration and opening-state hashes.
  Passenger cohort rollover uses exact stock in quote, booking, and settlement.
  Mixed freight and industry replenishment remain open.
- RC20: anchor IDs select the calibrated pricing policy; the live cohort ID is
  reserved and locked in the signed quote. Default private templates are not
  automatically opted in without calibrated fare policies.

Integration verification exercises old production golden hashes, authenticated
restart, physical same-tick crossings, replay, market inventory, exact freight
payload and settlement, dynamic fare/booking/refund bounds, and private diesel
and electric journeys followed by ledger checks at days 1, 7, 30, 90 and 365.
The long-horizon cases take an actual starter journey and then advance without
additional dispatch; they are not proof of full-year fleet growth calibration.

## External engineering evidence boundary

[RDSO/2017/EL/SPEC/0128 Rev. 1, May 2025 (WAP-7 specification)](https://rdso.indianrailways.gov.in/uploads/files/20250501_128_Rev1_Approved%20Specification_WAP7_To%20be%20uploaded%20on%20RDSO%20website.pdf)
and [RDSO electric-locomotive haulage tables](https://rdso.indianrailways.gov.in/uploads/files/PUB0002%20Rev_0%20for%20Haulage%20Capacity%20of%20Electric%20Locomotives.pdf)
are useful comparison anchors for a correctly identified locomotive, not data
for the fictional catalogue or evidence of track state. The official
[WDP4D pamphlet](https://rdso.indianrailways.gov.in/works/uploads/File/Pamphlet%20on%20WDP4D%20Locomotive.pdf)
identifies the engine family but does not justify assigning its performance to
a fictional diesel. [FRA passenger braking model](https://railroads.dot.gov/elibrary/passenger-train-braking-model-development-phase-i)
and [FRA fuel field correlation](https://railroads.dot.gov/elibrary/freight-train-fuel-consumption-economic-analysis-and-correlation-predictions-field-data)
reference validation methodologies, not Indian route or fleet-specific data.

Production activation still needs versioned fictional calibration or an
evidenced model mapping, reviewed route gradient/cant and connected geometry,
traction and brake-response curves (loaded/unloaded), shaft-load fuel maps,
and installed line receptivity/tariff and storage policies. Do not infer these
from artwork or assign another vehicle's published test data as observed facts.
