#!/usr/bin/env python3
"""Build local Natural Earth SVG-path tiles: no web requests, map keys or rail data."""
import argparse
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile

import shapefile
from shapely import STRtree, box, make_valid
from shapely.geometry import shape

SOURCES = {
    "land": ("ne_10m_land", "e547d749445eaa0964aba76738090ec88f5e63c4585122170f98c67a7ea922dc", "5.1.1"),
    "lakes": ("ne_10m_lakes", "0803a06f9c3cb4671d89b68c48b142aad9366ba40f665245e12a913fbc61722a", "5.0.0"),
    "rivers": ("ne_10m_rivers_lake_centerlines", "ded71b01870855ccfe19b51f2ec14c9bb48fae23c0e9f3c11974d426433b5c38", "5.0.0"),
}
# This geoclip is only a bounding box, not a territorial definition.
BOX = (55, -5, 105, 45)
CELL = 5
MAX_TILE_BYTES = 196_608


def read_layer(folder, info):
    name, expected, _ = info
    source = folder / (name + ".zip")
    digest = hashlib.file_digest(source.open("rb"), "sha256").hexdigest()
    if digest != expected:
        raise SystemExit(f"SHA-256 mismatch: {source.name}: {digest}")
    with ZipFile(source) as z:
        reader = shapefile.Reader(shp=io.BytesIO(z.read(name + ".shp")), shx=io.BytesIO(z.read(name + ".shx")))
        clipped = []
        region = box(*BOX)
        for feature in reader.iterShapes():
            if feature.bbox[2] < BOX[0] or feature.bbox[0] > BOX[2] or feature.bbox[3] < BOX[1] or feature.bbox[1] > BOX[3]:
                continue
            geom = shape(feature.__geo_interface__)
            if not geom.is_valid:
                geom = make_valid(geom)
            # Clip before simplifying to avoid global simplification with geographic artifacts.
            geom = geom.intersection(region).simplify(0.008 if name == "ne_10m_land" else 0.006, preserve_topology=True)
            if not geom.is_empty:
                clipped.append(geom)
        return clipped


def ring_path(points, is_ring=False):
    points = list(points)[:-1] if is_ring else list(points)
    return "M" + "L".join(f"{(lon-80)*100:.2f} {(24-lat)*100:.2f}" for lon, lat in points) + ("Z" if is_ring else "")


def path_parts(geom, polygons):
    if geom.is_empty:
        return
    if geom.geom_type == "Polygon" and polygons:
        yield ring_path(geom.exterior.coords, True)
        yield from (ring_path(r.coords, True) for r in geom.interiors)
    elif geom.geom_type == "LineString" and not polygons:
        yield ring_path(geom.coords)
    elif hasattr(geom, "geoms"):
        for part in geom.geoms:
            yield from path_parts(part, polygons)


def dump(path, value):
    raw = json.dumps(value, separators=(",", ":"), ensure_ascii=True).encode()
    with path.open("wb") as f:
        f.write(raw)
    return len(raw)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", type=Path, required=True, help="Directory with the three pinned Natural Earth ZIPs")
    parser.add_argument("--output-dir", type=Path, required=True, help="Private geography asset directory (not Git)")
    args = parser.parse_args()
    if args.output_dir.exists() and any(args.output_dir.iterdir()):
        raise SystemExit("Use an empty private geography output directory.")
    indexes = {layer: STRtree(read_layer(args.input_dir, info)) for layer, info in SOURCES.items()}
    args.output_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for lon in range(BOX[0], BOX[2], CELL):
        for lat in range(BOX[1], BOX[3], CELL):
            area = box(lon, lat, lon + CELL, lat + CELL)
            data = {}
            for layer, tree in indexes.items():
                parts = []
                for i in sorted(tree.query(area, predicate="intersects")):
                    parts.extend(path_parts(tree.geometries[i].intersection(area), layer != "rivers"))
                data[layer] = "".join(parts)
            tile_id = f"{lon}_{lat}"
            size = dump(args.output_dir / f"tile-{tile_id}.json", data)
            if size > MAX_TILE_BYTES:
                raise SystemExit(f"{tile_id}: exceeded tile byte budget ({size})")
            rows.append({"id": tile_id, "x": (lon - 80) * 100, "y": (24 - (lat + CELL)) * 100, "size": CELL * 100})
    dump(args.output_dir / "index.json", {
        "schema": 1,
        "credit": "Made with Natural Earth",
        "scale": "1:10,000,000",
        "sources": [{"name": name, "sha256": digest, "version": version} for name, digest, version in SOURCES.values()],
        "tiles": rows,
    })
    files = sorted(args.output_dir.glob("tile-*.json"))
    hashes = [hashlib.file_digest(path.open("rb"), "sha256").hexdigest() for path in files]
    print(json.dumps({"tiles": len(files), "tileBytes": sum(p.stat().st_size for p in files),
                      "maxTileBytes": max(p.stat().st_size for p in files),
                      "tileDigestsSha256": hashlib.sha256("".join(hashes).encode()).hexdigest()}))


if __name__ == "__main__":
    main()
