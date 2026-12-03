"""Synthetic extraction and territory tests; no real geography."""
from collections import Counter
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3

import shapefile

from extract_india_rail_pbf import (
    CivilianRailPrefilter, ROOT, _resolve_nodes, _resolve_relations,
    _resolve_ways, _stage_candidates, _verify_output_closure, _write_output, extract,
)
from india_rail_territory import TerritoryError, load_verified_territory, strictly_inside
from c02_streaming_pipeline import ComplianceGateError


def test_verified_synthetic_territory(tmp_path: Path) -> None:
    base = tmp_path / "synthetic_boundary"
    with shapefile.Writer(str(base), shapeType=shapefile.POLYGON) as writer:
        writer.field("label", "C")
        writer.poly([[(80, 20), (90, 20), (90, 30), (80, 30), (80, 20)]])
        writer.record("synthetic")
    from pyproj import CRS
    base.with_suffix(".prj").write_text(CRS.from_epsg(4326).to_wkt())
    hashes = {suffix: hashlib.sha256(base.with_suffix(suffix).read_bytes()).hexdigest()
              for suffix in (".shp", ".shx", ".dbf", ".prj")}
    territory = load_verified_territory(base.with_suffix(".shp"), hashes)
    assert strictly_inside(territory, [(88, 22), (87, 23)])
    assert not strictly_inside(territory, [(88, 22), (91, 23)])
    assert not strictly_inside(territory, [(80, 22)])
    hashes[".shp"] = "0" * 64
    try:
        load_verified_territory(base.with_suffix(".shp"), hashes)
    except TerritoryError:
        pass
    else:
        raise AssertionError("Changed territory component accepted")


def test_synthetic_reference_closed_extract(tmp_path: Path) -> None:
    fixture = ROOT / "verification" / "railway" / "c04-fix-01" / "fixtures" / "c02_synthetic_smoke.osm"
    policy = ROOT / "verification" / "railway" / "c04-fix-01" / "C02_CIVILIAN_RAIL_EXTRACTION_POLICY.json"
    pf = CivilianRailPrefilter.from_file(str(policy))
    from shapely.geometry import box
    with closing(sqlite3.connect(tmp_path / "stage.sqlite")) as db:
        for table in ("station_candidates", "way_candidates", "relation_candidates", "approved_nodes", "approved_ways", "approved_relations"):
            db.execute(f"CREATE TABLE {table}(id INTEGER PRIMARY KEY,payload TEXT NOT NULL,conflicted INTEGER NOT NULL)")
        for table in ("needed_nodes", "output_nodes"):
            db.execute(f"CREATE TABLE {table}(id INTEGER PRIMARY KEY)")
        counts = Counter()
        _stage_candidates(fixture, pf, db, counts)
        _resolve_nodes(fixture, box(80, 20, 90, 30), pf, db, counts)
        _resolve_ways(box(80, 20, 90, 30), pf, db, counts)
        _resolve_relations(pf, db, counts)
        _verify_output_closure(db)
        digest, size, count = _write_output(db, tmp_path / "railway.jsonl")
        assert count == 5 and size > 0 and len(digest) == 64
        rows = [json.loads(line) for line in (tmp_path / "railway.jsonl").read_text().splitlines()]
        assert {r["id"] for r in rows} == {1001, 1002, 1003, 2001, 3001}
        assert counts["QUARANTINE_MISSING_OR_UNAPPROVED_RELATION_MEMBER"] == 1


def test_real_intake_gate_precedes_source_read(tmp_path: Path) -> None:
    compliance = tmp_path / "compliance.json"
    compliance.write_text(json.dumps({"complianceGateCleared": False}))
    try:
        extract(tmp_path / "absent.osm.pbf", "0" * 64, tmp_path / "policy.json",
                tmp_path / "absent.shp", tmp_path / "territory.json", compliance,
                tmp_path / "output")
    except ComplianceGateError:
        pass
    else:
        raise AssertionError("Unverified C01 and certification gate was bypassed")


def test_exclusion_wins_duplicate_way_identity(tmp_path: Path) -> None:
    xml = tmp_path / "synthetic_duplicate.osm"
    xml.write_text("""<osm version="0.6" generator="synthetic-duplicate">
      <node id="1" lat="22" lon="88"/><node id="2" lat="23" lon="88"/>
      <way id="7"><nd ref="1"/><nd ref="2"/><tag k="railway" v="rail"/></way>
      <way id="7"><nd ref="1"/><nd ref="2"/><tag k="railway" v="rail"/><tag k="access" v="private"/></way>
    </osm>""")
    policy = ROOT / "verification" / "railway" / "c04-fix-01" / "C02_CIVILIAN_RAIL_EXTRACTION_POLICY.json"
    with closing(sqlite3.connect(tmp_path / "stage.sqlite")) as db:
        for table in ("station_candidates", "way_candidates", "relation_candidates"):
            db.execute(f"CREATE TABLE {table}(id INTEGER PRIMARY KEY,payload TEXT NOT NULL,conflicted INTEGER NOT NULL)")
        db.execute("CREATE TABLE needed_nodes(id INTEGER PRIMARY KEY)")
        counts = Counter()
        _stage_candidates(xml, CivilianRailPrefilter.from_file(str(policy)), db, counts)
        assert db.execute("SELECT conflicted FROM way_candidates WHERE id=7").fetchone() == (1,)
        assert counts["QUARANTINE_EXCLUSION_WINS_DUPLICATE_IDENTITY"] == 1


def test_archive_component_provenance(tmp_path: Path) -> None:
    import zipfile
    import pytest
    from india_rail_archive import verify_archive_members

    base = tmp_path / "boundary"
    archive = tmp_path / "synthetic.zip"
    members = {}
    hashes = {}
    with zipfile.ZipFile(archive, "w") as out:
        for suffix in (".shp", ".shx", ".dbf", ".prj"):
            data = ("synthetic-" + suffix).encode()
            base.with_suffix(suffix).write_bytes(data)
            members[suffix] = "layer/boundary" + suffix
            hashes[suffix] = hashlib.sha256(data).hexdigest()
            out.writestr(members[suffix], data)
        out.writestr("other/boundary.prj", b"synthetic-.prj")
    verify_archive_members(archive, base.with_suffix(".shp"), hashes, members)
    with pytest.raises(TerritoryError):
        verify_archive_members(archive, base.with_suffix(".shp"), hashes, None)
    with pytest.raises(TerritoryError):
        verify_archive_members(archive, base.with_suffix(".shp"), hashes,
                               {**members, ".prj": "other/boundary.prj"})
    with pytest.raises(TerritoryError):
        verify_archive_members(archive, base.with_suffix(".shp"), hashes,
                               {**members, ".prj": "../boundary.prj"})
    base.with_suffix(".dbf").write_bytes(b"synthetic-.xxx")
    hashes[".dbf"] = hashlib.sha256(b"synthetic-.xxx").hexdigest()
    with pytest.raises(TerritoryError):
        verify_archive_members(archive, base.with_suffix(".shp"), hashes, members)


def test_archive_duplicate_member_rejected(tmp_path: Path) -> None:
    import zipfile
    import pytest
    from india_rail_archive import verify_archive_members

    archive = tmp_path / "duplicate.zip"
    base = tmp_path / "boundary"
    members = {s: "boundary" + s for s in (".shp", ".shx", ".dbf", ".prj")}
    hashes = {}
    with zipfile.ZipFile(archive, "w") as out:
        for suffix, member in members.items():
            data = suffix.encode()
            base.with_suffix(suffix).write_bytes(data)
            hashes[suffix] = hashlib.sha256(data).hexdigest()
            out.writestr(member, data)
        out.writestr("BOUNDARY.SHP", b"duplicate")
    with pytest.raises(TerritoryError):
        verify_archive_members(archive, base.with_suffix(".shp"), hashes, members)


# RC-05: use only the repository's synthetic OSM and a temporary fixture boundary.
def _rc05_fixture(tmp_path, monkeypatch):
    import shutil
    import zipfile
    from pyproj import CRS
    import c02_streaming_pipeline as guards

    # Hosted test runners sometimes mount placeholder .git directories above
    # tmp_path. Restrict this synthetic fixture to its own private test root.
    original_ancestors = guards._real_ancestors

    def fixture_ancestors(path):
        assert Path(path).resolve().is_relative_to(tmp_path.resolve())
        return [item for item in original_ancestors(path)
                if Path(item).is_relative_to(tmp_path)]

    monkeypatch.setattr(guards, "_real_ancestors", fixture_ancestors)
    directory = ROOT / "verification" / "railway" / "c04-fix-01"
    source = tmp_path / "synthetic.osm"
    shutil.copyfile(directory / "fixtures" / "c02_synthetic_smoke.osm", source)
    policy = tmp_path / "policy.json"
    shutil.copyfile(directory / "C02_CIVILIAN_RAIL_EXTRACTION_POLICY.json", policy)
    base = tmp_path / "synthetic_boundary"
    with shapefile.Writer(str(base), shapeType=shapefile.POLYGON) as writer:
        writer.field("label", "C")
        writer.poly([[(80, 20), (80, 30), (90, 30), (90, 20), (80, 20)]])
        writer.record("synthetic")
    base.with_suffix(".prj").write_text(CRS.from_epsg(4326).to_wkt())
    archive = tmp_path / "synthetic.zip"
    members = {suffix: "fixture/synthetic_boundary" + suffix
               for suffix in (".shp", ".shx", ".dbf", ".prj")}
    hashes = {}
    with zipfile.ZipFile(archive, "w") as stream:
        for suffix, name in members.items():
            component = base.with_suffix(suffix).read_bytes()
            hashes[suffix] = hashlib.sha256(component).hexdigest()
            stream.writestr(name, component)
    territory = tmp_path / "territory.json"
    territory.write_text(json.dumps({
        "reviewed": True, "rightsVerified": True, "source": "Survey of India",
        "sourceUrl": "https://example.invalid/synthetic-test-only", "archivePath": str(archive),
        "archiveSha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
        "componentHashes": hashes, "componentMembers": members,
    }))
    compliance = tmp_path / "compliance.json"
    compliance.write_text(json.dumps({
        "complianceGateCleared": True, "coordinatorC01Accepted": True,
        "selfCertificationVerified": True, "safeCivilianScopeApproved": True,
        "fixtureOnly": "synthetic-review-a",
    }))
    # Avoid allocating a 5 GiB disk just for this tiny synthetic fixture.
    monkeypatch.setattr(shutil, "disk_usage", lambda _: shutil._ntuple_diskusage(0, 0, 6 * 1024**3))
    output = tmp_path / "output"
    args = (source, hashlib.sha256(source.read_bytes()).hexdigest(), policy,
            base.with_suffix(".shp"), territory, compliance, output)
    return args, output / "railway_only.jsonl", output / "map02_private_manifest.json"


def test_rc05_reuse_requires_current_review_documents(tmp_path: Path, monkeypatch) -> None:
    import pytest

    args, output, report = _rc05_fixture(tmp_path, monkeypatch)
    first = extract(*args)
    assert extract(*args) == first
    assert first["map02Accepted"] is False and first["civilianEligibilityIndependentlyVerified"] is False
    original_files = (output.read_bytes(), report.read_bytes())
    for review in (args[-2], args[-3]):
        expected = review.read_bytes()
        altered = json.loads(expected)
        altered["fixtureOnly"] = "synthetic-review-b"  # original authorization booleans unchanged
        review.write_text(json.dumps(altered))
        with pytest.raises(ValueError, match="provenance is missing or changed"):
            extract(*args)
        assert (output.read_bytes(), report.read_bytes()) == original_files
        review.write_bytes(expected)
    assert extract(*args) == first


def test_rc05_reuse_checks_legacy_manifest_and_retained_record_metadata(tmp_path: Path, monkeypatch) -> None:
    import pytest

    args, output, report = _rc05_fixture(tmp_path, monkeypatch)
    first = extract(*args)
    assert first["outputRecords"] == 5
    assert first["territoryManifestSha256"] == hashlib.sha256(args[-3].read_bytes()).hexdigest()
    assert first["complianceManifestSha256"] == hashlib.sha256(args[-2].read_bytes()).hexdigest()
    assert len(first["extractorSourceSha256"]) == 8

    for key in ("territoryManifestSha256", "extractorSourceSha256"):
        legacy = dict(first)
        del legacy[key]
        report.write_text(json.dumps(legacy))
        raw = report.read_bytes()
        with pytest.raises(ValueError, match="provenance is missing or changed"):
            extract(*args)
        assert report.read_bytes() == raw

    for key in ("outputRecords", "outputBytes"):
        bad_count = dict(first)
        bad_count[key] += 1
        report.write_text(json.dumps(bad_count))
        original = (output.read_bytes(), report.read_bytes())
        with pytest.raises(ValueError, match="record accounting changed"):
            extract(*args)
        assert (output.read_bytes(), report.read_bytes()) == original
