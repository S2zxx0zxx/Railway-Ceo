"""Synthetic end-to-end disk handoff regression for MAP-03 through MAP-05.

Fixture attestations exercise gates only; they are not approval for real data.
"""
import hashlib
import json
import pytest
from india_rail_station_handoff import build as station_build
from india_rail_topology import build_private as topology_build
from india_rail_partition import build_private as partition_build

def doc(path,value):
    raw=json.dumps(value,sort_keys=True).encode()
    path.write_bytes(raw)
    return path,hashlib.sha256(raw).hexdigest()

def setup(tmp):
    rows=[{"type":"node","id":i,"lon":10+i,"lat":10,
           "tags":{"railway":"station","name":f"Fixture {i}"}} for i in (1,2,3)]
    rows.append({"type":"way","id":4,"node_refs":[1,2,3],
                 "tags":{"railway":"rail","gauge":"1435","access":"yes","electrified":"no"}})
    raw="".join(json.dumps(row)+"\n" for row in rows).encode()
    source=tmp/"retained.jsonl"
    source.write_bytes(raw)
    m={"map02Accepted":True,"civilianEligibilityIndependentlyVerified":True,
       "referenceClosurePassed":True,"sourceSha256":"a"*64,
       "outputSha256":hashlib.sha256(raw).hexdigest(),"outputBytes":len(raw),"outputRecords":len(rows)}
    mp,ms=doc(tmp/"map02.json",m)
    sp,ss=doc(tmp/"station-review.json",{"sourceSha256":m["sourceSha256"],
        "map02OutputSha256":m["outputSha256"],"independentReviewCompleted":True})
    out=tmp/"out"
    r=station_build(source,mp,ms,sp,ss,out)
    station=out/"map03_private_stations.json"
    assert r["counts"]["normalized_station_groups"]==3
    review={"map03OutputSha256":r["outputSha256"],"map03IndependentlyAccepted":True,
            "map02OutputSha256":m["outputSha256"],"independentTopologyReviewCompleted":True,
            "wayIds":["way/4"],"regionId":"fixture","sourceUrl":"urn:railway:fixture",
            "snapshotUtc":"2026-01-01T00:00:00Z","turns":[]}
    return source,mp,ms,station,r["outputSha256"],review,out

def test_disk_handoff_conservation(tmp_path):
    source,mp,ms,station,ss,review,out=setup(tmp_path)
    rp,rs=doc(tmp_path/"topology-review.json",review)
    result=topology_build(source,mp,ms,station,ss,rp,rs,out)
    tp=out/"map04_private_topology.json"
    graph=json.loads(tp.read_bytes())["graph"]
    assert graph["graphSha256"]==result["graphSha256"]
    assert len(graph["stations"])==3 and len(graph["edges"])==4
    assert not result["map04Accepted"]
    assignment={e["id"]:("west" if ":0:" in e["id"] else "east") for e in graph["edges"]}
    pp,ps=doc(tmp_path/"partition-review.json",{"map04OutputSha256":result["outputSha256"],
        "map04IndependentlyAccepted":True,"independentPartitionReviewCompleted":True,
        "edgeRegions":assignment,"portals":[{"id":"seam","regionAId":"west","regionBId":"east",
        "stationId":"osm:node/2","nodeId":"n:2","allowedDirection":"BOTH","provenance":"urn:railway:fixture"}]})
    p=partition_build(tp,result["outputSha256"],pp,ps,out)
    value=json.loads((out/"map05_private_regions.json").read_bytes())
    assert p["counts"]["edges"]==4 and p["counts"]["regions"]==2
    assert value["portalCandidates"][0]["verified"] is False
    assert p["map05Accepted"] is False
    assert hashlib.sha256((out/"map05_private_regions.json").read_bytes()).hexdigest()==p["outputSha256"]
    with pytest.raises(FileExistsError):
        partition_build(tp,result["outputSha256"],pp,ps,out)

def test_changed_map02_manifest_cannot_reuse_station_review(tmp_path):
    source,mp,ms,station,ss,review,out=setup(tmp_path)
    m=json.loads(mp.read_bytes())
    m["differentReviewedManifest"]=True
    mp2,ms2=doc(tmp_path/"changed-map02.json",m)
    rp,rs=doc(tmp_path/"topology-review.json",review)
    with pytest.raises(ValueError,match="bound MAP-03"):
        topology_build(source,mp2,ms2,station,ss,rp,rs,out)
    assert not (out/"map04_private_topology.json").exists()

def test_unaccepted_topology_does_not_emit_partition(tmp_path):
    source,mp,ms,station,ss,review,out=setup(tmp_path)
    rp,rs=doc(tmp_path/"topology-review.json",review)
    result=topology_build(source,mp,ms,station,ss,rp,rs,out)
    pp,ps=doc(tmp_path/"partition-review.json",{"map04OutputSha256":result["outputSha256"],
        "map04IndependentlyAccepted":False,"independentPartitionReviewCompleted":True})
    with pytest.raises(ValueError,match="independent acceptance"):
        partition_build(out/"map04_private_topology.json",result["outputSha256"],pp,ps,out)
    assert not (out/"map05_private_regions.json").exists()
