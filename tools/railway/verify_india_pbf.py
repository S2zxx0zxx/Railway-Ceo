"""Verify a local dated Geofabrik India PBF before any railway extraction.

This command reads the source and publishes aggregate identity evidence only.
It never copies, edits, or extracts the PBF. A checksum mismatch fails closed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import urllib.request


NAME = re.compile(r"india-(\d{6})\.osm\.pbf\Z")
BASE = "https://download.geofabrik.de/asia/india/"


def digest(path: Path, algorithm: str) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, algorithm).hexdigest()


def parse_sidecar(raw: bytes, filename: str) -> str:
    match = re.fullmatch(rb"([a-fA-F0-9]{32}) [ *]" + re.escape(filename.encode()) + rb"\r?\n?", raw)
    if match is None:
        raise ValueError("Malformed or mismatched upstream MD5 sidecar")
    return match[1].decode("ascii").lower()


def fetch_sidecar(filename: str) -> str:
    url = BASE + filename + ".md5"
    request = urllib.request.Request(url, headers={"Accept-Encoding": "identity"})
    with urllib.request.urlopen(request, timeout=30) as response:
        if response.status != 200 or response.geturl() != url:
            raise ValueError("Unexpected sidecar response")
        raw = response.read(4097)
    if len(raw) > 4096:
        raise ValueError("Oversized sidecar")
    return parse_sidecar(raw, filename)


def verify(path: Path, expected_md5: str) -> dict:
    if not NAME.fullmatch(path.name):
        raise ValueError("Expected a dated Geofabrik India PBF filename")
    if not path.is_file() or path.stat().st_size <= 0:
        raise ValueError("Missing or empty local PBF")
    result = {
        "filename": path.name,
        "bytes": path.stat().st_size,
        "sha256": digest(path, "sha256"),
        "md5": digest(path, "md5"),
        "publishedMd5": expected_md5,
        "checksumMatch": False,
        "sourceUrl": BASE + path.name,
        "attribution": "© OpenStreetMap contributors",
        "license": "ODbL-1.0",
    }
    result["checksumMatch"] = result["md5"] == expected_md5
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    parser.add_argument("--sidecar", type=Path, help="Previously downloaded exact dated .md5 file")
    args = parser.parse_args()
    if not NAME.fullmatch(args.pbf.name):
        parser.error("Expected india-YYMMDD.osm.pbf")
    expected = (parse_sidecar(args.sidecar.read_bytes(), args.pbf.name)
                if args.sidecar else fetch_sidecar(args.pbf.name))
    result = verify(args.pbf, expected)
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0 if result["checksumMatch"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
