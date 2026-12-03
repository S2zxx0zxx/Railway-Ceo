"""Private disk-backed MAP-02 PBF extraction using the existing C02 prefilter.

Requires an exact-hash reviewed territory shapefile. Output is preliminary until
independent civilian eligibility and legal gates are accepted. Source and all
derived records stay outside Git and synchronized folders.
"""
from __future__ import annotations

import argparse
from collections import Counter
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile

import osmium

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "verification" / "railway" / "c04-fix-01"))
from c02_rail_prefilter import CivilianRailPrefilter  # noqa: E402
from c02_streaming_pipeline import assert_real_data_intake_allowed, assert_workspace_private_and_non_sync  # noqa: E402
from audit_india_pbf_candidates import candidate_categories  # noqa: E402
from audit_india_pbf_policy import screen_tags  # noqa: E402
from india_rail_territory import load_verified_territory, strictly_inside  # noqa: E402
from india_rail_archive import verify_archive_members  # noqa: E402
from india_rail_extraction_provenance import (  # noqa: E402
    sha256, validate_prior_extraction,
)


class Membership:
    """SQLite-backed membership for the existing C02 reference validator."""

    def __init__(self, db: sqlite3.Connection, table: str) -> None:
        self.db, self.table = db, table

    def __contains__(self, value: int) -> bool:
        condition = "" if self.table in ("output_nodes", "needed_nodes") else " AND conflicted=0"
        return self.db.execute(f"SELECT 1 FROM {self.table} WHERE id=?{condition}", (value,)).fetchone() is not None


def _minimal_names(tags, sanitized: dict) -> None:
    """Keep reviewed multilingual names and aliases after deny-first screening."""
    items = tags.items() if hasattr(tags, "items") else ((tag.k, tag.v) for tag in tags)
    for key, value in items:
        if key.startswith("name:") or key in (
            "alt_name", "official_name", "short_name", "loc_name", "old_name"
        ):
            sanitized["tags"][key] = value


def _metadata(obj) -> dict:
    return {"sourceVersion": int(obj.version), "sourceTimestamp": str(obj.timestamp)}


def _insert_unique(db: sqlite3.Connection, table: str, obj_id: int, payload: dict, counts: Counter) -> None:
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    old = db.execute(f"SELECT payload, conflicted FROM {table} WHERE id=?", (obj_id,)).fetchone()
    if old is None:
        db.execute(f"INSERT INTO {table}(id,payload,conflicted) VALUES(?,?,0)", (obj_id, canonical))
    elif old[0] == canonical:
        counts[f"DEDUPLICATE_IDENTICAL_{table.upper()}"] += 1
    else:
        db.execute(f"UPDATE {table} SET conflicted=1 WHERE id=?", (obj_id,))
        counts[f"QUARANTINE_CONFLICTING_{table.upper()}_IDENTITY"] += 1


def _stage_candidates(path: Path, pf: CivilianRailPrefilter, db: sqlite3.Connection, counts: Counter) -> None:
    processor = osmium.FileProcessor(str(path), entities=osmium.osm.NODE | osmium.osm.WAY | osmium.osm.RELATION)
    processor.with_filter(osmium.filter.KeyFilter("railway", "public_transport").enable_for(osmium.osm.NODE | osmium.osm.WAY))
    processor.with_filter(osmium.filter.KeyFilter("type", "railway", "public_transport").enable_for(osmium.osm.RELATION))
    excluded_identities: set[tuple[str, int]] = set()
    for obj in processor:
        kind = "node" if isinstance(obj, osmium.osm.Node) else ("way" if isinstance(obj, osmium.osm.Way) else "relation")
        cats = candidate_categories(kind, obj.tags)
        if not cats:
            continue
        counts[f"candidate_{kind}"] += 1
        reason = screen_tags(pf, kind, obj.tags)
        if reason != "TAG_SCREEN_ONLY_REFERENCE_AND_TERRITORY_UNVERIFIED":
            excluded_identities.add((kind, int(obj.id)))
            table = {"node": "station_candidates", "way": "way_candidates", "relation": "relation_candidates"}[kind]
            if db.execute(f"UPDATE {table} SET conflicted=1 WHERE id=?", (obj.id,)).rowcount:
                counts["QUARANTINE_EXCLUSION_WINS_DUPLICATE_IDENTITY"] += 1
            counts[reason] += 1
            continue
        if (kind, int(obj.id)) in excluded_identities:
            counts["QUARANTINE_EXCLUSION_WINS_DUPLICATE_IDENTITY"] += 1
            continue
        # Only minimum-necessary, tag-screened candidate references enter private staging.
        retained_keys = set(pf._track_cfg["retainedTags"]) | set(pf._station_cfg["retainedTags"]) | set(pf._rel_cfg["retainedTags"])
        retained_keys.update(("service", "access", "operator:type"))
        tags = {tag.k: tag.v for tag in obj.tags if tag.k in retained_keys or tag.k.startswith("name:") or tag.k in ("alt_name", "official_name", "short_name", "loc_name", "old_name")}
        payload = {"type": kind, "id": int(obj.id), "tags": tags, **_metadata(obj)}
        if kind == "node":
            _insert_unique(db, "station_candidates", obj.id, payload, counts)
        elif kind == "way":
            refs = [int(n.ref) for n in obj.nodes]
            payload["node_refs"] = refs
            _insert_unique(db, "way_candidates", obj.id, payload, counts)
            db.executemany("INSERT OR IGNORE INTO needed_nodes(id) VALUES(?)", ((n,) for n in refs))
        else:
            payload["members"] = [
                {"type": "node" if m.type == "n" else ("way" if m.type == "w" else "relation"),
                 "ref": int(m.ref), "role": m.role}
                for m in obj.members
            ]
            _insert_unique(db, "relation_candidates", obj.id, payload, counts)
        counts[f"tag_screened_{kind}"] += 1
    db.commit()


def _resolve_nodes(path: Path, territory, pf: CivilianRailPrefilter, db: sqlite3.Connection, counts: Counter) -> None:
    ids = (row[0] for row in db.execute("SELECT id FROM needed_nodes UNION SELECT id FROM station_candidates ORDER BY id"))
    processor = osmium.FileProcessor(str(path), entities=osmium.osm.NODE)
    processor.with_filter(osmium.filter.IdFilter(ids).enable_for(osmium.osm.NODE))
    excluded_nodes: set[int] = set()
    for obj in processor:
        if obj.id in excluded_nodes:
            continue
        candidate = db.execute("SELECT payload,conflicted FROM station_candidates WHERE id=?", (obj.id,)).fetchone()
        if candidate and candidate[1]:
            counts["QUARANTINE_CONFLICTING_STATION_IDENTITY"] += 1
            continue
        if not obj.location.valid():
            excluded_nodes.add(int(obj.id))
            db.execute("UPDATE approved_nodes SET conflicted=1 WHERE id=?", (obj.id,))
            counts["REJECT_INVALID_COORDINATE"] += 1
            continue
        # Geometry nodes carry no source tags into output. Existing C02 policy
        # still evaluates all tags to reject sensitive or unrelated features.
        record = {"type": "node", "id": int(obj.id), "lat": float(obj.location.lat),
                  "lon": float(obj.location.lon), "tags": {tag.k: tag.v for tag in obj.tags}}
        reason, cleaned = pf.evaluate_record(record)
        if cleaned is None:
            excluded_nodes.add(int(obj.id))
            db.execute("UPDATE approved_nodes SET conflicted=1 WHERE id=?", (obj.id,))
            counts[reason] += 1
            continue
        if not strictly_inside(territory, [(cleaned["lon"], cleaned["lat"])]):
            excluded_nodes.add(int(obj.id))
            db.execute("UPDATE approved_nodes SET conflicted=1 WHERE id=?", (obj.id,))
            counts["QUARANTINE_OUTSIDE_REVIEWED_TERRITORY"] += 1
            continue
        if reason == "ALLOW_CIVILIAN_STATION":
            _minimal_names(obj.tags, cleaned)
        cleaned.update(_metadata(obj))
        _insert_unique(db, "approved_nodes", obj.id, cleaned, counts)
    db.commit()


def _resolve_ways(territory, pf: CivilianRailPrefilter, db: sqlite3.Connection, counts: Counter) -> None:
    valid_nodes = Membership(db, "approved_nodes")
    for obj_id, raw, conflicted in db.execute("SELECT id,payload,conflicted FROM way_candidates ORDER BY id"):
        if conflicted:
            counts["QUARANTINE_CONFLICTING_WAY_IDENTITY"] += 1
            continue
        record = json.loads(raw)
        reason, cleaned = pf.evaluate_record(record, valid_node_ids=valid_nodes)
        if cleaned is None:
            counts[reason] += 1
            continue
        refs = cleaned["node_refs"]
        points = []
        for nid in refs:
            node = json.loads(db.execute("SELECT payload FROM approved_nodes WHERE id=? AND conflicted=0", (nid,)).fetchone()[0])
            points.append((node["lon"], node["lat"]))
        if not strictly_inside(territory, points):
            counts["QUARANTINE_OUTSIDE_REVIEWED_TERRITORY"] += 1
            continue
        _minimal_names(record["tags"], cleaned)
        cleaned.update({k: record[k] for k in ("sourceVersion", "sourceTimestamp")})
        _insert_unique(db, "approved_ways", obj_id, cleaned, counts)
        db.executemany("INSERT OR IGNORE INTO output_nodes(id) VALUES(?)", ((n,) for n in refs))
        counts[reason] += 1
    db.commit()


def _resolve_relations(pf: CivilianRailPrefilter, db: sqlite3.Connection, counts: Counter) -> None:
    nodes, ways = Membership(db, "approved_nodes"), Membership(db, "approved_ways")
    for obj_id, raw, conflicted in db.execute("SELECT id,payload,conflicted FROM relation_candidates ORDER BY id"):
        if conflicted:
            counts["QUARANTINE_CONFLICTING_RELATION_IDENTITY"] += 1
            continue
        record = json.loads(raw)
        reason, cleaned = pf.evaluate_record(record, valid_node_ids=nodes, approved_way_ids=ways)
        if cleaned is None:
            counts[reason] += 1
            continue
        _minimal_names(record["tags"], cleaned)
        cleaned.update({k: record[k] for k in ("sourceVersion", "sourceTimestamp")})
        _insert_unique(db, "approved_relations", obj_id, cleaned, counts)
        db.executemany(
            "INSERT OR IGNORE INTO output_nodes(id) VALUES(?)",
            ((member["ref"],) for member in cleaned["members"] if member["type"] == "node"),
        )
        counts[reason] += 1
    db.commit()


def _verify_output_closure(db: sqlite3.Connection) -> None:
    emitted_nodes = Membership(db, "output_nodes")
    approved_nodes = Membership(db, "approved_nodes")
    approved_ways = Membership(db, "approved_ways")
    for (raw,) in db.execute("SELECT payload FROM approved_ways"):
        if any(ref not in approved_nodes or ref not in emitted_nodes for ref in json.loads(raw)["node_refs"]):
            raise ValueError("Retained way has a missing output node")
    for (raw,) in db.execute("SELECT payload FROM approved_relations"):
        for member in json.loads(raw)["members"]:
            if member["type"] == "node" and (member["ref"] not in approved_nodes or member["ref"] not in emitted_nodes):
                raise ValueError("Retained relation has a missing output node")
            if member["type"] == "way" and member["ref"] not in approved_ways:
                raise ValueError("Retained relation has a missing output way")


def _write_output(db: sqlite3.Connection, output: Path) -> tuple[str, int, int]:
    tmp = output.with_suffix(output.suffix + ".tmp")
    count = 0
    with tmp.open("w", encoding="utf-8", newline="\n") as stream:
        for (payload,) in db.execute("SELECT payload FROM approved_nodes WHERE conflicted=0 AND (id IN (SELECT id FROM output_nodes) OR id IN (SELECT id FROM station_candidates WHERE conflicted=0)) ORDER BY id"):
            stream.write(payload + "\n"); count += 1
        for table in ("approved_ways", "approved_relations"):
            for (payload,) in db.execute(f"SELECT payload FROM {table} ORDER BY id"):
                stream.write(payload + "\n"); count += 1
        stream.flush(); os.fsync(stream.fileno())
    os.replace(tmp, output)
    return sha256(output), output.stat().st_size, count


def extract(source: Path, source_sha: str, policy: Path, territory_shp: Path,
            territory_manifest: Path, compliance_manifest: Path, output_dir: Path) -> dict:
    assert_workspace_private_and_non_sync(str(compliance_manifest.parent))
    compliance_bytes = compliance_manifest.read_bytes()
    compliance = json.loads(compliance_bytes.decode("utf-8"))
    assert_real_data_intake_allowed(
        str(source), str(output_dir),
        compliance_gate_cleared=compliance.get("complianceGateCleared") is True,
        coordinator_c01_accepted=compliance.get("coordinatorC01Accepted") is True,
        self_certification_verified=compliance.get("selfCertificationVerified") is True,
        safe_civilian_scope_approved=compliance.get("safeCivilianScopeApproved") is True,
    )
    assert_workspace_private_and_non_sync(str(output_dir))
    assert_workspace_private_and_non_sync(str(source.parent))
    assert_workspace_private_and_non_sync(str(territory_shp.parent))
    assert_workspace_private_and_non_sync(str(territory_manifest.parent))
    if sha256(source) != source_sha.lower():
        raise ValueError("Source checksum mismatch")
    territory_bytes = territory_manifest.read_bytes()
    manifest = json.loads(territory_bytes.decode("utf-8"))
    if not (manifest.get("reviewed") is True and manifest.get("rightsVerified") is True
            and manifest.get("source") == "Survey of India"
            and manifest.get("sourceUrl")
            and manifest.get("archivePath")
            and manifest.get("archiveSha256")):
        raise ValueError("Reviewed SoI territory and rights manifest required")
    archive = Path(manifest["archivePath"])
    assert_workspace_private_and_non_sync(str(archive.parent))
    if not archive.is_file() or sha256(archive) != manifest["archiveSha256"].lower():
        raise ValueError("Official territory download archive missing or changed")
    verify_archive_members(archive, territory_shp, manifest["componentHashes"],
                           manifest.get("componentMembers"))
    territory = load_verified_territory(territory_shp, manifest["componentHashes"])
    output_dir.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(output_dir).free < 5 * 1024**3:
        raise OSError("At least 5 GiB free private workspace required")
    policy_bytes = policy.read_bytes()
    policy_config = json.loads(policy_bytes.decode("utf-8"))
    pf = CivilianRailPrefilter(policy_config)
    extractor_files = (
        Path(__file__),
        Path(__file__).with_name("audit_india_pbf_candidates.py"),
        Path(__file__).with_name("audit_india_pbf_policy.py"),
        Path(__file__).with_name("india_rail_archive.py"),
        Path(__file__).with_name("india_rail_extraction_provenance.py"),
        Path(__file__).with_name("india_rail_territory.py"),
        ROOT / "verification" / "railway" / "c04-fix-01" / "c02_rail_prefilter.py",
        ROOT / "verification" / "railway" / "c04-fix-01" / "c02_streaming_pipeline.py",
    )
    basis = {
        "sourceSha256": source_sha.lower(),
        "policySha256": hashlib.sha256(policy_bytes).hexdigest(),
        "territoryComponentHashes": manifest["componentHashes"],
        "territoryArchiveSha256": manifest["archiveSha256"].lower(),
        "territoryComponentMembers": manifest["componentMembers"],
        "territoryManifestSha256": hashlib.sha256(territory_bytes).hexdigest(),
        "complianceManifestSha256": hashlib.sha256(compliance_bytes).hexdigest(),
        "extractorSourceSha256": {file.name: sha256(file) for file in extractor_files},
    }
    output = output_dir / "railway_only.jsonl"
    report = output_dir / "map02_private_manifest.json"
    if output.exists() or report.exists():
        if not (output.is_file() and report.is_file()):
            raise ValueError("Incomplete prior output preserved for manual recovery")
        prior = json.loads(report.read_text(encoding="utf-8"))
        validate_prior_extraction(prior, basis, output)
        return prior
    db_path = output_dir / "map02_stage.sqlite"
    counts: Counter[str] = Counter()
    with closing(sqlite3.connect(db_path)) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=FULL")
        for table in ("station_candidates", "way_candidates", "relation_candidates", "approved_nodes", "approved_ways", "approved_relations"):
            db.execute(f"DROP TABLE IF EXISTS {table}")
            db.execute(f"CREATE TABLE {table}(id INTEGER PRIMARY KEY,payload TEXT NOT NULL,conflicted INTEGER NOT NULL)")
        for table in ("needed_nodes", "output_nodes"):
            db.execute(f"DROP TABLE IF EXISTS {table}")
            db.execute(f"CREATE TABLE {table}(id INTEGER PRIMARY KEY)")
        db.commit()
        _stage_candidates(source, pf, db, counts)
        _resolve_nodes(source, territory, pf, db, counts)
        _resolve_ways(territory, pf, db, counts)
        _resolve_relations(pf, db, counts)
        _verify_output_closure(db)
        output_sha, output_bytes, output_count = _write_output(db, output)
    result = {
        "schemaVersion": 1, **basis,
        "outputSha256": output_sha, "outputBytes": output_bytes, "outputRecords": output_count,
        "reasonCounts": dict(sorted(counts.items())), "referenceClosurePassed": True,
        "odblAttribution": "© OpenStreetMap contributors (ODbL 1.0)",
        "civilianEligibilityIndependentlyVerified": False, "map02Accepted": False,
    }
    fd, temp = tempfile.mkstemp(dir=output_dir, prefix="manifest-", suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        json.dump(result, stream, indent=2); stream.write("\n"); stream.flush(); os.fsync(stream.fileno())
    os.replace(temp, report)
    return result


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path); p.add_argument("--sha256", required=True)
    p.add_argument("--policy", type=Path, required=True)
    p.add_argument("--territory-shp", type=Path, required=True)
    p.add_argument("--territory-manifest", type=Path, required=True)
    p.add_argument("--compliance-manifest", type=Path, required=True)
    p.add_argument("--output-dir", type=Path, required=True)
    a = p.parse_args()
    print(json.dumps(extract(a.source, a.sha256, a.policy, a.territory_shp,
                             a.territory_manifest, a.compliance_manifest, a.output_dir), indent=2))


if __name__ == "__main__":
    main()
