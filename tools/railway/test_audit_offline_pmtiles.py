import gzip
import hashlib
import json
import struct
import tempfile
import unittest
from pathlib import Path
from audit_offline_pmtiles import audit_payloads, directory, inspect_mvt, _decode, MAX_DECODED

def var(v):
    b=bytearray()
    while v>127: b.append((v&127)|128);v>>=7
    b.append(v);return bytes(b)
def field(n,v):
    if isinstance(v,int): return var(n*8)+var(v)
    return var(n*8+2)+var(len(v))+v
def packed(v): return b"".join(map(var,v))
def tile(name="transportation",geometry=(9,0,0,10,2,2),kind=2):
    feature=field(3,kind)+field(4,packed(geometry))
    return field(3,field(1,name.encode())+field(2,feature)+field(5,4096)+field(15,2))
def dirs(rows):
    ids=[];prev=0
    for tid,run,n,o in rows: ids.append(tid-prev);prev=tid
    return packed([len(rows)]+ids+[r[1] for r in rows]+[r[2] for r in rows]+[r[3]+1 for r in rows])
def fixture(*,leaf=False,compressed=False,raw=None,declared="transportation",wrong_count=False):
    payload=tile() if raw is None else raw
    encode=(lambda b:gzip.compress(b,mtime=0)) if compressed else (lambda b:b)
    blob=encode(payload)
    # two zooms, z0 TileID=0 and z1 TileID=1, sharing identical blob.
    entries=[(0,1,len(blob),0),(1,1,len(blob),0)]
    l=encode(dirs(entries)) if leaf else b""
    root=encode(dirs([(0,0,len(l),0)] if leaf else entries))
    meta=encode(json.dumps({"vector_layers":[{"id":declared}]},sort_keys=True,separators=(",",":")).encode())
    h=bytearray(127);h[:8]=b"PMTiles\x03"
    m=127+len(root);lp=m+len(meta);tp=lp+len(l)
    struct.pack_into("<11Q",h,8,127,len(root),m,len(meta),lp,len(l),tp,len(blob),3 if wrong_count else 2,2,1)
    codec=2 if compressed else 1
    h[96:102]=bytes([1,codec,codec,1,0,1])
    struct.pack_into("<4i",h,102,100000000,100000000,110000000,110000000)
    return bytes(h)+root+meta+l+blob

class PayloadTests(unittest.TestCase):
    def audit(self,data,partition=None):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"fixture.pmtiles";p.write_bytes(data)
            m={"schemaVersion":1,"regionId":"fixture","graphSha256":"1"*64,
               "styleVersion":"style-v1","boundaryLayersExcluded":True,"syntheticOnly":True,
               "attribution":"Synthetic","pmtilesFile":p.name,"pmtilesBytes":len(data),
               "pmtilesSha256":hashlib.sha256(data).hexdigest(),"minZoom":0,"maxZoom":1,"bounds":[10,10,11,11]}
            return audit_payloads(p,m,expected_region="fixture",expected_graph_sha="1"*64,
                                  expected_style="style-v1",expected_partition=partition)
    def test_root_two_zooms(self):
        r=self.audit(fixture())
        self.assertEqual((r["directoryEntries"],r["uniqueTileBlobs"],r["addressedTiles"]),(2,1,2))
        self.assertEqual(r["uniqueBlobLayerFeatureCounts"],{"transportation":1})
        self.assertFalse(r["graphGeometryCorrespondenceVerified"])
        self.assertFalse(r["releaseAllowed"])
    def test_gzip_leaf(self):
        r=self.audit(fixture(leaf=True,compressed=True))
        self.assertEqual(r["leafDirectories"],1)
        self.assertTrue(r["tilePayloadsVerified"])
    def test_determinism(self):
        self.assertEqual(fixture(leaf=True,compressed=True),fixture(leaf=True,compressed=True))
    def test_directory_truncated(self):
        with self.assertRaises(ValueError): directory(b"\x02\x00")
    def test_directory_duplicate_id(self):
        with self.assertRaisesRegex(ValueError,"duplicate"): directory(dirs([(1,1,4,0),(1,1,4,0)]))
    def test_directory_trailing(self):
        with self.assertRaisesRegex(ValueError,"trailing"): directory(dirs([(0,1,4,0)])+b"\0")
    def test_forbidden_metadata(self):
        with self.assertRaisesRegex(ValueError,"metadata layer"): self.audit(fixture(declared="boundary"))
    def test_forbidden_payload(self):
        with self.assertRaisesRegex(ValueError,"unapproved layer"): self.audit(fixture(raw=tile("boundary")))
    def test_bad_geometry(self):
        with self.assertRaises(ValueError): self.audit(fixture(raw=tile(geometry=(9,0,0,10,2))))
    def test_bad_count(self):
        with self.assertRaisesRegex(ValueError,"counts disagree"): self.audit(fixture(wrong_count=True))
    def test_bad_gzip(self):
        with self.assertRaises(ValueError): _decode(b"bad",2)
    def test_gzip_bomb(self):
        with self.assertRaisesRegex(ValueError,"budget"): _decode(gzip.compress(b"x"*(MAX_DECODED+1)),2)
    def test_gzip_trailing(self):
        with self.assertRaises(ValueError): _decode(gzip.compress(b"x")+b"extra",2)
    def test_partition_mismatch(self):
        with self.assertRaisesRegex(ValueError,"partition"): self.audit(fixture(),{"regionId":"wrong"})
    def test_partition_match(self):
        b=fixture()
        self.assertTrue(self.audit(b,{"regionId":"fixture","graphSha256":"1"*64,"pmtilesSha256":hashlib.sha256(b).hexdigest()})["partitionIdentityChecked"])
    def test_point(self):
        self.assertEqual(inspect_mvt(tile("poi_rail",(9,0,0),1)),{"poi_rail":1})
    def test_polygon(self):
        self.assertEqual(inspect_mvt(tile("water",(9,0,0,18,2,0,0,2,15),3)),{"water":1})
    def test_tag_reference(self):
        f=field(2,packed([0,0]))+field(3,1)+field(4,packed([9,0,0]))
        raw=field(3,field(1,b"poi_rail")+field(2,f)+field(5,4096)+field(15,2))
        with self.assertRaisesRegex(ValueError,"tag references"): inspect_mvt(raw)
    def test_varint_overflow(self):
        with self.assertRaisesRegex(ValueError,"overflow"): directory(b"\xff"*10+b"\x00")

if __name__=="__main__": unittest.main()
