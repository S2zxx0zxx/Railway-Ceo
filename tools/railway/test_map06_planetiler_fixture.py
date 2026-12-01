import tempfile
from pathlib import Path
import unittest
from run_map06_planetiler_fixture import (tile_id, ll, project, make_fixture,
    max_vertex_distance, rail_lines, segment_distance)
from test_audit_offline_pmtiles import field, packed

class FixtureGeometryTests(unittest.TestCase):
    def test_hilbert_zoom1(self):
        self.assertEqual([tile_id(1,x,y) for x,y in [(0,0),(0,1),(1,1),(1,0)]],[1,2,3,4])
    def test_tile_projection(self):
        lon,lat=ll(8000.25,7000.65,14)
        x,y=project(lon,lat,14,8000,7000,4096)
        self.assertAlmostEqual(x,1024,delta=.03)
        self.assertAlmostEqual(y,.65*4096,delta=.03)
    def test_fixture_creation(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"fixture.osm"
            records,bounds=make_fixture(p)
            self.assertEqual(len(records),4)
            self.assertEqual(records[-1]["node_refs"],[1,2,3])
            self.assertTrue(p.is_file())
    def test_distance(self):
        self.assertEqual(segment_distance((1,2),(0,0),(2,0)),2)
        self.assertEqual(max_vertex_distance([[(0,0),(1,0)]],[[(0,0),(2,0)]]),0)
    def test_decode_known_rail_line(self):
        tags=field(2,packed([0,0]))
        geom=field(4,packed([9,0,0,10,20,0]))
        feature=tags+field(3,2)+geom
        layer=field(1,b"transportation")+field(2,feature)+field(3,b"kind")+field(4,field(1,b"railway"))+field(5,4096)+field(15,2)
        self.assertEqual(rail_lines(field(3,layer)),(4096,[[(0,0),(10,0)]]))

if __name__=="__main__":unittest.main()
