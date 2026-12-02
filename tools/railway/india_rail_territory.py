"""Private MAP-02 inland territory gate for a verified official shapefile.

The caller supplies exact component checksums from an independently acquired
Survey of India asset. No source coordinates or boundary geometry are logged.
"""
from __future__ import annotations

import hashlib
from pathlib import Path


class TerritoryError(ValueError):
    pass


def _sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def load_verified_territory(shp_path: Path, component_hashes: dict[str, str]):
    """Load only an exact-hash WGS84 polygon set; never repair invalid geometry."""
    import shapefile
    from pyproj import CRS, Transformer
    from shapely.geometry import shape
    from shapely.ops import transform, unary_union

    expected = {".shp", ".shx", ".dbf", ".prj"}
    if set(component_hashes) != expected:
        raise TerritoryError("Exact .shp/.shx/.dbf/.prj checksums are required")
    for suffix, sha in component_hashes.items():
        path = shp_path.with_suffix(suffix)
        if not path.is_file() or _sha256(path) != sha.lower():
            raise TerritoryError(f"Territory component missing or changed: {suffix}")
    prj = shp_path.with_suffix(".prj").read_text(encoding="utf-8-sig")
    source_crs = CRS.from_wkt(prj)
    datum = source_crs.geodetic_crs.datum.name.lower().replace("_", " ")
    if not ("world geodetic system 1984" in datum or "wgs 84" in datum):
        raise TerritoryError("Territory datum is not attested as WGS84")
    transformer = Transformer.from_crs(source_crs, CRS.from_epsg(4326), always_xy=True)
    geometries = []
    with shapefile.Reader(str(shp_path)) as reader:
        for item in reader.iterShapes():
            polygon = transform(transformer.transform, shape(item.__geo_interface__))
            if polygon.geom_type not in ("Polygon", "MultiPolygon") or not polygon.is_valid:
                raise TerritoryError("Invalid or non-polygon official territory geometry")
            minx, miny, maxx, maxy = polygon.bounds
            if not (-180 <= minx <= maxx <= 180 and -90 <= miny <= maxy <= 90):
                raise TerritoryError("Territory coordinates outside WGS84 bounds")
            geometries.append(polygon)
    if not geometries:
        raise TerritoryError("Empty territory reference")
    merged = unary_union(geometries)
    if not merged.is_valid or merged.is_empty:
        raise TerritoryError("Territory union invalid")
    return merged


def strictly_inside(territory, ordered_lon_lat: list[tuple[float, float]]) -> bool:
    """Reject boundaries, cross-border segments, and uncertain geometry."""
    from shapely.geometry import LineString, Point

    if not ordered_lon_lat:
        return False
    obj = Point(ordered_lon_lat[0]) if len(ordered_lon_lat) == 1 else LineString(ordered_lon_lat)
    return bool(territory.contains(obj) and territory.boundary.disjoint(obj))
