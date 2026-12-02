# MAP-05 regional graph partition preparation

Consumes the MAP-04 topology document plus exact hashed independent review. Every
directed edge must have an explicit region assignment; both directions of a physical
segment stay together. Nodes are duplicated only at exact shared source IDs. All
local and seam turns, including prohibitions, are conserved. Each region has a
canonical graph identity, bounded size and structural component report. Station
anchors cannot be fabricated or split without a common region.

Portal candidates require a real shared station anchor, explicit direction, allowed
zero-penalty non-reversal seam turns, known common gauge and established track access.
A station-based runtime portal cannot express arbitrary edge-specific turn limits;
such seams remain unresolved, not silently widened. Candidate electrical compatibility
is conservative and candidates are always unverified. No signed packs, route claims,
or actual cross-region runtime activation are performed here.

Private review fields: map04OutputSha256, map04IndependentlyAccepted,
independentPartitionReviewCompleted, edgeRegions (edge ID to region ID), portals
(explicit id, regionAId, regionBId, stationId, nodeId, allowedDirection, provenance).
Output map05_private_regions.json is private and exclusive. Independent real data,
runtime graph decoder and portal routing acceptance, MAP-06 tiles and signing remain
required. Do not upload actual geography to hosted CI. No historical snapshot changes.
