import itertools
import json
import unittest
from india_rail_screening_contract import screen_fixture_rows, MAX_ROWS

def row(id="fixture:a", **kw):
    return dict(id=id, kind="rail", geometry="LineString", version=1,
                civilian=True, territory=True, attributes=True, access=True,
                provenance=True, geometry_valid=True) | kw

class ScreeningTests(unittest.TestCase):
    def check(self, rows, expected):
        result = screen_fixture_rows(rows)
        self.assertEqual(result["inputRows"], sum(result["counts"].values()))
        self.assertEqual({k:v for k,v in result["counts"].items() if v}, expected)
        self.assertFalse(result["realDataBuildAllowed"])
        self.assertFalse(result["releaseAllowed"])
        self.assertEqual(result["mode"], "SYNTHETIC_ONLY")
        self.assertNotIn("fixture:", json.dumps(result))
        return result

    def test_empty(self):
        self.check([], {})

    def test_eligible_rail(self):
        self.check([row()], {"synthetic_eligible":1})

    def test_station_types(self):
        self.check([row(kind="station", geometry="Point"),
                    row("fixture:b", kind="station", geometry="Polygon")],
                   {"synthetic_eligible":2})

    def test_exact_duplicate(self):
        self.check([row(),row(),row()], {"exact_duplicates":2,"synthetic_eligible":1})

    def test_deny_precedence(self):
        for evidence in ("civilian","territory","attributes","access","provenance","geometry_valid"):
            with self.subTest(evidence=evidence):
                self.check([row(**{evidence:False})], {"denied_evidence":1})

    def test_unknown_never_eligible(self):
        for evidence in ("civilian","territory","attributes","access","provenance","geometry_valid"):
            with self.subTest(evidence=evidence):
                self.check([row(**{evidence:None})], {"unknown_evidence":1})

    def test_false_beats_unknown(self):
        self.check([row(civilian=None, territory=False)], {"denied_evidence":1})

    def test_conflicting_duplicate_both_orders(self):
        for order in itertools.permutations([row(),row(access=False),row()]):
            self.check(order, {"conflicting_identity":3})

    def test_version_conflict(self):
        self.check([row(),row(version=2)], {"conflicting_identity":2})

    def test_malformed_sibling_quarantines_group(self):
        bad=row(); del bad["attributes"]
        for order in ([row(),bad],[bad,row()]):
            self.check(order, {"malformed_group":2})

    def test_invalid_record_or_real_id(self):
        self.check([None,3,{},row("123456"),row("fixture:")], {"malformed":5})

    def test_unknown_field(self):
        self.check([row(extra="unexpected")], {"malformed_group":1})

    def test_strict_evidence_type(self):
        for bad in ("true",1,[],{}):
            self.check([row(civilian=bad)], {"malformed_group":1})

    def test_strict_version_type(self):
        for bad in (True,-1,2**31,1.0):
            self.check([row(version=bad)], {"malformed_group":1})

    def test_unsupported_kind(self):
        self.check([row(kind="other")], {"unsupported_kind":1})

    def test_wrong_geometry(self):
        self.check([row(geometry="Point")], {"unsupported_geometry":1})

    def test_duplicate_denied_group(self):
        self.check([row(access=False),row(access=False)], {"exact_duplicates":1,"denied_evidence":1})

    def test_order_invariant_mixed(self):
        rows=[row(),row(),row("fixture:b"),row("fixture:b",version=2),row("fixture:c",territory=None)]
        expected=screen_fixture_rows(rows)
        for order in itertools.permutations(rows):
            self.assertEqual(screen_fixture_rows(order),expected)

    def test_bounded_input(self):
        for bad in (iter([]),{},[None]*(MAX_ROWS+1)):
            with self.assertRaises(ValueError):
                screen_fixture_rows(bad)

    def test_bound_accounting(self):
        self.check([row()]*MAX_ROWS, {"exact_duplicates":MAX_ROWS-1,"synthetic_eligible":1})

if __name__=="__main__":
    unittest.main()
