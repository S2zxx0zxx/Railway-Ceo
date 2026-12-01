# UI-05 / PR #9 — Real India railway network execution plan

Owner directive (2026-12-01): retain UI-01–05 sequence; replace provisional geography with validated India-only railway network, exploit every useful field, lazy viewport loading and low-end Android optimization. Continue in PR #9; no raw or derived geographic assets in Git. Preserve all prior open acceptance items. Source registration does not authorize real processing or public release.

## Source decisions

Use GeoPackage as immutable master; GeoJSON is independent format parity check, not an additional data source. Exact archive identities and aggregate audit are in INDIA_RAIL_SOURCE_REGISTRY.json. README/config specify OSM railway=rail/station, snapshot 2026-10-09, EPSG:4326, oex 0.4.16 and ODbL. 108373 rows, 3340 exact duplicates. Preserve source IDs and provenance; retain only reviewed eligible civilian records. Station records are not unique physical stations. Rail geometry lacks complete OSM node/way topology, gauge, electrification, speed, elevation, timetable and demand. Do not treat every intersection or near endpoint as a connection; unknown compatibility is not a real fact. Use approved topology references to reconcile. Basemap land/water/roads/place layers and boundary authority are separate inputs. No claim of complete national coverage.

## Ordered acceptance ledger

| ID | Deliverable | State | Gate |
|---|---|---|---|
| MAP-01 | Source registry, exact immutable archive verifier | COMPLETE — IDENTITY ONLY | Both actual archive identities PASS; 4/4 local and CI tests PASS; Verify game 46623749894 PASS; no real-data clearance |
| MAP-02 | Local policy screening, deduplication, exclusion accounting | SYNTHETIC_VERIFIED — REAL BLOCKED | 20/20 synthetic tests and Verify game 46625148876 PASS; actual local intake and scope clearance still required |
| MAP-03 | Normalized station index, aliases, stable IDs, anchors | BLOCKED | MAP-02; no guessed station or metro mapping |
| MAP-04 | Verified topology and turn rules | BLOCKED | MAP-02; authoritative way/node references and grade separation |
| MAP-05 | Partitioned RailGraph, portals, connectivity report | BLOCKED | MAP-03/04; authenticated graph and deterministic cross-region routes |
| MAP-06 | Zoom-specific rail vector tiles, PMTiles packages | BLOCKED | MAP-05; signed/hash-bound graph/tile identities, local range reads |
| MAP-07 | Approved normal/terrain geographic map styles | BLOCKED | Additional basemap and applicable boundary/rights evidence |
| MAP-08 | MapLibre renderer, private gameplay host, lazy viewport | PARTIAL | Existing C04/C05 infrastructure; viewport junction optimization; no approved map pack yet |
| MAP-09 | Ten requested starting hubs and station search | BLOCKED | Exact civilian station/anchor/compatible starter scenario |
| MAP-10 | Dynamic destination/range/route licensing | BLOCKED | MAP-05/09; versioned compatibility policy, worker, durable route plan |
| MAP-11 | Track-constrained position, smooth bounded overlays | BLOCKED | MAP-10; authoritative clock, no invented movement |
| MAP-12 | First journey tutorial, actual receipt/arrival | BLOCKED | MAP-10/11; persistent tutorial state and approved acceleration |
| MAP-13 | Save migration and rollback | BLOCKED | Graph/catalog identities, old-save migration tests |
| MAP-14 | Performance and offline acceptance | BLOCKED | Physical Android, no network after install, measured RSS/FPS/p95 |
| MAP-15 | Private APK and end-to-end acceptance | BLOCKED | All above, existing security/performance/rights gates |

## Runtime design

Reuse src/rail/graph, spatial, routing, map/renderer, map/style, regions/installer, pmtiles-range-source and installed-session. Graph geometry is authoritative, tile geometry simplified only for display. Separate routing worker, spatial partition/portal index, immutable graph version, lazy tile request and local range verification, bounded tile cache and request queue, cancel obsolete requests, viewport prefetch at most one ring subject to measured memory budget. No national GeoJSON source on main thread; no whole-country SVG. Native MapLibre touch and zoom; use vector rail tiles for overview, stations/junction detail only at appropriate zoom, separate bounded dynamic overlays. Existing viewport renderer previously scanned every graph node each move; replace with candidates from already spatial-indexed visible edge endpoints while retaining full degree checks and bbox. No routing changes. Existing full integrity audit reads archive into memory: fix through independently tested streaming full SHA-256, retain per-block SHA checks, and benchmark before large region admission. Existing graph pack parser reads full regional graph: partition and measure, do not claim whole graph lazy loaded. Reuse renderer rather than duplicate a second simulation. No external tile API added.

Acceptance targets from existing program: route p95 <=300 ms, graph <=50 MB per approved scope, >=30 FPS, map memory <=150 MB on supported physical device; validate feasibility with measurements, do not assert performance on untested packs. Check tile cancellation, cold/warm load, viewport churn, offline, process death, corrupted assets, deterministic routes, real connected station samples, migration, 100/1000/10000 fleet and 50001 requests. Keep original 900000 ms workload deadline and all 439 master /185 deferred records. No fake basemap, no blanket data completeness claim, no production signing or publication.

## Policy and current blocker

C01_C02_LOCAL_DATA_POLICY.json retains realPbfProcessingAllowed=false and releaseAllowed=false, private India PC only, territory/screening and applicable certification evidence pending. The new public-source archive identities do not replace that review. Only source metadata and aggregate evidence enter repository. No real geometry extraction, topology or tile artifacts generated in this change. No bypass of installed-session signature/rights checks. Previous private provisional map remains explicitly labeled until approved replacement. UI-06 is not started.

## Recovery

Continue PR #9 feat/ui-05-map-first-gameplay from verified HEAD; read this plan, source registry, UI_05_MAP_FIRST_GAMEPLAY.md and existing F03 policy. Reconcile actual CI and source verification; use this ledger, not unsupported memory assertions. Remaining UI-01–04 deferred station, language, starter calibration and security items remain open.

## Verified MAP-01 checkpoint
Both owner archives passed streaming SHA-256, exact member inventory, member sizes and metadata/config hash checks. Four synthetic Python unittest cases passed (identity, changed archive, unexpected member, changed metadata). Local Python verifier, tests and registry Git blob identities match the committed files. This is metadata-only verification, not a topology or production gate. New viewport junction parity tests compare indexed endpoints with full graph scan on synthetic graphs; CI evidence pending. No raw geographic files are tracked.

Field adoption: preserve original feature ID and source/snapshot for versioning and attribution; use name/name_en/name_latin for searchable station aliases; railway selects reviewed rail/station candidates; layer only flags potential grade separation (not proof of topology); operator_type, address fields and source only retain where necessary, reviewed and permitted, not blanket display or routing authority. Empty elevation stays unknown. Administrative tags from export do not establish legal boundary authority. Deduplicate exact records, then resolve station groups separately. Additional actual node references and compatibility data must be reconciled before route admission; reuse historical C03 topology and station attachment implementations after verification, not coordinate snapping.

## MAP-01 acceptance closure (2026-12-01)
Reopened actual source archives and ran the exact committed intake verifier. Git blob identities: registry `75a6035d9c18ff35c1a147c40d76be10ed7c33a5`, verifier `e5415d7f4f74885a8952cbf9501ae1ac75ff5648`, tests `d7d197512142fb9527ce34afdad8fff76f148c29`. Both archive identities PASS. Local Python tests 4/4 PASS. GitHub Verify game run 46623749894, job 142559952053 at source checkpoint f6844b7eb96077e93317b865ad092cd0e7c297fd: intake tests 4/4, startup tests, core and private TypeScript, npm test, web build all PASS; viewport parity tests 6/6 PASS. Evidence JSON: MAP_01_ACCEPTANCE.json. Only documentation changes are made at closure. Existing release dependency audit failure remains separate and open. The archive README/config/metadata describe a crowdsourced, non-exhaustive export; the supplied boundary is not an independently approved national boundary. Preserve `name_hi` as an optional station alias subject to later screening as well as `name`, `name_en`, and `name_latin`. No new extraction, topology reconstruction, data-processing authorization, merge, or release. MAP-02 is not started in this closure and remains policy-blocked.

## MAP-02 synthetic implementation checkpoint
`tools/railway/india_rail_screening_contract.py` is a bounded synthetic-only decision oracle (fixture IDs only), with deny-first reviewed-evidence checks, exact duplicates, identity-group conflict/malformed quarantine, and aggregate row accounting. It deliberately has no geographic reader, output writer, real approval flag, or topology reconstruction. `test_india_rail_screening_contract.py` exercises synthetic cases. Actual dataset schema adapter, real streaming/partitioned cleaning, station/track retention and private local output remain blocked by existing C01/C02 gates. MAP-01 remains closed, MAP-03 not started. Never confuse synthetic eligibility with actual legal or geographic screening. Do not run actual processing on cloud or commit raw/derived geographic records. No changes to gameplay, save, graph or renderer in this stage.

## MAP-02 acceptance reconciliation (2026-12-01)
Verified exact source checkpoint `5f04c394011c00dcfcd74ec5a49082779e41b5f6`, Verify game run 46625148876 / job 142564789419. MAP-01 intake 4/4, MAP-02 synthetic screening 20/20, viewport regression 6/6 (included in full regression), 75/75 files and 1693/1693 tests, core/private TypeScript and web build all PASS. Release dependency audit run 46625148787 FAIL, separate open gate. Reopened current C01/C02 local policy and civilian scope; real processing remains false and territory/actual screening unresolved. No new approved local-processing evidence found in inspected project documents and available file search. Actual geographic cleaning not executed; synthetic contract has no real reader or writer. MAP-02 is not fully accepted. Per owner conditional execution instruction stop before MAP-03; MAP-04 not started. No raw/derived geography processed or uploaded, no changed policy, no gameplay changes, no merge. This commit records evidence only and does not invalidate unchanged source test evidence.
