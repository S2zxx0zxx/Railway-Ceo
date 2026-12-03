"""Synthetic-only MAP-02 to MAP-03 handoff regression cases."""
import hashlib
import json
import pytest
from india_rail_station_handoff import build


def fixture(tmp_path, change=None, review_change=None, manifest_change=None):
    rows = [
        {"type":"node","id":1,"lon":10,"lat":10,"tags":{"railway":"station","name":"Alpha"}},
        {"type":"node","id":2,"lon":11,"lat":10,"tags":{}},
        {"type":"node","id":3,"lon":10,"lat":10,"tags":{"railway":"station","name":"Beta"}},
        {"type":"way","id":4,"node_refs":[1,2],"tags":{"railway":"rail"}},
        {"type":"relation","id":5,"members":[{"type":"node","ref":1},{"type":"node","ref":3}],
         "tags":{"type":"public_transport","public_transport":"stop_area","train":"yes"}},
    ]
    if change:
        change(rows)
    source = tmp_path / "railway_only.jsonl"
    raw = "".join(json.dumps(r)+"\n" for r in rows).encode()
    source.write_bytes(raw)
    sha = hashlib.sha256(raw).hexdigest()
    manifest = {"map02Accepted":True,"civilianEligibilityIndependentlyVerified":True,
                "referenceClosurePassed":True,"sourceSha256":"a"*64,
                "outputSha256":sha,"outputBytes":len(raw),"outputRecords":len(rows)}
    if manifest_change:
        manifest.update(manifest_change)
    review = {"sourceSha256":"a"*64,"map02OutputSha256":sha,"independentReviewCompleted":True}
    if review_change:
        review.update(review_change)
    def doc(name, value):
        path = tmp_path / name
        raw = json.dumps(value).encode()
        path.write_bytes(raw)
        return path,hashlib.sha256(raw).hexdigest()
    m,ms = doc("map02.json",manifest)
    r,rs = doc("review.json",review)
    return source,m,ms,r,rs,tmp_path/"output"


def test_direct_reference_only(tmp_path):
    args = fixture(tmp_path)
    result = build(*args)
    payload = json.loads((args[-1]/"map03_private_stations.json").read_text())
    assert result["counts"]["normalized_station_groups"] == 1
    assert result["counts"]["unresolved_retained_station_candidates"] == 1
    assert payload["stations"][0]["anchorNodeId"] == "node/1"
    assert payload["map03Accepted"] is False
    with pytest.raises(FileExistsError):
        build(*args)


def test_reviewed_stop_area_link_and_group(tmp_path):
    args = fixture(tmp_path,review_change={
        "links":[{"stationSourceId":"node/3","nodeSourceId":"node/1","evidenceId":"relation/5"}],
        "groups":[{"canonical":"node/1","members":["node/1","node/3"]}]})
    result = build(*args)
    assert result["counts"]["resolved_source_station_ids"] == 2
    assert result["counts"]["normalized_station_groups"] == 1


def test_unaccepted_map02_blocked(tmp_path):
    with pytest.raises(ValueError,match="acceptance"):
        build(*fixture(tmp_path,manifest_change={"map02Accepted":False}))


def test_output_hash_mismatch(tmp_path):
    with pytest.raises(ValueError,match="identity mismatch"):
        build(*fixture(tmp_path,manifest_change={"outputBytes":1}))


def test_missing_relation_member_rejected(tmp_path):
    with pytest.raises(ValueError,match="member missing"):
        build(*fixture(tmp_path,review_change={"links":[
            {"stationSourceId":"node/3","nodeSourceId":"node/2","evidenceId":"relation/5"}]}))


def test_reference_closure_rechecked(tmp_path):
    def change(rows):
        rows[3]["node_refs"] = [1,99]
    with pytest.raises(ValueError,match="closure failed"):
        build(*fixture(tmp_path,change=change))


def test_same_snapshot_review_required(tmp_path):
    with pytest.raises(ValueError,match="same-source"):
        build(*fixture(tmp_path,review_change={"sourceSha256":"b"*64}))


def test_duplicate_identity_rejected(tmp_path):
    import sqlite3
    with pytest.raises(sqlite3.IntegrityError):
        build(*fixture(tmp_path,change=lambda rows:rows.append(rows[0].copy())))
