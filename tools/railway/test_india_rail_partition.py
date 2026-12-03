"""Synthetic MAP-05 partition conservation and portal review."""
import pytest
from india_rail_topology import build_topology, compute_canonical_graph_sha256
from india_rail_partition import partition_graph

def fixture():
    n=[{"id":i,"lon":10+i,"lat":10} for i in (1,2,3)]
    w=[{"id":1,"node_refs":[1,2,3],"tags":{"railway":"rail","gauge":"1435","access":"yes","electrified":"no"}}]
    s=[{"id":"osm:node/2","name":"Seam","anchorNodeId":"node/2","anchorPoint":[12,10]}]
    g,_=build_topology(n,w,s,[],region="fixture",source_url="urn:railway:fixture",snapshot="2026-01-01T00:00:00Z")
    a={e["id"]:("west" if ":0:" in e["id"] else "east") for e in g["edges"]}
    r={"id":"seam","regionAId":"west","regionBId":"east","stationId":"osm:node/2",
       "nodeId":"n:2","allowedDirection":"BOTH","provenance":"urn:railway:fixture"}
    return g,a,r

def test_conservation_and_unverified_portal():
    g,a,r=fixture()
    out=partition_graph(g,a,[r])
    assert out["counts"]["regions"]==2
    assert out["counts"]["edges"]==len(g["edges"])
    assert out["counts"]["turns"]==len(g["turnRules"])
    assert out["counts"]["candidateCoveredTurns"]==2
    p=out["portalCandidates"][0]
    assert p["verified"] is False and p["seamDistanceM"]==0 and p["gaugesMm"]==[1435]
    assert out["map05Accepted"] is False
    assert len(out["crossRegionTurns"])==2

def test_partition_deterministic():
    g,a,r=fixture()
    assert partition_graph(g,a,[r])==partition_graph(g,dict(reversed(list(a.items()))),[r])

def test_missing_assignment_and_split_direction():
    g,a,_=fixture()
    with pytest.raises(ValueError,match="complete"):
        partition_graph(g,{})
    a["e:1:0:rev"]="east"
    with pytest.raises(ValueError,match="directions"):
        partition_graph(g,a)

def test_unknown_gauge_or_unreviewed_access_blocks_portal():
    g,a,r=fixture()
    g["edges"][0]["gaugeMm"]=None
    g["graphSha256"]=compute_canonical_graph_sha256(g)
    with pytest.raises(ValueError,match="gauge"):
        partition_graph(g,a,[r])
    g,a,r=fixture()
    g["edges"][0]["access"]="unknown"
    g["graphSha256"]=compute_canonical_graph_sha256(g)
    with pytest.raises(ValueError,match="access"):
        partition_graph(g,a,[r])

def test_cross_region_turn_denial_preserved():
    g,a,r=fixture()
    for t in g["turnRules"]:
        if t["incoming"]=="e:1:0:fwd" and t["outgoing"]=="e:1:1:fwd":
            t["permitted"]=False
    g["graphSha256"]=compute_canonical_graph_sha256(g)
    assert any(not t["permitted"] for t in partition_graph(g,a)["crossRegionTurns"])
    with pytest.raises(ValueError,match="restricted"):
        partition_graph(g,a,[r])

def test_bad_hash_or_fabricated_anchor():
    g,a,r=fixture()
    with pytest.raises(ValueError,match="anchor"):
        partition_graph(g,a,[{**r,"nodeId":"n:1"}])
    g["graphSha256"]="0"*64
    with pytest.raises(ValueError,match="checksum"):
        partition_graph(g,a)
