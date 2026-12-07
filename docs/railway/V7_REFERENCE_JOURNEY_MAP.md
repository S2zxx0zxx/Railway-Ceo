# Railway CEO: reference-video map and journey pass

The owner supplied a 51.66 s, 390×854 phone recording. A private half-speed review copy and time-indexed frames were inspected. Neither the recording, competitor screenshots, map tiles, names nor in-game figures are bundled. Times below refer to the original video, not the slow copy or gameplay elapsed time.

| Clip | Visible reference behavior | Railway CEO implementation or boundary |
| --- | --- | --- |
| 0–4 s | Fleet tabs distinguish yard, station and en route; starter is yarded. | Kept existing working starter, navigation and funds. |
| 4–19 s | Country overview uses sparse labels, more detail on zoom, map theme menu. | Kept actual city anchors, existing coastlines and approved boundary sources. Added selectable, persistent Light terrain using the installed pinned imagery. This is not a street-map tile layer. Official detailed administrative polygons still require the approved atlas pack. |
| 21.5–26.5 s | Route mode shows eligible stops and light connected blue tracks. | Eligible-track preview is opt-in in Create Route, built from the current locomotive's eligible templates. It is not a freehand map or a promise that every displayed place is dispatchable. No new unselected network lines on the idle map. |
| 27–33 s | An exact route has endpoint and intermediate stop markers, ordered itinerary and ticket review. | Draw exact configured path and station-node anchors; distinguish termini and intermediate stops; each named stop in the preview can be focused. The existing ticket now clearly numbers the actual calls. Labels vary by zoom and avoid collisions. No arbitrary stop editing or hidden cost changes. |
| 33–35 s | Reference shows a speed control and separate route/dispatch actions. | Existing solver and review retained. No inert speed slider or stop toggle was added; these require quote, scheduling and energy recalculation before player release. |
| 35–39 s | Dispatch receipt and separate electric/diesel inventory screens. | Unchanged: Railway CEO provisions energy in its own units, ledger and time policy. Reference rates, prices and transaction amounts are not adopted. |
| 39.5–51.6 s | Colored active route remains visible while the train moves; en-route details report the next stop and arrival. | Show the selected active trip's booked path and line colour, the called/next stop and optional camera follow. Rendering interpolates bounded committed positions on actual graph geometry, including through junctions; no extrapolation or movement when the authority is at a stop. |

Evidence path used in Railway CEO: an actual booked Howrah Junction → Kharagpur Junction → Tatanagar Junction service, including scheduled intermediate dwell in the runtime test. This existing path contains provisional geometry. No claim that the reference’s Kolkata–Muzaffarpur example or every station/track is playable. A separate wider network and native private Android verification are still required before merging the draft.

Run focused checks with `npx vitest run tests/railway-journey-map.test.ts tests/railway-batch01-playable.test.ts tests/railway-batch01-licensed-series.test.ts`. A sealed owner-private web bundle with installed imagery is exercised at phone size via `node tools/private-play/verify_journey_map.mjs <bundle> <evidence dir>`. Add `baseline` for the historical pre-change build.
