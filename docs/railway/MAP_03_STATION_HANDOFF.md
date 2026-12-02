# MAP-03 private station handoff — implementation preparation

Depends on actual independently accepted MAP-02 output. No actual data processed.
Existing reviewed-station normalizer and R-tree remain unchanged. The adapter validates
the exact MAP-02 manifest hash, acceptance and independent eligibility flags, retained
JSONL hash/bytes/count and complete node/way/relation references. It stages records in
a private SQLite temporary directory, selects whole original ways touching candidate
anchors and uses the existing normalizer. Station ways require separately reviewed
representative points. Relation links require an explicit independently reviewed link
and retained train stop-area member evidence. No nearest-point snapping or inferred
links; distinct unresolved candidates remain counted. Reviewed groups are explicit.

Private station review document: sourceSha256, map02OutputSha256,
independentReviewCompleted, optional stationPoints (way ID to reviewed lon/lat),
links (stationSourceId, nodeSourceId, evidenceId), groups (canonical, members).
These are local reviewer attestations, not authenticated by the adapter itself.
No review claims may be fabricated. Supply the exact hashes of both private manifests.
Run tools/railway/india_rail_station_handoff.py --help for parameters. Output is
map03_private_stations.json, written exclusively; stdout contains aggregate counts
and digest only. It deliberately marks map03Accepted=false pending independent
real output review. Bounds fail closed; national capacity not yet measured.

MAP-04 must consume actual independently accepted station/track evidence; no
production topology or integration claim. All release and locality gates remain.
