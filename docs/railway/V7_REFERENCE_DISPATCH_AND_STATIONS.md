# V7: observed dispatch and station operation

## Train Manager, 8 December 2026 (visible behavior, not internal implementation)

1. **Yarded → All Details**: the Kolkata electric Transit Rapide Beucx-1 displayed 200 passengers, 422 km rated range, 90 km/h speed, 32 kWh/km and its current yard. The route picker highlighted the localized network and separate passenger destinations; freight was disabled for this selection. This is not a measurement that every rendered line was within 422 km.
2. **Create New Route → Kolkata–Canning, Track 104**: selecting Direct left the quoted distance at 46 km, removed Rajpur Sonarpur from commercial calls, lowered the preview from 26:27 to 24:27 and reduced displayed demand from 9,444 to 4,236. The new licence used $1,158 simulated cash, and the train moved from Yarded to At Station before departure. Stationary actions exposed Manage Stops, Reroute, and Adjust speed. Reopened Manage Stops had a neutral Direct switch even with a Direct summary; do not treat switch position as durable authority.
3. **Departure → En Route**: observed the purple train marker advancing toward and through Rajpur Sonarpur at a displayed 90 km/h; seated/unreserved counts remained 39/43 in these samples. The route was Direct and its Yard entry showed zero intermediate stops, yet the live card still called Rajpur its next station while the train was near it. No commercial dwell was observed in the sampled crossing. This does not prove all use cases or internal physics. The departure receipt showed 1,472 kWh total. The stationary card labeled that same 1,472 as “kWh/km”, while locomotive details correctly separated the 32 kWh/km reference rate. Do not adopt this unit mismatch.
4. **Stations & Licenses → Purchase New**: one purchase for $100,000 simulated cash, $224,871 → $124,871 after settlement of the UI, increased owned count from two to three. The purchased station card listed tracks 102/104/92, seven covered stations, longest corridor 113 km, total footprint 230 km. Track 104 was already used by C-Line before purchase. The station infrastructure card showed 51 km for full Track 104, while the booked trip was 46 km. Do not equate station coverage to additional unlocked or operational routes. No second station, transport, or actual-money purchase was made.

## What this patch changes in Railway CEO

- In the train details drawer, **Locate this train** recenters using its current official map marker, reveals trains if hidden, closes the drawer, and does not turn on Follow.
- Map and details use the same booked-call projection. **Next scheduled stop** and **Pass-through ahead** are distinct; a dwell displays **Stopped at**. Only an unambiguous station attached to an actual directed edge endpoint before the next call is shown as a pass-through. No invented basemap stops.
- Yard cards expose distinct configured outbound paths, named destinations, and the longest configured path. The same path is counted once across models and commercial stop patterns. A relocation or a route starting elsewhere is not counted. This is neither an ownership purchase feature nor a dispatch guarantee.
- Test: an actual Direct run on Howrah–Barddhaman keeps the exact geometry and distance of its stopping variant, passes Dankuni without emitting a commercial dwell, and settles at Barddhaman. Existing scenario economics, native packaging and saved company rules are unchanged.

## Next acceptance items

- [ ] Station/yard acquisition must be a real reviewed finance action, with reviewed price and meaningful ownership plus exact atomic journal; no fake “buy” button. Reopen, verify duplicate-click and insufficient-funds rejection, and count only newly executable service options (not pre-existing alignments).
- [ ] Add route-wide commercial stop editing and reviewed stationary reroute. Before/after quote must distinguish path distance, speed, time in motion and dwell, capacity, demand, energy and licence. Never mutate a live booked itinerary silently.
- [ ] Observe final reference C-Line terminal status/history separately; do not equate the A-Line arrival with this run. Compare equivalent kept-stop and skipped-stop paths with matching speed profile.
- [ ] Broader India topology, five-model single-company proof and owner-private native APK upgrade remain gates.
