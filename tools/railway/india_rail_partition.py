"""MAP-05 scoped regional graph partition and exact seam review preparation.

Partition whole directed edges without changing their identity/geometry or inventing
connections. Cross-region turns are retained separately, including forbidden ones.
Station-based portal candidates are deliberately unverified until an independent
runtime review and signed-pack acceptance. No actual geography in hosted CI.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile

from india_rail_topology import (canonical_json_bytes, compute_canonical_graph_sha256,
    MAX_GRAPH_BYTES, _weak_components, assert_workspace_private_and_non_sync)
from india_rail_station_handoff import _read_document

MAX_REGIONS=128
MAX_PORTALS=512


def _unique(rows):
    result={}
    for row in rows:
        if row["id"] in result:
            raise ValueError("duplicate graph identity")
        result[row["id"]]=row
    return result


def _common(edges, key):
    values=[e[key] for e in edges]
    if not values or any(v is None for v in values):
        return []
    return sorted(set(values[0]).intersection(*map(set,values[1:])))


def partition_graph(graph, assignment, portal_reviews=()):
    if graph.get("graphSha256")!=compute_canonical_graph_sha256(graph):
        raise ValueError("MAP-04 graph checksum mismatch")
    if len(canonical_json_bytes(graph))>MAX_GRAPH_BYTES:
        raise ValueError("source graph scope exceeds budget")
    nodes,edges,stations=(_unique(graph[k]) for k in ("nodes","edges","stations"))
    if type(assignment) is not dict or set(assignment)!=set(edges):
        raise ValueError("exact complete edge assignment required")
    regions=set(assignment.values())
    if not 1<=len(regions)<=MAX_REGIONS or any(not isinstance(r,str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}",r) for r in regions):
        raise ValueError("invalid region assignment")
    segment_regions={}
    by_region=defaultdict(list)
    node_regions=defaultdict(set)
    for eid,e in sorted(edges.items()):
        region=assignment[eid]
        if e["from"] not in nodes or e["to"] not in nodes or e["geometry"][0]!=nodes[e["from"]]["coordinates"] or e["geometry"][-1]!=nodes[e["to"]]["coordinates"]:
            raise ValueError("edge reference or geometry mismatch")
        segment=eid.rsplit(":",1)[0]
        if segment_regions.setdefault(segment,region)!=region:
            raise ValueError("physical segment directions cannot split across regions")
        by_region[region].append(e)
        node_regions[e["from"]].add(region)
        node_regions[e["to"]].add(region)
    if set(node_regions)!=set(nodes):
        raise ValueError("unassigned graph node")
    local_turns=defaultdict(list)
    cross=[]
    turn_index={}
    for t in graph["turnRules"]:
        a,b=t["incoming"],t["outgoing"]
        if a not in edges or b not in edges or edges[a]["to"]!=edges[b]["from"] or (a,b) in turn_index:
            raise ValueError("invalid or duplicate turn")
        turn_index[a,b]=t
        ra,rb=assignment[a],assignment[b]
        if ra==rb:
            local_turns[ra].append(t)
        else:
            cross.append({"fromRegion":ra,"toRegion":rb,"nodeId":edges[a]["to"],**t})
    incoming,outgoing=defaultdict(list),defaultdict(list)
    for eid,e in edges.items():
        incoming[e["to"]].append(eid)
        outgoing[e["from"]].append(eid)
    for nid in nodes:
        for a in incoming[nid]:
            for b in outgoing[nid]:
                if (a,b) not in turn_index:
                    raise ValueError("incomplete turn decision matrix")
    region_stations=defaultdict(list)
    for sid,s in sorted(stations.items()):
        anchors=s["nodeIds"]
        if not anchors or any(n not in node_regions for n in anchors):
            raise ValueError("station anchor missing")
        available=set.intersection(*(node_regions[n] for n in anchors))
        if not available:
            raise ValueError("station anchors split without common region")
        for r in sorted(available):
            region_stations[r].append({**s,"regionId":r})
    packs={}
    connectivity={}
    for r in sorted(regions):
        es=by_region[r]
        ns={n for e in es for n in (e["from"],e["to"])}
        ss=region_stations[r]
        if not ss:
            raise ValueError("stationless region cannot satisfy GraphPack schema")
        pack={"schemaVersion":1,"regionId":r,"graphSha256":"0"*64,
              "nodes":[{**nodes[n],"regionId":r} for n in sorted(ns)],
              "stations":ss,"edges":es,"turnRules":sorted(local_turns[r],key=lambda t:(t["incoming"],t["outgoing"]))}
        pack["graphSha256"]=compute_canonical_graph_sha256(pack)
        if len(canonical_json_bytes(pack))>MAX_GRAPH_BYTES:
            raise ValueError("regional graph exceeds scoped byte budget")
        out,inc=defaultdict(list),defaultdict(list)
        for e in es:
            out[e["from"]].append(e["to"]);inc[e["to"]].append(e["from"])
        comps=_weak_components(sorted(ns),out,inc)
        connectivity[r]={"nodes":len(ns),"edges":len(es),"stations":len(ss),"weakComponents":len(comps),
                         "largestComponent":max(map(len,comps))}
        packs[r]=pack
    cross.sort(key=lambda t:(t["incoming"],t["outgoing"]))
    if sum(len(p["edges"]) for p in packs.values())!=len(edges) or sum(len(p["turnRules"]) for p in packs.values())+len(cross)!=len(turn_index):
        raise AssertionError("partition conservation failed")
    candidates=[]
    covered=set()
    seen=set()
    if len(portal_reviews)>MAX_PORTALS:
        raise ValueError("portal budget exceeded")
    for r in sorted(portal_reviews,key=lambda x:x["id"]):
        if set(r)!={"id","regionAId","regionBId","stationId","nodeId","allowedDirection","provenance"}:
            raise ValueError("invalid portal review fields")
        pid,a,b,sid,nid,direction=(r[k] for k in ("id","regionAId","regionBId","stationId","nodeId","allowedDirection"))
        if not isinstance(pid,str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}",pid) or pid in seen:
            raise ValueError("invalid or duplicate portal identity")
        seen.add(pid)
        if a==b or a not in packs or b not in packs or direction not in ("A_TO_B","B_TO_A","BOTH"):
            raise ValueError("invalid portal region or direction")
        if sid not in stations or nid not in stations[sid]["nodeIds"] or not {a,b}.issubset(node_regions.get(nid,set())):
            raise ValueError("portal requires exact shared source station anchor")
        if not all(any(s["id"]==sid and nid in s["nodeIds"] for s in packs[x]["stations"]) for x in (a,b)):
            raise ValueError("portal station absent from regional graph")
        pairs=[]
        for x,y in ([(a,b),(b,a)] if direction=="BOTH" else [(a,b)] if direction=="A_TO_B" else [(b,a)]):
            possible=[(i,o) for i in incoming[nid] if assignment[i]==x for o in outgoing[nid] if assignment[o]==y]
            if not possible or any(not turn_index[i,o]["permitted"] or turn_index[i,o]["reversal"] or turn_index[i,o]["penaltyS"] for i,o in possible):
                raise ValueError("portal cannot represent restricted or penalized seam turns")
            pairs.extend(possible)
        if covered.intersection(pairs):
            raise ValueError("overlapping portal turn coverage")
        incident=[edges[e] for e in sorted({e for pair in pairs for e in pair})]
        if any(not e["active"] or e["access"]!="allowed" for e in incident):
            raise ValueError("portal access not established")
        gauge=_common(incident,"gaugeMm")
        if not gauge:
            raise ValueError("portal gauge compatibility unresolved")
        electrical={e["electrification"] for e in incident}
        el=next(iter(electrical)) if len(electrical)==1 else "unknown"
        volts=_common(incident,"voltageV") if el=="yes" else []
        freqs=_common(incident,"frequencyHz") if el=="yes" else []
        if el=="yes" and (not volts or not freqs):
            el="unknown";volts=[];freqs=[]
        speeds=[e["maxSpeedKmh"] for e in incident]
        speed=min(speeds) if all(v is not None for v in speeds) else None
        covered.update(pairs)
        candidates.append({"id":pid,"regionAId":a,"graphASha256":packs[a]["graphSha256"],"stationAId":sid,"nodeAId":nid,
                           "regionBId":b,"graphBSha256":packs[b]["graphSha256"],"stationBId":sid,"nodeBId":nid,
                           "allowedDirection":direction,"gaugesMm":gauge,"electrification":el,"voltagesV":volts,
                           "frequenciesHz":freqs,"maxSpeedKmh":speed,"seamDistanceM":0,"verified":False,"provenance":r["provenance"]})
    return {"schemaVersion":1,"sourceGraphSha256":graph["graphSha256"],
            "packs":[packs[r] for r in sorted(packs)],"crossRegionTurns":cross,
            "portalCandidates":candidates,"connectivity":connectivity,
            "counts":{"regions":len(packs),"edges":len(edges),"turns":len(turn_index),"crossRegionTurns":len(cross),
                      "permittedCrossRegionTurns":sum(t["permitted"] for t in cross),
                      "candidateCoveredTurns":len(covered),"verifiedPortals":0},
            "map05Accepted":False}


def build_private(topology_path, topology_sha, review_path, review_sha, output_dir):
    for p in (topology_path,review_path,output_dir):
        assert_workspace_private_and_non_sync(str(p.resolve()))
    if topology_path.stat().st_size>MAX_GRAPH_BYTES+1024*1024:
        raise ValueError("topology document exceeds scope")
    raw=topology_path.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=topology_sha:
        raise ValueError("MAP-04 document checksum mismatch")
    top=json.loads(raw)
    review=_read_document(review_path,review_sha)
    if top.get("schemaVersion")!=1 or review.get("map04OutputSha256")!=topology_sha or review.get("map04IndependentlyAccepted") is not True or review.get("independentPartitionReviewCompleted") is not True:
        raise ValueError("bound MAP-04 independent acceptance and partition review required")
    result=partition_graph(top["graph"],review["edgeRegions"],review.get("portals",[]))
    result["map04OutputSha256"]=topology_sha
    result["partitionReviewSha256"]=review_sha
    output_dir.mkdir(parents=True,exist_ok=True)
    raw=canonical_json_bytes(result)
    with tempfile.TemporaryDirectory(prefix="map05-stage-",dir=output_dir) as temp:
        stage=Path(temp)/"regions.json"
        with stage.open("xb") as f:
            f.write(raw);f.flush();os.fsync(f.fileno())
        os.link(stage,output_dir/"map05_private_regions.json")
    return {"outputSha256":hashlib.sha256(raw).hexdigest(),"counts":result["counts"],"map05Accepted":False}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("topology",type=Path);p.add_argument("review",type=Path);p.add_argument("output",type=Path)
    p.add_argument("--topology-sha256",required=True);p.add_argument("--review-sha256",required=True)
    a=p.parse_args()
    print(json.dumps(build_private(a.topology,a.topology_sha256,a.review,a.review_sha256,a.output),sort_keys=True))

if __name__=="__main__":
    main()
