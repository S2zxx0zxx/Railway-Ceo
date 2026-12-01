import sqlite3
import tempfile
import unittest
from pathlib import Path
from india_rail_attribute_intake import (CandidateNameIndex, alias_key, audit_ordered_rows,
                                        audit_gpkg, stable_station_id)


def row(id="node/1", kind="station", name="Sample Station", en=None, hi=None, latin=None):
    return (id, kind, name, en, hi, latin)


class CandidateTests(unittest.TestCase):
    def test_stable_identity_and_type_namespace(self):
        self.assertEqual(stable_station_id("node/1"), "osm:node/1")
        self.assertNotEqual(stable_station_id("way/1"), stable_station_id("node/1"))
        for invalid in ("node/0", "node/01", "node/-1", "1", None):
            with self.assertRaises(ValueError):
                stable_station_id(invalid)

    def test_alias_normalization(self):
        self.assertEqual(alias_key("  ＳAMPLE   Station "), "sample station")
        self.assertEqual(alias_key("कोलकाता"), "कोलकाता")
        self.assertEqual(alias_key("bad\x00name"), "")
        self.assertEqual(alias_key("a"*513), "")

    def test_ambiguous_names_not_merged(self):
        idx = CandidateNameIndex()
        idx.add("node/1", ["Same", "एक"])
        idx.add("way/2", ["same", "दो"])
        self.assertEqual(idx.find("SAME"), ("osm:node/1", "osm:way/2"))
        self.assertEqual(idx.find("एक"), ("osm:node/1",))
        self.assertEqual(idx.aggregate()["ambiguousAliasKeys"], 1)
        with self.assertRaises(ValueError):
            idx.add("node/1", ["Same"])

    def test_group_accounting(self):
        a = row()
        result = audit_ordered_rows([a,a,row("node/2", name="Other"),row("node/2", name="Changed"),row("way/1", kind="rail"),row("way/2", name=None)])
        self.assertEqual(result["inputRows"], 6)
        self.assertEqual(result["counts"], {"conflicting_projection_rows":2,"duplicate_projection_rows":1,"named_station_candidates_unreviewed":1,"rail_identity_candidates_unreviewed":1,"unnamed_station_candidates_unreviewed":1})
        self.assertEqual(result["playableStationsApproved"], 0)
        self.assertFalse(result["geometryRead"])
        self.assertFalse(result["realGraphBuildAllowed"])

    def test_order_rejection(self):
        with self.assertRaises(ValueError):
            audit_ordered_rows([row("node/2"),row("node/1")])

    def test_no_guessed_anchor(self):
        result = audit_ordered_rows([row()])
        self.assertEqual(result["trackAnchorsVerified"], 0)
        self.assertNotIn("Sample Station", str(result))
        self.assertNotIn("node/1", str(result))

    def test_real_schema_projection_on_synthetic_database(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"fixture.gpkg"
            with sqlite3.connect(p) as c:
                c.execute("CREATE TABLE gpkg_contents(table_name, data_type, srs_id)")
                c.execute("INSERT INTO gpkg_contents VALUES ('railways','features',4326)")
                c.execute("CREATE TABLE railways(fid INTEGER PRIMARY KEY, id TEXT, railway TEXT, name TEXT, name_en TEXT, name_hi TEXT, name_latin TEXT, geom BLOB)")
                c.execute("INSERT INTO railways VALUES (1,'node/1','station','Example',NULL,NULL,NULL,x'00')")
            self.assertEqual(audit_gpkg(p)["namedSourceStationCandidates"],1)

    def test_wrong_layer(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"fixture.gpkg"
            with sqlite3.connect(p) as c:
                c.execute("CREATE TABLE gpkg_contents(table_name, data_type, srs_id)")
            with self.assertRaises(ValueError):
                audit_gpkg(p)

if __name__ == "__main__":
    unittest.main()
