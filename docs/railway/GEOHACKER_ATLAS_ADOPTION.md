# GeoHacker reference adoption

Reviewed [demo tree](https://github.com/geohacker/railways/tree/ea1a51a2e19608b0cdb76aeba563d177c540a2c0) and [DataMeet snapshot](https://github.com/datameet/railways/tree/e0c538a1e41ae5eace454d2818902e1065608e16). These are separate upstreams. DataMeet's README declares CC0 for its data. No demo code, Mapbox credentials, style, fonts, tiles, inline geodata, analytics, or remote proxy are embedded.

| Upstream | Railway CEO use |
| --- | --- |
| `README.md` | Provenance only; supplies the separate DataMeet link. |
| `index.html` | Not reused. Existing local map and route picker; no jQuery/CORS proxy. |
| `reachability.html` | Useful as offline historical station-code comparison, computed from train ID membership; not exposed to players. Does not assert direction, valid operating service, physical track, or allow dispatch. |
| `longest.html` | The ordered geometry/animated marker pattern corresponds to existing runtime-verified movement rendering. Live trains are animated by the game runtime, and map zoom honors reduced motion. No old timing or rail geometry replayed. |
| `station_time.js` | Single precomputed journey, not an authoritative graph or clock. Not imported. |
| `zones.html` | Play/Stop and one-zone-at-a-time display reviewed. Zone geometry and current classification are not available from that source checkout. No imitation or 17 fake corridors; a zone tour needs source-backed region assignments. |
| DataMeet `schedules.json` | Pinned SHA-256, available via standalone offline QA generator. No asset or search panel included in the game. |
| DataMeet `stations.json`, `trains.json` | Reference inputs only, no geocoding, physical path, topology, fares, or current operation imported. |

The search archive does not affect the simulation, saves, topology, bookings, or current service catalogue. Only three explicitly matched pilot codes can center on a station already installed in the game. A playable real network still needs independently accepted source tracks, confirmed station anchors, direction and connection QA, and device verification.

Owner follow-up: live map navigation is train selection, Route/Suggest Route, then a destination dot. Removed the historical search UI and archive payload, including archive-to-map jumps and the scale overlay. Keep historic schedule tooling for offline source validation only.

### Progressive geographic labels

The opening map shows only seven major cities; panning/zooming admits progressively smaller places from the existing offline settlement inventory, without moving their longitude to fit another label. Place names do not add station markers or routes. For the display table, the upstream Pochinki outlier near Cuttack was replaced with the official city name and city reference coordinates (20°31′23″ N, 85°47′17″ E) from the [Cuttack District SIA study, §2.4](https://cuttack.odisha.gov.in/sites/default/files/2023-06/2022072036.pdf#page=30). This is a settlement label, not a railway station or track coordinate.
