import unittest
from india_rail_reviewed_stations import (
    StationCandidate as S, TrackNode as N, TrackWay as W, ReviewedLink as L,
    ReviewedStationIndex, normalize_reviewed_stations as normalize,
)

def run(stations=None, nodes=None, ways=None, links=(), groups=(), reference_snapshot="fixture"):
    if stations is None:
        stations = [S("node/1", (10,10), ("Alpha", "अल्फा"))]
    if nodes is None:
        nodes = [N("node/1",(10,10)), N("node/2",(11,10)), N("node/3",(12,10))]
    if ways is None:
        ways = [W("way/1",("node/1","node/2","node/3"))]
    return normalize(source_snapshot="fixture",reference_snapshot=reference_snapshot,
                     stations=stations,nodes=nodes,ways=ways,links=links,groups=groups)

class ReviewedStationTests(unittest.TestCase):
    def test_direct_shared_node(self):
        rows,crosswalk,counts=run()
        self.assertEqual(rows[0].anchor_node_id,"node/1")
        self.assertEqual(rows[0].id,"osm:node/1")
        self.assertEqual(crosswalk,{"osm:node/1":"osm:node/1"})
        self.assertEqual(counts["resolved_source_station_ids"],1)

    def test_nearby_not_a_reference(self):
        rows,_,counts=run(stations=[S("way/9",(10,10),("Same",))])
        self.assertEqual(rows,())
        self.assertEqual(counts["station_no_anchor"],1)

    def test_explicit_reviewed_link(self):
        rows,_,_=run(stations=[S("way/9",(10.01,10),("Beta",))],
                     links=[L("way/9","node/1","relation/1")])
        self.assertEqual(rows[0].anchor_point,(10,10))

    def test_missing_reference(self):
        rows,_,counts=run(links=[L("node/1","node/99","relation/1")])
        self.assertEqual(rows,())
        self.assertEqual(counts["unresolved_links"],1)

    def test_incomplete_way_not_admitted(self):
        rows,_,counts=run(ways=[W("way/1",("node/1","node/99"))])
        self.assertEqual(rows,())
        self.assertEqual(counts["unresolved_ways"],1)

    def test_ambiguous_anchor(self):
        rows,_,counts=run(links=[L("node/1","node/2","relation/1")])
        self.assertEqual(rows,())
        self.assertEqual(counts["station_ambiguous_anchor"],1)

    def test_mismatched_shared_coordinate(self):
        rows,_,counts=run(stations=[S("node/1",(11,10),("Alpha",))])
        self.assertEqual(rows,())
        self.assertEqual(counts["station_node_coordinate_mismatch"],1)

    def test_conflicting_station_duplicate(self):
        rows,_,counts=run(stations=[S("node/1",(10,10),("Alpha",)),S("node/1",(10,10),("Beta",))])
        self.assertEqual(rows,())
        self.assertEqual(counts["conflicting_station_ids"],1)

    def test_conflicting_node_excludes_affected_way(self):
        rows,_,counts=run(nodes=[N("node/1",(10,10)),N("node/1",(11,10)),N("node/2",(11,10)),N("node/3",(12,10))])
        self.assertEqual(rows,())
        self.assertEqual(counts["conflicting_node_ids"],1)

    def test_explicit_group_crosswalk(self):
        rows,crosswalk,_=run(stations=[S("node/1",(10,10),("Alpha",)),S("way/9",(10,10),("अल्फा",))],
                             links=[L("way/9","node/1","relation/1")],
                             groups=[("node/1",("way/9","node/1"))])
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0].aliases,("alpha","अल्फा"))
        self.assertEqual(crosswalk["osm:way/9"],"osm:node/1")

    def test_same_name_not_merged_and_index(self):
        rows,_,_=run(stations=[S("node/2",(11,10),("Alpha",)),S("node/1",(10,10),("ALPHA",))])
        self.assertEqual(len(rows),2)
        index=ReviewedStationIndex(rows)
        try:
            self.assertEqual(index.exact_name(" alpha "),("osm:node/1","osm:node/2"))
            self.assertEqual(index.bbox(9.9,9.9,10.1,10.1),("osm:node/1",))
            self.assertEqual(index.bbox(10.01,9.9,10.9,10.1),())
            self.assertEqual(index.exact_name("alpha",1),("osm:node/1",))
            with self.assertRaises(ValueError): index.bbox(20,10,10,20)
            with self.assertRaises(ValueError): index.exact_name("alpha",501)
        finally: index.close()

    def test_group_different_anchors(self):
        rows,_,counts=run(stations=[S("node/1",(10,10),("Alpha",)),S("node/2",(11,10),("Alpha",))],
                          groups=[("node/1",("node/1","node/2"))])
        self.assertEqual(rows,())
        self.assertEqual(counts["conflicting_group_anchors"],1)

    def test_overlap_group_denied(self):
        with self.assertRaises(ValueError):
            run(groups=[("node/1",("node/1","node/2")),("node/2",("node/2","node/3"))])

    def test_bad_coordinates_and_snapshot(self):
        for v in ((float("nan"),10),(181,10),(10,91),(True,10)):
            with self.assertRaises(ValueError): run(stations=[S("node/1",v,("Alpha",))])
        with self.assertRaises(ValueError): run(reference_snapshot="other")

    def test_determinism_conflicting_duplicates(self):
        a=S("node/1",(10,10),("Alpha",))
        b=S("node/1",(10,10),("Beta",))
        self.assertEqual(run(stations=[a,a,b]),run(stations=[b,a,a]))
        self.assertEqual(run(stations=[a,b,a])[2]["exact_station_duplicates"],0)

    def test_determinism_exact_duplicates(self):
        a=S("node/1",(10,10),("Alpha",))
        b=S("node/2",(11,10),("Beta",))
        self.assertEqual(run(stations=[a,a,b]),run(stations=[b,a,a]))

if __name__=="__main__":
    unittest.main()
