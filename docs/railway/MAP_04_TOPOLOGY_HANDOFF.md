# MAP-04 reviewed topology preparation

Reuse historical C03 geometry, attribute normalization, provenance and canonical graph hash helpers. The new scoped adapter binds the actual MAP-02 manifest and MAP-03 artifact hashes to a separately reviewed scope. Only explicit retained way references become edges. Consecutive source-way sequence permits continuation; cross-way transitions require explicit reviewed decisions, grade separation fails closed. Same coordinates do not join distinct source nodes. Unknown compatibility remains unknown. Stations are the MAP-03 identities, anchored at existing nodes; original names come from accepted records.

Private review fields: map02OutputSha256, map03OutputSha256, map03IndependentlyAccepted, independentTopologyReviewCompleted, wayIds, turns, regionId, sourceUrl, snapshotUtc. These are caller review attestations, not independent authentication. No real review or execution claimed. Output remains map04Accepted=false. The scope is bounded, not a nationwide in-memory build. The existing GraphPack decoder and actual routing acceptance remain required; no production permission or deployment implied. Source and output remain private India-only.

Synthetic core regression runs on fictional fixtures; actual MAP-02/03 still open. No changes to historical snapshots or main.
