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
