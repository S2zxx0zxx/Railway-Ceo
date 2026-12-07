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
