"""Private MAP-03 handoff from independently accepted MAP-02 JSONL.

Only exact source references are used. No proximity snapping, guessed station
points or inferred relation links. Reviewed link/group/point decisions must be
supplied separately and bound to the exact accepted source and output hashes.
The review is a caller-provided attestation, not independently authenticated here.
"""
from __future__ import annotations

import argparse
from collections import Counter
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile

from india_rail_reviewed_stations import (
    MAX_ITEMS, MAX_REFS, MAX_TOTAL_REFS, MAX_ALIASES,
    StationCandidate, TrackNode, TrackWay, ReviewedLink,
    normalize_reviewed_stations, _point, _id,
)

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "verification/railway/c04-fix-01"))
from c02_streaming_pipeline import assert_workspace_private_and_non_sync

MAX_LINE = 1024 * 1024
MAX_RECORDS = 10_000_000
MAX_BYTES = 4 * 1024**3
MAX_REVIEW_BYTES = 32 * 1024**2
TRACK = {"rail", "narrow_gauge", "light_rail", "subway"}
NAME_KEYS = {"name", "alt_name", "official_name", "short_name", "loc_name", "old_name"}


def _read_document(path, expected_sha):
    if path.stat().st_size > MAX_REVIEW_BYTES:
        raise ValueError("review document budget exceeded")
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected_sha:
        raise ValueError("review document checksum mismatch")
    doc = json.loads(raw)
    if type(doc) is not dict:
        raise ValueError("invalid review document")
    return doc


def _object_id(kind, value):
    if type(value) is not int or value <= 0:
        raise ValueError("invalid retained object identity")
    return _id(f"{kind}/{value}", kind)


def _station(tags):
    return (tags.get("railway") in ("station", "halt") or
            tags.get("public_transport") == "station" and tags.get("train") == "yes")


def _names(tags, counts):
    keys = sorted((k for k in tags if k in NAME_KEYS or k.startswith("name:")),
                  key=lambda k: (k != "name", k))
    names = tuple(dict.fromkeys(tags[k] for k in keys))
    if len(names) > MAX_ALIASES:
        counts["excess_source_aliases"] += len(names) - MAX_ALIASES
    return names[:MAX_ALIASES]


def _records(path, manifest):
    digest = hashlib.sha256()
    count = size = 0
    with path.open("rb") as stream:
        while raw := stream.readline(MAX_LINE + 1):
            count += 1
            size += len(raw)
            if len(raw) > MAX_LINE or count > MAX_RECORDS or size > MAX_BYTES:
                raise ValueError("retained input budget exceeded")
            digest.update(raw)
            obj = json.loads(raw)
            if type(obj) is not dict:
                raise ValueError("invalid retained record")
            yield obj
    if (digest.hexdigest() != manifest.get("outputSha256") or
            size != manifest.get("outputBytes") or count != manifest.get("outputRecords")):
        raise ValueError("MAP-02 output identity mismatch")


def _stage(db, path, manifest):
    db.executescript("""
      CREATE TABLE objects(id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL,
                           station INTEGER NOT NULL, track INTEGER NOT NULL);
      CREATE TABLE refs(owner TEXT NOT NULL, target TEXT NOT NULL,
                        PRIMARY KEY(owner,target)) WITHOUT ROWID;
      CREATE INDEX refs_target ON refs(target,owner);
    """)
    for obj in _records(path, manifest):
        kind = obj.get("type")
        if kind not in ("node", "way", "relation"):
            raise ValueError("invalid retained object type")
        sid = _object_id(kind, obj.get("id"))
        tags = obj.get("tags")
        if type(tags) is not dict or any(type(k) is not str or type(v) is not str for k,v in tags.items()):
            raise ValueError("invalid retained tags")
        station = kind in ("node", "way") and _station(tags)
        track = kind == "way" and tags.get("railway") in TRACK
        refs = []
        if kind == "node":
            _point((obj.get("lon"), obj.get("lat")))
        elif kind == "way":
            values = obj.get("node_refs")
            if type(values) is not list or not 2 <= len(values) <= MAX_REFS:
                raise ValueError("invalid retained way references")
            refs = [_object_id("node", v) for v in values]
            if len(set(refs)) < 2 or not (station or track):
                raise ValueError("invalid retained way")
        else:
            values = obj.get("members")
            if type(values) is not list or not 1 <= len(values) <= MAX_REFS:
                raise ValueError("invalid retained relation references")
            for member in values:
                if type(member) is not dict or member.get("type") not in ("node", "way"):
                    raise ValueError("unsupported retained relation member")
                refs.append(_object_id(member["type"], member.get("ref")))
        db.execute("INSERT INTO objects VALUES(?,?,?,?,?)",
                   (sid, kind, json.dumps(obj, ensure_ascii=False), int(station), int(track)))
        db.executemany("INSERT INTO refs VALUES(?,?)", ((sid, ref) for ref in sorted(set(refs))))
    if db.execute("SELECT 1 FROM refs LEFT JOIN objects ON target=id WHERE id IS NULL LIMIT 1").fetchone():
        raise ValueError("retained source reference closure failed")
    db.commit()


def _resolve(db, review, source):
    counts = Counter()
    points = review.get("stationPoints", {})
    link_rows = review.get("links", [])
    group_rows = review.get("groups", [])
    if (type(points) is not dict or type(link_rows) is not list or type(group_rows) is not list
            or max(len(points), len(link_rows), len(group_rows)) > MAX_ITEMS):
        raise ValueError("review input budget exceeded")
    for sid, p in points.items():
        _id(sid, "way")
        _point(tuple(p))
        if not db.execute("SELECT 1 FROM objects WHERE id=? AND station=1", (sid,)).fetchone():
            raise ValueError("reviewed station point source missing")
    stations = []
    for sid, kind, raw in db.execute("SELECT id,kind,payload FROM objects WHERE station=1 ORDER BY id"):
        counts["retained_station_candidates"] += 1
        obj = json.loads(raw)
        if kind == "way" and sid not in points:
            counts["station_way_point_unreviewed"] += 1
            continue
        point = tuple(points[sid]) if kind == "way" else (obj["lon"], obj["lat"])
        stations.append(StationCandidate(sid, _point(point), _names(obj["tags"], counts)))
        if len(stations) > MAX_ITEMS:
            raise ValueError("station budget exceeded")
    links = []
    for link in link_rows:
        if type(link) is not dict or set(link) != {"stationSourceId","nodeSourceId","evidenceId"}:
            raise ValueError("invalid reviewed link")
        sid = _id(link["stationSourceId"])
        nid = _id(link["nodeSourceId"], "node")
        rid = _id(link["evidenceId"], "relation")
        row = db.execute("SELECT payload FROM objects WHERE id=? AND kind='relation'", (rid,)).fetchone()
        if row is None:
            raise ValueError("reviewed link relation missing")
        tags = json.loads(row[0])["tags"]
        if not (tags.get("type") == "public_transport" and tags.get("public_transport") == "stop_area"
                and tags.get("train") == "yes"):
            raise ValueError("reviewed link lacks retained train stop-area evidence")
        if not all(db.execute("SELECT 1 FROM refs WHERE owner=? AND target=?", (rid, i)).fetchone()
                   for i in (sid,nid)):
            raise ValueError("reviewed link member missing")
        if not db.execute("SELECT 1 FROM objects WHERE id=? AND station=1", (sid,)).fetchone():
            raise ValueError("reviewed station source missing")
        links.append(ReviewedLink(sid,nid,rid))
    groups = []
    for group in group_rows:
        if type(group) is not dict or set(group) != {"canonical","members"} or type(group["members"]) is not list:
            raise ValueError("invalid reviewed group")
        groups.append((group["canonical"],tuple(group["members"])))
    # Query only whole original track ways touching candidate anchors, not the
    # entire country graph. Never truncate ways or create synthetic edges.
    db.execute("CREATE TEMP TABLE anchors(id TEXT PRIMARY KEY)")
    db.executemany("INSERT OR IGNORE INTO anchors VALUES(?)",
                   ((s.source_id,) for s in stations if s.source_id.startswith("node/")))
    db.executemany("INSERT OR IGNORE INTO anchors VALUES(?)", ((l.node_source_id,) for l in links))
    ways, nodes, total_refs = [], {}, 0
    for sid, raw in db.execute("""
        SELECT id,payload FROM objects WHERE track=1 AND id IN
        (SELECT owner FROM refs JOIN anchors ON target=anchors.id) ORDER BY id
    """):
        refs = tuple(_object_id("node", n) for n in json.loads(raw)["node_refs"])
        total_refs += len(refs)
        if total_refs > MAX_TOTAL_REFS or len(ways) >= MAX_ITEMS:
            raise ValueError("station anchor reference budget exceeded")
        ways.append(TrackWay(sid,refs))
        for nid in refs:
            if nid not in nodes:
                row = db.execute("SELECT payload FROM objects WHERE id=?", (nid,)).fetchone()
                obj = json.loads(row[0])
                nodes[nid] = TrackNode(nid, (obj["lon"],obj["lat"]))
                if len(nodes) > MAX_ITEMS:
                    raise ValueError("station anchor node budget exceeded")
    rows, crosswalk, report = normalize_reviewed_stations(
        source_snapshot=source, reference_snapshot=source,
        stations=stations, nodes=list(nodes.values()), ways=ways, links=links, groups=groups)
    counts.update(report)
    counts["unresolved_retained_station_candidates"] = counts["retained_station_candidates"] - len(crosswalk)
    if not rows:
        raise ValueError("no reviewed station anchors accepted")
    return rows, crosswalk, dict(sorted(counts.items()))


def build(source_path: Path, manifest_path: Path, manifest_sha: str,
          review_path: Path, review_sha: str, output_dir: Path):
    for path in (source_path, manifest_path, review_path, output_dir):
        assert_workspace_private_and_non_sync(str(path.resolve()))
    manifest = _read_document(manifest_path, manifest_sha)
    if not all(manifest.get(k) is True for k in
               ("map02Accepted", "civilianEligibilityIndependentlyVerified", "referenceClosurePassed")):
        raise ValueError("MAP-02 independent acceptance required")
    review = _read_document(review_path, review_sha)
    source = manifest.get("sourceSha256")
    if (not isinstance(source, str) or len(source) != 64 or
            review.get("sourceSha256") != source or
            review.get("map02OutputSha256") != manifest.get("outputSha256") or
            review.get("independentReviewCompleted") is not True):
        raise ValueError("same-source independent station review required")
    output_dir.mkdir(parents=True, exist_ok=True)
    output = output_dir / "map03_private_stations.json"
    if output.exists():
        raise FileExistsError("prior station output preserved")
    with tempfile.TemporaryDirectory(prefix="map03-stage-", dir=output_dir) as temp:
        with closing(sqlite3.connect(Path(temp) / "stage.sqlite")) as db:
            _stage(db, source_path, manifest)
            rows,crosswalk,counts = _resolve(db, review, source)
        payload = {"schemaVersion":1, "sourceSha256":source,
                   "map02OutputSha256":manifest["outputSha256"], "map02ManifestSha256":manifest_sha,
                   "stationReviewSha256":review_sha, "counts":counts,
                   "stations":[{"id":s.id,"sourceIds":s.source_ids,"anchorNodeId":s.anchor_node_id,
                                "anchorPoint":s.anchor_point,"aliases":s.aliases} for s in rows],
                   "crosswalk":crosswalk, "map03Accepted":False}
        raw = (json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",",":"))+"\n").encode()
        staged = Path(temp) / "stations.json"
        with staged.open("xb") as stream:
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        # Exclusive hard link avoids overwriting a concurrently created output.
        os.link(staged, output)
    return {"outputSha256":hashlib.sha256(raw).hexdigest(), "outputBytes":len(raw),
            "counts":counts, "map03Accepted":False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--map02-manifest", type=Path, required=True)
    parser.add_argument("--map02-manifest-sha256", required=True)
    parser.add_argument("--station-review", type=Path, required=True)
    parser.add_argument("--station-review-sha256", required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    a = parser.parse_args()
    print(json.dumps(build(a.source,a.map02_manifest,a.map02_manifest_sha256,
                           a.station_review,a.station_review_sha256,a.output_dir),sort_keys=True))


if __name__ == "__main__":
    main()
