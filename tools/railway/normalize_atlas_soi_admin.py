"""Normalize a reviewed, locally held SoI STATE/UT polygon layer for the atlas.

This adapter does not acquire data, certify a source, or clip railway geometry.
It reads an exact-hash Shapefile and independently reviewed capital coordinates.
Output stays on the approved private India computer, outside Git.
"""
import argparse
import hashlib
import json
import math
import os
import pathlib
import tempfile

from osgeo import ogr, osr
from prepare_reviewed_atlas import json_bytes, local_workspace, read

def coord(x, y):
    if not isinstance(x, (int, float)) or not isinstance(y, (int, float)) or not (
        math.isfinite(x) and math.isfinite(y) and 55 <= x <= 105 and -5 <= y <= 45
    ):
        raise ValueError('Unsupported atlas coordinate')
    return [float(x), float(y)]

def boundary_rings(geometry):
    kind = geometry.GetGeometryName()
    if kind == 'POLYGON':
        for i in range(geometry.GetGeometryCount()):
            ring = geometry.GetGeometryRef(i)
            points = [coord(*p[:2]) for p in ring.GetPoints()]
            if len(points) < 4 or points[0] != points[-1]:
                raise ValueError('Unclosed administrative boundary ring')
            yield points
    elif kind == 'MULTIPOLYGON':
        for i in range(geometry.GetGeometryCount()):
            yield from boundary_rings(geometry.GetGeometryRef(i))
    else:
        raise ValueError('Administrative features must be polygons')

def normalize(shp, review):
    ogr.UseExceptions()
    db = ogr.Open(str(shp), 0)
    layer = db.GetLayer(0)
    src = layer.GetSpatialRef()
    if src is None:
        raise ValueError('A reviewed source CRS is required')
    src = src.Clone()
    src.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    wgs = osr.SpatialReference()
    wgs.ImportFromEPSG(4326)
    wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    tx = osr.CoordinateTransformation(src, wgs)
    units = review['units']
    if not isinstance(units, dict) or len(units) != 36 or layer.GetLayerDefn().GetFieldIndex(review['idField']) < 0:
        raise ValueError('Expected a reviewed state/UT identifier with 36 units')
    grouped = {}
    for row in layer:
        key = str(row.GetField(review['idField']))
        if key not in units:
            raise ValueError('Unreviewed administrative feature')
        source = row.GetGeometryRef()
        if source is None:
            raise ValueError('Missing polygon')
        geometry = source.Clone()
        if geometry.Transform(tx) != 0 or geometry.IsEmpty() or not geometry.IsValid():
            raise ValueError('Invalid administrative polygon; review source rather than silently repairing')
        grouped.setdefault(key, []).append(geometry)
    if grouped.keys() != units.keys():
        raise ValueError('Administrative layer did not contain all reviewed units')
    result, vertices = [], 0
    for key, parts in sorted(grouped.items()):
        u = units[key]
        rings = [r for p in parts for r in boundary_rings(p)]
        vertices += sum(len(r) for r in rings)
        if not rings or vertices > 700_000:
            raise ValueError('Official polygon vertex budget exceeded')
        interior = max(parts, key=lambda g: g.GetArea()).PointOnSurface()
        if interior.IsEmpty():
            raise ValueError('No internal label anchor')
        cap = u.get('capitals')
        if not isinstance(cap, list) or not 1 <= len(cap) <= 4:
            raise ValueError('Missing reviewed administrative-seat coordinates')
        capitals = []
        for c in cap:
            if not c.get('name') or not c.get('sourceUrl', '').startswith('https://'):
                raise ValueError('Missing seat name or provenance')
            capitals.append({'name': c['name'], 'coordinates': coord(*c['coordinates'])})
        result.append({'id': u['id'], 'name': u['name'], 'label': coord(interior.GetX(), interior.GetY()),
                       'lines': rings, 'capitals': capitals})
    for field in ('id', 'name'):
        if len({r[field] for r in result}) != 36:
            raise ValueError('Administrative identifiers must be unique')
    return {'units': result}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('shapefile', 'review', 'output'):
        parser.add_argument(name, type=pathlib.Path)
    a = parser.parse_args()
    if os.environ.get('CI') or os.environ.get('RAILWAY_ATLAS_CONFIRMED_PRIVATE_INDIA') != '1':
        raise SystemExit('Run only in reviewed private India environment, not hosted CI')
    for p in (a.shapefile, a.review, a.output):
        local_workspace(p)
    if a.shapefile.suffix.lower() != '.shp' or a.output.exists():
        raise SystemExit('Expected a .shp source and unused output path')
    review = json.loads(read(a.review, 128_000))
    if (review.get('schema') != 1 or review.get('source') != 'Survey of India'
            or review.get('stateUtLayerReviewed') is not True or review.get('privatePoliticalDisplayAccepted') is not True):
        raise SystemExit('Missing exact SoI layer and display review')
    components = review['components']
    if not {'.shp', '.shx', '.dbf', '.prj'} <= components.keys() <= {'.shp', '.shx', '.dbf', '.prj', '.cpg'}:
        raise SystemExit('Incomplete Shapefile provenance')
    for ext, digest in components.items():
        component = a.shapefile.with_suffix(ext)
        if hashlib.sha256(read(component, 240_000_000)).hexdigest() != digest:
            raise SystemExit('Shapefile component checksum mismatch')
    if a.shapefile.with_suffix('.cpg').exists() and '.cpg' not in components:
        raise SystemExit('Undeclared character-encoding component')
    raw = json_bytes(normalize(a.shapefile, review))
    if len(raw) > 18_000_000:
        raise SystemExit('SoI atlas payload exceeds byte budget')
    with tempfile.TemporaryDirectory(dir=a.output.parent, prefix='.atlas-admin-') as d:
        staged = pathlib.Path(d) / 'admin.json'
        staged.write_bytes(raw)
        os.link(staged, a.output)
    print('SoI atlas layer SHA-256:', hashlib.sha256(raw).hexdigest())

if __name__ == '__main__':
    main()
