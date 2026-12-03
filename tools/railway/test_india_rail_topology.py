"""Synthetic topology regression; no real geometry."""
import pytest
from india_rail_topology import build_topology

def fixture():
    nodes=[{"id":i,"lon":x,"lat":y} for i,x,y in [(1,10,10),(2,11,10),(3,12,10),(4,11,11),(5,11,10),(6,11,9)]]
    ways=[{"id":1,"node_refs":[1,2,3],"tags":{"railway":"rail","gauge":"1435"}},
          {"id":2,"node_refs":[2,4],"tags":{"railway":"rail"}},
          {"id":3,"node_refs":[5,6],"tags":{"railway":"rail","oneway":"yes"}}]
    stations=[{"id":"osm:node/1","name":"Alpha","anchorNodeId":"node/1","anchorPoint":[10,10]},
              {"id":"osm:node/4","name":"Beta","anchorNodeId":"node/4","anchorPoint":[11,11]}]
    return nodes,ways,stations

def run(nodes,ways,stations,turns=()):
    return build_topology(nodes,ways,stations,turns,region="fixture",source_url="urn:railway:fixture",snapshot="2026-01-01T00:00:00Z")

def test_exact_topology_and_conservative_turns():
    graph,counts=run(*fixture())
    assert counts["weakComponents"]==2
    assert counts["edges"]==7
    turns={(t["incoming"],t["outgoing"]):t for t in graph["turnRules"]}
    assert turns["e:1:0:fwd","e:1:1:fwd"]["permitted"]
    assert not turns["e:1:0:fwd","e:2:0:fwd"]["permitted"]
    assert all(not (e["from"]=="n:5" and e["to"]=="n:2") for e in graph["edges"])
    assert next(e for e in graph["edges"] if e["id"]=="e:2:0:fwd")["gaugeMm"] is None

def test_reviewed_switch_and_grade_conflict():
    nodes,ways,stations=fixture()
    t={"incoming":"e:1:0:fwd","outgoing":"e:2:0:fwd","permitted":True,"penaltyS":5,"reversal":False}
    g,_=run(nodes,ways,stations,[t])
    assert t in g["turnRules"]
    ways[1]["tags"]["layer"]="1"
    with pytest.raises(ValueError,match="grade separation"):
        run(nodes,ways,stations,[t])

def test_missing_refs_and_anchor_rejected():
    n,w,s=fixture()
    with pytest.raises(ValueError,match="reference closure"):
        run(n[:-1],w,s)
    s[0]["anchorPoint"]=[11,10]
    with pytest.raises(ValueError,match="anchor"):
        run(n,w,s)

def test_deterministic_input_order():
    n,w,s=fixture()
    assert run(n,w,s)==run(n[::-1],w[::-1],s[::-1])

def test_reviewed_prohibition_overrides_continuation():
    t={"incoming":"e:1:0:fwd","outgoing":"e:1:1:fwd","permitted":False,"penaltyS":0,"reversal":False}
    g,_=run(*fixture(),[t])
    assert t in g["turnRules"]


def test_one_way_segments_count_against_physical_budget(monkeypatch):
    # Three physical segments, each yielding only one directed edge.
    monkeypatch.setattr("india_rail_topology.MAX_SEGMENTS", 2)
    nodes=[{"id":i,"lon":i,"lat":0} for i in range(1,5)]
    station={"id":"osm:node/1","name":"Alpha","anchorNodeId":"node/1","anchorPoint":[1,0]}
    ways=[{"id":1,"node_refs":[1,2,3,4],"tags":{"railway":"rail","oneway":"yes"}}]
    with pytest.raises(ValueError,match="scope exceeds segment budget"):
        run(nodes,ways,[station])
    ways[0]["node_refs"].pop()
    _,counts=run(nodes,ways,[station])
    assert counts["edges"]==2
    ways[0]["tags"]["oneway"]="no"
    _,counts=run(nodes,ways,[station])
    assert counts["edges"]==4


def test_same_way_sequence_cannot_implicitly_authorize_direct_return():
    nodes=[{"id":1,"lon":10,"lat":10},{"id":2,"lon":11,"lat":10}]
    ways=[{"id":1,"node_refs":[1,2,1],"tags":{"railway":"rail"}}]
    station={"id":"osm:node/1","name":"Alpha","anchorNodeId":"node/1","anchorPoint":[10,10]}
    graph,_=run(nodes,ways,[station])
    by_pair={(t["incoming"],t["outgoing"]):t for t in graph["turnRules"]}
    for a,b in [("e:1:0:fwd","e:1:1:fwd"),("e:1:1:rev","e:1:0:rev")]:
        assert by_pair[a,b]["reversal"]
        assert not by_pair[a,b]["permitted"]
    reviewed={"incoming":"e:1:0:fwd","outgoing":"e:1:1:fwd","permitted":True,"penaltyS":120,"reversal":True}
    explicit,_=run(nodes,ways,[station],[reviewed])
    assert reviewed in explicit["turnRules"]


@pytest.mark.parametrize(("first","last","expected"), [
    ([0,0],[1,0],111319),       # WGS84 equatorial arc: a × π / 180.
    ([179.5,0],[-179.5,0],111319),  # Same one-degree arc across the seam.
])
def test_reviewed_geometry_measured_on_wgs84_and_reused_for_both_directions(first,last,expected):
    nodes=[{"id":1,"lon":first[0],"lat":first[1]},{"id":2,"lon":last[0],"lat":last[1]}]
    ways=[{"id":1,"node_refs":[1,2],"tags":{"railway":"rail"}}]
    station={"id":"osm:node/1","name":"Alpha","anchorNodeId":"node/1","anchorPoint":first}
    graph,counts=run(nodes,ways,[station])
    assert [e["lengthM"] for e in graph["edges"]]==[expected,expected]
    assert all("wgs84_geodesic_nearest_m_v1" in e["provenance"]["qualityFlags"] for e in graph["edges"])
    assert counts["physicalSegments"]==1 and counts["physicalLengthM"]==expected


@pytest.mark.parametrize(("first","last"), [([180,0],[-180,0]),([0,90],[100,90]),([0,0],[0.000001,0])])
def test_reject_geometry_that_would_manufacture_one_metre(first,last):
    nodes=[{"id":1,"lon":first[0],"lat":first[1]},{"id":2,"lon":last[0],"lat":last[1]}]
    ways=[{"id":1,"node_refs":[1,2],"tags":{"railway":"rail"}}]
    station={"id":"osm:node/1","name":"Alpha","anchorNodeId":"node/1","anchorPoint":first}
    with pytest.raises(ValueError,match="nonpositive canonical track length"):
        run(nodes,ways,[station])


@pytest.mark.parametrize(("tags","expected"), [
    ({"maxspeed":"60 mph"},[96,96]),
    ({"maxspeed":"90","maxspeed:forward":"61.9 km/h","maxspeed:backward":"95"},[61,90]),
    ({"maxspeed":"90","maxspeed:forward":"signals"},[None,90]),
    ({"maxspeed":"90","maxspeed:forward:conditional":"20 @ (wet)"},[None,90]),
    ({"maxspeed":"90","maxspeed:conditional":"20 @ (wet)"},[None,None]),
    ({"maxspeed":"90","maxspeed:forward":"9"*19},[None,90]),
])
def test_conservative_directional_speed_fields(tags,expected):
    nodes,ways,stations=fixture()
    ways[0]["tags"].update(tags)
    graph,_=run(nodes,ways,stations)
    assert [e["maxSpeedKmh"] for e in graph["edges"] if e["id"].startswith("e:1:0:")]==expected
