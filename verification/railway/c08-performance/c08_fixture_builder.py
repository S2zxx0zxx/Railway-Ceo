"""Build deterministic C08 synthetic GraphPack scaling fixtures (100, 1000, 2000, 5000 nodes).

Reuses the accepted C03 topology engine (c03_topology_builder.py) and grid generator
without altering fixtures/c03_synthetic_scale_pack.json (500-node reference fixture).
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import time
import tracemalloc

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from c03_topology_builder import build_c03_topology_from_records
from test_c03_topology_and_stations import _build_synthetic_grid_records, _get_rss_bytes

SCALES: list[tuple[str, int, int]] = [
    ("grid_100", 10, 10),
    ("grid_1000", 40, 25),
    ("grid_2000", 50, 40),
    ("grid_5000", 100, 50),
]


def main() -> int:
    out_dir = os.path.join(HERE, "fixtures", "c08_benchmarks")
    os.makedirs(out_dir, exist_ok=True)

    # Record untouched reference 500-node C03 scale fixture
    ref_500_path = os.path.join(HERE, "fixtures", "c03_synthetic_scale_pack.json")
    with open(ref_500_path, "rb") as f:
        ref_500_bytes = f.read()
    ref_500_json = json.loads(ref_500_bytes.decode("utf-8"))
    ref_500_pack = ref_500_json["graphPack"]
    ref_500_raw_bytes = len(json.dumps(ref_500_pack, separators=(",", ":")).encode("utf-8"))

    manifest: dict[str, object] = {
        "schemaVersion": 1,
        "task": "C08",
        "syntheticOnly": True,
        "realPbfProcessed": False,
        "reference500NodeFixture": {
            "id": "grid_500",
            "path": "fixtures/c03_synthetic_scale_pack.json",
            "fileBytes": len(ref_500_bytes),
            "fileSha256": hashlib.sha256(ref_500_bytes).hexdigest(),
            "graphSha256": ref_500_pack["graphSha256"],
            "nodeCount": len(ref_500_pack["nodes"]),
            "edgeCount": len(ref_500_pack["edges"]),
            "stationCount": len(ref_500_pack["stations"]),
            "turnRuleCount": len(ref_500_pack["turnRules"]),
            "rawGraphPackBytes": ref_500_raw_bytes,
            "metadataDensityEdgesPerNode": round(len(ref_500_pack["edges"]) / len(ref_500_pack["nodes"]), 4),
            "under50MbTarget": ref_500_raw_bytes < 50 * 1024 * 1024,
        },
        "generatedFixtures": [],
    }

    for name, cols, rows in SCALES:
        recs = _build_synthetic_grid_records(cols, rows)
        tracemalloc.start()
        t0 = time.perf_counter()
        out = build_c03_topology_from_records(
            recs,
            region_id="in-east-pilot",
            source_url=f"urn:railway:synthetic:c08-{name}",
            extra_quality_flags=["SYNTHETIC_NOT_REAL_DATA", f"C08_SCALE_{name.upper()}"],
            use_sqlite_staging=(cols * rows >= 1000),
        )
        elapsed_s = time.perf_counter() - t0
        _, peak_heap = tracemalloc.get_traced_memory()
        tracemalloc.stop()

        pack = out["graphPack"]
        raw_bytes = len(json.dumps(pack, separators=(",", ":")).encode("utf-8"))
        gz_bytes = out["compactPackBytes"]
        rel_path = f"fixtures/c08_benchmarks/c08_{name}.json.gz"
        abs_path = os.path.join(HERE, rel_path)
        with open(abs_path, "wb") as f:
            f.write(gz_bytes)

        entry = {
            "id": name,
            "grid": f"{cols}x{rows}",
            "path": rel_path,
            "sqliteStaged": cols * rows >= 1000,
            "nodeCount": len(pack["nodes"]),
            "edgeCount": len(pack["edges"]),
            "stationCount": len(pack["stations"]),
            "turnRuleCount": len(pack["turnRules"]),
            "metadataDensityEdgesPerNode": round(len(pack["edges"]) / len(pack["nodes"]), 4),
            "buildDurationS": round(elapsed_s, 4),
            "rawGraphPackBytes": raw_bytes,
            "gzipBytes": len(gz_bytes),
            "gzipSha256": hashlib.sha256(gz_bytes).hexdigest(),
            "graphSha256": pack["graphSha256"],
            "peakTracedPythonHeapBytes": peak_heap,
            "processWorkingSetRssBytes": _get_rss_bytes(),
            "under50MbTarget": raw_bytes < 50 * 1024 * 1024,
        }
        assert entry["under50MbTarget"]
        manifest["generatedFixtures"].append(entry)
        print(json.dumps(entry))

    manifest_path = os.path.join(out_dir, "c08_fixture_manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print(f"Wrote {manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
