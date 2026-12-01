"""Metadata and immutable archive identity only; never extract geography or approve processing."""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile

REGISTRY = Path(__file__).resolve().parents[2] / "docs/railway/INDIA_RAIL_SOURCE_REGISTRY.json"

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def verify_archive(path, expected, registry):
    if path.stat().st_size != expected["bytes"] or digest(path) != expected["sha256"]:
        raise ValueError("Archive identity mismatch")
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        allowed = {expected["member"], "README.txt", "config.yaml", "metadata.json"}
        if len(names) != len(allowed) or set(names) != allowed:
            raise ValueError("Unexpected or duplicate archive members")
        if z.getinfo(expected["member"]).file_size != expected["memberBytes"]:
            raise ValueError("Dataset member size mismatch")
        for name, field in (("metadata.json", "metadataSha256"), ("config.yaml", "configSha256")):
            if z.getinfo(name).file_size > 65536:
                raise ValueError("Oversized metadata")
            if hashlib.sha256(z.read(name)).hexdigest() != registry[field]:
                raise ValueError("Metadata identity mismatch")
    return {"identity": "PASS", "bytes": expected["bytes"], "sha256": expected["sha256"]}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gpkg", type=Path, required=True)
    parser.add_argument("--geojson", type=Path, required=True)
    args = parser.parse_args()
    registry = json.loads(REGISTRY.read_text(encoding="utf-8"))
    result = {kind: verify_archive(getattr(args, kind), registry["archives"][kind], registry)
              for kind in ("gpkg", "geojson")}
    print(json.dumps({"sourceIdentity": result, "realDataBuildAllowed": False,
                      "releaseAllowed": False, "stage": "IDENTITY_ONLY"}, indent=2))

if __name__ == "__main__":
    main()
