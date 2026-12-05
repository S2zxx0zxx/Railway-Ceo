"""Build a non-geographic search index from DataMeet's 2016 public schedule snapshot."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import unicodedata

SOURCE = "https://github.com/datameet/railways/tree/e0c538a1e41ae5eace454d2818902e1065608e16"
SHA256 = "105d63816acb177eac30a7d156eb2d312625a42ddebd273edee810d2989878ec"


def build(raw):
    if len(raw) != 82174280 or hashlib.sha256(raw).hexdigest() != SHA256:
        raise ValueError("wrong historic schedule snapshot")
    data = json.loads(raw)
    names, trains = defaultdict(Counter), defaultdict(set)
    ignored = 0
    for row in data:
        code = str(row.get("station_code") or "").strip().upper()
        train = str(row.get("train_number") or "").strip()
        name = unicodedata.normalize("NFKC", str(row.get("station_name") or ""))
        name = " ".join(name.upper().split())
        if not re.fullmatch(r"[A-Z0-9]{1,8}", code) or not re.fullmatch(r"[0-9]{1,8}", train) or not name or len(name) > 120:
            ignored += 1
            continue
        names[code][name] += 1
        trains[code].add(train)
    rows = []
    train_ids = {name: i + 1 for i, name in enumerate(sorted(set().union(*trains.values())))}
    for code in sorted(names):
        ranked = sorted(names[code], key=lambda n: (-names[code][n], n))
        codes = sorted(train_ids[n] for n in trains[code])
        previous = 0
        delta = []
        for value in codes:
            delta.append(format(value - previous, "x"))
            previous = value
        rows.append([code, ranked[0], len(codes), len(ranked), ".".join(delta)])
    return {"schema": 1, "source": SOURCE, "sourceSha256": SHA256, "snapshot": "2016",
            "license": "CC0-1.0", "inputRows": len(data), "unusableRows": ignored, "stations": rows}


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("source", type=Path)
    ap.add_argument("output", type=Path)
    a = ap.parse_args()
    index = build(a.source.read_bytes())
    a.output.write_text(json.dumps(index, separators=(",", ":"), ensure_ascii=True) + "\n", encoding="utf-8")
    print(f"{len(index['stations'])} distinct station codes; {index['unusableRows']} rows quarantined")
