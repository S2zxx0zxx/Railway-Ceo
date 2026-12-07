# V7 playable network, Batch 01

## Provenance and boundaries

- Original owner station attachment SHA-256 `9bd5e1da3a859e5359a95f40b6009aa468efb177da4faac57ffdcd7daeb4df18`. The 8,990-point archive and original ZIP remain outside Git. Retained facts are narrowly limited to the endpoint and chainage record needed for these services.
- Three dated Howrah references (Eastern Railway system map corrected 2025-03-31) preserve the 136 selected endpoints, published node order and integer-metre distance. Both Howrah to Barddhaman paths are distinct: 106,730 m via Bandel vs 94,400 m via Dankuni. Shared track IDs are not double-counted. JHRN is not silently remapped to JHBN. IPRA's map position is an explicitly labelled interpolation; it does not change physical distance.
- Four additional game networks use explicitly selected calling points, not nearest-neighbour connections. Distances are estimated from adjacent catalog points and a named stretch factor; geometry, permitted direction, speeds, electrification, platform capacities and track reservations are gameplay rules, not Indian Railways operations claims. The selected route screen exposes the distance basis. No source PDF, original geometry archive, user save or signed APK committed.
- All existing game graph recipes remain available for their original saves. New or explicitly isolated companies alone use the new revision. No in-place migration. Old save signatures and quotas are never rewritten.

## Movement and capacity

- An authored directed path is verified against the graph, compatibility, turns, route quote, total distance and train range. Movement/ETA/energy come from the existing per-train loaded simulation; the PDF's ideal-speed timings are not used to update state.
- New opposite-direction uses of a track interval share a conservative one-slot reservation resource. Intermediate track points are not commercial stops, and one game block does not claim to represent a real signal block.
- New pacing: 60x Easy and 36x Realism. Same clock drives movement, settlement and offline replay. The UI distinguishes elapsed game time from approximate wall time. Suggestions prefer a plan long enough to watch without adding fictitious travel time or making close stations inaccessible.
- The batch adds passenger local and selected regional services, plus game container flows for compatible freight stock. Existing catalogue, progression, starting cash and approved artwork are unchanged.

## Acceptance scope

This is a first playable expansion, not an exact India-wide rail graph. The original station catalog outside the three dated corridors must not be marked verified; added synthetic links are not real evidence. Ready-for-merge also requires smoke on the current exact draft, gameplay checks (fresh, five different models, heavy freight, competition on one block, restart, upgrade from V7), and install validation of a private Android APK from the accepted source.

## Reciprocal route licences

- Two paths can connect the same stations without being the same service. A recurring service uses exact outbound and return template IDs and the corresponding saved licences. The route ticket shows the eligible licensed returns and asks the player to choose when more than one is available. The Timetable also identifies paths by line and rail distance. The saved licences, routes, fees and financial thresholds are unchanged.
- Existing timetable, metering and active-campaign checks follow the sponsored return in the actual licence registry instead of the first endpoint match. The positive IPO/stock/dividend sequence uses the sponsored opening pair, not an arbitrary newly surfaced short service. An operating loss remains a reason to block an IPO.
- The Howrah alternatives regression checks that creating neither licence cannot start repeats, both alternative returns stay distinct after licensing, and the explicitly chosen route actually departs on the scheduler and survives reopen.

## Different train models on one track

- New companies now use policy `howrah-batch01-playable-v2`. Each Batch 01 commercial path has a separately licensable service for each compatible model; these licences are not interchangeable. The physical track reservations still use the same block in both directions. Existing V7 and draft Batch 01 v1 companies retain their previous recipe and identifiers.
- Only a stationary train’s own assignment may change while another train is moving under this policy. A train with a reserved trip, active movement or service stays protected. Buying, editing and deleting licences still use the previous global guard.
- In a standard ₹10 lakh / one-starter opening, the integration test borrows from the in-game bank and buys the electric model. Diesel and electric are dispatched in opposite directions on the same track, one departure is rebooked to avoid a collision, and both arrivals and separate energy units are checked after worker-recipe rebuild. This does not certify five train purchases, nationwide track coverage, or Android installation.
- A cold worker restore stages purchased rolling stock from the checkpoint before validating its movement and reservation records. It then checks the roster against accounting ownership and the configured yard before syncing it into the live simulator. No historical save is rewritten or re-signed by this change.

## Reference comparison: confirmed onboarding

The public Train Manager web sign-in, Kolkata Easy company setup, and locomotive screen were exercised directly. That session reached 100% loading after choosing a train, then failed to initialize WebGL. This is not a map, routing, dispatch or economy comparison with the reference game. No competitor code, artwork, names, numbers or train identities were added.

The starter cards now show the Railway CEO solver's own wheel-power limit and tractive effort where placeholders were previously shown. Nominal energy use remains explicitly separate from incurred trip consumption. Starting cash, roster, artwork, simulation values and saved identities are unchanged.
