# Railway CEO: Chord service choices

Private draft pilot on the existing Howrah–Barddhaman Chord. In the route picker, select Barddhaman and choose a direct service or one that calls at Dankuni and Kamarkundu. Each has a normal-speed and an 80 km/h capped option, in both directions. The capped speed is an authored gameplay maximum, not a claim about an Indian Railways operating restriction or an in-motion throttle.

Each option uses the same dated 94.4 km chainage on the Chord and the same physical track blocks. The normal train, infrastructure and physics limits still apply. The two calls each have 180 simulation seconds of dwell; the existing end-to-end passenger book is shared, with no new intermediate-station fares. The simulator derives time and energy from the chosen authenticated route. Changing options before purchase selects a different licensed plan; it does not replace an existing licence. The relevant allowance is bound to that exact licensed route ID and policy hash.

Fresh companies use playable-network revision v3. Prior v1/v2 or pre-network saves are not rewritten or opted in. Current artwork, opening balance, starter ownership and underlying rail geometry are unchanged.

This pilot does not add nationwide track coverage, arbitrary stop editing, live throttle changes or native-device QA. The separate game-map reference proof is recorded in V7_REFERENCE_JOURNEY_MAP.md.

## Two published-distance additions (2026)

- Rourkela–Jharsuguda: 515.117 − 412.865 = **102.252 km** from the [South Eastern Railway notice of 5 February 2026](https://ser.indianrailways.gov.in/documents/press-release/preview/1170).
- Kharagpur–Bhadrak Junction: 293.216 − 115.365 = **177.851 km**, combining the same notice with the [East Coast Railway system map](https://eastcoastrail.indianrailways.gov.in/uploads/files/1626157054655-ECo%20Rail%20Map%20A0_21.pdf). The notice’s 287.471 km limit is a railway division boundary, not the Bhadrak station itself; the [Railway Board Gazette](https://rb.indianrailways.gov.in/uploads/directorate/eff_res/Gazette_notification/%289%29%2010.02.2009%20Jurisdiction%20of%20Khunda%20Rd%20division%20-%2010.2.2009.pdf) independently distinguishes them.

Both are bidirectional regional game services, using owner station points and coarse game geometry. Neither the published corridor speed nor surveyed alignment is implied. They start at the actual intermediate hubs; the explicitly modelled feeder services from Howrah reuse existing track resources to reach those hubs. No direct map teleportation. v1 and v2 companies keep the original graph hash.
