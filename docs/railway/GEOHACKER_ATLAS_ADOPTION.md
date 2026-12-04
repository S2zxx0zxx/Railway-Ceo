# GeoHacker reference adoption

Reviewed [demo tree](https://github.com/geohacker/railways/tree/ea1a51a2e19608b0cdb76aeba563d177c540a2c0) and [DataMeet snapshot](https://github.com/datameet/railways/tree/e0c538a1e41ae5eace454d2818902e1065608e16). These are separate upstreams. DataMeet's README declares CC0 for its data. No demo code, Mapbox credentials, style, fonts, tiles, inline geodata, analytics, or remote proxy are embedded.

| Upstream | Railway CEO use |
| --- | --- |
| `README.md` | Provenance only; supplies the separate DataMeet link. |
| `index.html` | Not reused. Existing local search interface, no jQuery/CORS proxy. |
| `reachability.html` | Idea adapted as an offline historical station-code comparison, computed from train ID membership. Does not assert direction, valid operating service, physical track, or allow dispatch. |
| `longest.html` | The ordered geometry/animated marker pattern corresponds to existing runtime-verified movement rendering. Search now eases to an identified on-map station and honors reduced motion; active map inputs cancel it. No old timing or rail geometry replayed. |
| `station_time.js` | Single precomputed journey, not an authoritative graph or clock. Not imported. |
| `zones.html` | Play/Stop and one-zone-at-a-time display reviewed. Zone geometry and current classification are not available from that source checkout. No imitation or 17 fake corridors; a zone tour needs source-backed region assignments. |
| DataMeet `schedules.json` | Pinned SHA-256, compiled to a lazy-loaded non-geographic archive. Search by name/code, count distinct historical services, compare stations using exact historical train IDs. |
| DataMeet `stations.json`, `trains.json` | Reference inputs only, no geocoding, physical path, topology, fares, or current operation imported. |

The search archive does not affect the simulation, saves, topology, bookings, or current service catalogue. Only three explicitly matched pilot codes can center on a station already installed in the game. A playable real network still needs independently accepted source tracks, confirmed station anchors, direction and connection QA, and device verification.
