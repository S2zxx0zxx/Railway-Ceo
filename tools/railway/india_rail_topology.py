"""MAP-04 bounded, exact-reference topology preparation.

Pure core accepts already screened, independently reviewed records. The local
entry point binds input bytes to acceptance evidence. No nearest-node joins,
inferred cross-way switches, fabricated stations or operational permissions.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from contextlib import closing
from decimal import Decimal, ROUND_FLOOR
import hashlib
import json
import math
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
import os

from pyproj import Geod, __version__ as pyproj_version, proj_version_str

from india_rail_station_handoff import _read_document, _stage
from india_rail_reviewed_stations import _point, _id
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "verification/railway/c04-fix-01"))
from c02_streaming_pipeline import assert_workspace_private_and_non_sync
from c03_topology_builder import (canonical_json_bytes, compute_canonical_graph_sha256,
    _make_provenance, _parse_pos_int_list, _parse_electrification,
    _parse_access, _parse_active, _weak_components)
from c03_station_attachment import _ecma_num

TRACK = {"rail", "narrow_gauge", "light_rail", "subway"}
MAX_SEGMENTS = 200_000
MAX_TURNS = 1_000_000
MAX_GRAPH_BYTES = 50 * 1024**2
DISTANCE_METHOD = "wgs84_geodesic_nearest_m_v1"
_WGS84 = Geod(ellps="WGS84")
_SPEED = re.compile(r"([0-9]{1,12}(?:\.[0-9]{1,8})?)\s*(km/h|kmh|kph|mph)?", re.ASCII)


def _measured_length_m(p, q):
    # MAP-04 emits one edge per consecutive source-node pair; reverse shares it.
    distance = _WGS84.inv(*p, *q)[2]
    if not math.isfinite(distance) or distance < 0.5:
        raise ValueError("nonpositive canonical track length")
    return math.floor(distance + 0.5), distance


def _reviewed_speed_limit(tags, direction):
    suffix = "forward" if direction == "fwd" else "backward"
    # The private intake allowlist is unchanged. Only already-reviewed rows
    # carrying a speed are eligible; without a typed schedule, conditions are unknown.
    if any(key in tags for key in (
        "maxspeed:conditional", f"maxspeed:{suffix}:conditional", f"maxspeed:conditional:{suffix}",
    )):
        return None
    caps = []
    for key in ("maxspeed", f"maxspeed:{suffix}"):
        if key not in tags:
            continue
        raw = tags[key]
        match = _SPEED.fullmatch(raw.strip().lower()) if isinstance(raw, str) and len(raw) <= 64 else None
        if match is None:
            return None
        speed = Decimal(match[1])
        if match[2] == "mph":
            speed *= Decimal("1.609344")
        cap = int(speed.to_integral_value(rounding=ROUND_FLOOR))
        if cap < 1:
            return None
        caps.append(cap)
    return min(caps) if caps else None


def build_topology(nodes, ways, stations, turns, *, region, source_url, snapshot):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}",region):
        raise ValueError("invalid region identity")
    by_node = {}
    for n in nodes:
        if type(n["id"]) is not int or n["id"] <= 0 or n["id"] in by_node:
            raise ValueError("invalid or duplicate node")
        by_node[n["id"]] = [_ecma_num(x) for x in _point((n["lon"],n["lat"]))]
    used = set()
    edges, edge_way, structure = {}, {}, {}
    way_ids = set()
    segment_count = 0
    physical_length = 0
    physical_lengths_raw = []
    for w in sorted(ways,key=lambda x:x["id"]):
        wid = w["id"]
        if type(wid) is not int or wid <= 0 or wid in way_ids:
            raise ValueError("invalid or duplicate way")
        way_ids.add(wid)
        tags = w["tags"]
        refs = w["node_refs"]
        if tags.get("railway") not in TRACK or not _parse_active(tags):
            raise ValueError("non-operational reviewed track")
        if len(refs)<2:
            raise ValueError("track reference closure failed")
        # Count physical source segments once, independent of directed expansion.
        segment_count += len(refs) - 1
        if segment_count > MAX_SEGMENTS:
            raise ValueError("scope exceeds segment budget")
        if any(type(n) is not int or n not in by_node for n in refs):
            raise ValueError("track reference closure failed")
        used.update(refs)
        gauge = _parse_pos_int_list(tags.get("gauge"))
        electrification, voltage, frequency = _parse_electrification(tags)
        one = tags.get("oneway","").strip().lower()
        if one not in ("","no","false","0","yes","true","1","-1"):
            raise ValueError("unresolved direction")
        for i,(a,b) in enumerate(zip(refs,refs[1:])):
            p,q = by_node[a],by_node[b]
            if p==q or a==b:
                raise ValueError("degenerate track segment")
            length, raw_length = _measured_length_m(p,q)
            physical_length += length
            physical_lengths_raw.append(raw_length)
            for direction,start,end,geom in (("fwd",a,b,[p,q]),("rev",b,a,[q,p])):
                if (direction=="fwd" and one=="-1") or (direction=="rev" and one in ("yes","true","1")):
                    continue
                eid=f"e:{wid}:{i}:{direction}"
                edges[eid]={"id":eid,"from":f"n:{start}","to":f"n:{end}","geometry":geom,
                    "lengthM":length,"gaugeMm":gauge,"electrification":electrification,
                    "voltageV":voltage,"frequencyHz":frequency,"maxSpeedKmh":_reviewed_speed_limit(tags,direction),
                    "active":True,"access":_parse_access(tags),
                    "provenance":_make_provenance(source_url,f"osm:way:{wid}",snapshot,"ODbL-1.0",["reviewed_source_reference",DISTANCE_METHOD])}
                edge_way[eid]=(wid,i,direction)
                structure[eid]=(tags.get("layer"),tags.get("bridge"),tags.get("tunnel"))
    if not edges:
        raise ValueError("no usable reviewed tracks")
    incoming,outgoing=defaultdict(list),defaultdict(list)
    for eid,e in edges.items():
        incoming[e["to"]].append(eid)
        outgoing[e["from"]].append(eid)
    decisions={}
    for t in turns:
        if set(t)!={"incoming","outgoing","permitted","penaltyS","reversal"}:
            raise ValueError("invalid reviewed turn fields")
        a,b=t["incoming"],t["outgoing"]
        if a not in edges or b not in edges or edges[a]["to"]!=edges[b]["from"] or (a,b) in decisions:
            raise ValueError("invalid or duplicate reviewed turn")
        if type(t["permitted"]) is not bool or type(t["reversal"]) is not bool or type(t["penaltyS"]) is not int or not 0<=t["penaltyS"]<=86400:
            raise ValueError("invalid reviewed turn values")
        if t["permitted"] and edge_way[a][0]!=edge_way[b][0] and structure[a]!=structure[b]:
            raise ValueError("unresolved grade separation")
        if t["reversal"] != (edges[a]["from"]==edges[b]["to"]):
            raise ValueError("reversal disagrees with endpoints")
        decisions[a,b]=dict(t)
    rules=[]
    for node in sorted(set(incoming)|set(outgoing)):
        for a in sorted(incoming[node]):
            for b in sorted(outgoing[node]):
                if len(rules)>=MAX_TURNS:
                    raise ValueError("scope exceeds turn budget")
                wa,ia,da=edge_way[a]
                wb,ib,db=edge_way[b]
                same_sequence=wa==wb and da==db and ib==ia+(1 if da=="fwd" else -1)
                direct_return=edges[a]["from"]==edges[b]["to"]
                # A repeated node can be consecutive in the source way but is
                # not a through move. Only a reviewed decision may permit it.
                rules.append(decisions.get((a,b),{"incoming":a,"outgoing":b,
                    "permitted":same_sequence and not direct_return,"penaltyS":0,"reversal":direct_return}))
    st=[]
    seen=set()
    for s in stations:
        sid=s["id"]
        if not sid.startswith("osm:") or sid in seen:
            raise ValueError("invalid or duplicate station")
        _id(sid[4:])
        anchor=s["anchorNodeId"]
        _id(anchor,"node")
        nid=int(anchor.split("/")[1])
        if nid not in used or list(s["anchorPoint"])!=by_node[nid]:
            raise ValueError("station anchor outside reviewed track or coordinate mismatch")
        name=s["name"]
        if not isinstance(name,str) or not name or len(name)>160 or name.strip()!=name or any(ord(c)<32 or ord(c)==127 for c in name):
            raise ValueError("invalid station display name")
        seen.add(sid)
        st.append({"id":sid,"name":name,"coordinates":by_node[nid],"regionId":region,
                   "nodeIds":[f"n:{nid}"],"provenance":_make_provenance(source_url,sid,snapshot,"ODbL-1.0",["reviewed_station_anchor"])})
    if not st:
        raise ValueError("no reviewed stations in scope")
    pack={"schemaVersion":1,"regionId":region,"graphSha256":"0"*64,
          "nodes":sorted([{"id":f"n:{nid}","coordinates":by_node[nid],"regionId":region,
                           "provenance":_make_provenance(source_url,f"osm:node:{nid}",snapshot,"ODbL-1.0",["reviewed_source_reference"])} for nid in used],key=lambda n:n["id"]),
          "stations":sorted(st,key=lambda s:s["id"]),"edges":sorted(edges.values(),key=lambda e:e["id"]),
          "turnRules":sorted(rules,key=lambda t:(t["incoming"],t["outgoing"]))}
    pack["graphSha256"]=compute_canonical_graph_sha256(pack)
    if len(canonical_json_bytes(pack))>MAX_GRAPH_BYTES:
        raise ValueError("graph exceeds 50 MiB scoped budget")
    comps=_weak_components([n["id"] for n in pack["nodes"]],
        {n:[edges[e]["to"] for e in es] for n,es in outgoing.items()},
        {n:[edges[e]["from"] for e in es] for n,es in incoming.items()})
    return pack,{"nodes":len(used),"edges":len(edges),"stations":len(st),"turns":len(rules),
                 "permittedTurns":sum(t["permitted"] for t in rules),"weakComponents":len(comps),
                 "largestComponent":max(map(len,comps)), "physicalSegments":segment_count,
                 "physicalLengthM":physical_length,
                 "physicalGeodesicLengthM":format(math.fsum(physical_lengths_raw), ".6f")}


def build_private(source, manifest_path, manifest_sha, station_path, station_sha,
                  review_path, review_sha, output_dir):
    for p in (source,manifest_path,station_path,review_path,output_dir):
        assert_workspace_private_and_non_sync(str(p.resolve()))
    m=_read_document(manifest_path,manifest_sha)
    s=_read_document(station_path,station_sha)
    r=_read_document(review_path,review_sha)
    if not all(m.get(k) is True for k in ("map02Accepted","civilianEligibilityIndependentlyVerified","referenceClosurePassed")):
        raise ValueError("MAP-02 acceptance required")
    if (s.get("schemaVersion")!=1 or s.get("map02ManifestSha256")!=manifest_sha
        or s.get("sourceSha256")!=m.get("sourceSha256") or s.get("map02OutputSha256")!=m.get("outputSha256")
        or r.get("map03OutputSha256")!=station_sha or r.get("map03IndependentlyAccepted") is not True
        or r.get("map02OutputSha256")!=m.get("outputSha256") or r.get("independentTopologyReviewCompleted") is not True):
        raise ValueError("bound MAP-03 and topology review required")
    way_ids=r.get("wayIds")
    if type(way_ids) is not list or not 1<=len(way_ids)<=MAX_SEGMENTS or len(set(way_ids))!=len(way_ids):
        raise ValueError("bounded reviewed way scope required")
    output_dir.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="map04-stage-",dir=output_dir) as tmp:
        with closing(sqlite3.connect(Path(tmp)/"stage.sqlite")) as db:
            _stage(db,source,m)
            ways=[]
            for sid in sorted(way_ids):
                _id(sid,"way")
                row=db.execute("SELECT payload FROM objects WHERE id=? AND track=1",(sid,)).fetchone()
                if row is None:
                    raise ValueError("reviewed track missing")
                ways.append(json.loads(row[0]))
            ids={i for w in ways for i in w["node_refs"]}
            if len(ids)>MAX_SEGMENTS*2:
                raise ValueError("scope exceeds node budget")
            nodes=[json.loads(db.execute("SELECT payload FROM objects WHERE id=?",(f"node/{i}",)).fetchone()[0]) for i in sorted(ids)]
            stations=[]
            for st in s["stations"]:
                if int(st["anchorNodeId"].split("/")[1]) not in ids:
                    continue
                source_id=st["id"][4:]
                row=db.execute("SELECT payload FROM objects WHERE id=? AND station=1",(source_id,)).fetchone()
                if row is None:
                    raise ValueError("reviewed station source missing")
                name=json.loads(row[0])["tags"].get("name","").strip()
                stations.append({**st,"name":name})
            graph,counts=build_topology(nodes,ways,stations,r.get("turns",[]),region=r["regionId"],
                                        source_url=r["sourceUrl"],snapshot=r["snapshotUtc"])
        result={"schemaVersion":1,"map04Accepted":False,"sourceSha256":m["sourceSha256"],
                "map02OutputSha256":m["outputSha256"],"map03OutputSha256":station_sha,
                "topologyReviewSha256":review_sha,"graph":graph,"counts":counts,
                "distanceMethod":{"id":DISTANCE_METHOD,"ellipsoid":"WGS84",
                                  "pyprojVersion":pyproj_version,"projVersion":proj_version_str}}
        raw=canonical_json_bytes(result)
        staged=Path(tmp)/"graph.json"
        with staged.open("xb") as f:
            f.write(raw);f.flush();os.fsync(f.fileno())
        os.link(staged,output_dir/"map04_private_topology.json")
    return {"outputSha256":hashlib.sha256(raw).hexdigest(),"graphSha256":graph["graphSha256"],"counts":counts,"map04Accepted":False}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ("source","manifest","stations","review","output"):
        p.add_argument(name,type=Path)
    for name in ("manifest","stations","review"):
        p.add_argument("--"+name+"-sha256",required=True)
    a=p.parse_args()
    print(json.dumps(build_private(a.source,a.manifest,a.manifest_sha256,a.stations,a.stations_sha256,
                                   a.review,a.review_sha256,a.output),sort_keys=True))

if __name__=="__main__":
    main()
