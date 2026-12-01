"""Focused policy-audit checks; no real geographic data."""
from pathlib import Path

from audit_india_pbf_policy import CivilianRailPrefilter, ROOT, screen_tags


POLICY = ROOT / "verification" / "railway" / "c04-fix-01" / "C02_CIVILIAN_RAIL_EXTRACTION_POLICY.json"


def test_civilian_tag_is_only_preliminary() -> None:
    pf = CivilianRailPrefilter.from_file(str(POLICY))
    assert screen_tags(pf, "way", {"railway": "rail"}) == "TAG_SCREEN_ONLY_REFERENCE_AND_TERRITORY_UNVERIFIED"


def test_private_track_denied_before_allowlist() -> None:
    pf = CivilianRailPrefilter.from_file(str(POLICY))
    assert screen_tags(pf, "way", {"railway": "rail", "access": "private"}) == "DENY_RESTRICTED_ACCESS"


def test_uncertain_service_and_mixed_infrastructure_denied() -> None:
    pf = CivilianRailPrefilter.from_file(str(POLICY))
    assert screen_tags(pf, "way", {"railway": "rail", "service": "siding"}) == "DENY_EXCLUDED_OR_UNCERTAIN_SERVICE"
    assert screen_tags(pf, "way", {"railway": "rail", "power": "line"}) == "DENY_MIXED_UNRELATED_INFRASTRUCTURE"


def test_missing_station_name_denied() -> None:
    pf = CivilianRailPrefilter.from_file(str(POLICY))
    assert screen_tags(pf, "node", {"railway": "station"}) == "DENY_MISSING_STATION_NAME"
