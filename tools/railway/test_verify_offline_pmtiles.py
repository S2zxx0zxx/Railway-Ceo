import hashlib
from pathlib import Path
import struct
import tempfile
import unittest
from verify_offline_pmtiles import verify_archive, inspect_header

def fixture():
    h=bytearray(127)
    h[:8]=b"PMTiles\x03"
    struct.pack_into("<11Q",h,8,127,4,131,2,0,0,133,4,1,1,1)
    h[96:102]=bytes([1,1,1,1,0,10])
    struct.pack_into("<4i",h,102,100000000,100000000,110000000,110000000)
    # Deliberately header-only test archive; payloads are NOT valid MVT.
    return bytes(h)+b"root{}tile"

class PreflightTests(unittest.TestCase):
    def check(self,data=None,change=None,**expected):
        data=fixture() if data is None else data
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"fixture.pmtiles";p.write_bytes(data)
            m={"schemaVersion":1,"regionId":"fixture","graphSha256":"1"*64,
               "styleVersion":"style-v1","boundaryLayersExcluded":True,"syntheticOnly":True,
               "attribution":"Synthetic fixture","pmtilesFile":p.name,"pmtilesBytes":len(data),
               "pmtilesSha256":hashlib.sha256(data).hexdigest(),"minZoom":0,"maxZoom":10,
               "bounds":[10,10,11,11]}
            if change: m.update(change)
            opts=dict(expected_region="fixture",expected_graph_sha="1"*64,expected_style="style-v1")|expected
            return verify_archive(p,m,**opts)
    def edit(self,offset,data):
        b=bytearray(fixture());b[offset:offset+len(data)]=data;return bytes(b)
    def test_valid_header_preflight_only(self):
        out=self.check()
        self.assertFalse(out["tilePayloadsVerified"])
        self.assertFalse(out["releaseAllowed"])
        self.assertNotIn("bounds",out)
    def test_magic(self):
        with self.assertRaisesRegex(ValueError,"header"): self.check(self.edit(0,b"Bad"))
    def test_version(self):
        with self.assertRaisesRegex(ValueError,"header"): self.check(self.edit(7,b"\x02"))
    def test_overlap(self):
        with self.assertRaisesRegex(ValueError,"overlapping"): self.check(self.edit(24,struct.pack("<Q",129)))
    def test_outside(self):
        with self.assertRaisesRegex(ValueError,"outside archive"): self.check(self.edit(56,struct.pack("<Q",999)))
    def test_wrong_graph(self):
        with self.assertRaisesRegex(ValueError,"mismatch"): self.check(expected_graph_sha="2"*64)
    def test_wrong_region(self):
        with self.assertRaisesRegex(ValueError,"mismatch"): self.check(expected_region="other")
    def test_wrong_style(self):
        with self.assertRaisesRegex(ValueError,"mismatch"): self.check(expected_style="style-v2")
    def test_hash_mismatch(self):
        with self.assertRaisesRegex(ValueError,"SHA-256 mismatch"): self.check(change={"pmtilesSha256":"2"*64})
    def test_size_mismatch(self):
        with self.assertRaisesRegex(ValueError,"size mismatch"): self.check(change={"pmtilesBytes":999})
    def test_wrong_tile_type(self):
        with self.assertRaisesRegex(ValueError,"profile"): self.check(self.edit(99,b"\x02"))
    def test_zoom(self):
        with self.assertRaisesRegex(ValueError,"zoom outside"): self.check(change={"maxZoom":9})
    def test_bounds(self):
        with self.assertRaisesRegex(ValueError,"bounds outside"): self.check(change={"bounds":[10,10,10.5,11]})
    def test_boundary_gate(self):
        with self.assertRaisesRegex(ValueError,"boundary"): self.check(change={"boundaryLayersExcluded":False})
    def test_zero_hash(self):
        with self.assertRaisesRegex(ValueError,"SHA-256"): self.check(change={"pmtilesSha256":"0"*64})
    def test_root_budget(self):
        with self.assertRaisesRegex(ValueError,"initial range"): inspect_header(self.edit(16,struct.pack("<Q",16384))[:127],30000)
    def test_empty_tiles(self):
        with self.assertRaisesRegex(ValueError,"empty required"): self.check(self.edit(64,struct.pack("<Q",0)))
    def test_tile_counts(self):
        with self.assertRaisesRegex(ValueError,"tile counts"): self.check(self.edit(88,struct.pack("<Q",2)))

if __name__=="__main__":
    unittest.main()
