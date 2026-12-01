"""Classification tests; actual source execution is recorded privately."""
import unittest

from audit_india_pbf_candidates import candidate_categories


class CandidateCategoryTests(unittest.TestCase):
    def test_track_way_only(self):
        self.assertEqual(candidate_categories("way", {"railway": "rail"}),
                         ("track_way_unreviewed",))
        self.assertEqual(candidate_categories("node", {"railway": "rail"}), ())

    def test_station_forms(self):
        self.assertEqual(candidate_categories("node", {"railway": "halt"}),
                         ("station_node_unreviewed",))
        self.assertEqual(candidate_categories("way", {"public_transport": "station", "train": "yes"}),
                         ("station_way_unreviewed",))

    def test_route_relation(self):
        self.assertEqual(candidate_categories("relation", {"type": "route", "route": "train"}),
                         ("rail_relation_unreviewed",))
        self.assertEqual(candidate_categories("relation", {"type": "route", "route": "bus"}), ())


if __name__ == "__main__":
    unittest.main()
