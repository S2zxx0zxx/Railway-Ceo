"""Reproduce the non-routable 1:10m Natural Earth railway overview.

This is NOT the MAP-02/04 topology pipeline. No way IDs, operational tags,
stations, access details or political geometry become a product output.
"""
import argparse
import hashlib
import json
import pathlib
import zipfile

from osgeo import ogr

RAILS = '0bce64d1bb7ce1178810f0a341322b0459acb0689a61016259ef38f75abed0a4'
MASK = '36a54ee97a509325e98eb44fd91bc7e53b0c5139cf10039918042bbd64102192'

def archive(path, expected, basename):
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError('Natural Earth archive identity mismatch')
    with zipfile.ZipFile(path) as z:
        if z.testzip() is not None:
            raise ValueError('Invalid Natural Earth archive')
    db = ogr.Open('/vsizip/' + str(path.resolve()) + '/' + basename + '.shp')
    if db is None:
        raise ValueError('Cannot load Natural Earth layer')
    return db

def lines(g):
    if g is None or g.IsEmpty():
        return
    if g.GetGeometryName() == 'LINESTRING':
        yield [(p[0], p[1]) for p in g.GetPoints()]
    elif g.GetGeometryName() in ('MULTILINESTRING', 'GEOMETRYCOLLECTION'):
        for i in range(g.GetGeometryCount()):
            yield from lines(g.GetGeometryRef(i))

def polyline(points):
    chars = []
    prev = [0, 0]
    for point in points:
        for axis, coordinate in enumerate(point):
            value = round(coordinate * 1000)
            delta = value - prev[axis]
            prev[axis] = value
            n = -2 * delta - 1 if delta < 0 else 2 * delta
            while n >= 32:
                chars.append(chr((32 | (n & 31)) + 63))
                n >>= 5
            chars.append(chr(n + 63))
    return ''.join(chars)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    for n in ('rails', 'mask', 'output'):
        p.add_argument(n, type=pathlib.Path)
    a = p.parse_args()
    mask_db = archive(a.mask, MASK, 'ne_10m_admin_0_countries_ind')
    mask_rows = mask_db.GetLayer()
    mask_rows.SetAttributeFilter("ADM0_A3 = 'IND'")
    if mask_rows.GetFeatureCount() != 1:
        raise ValueError('Unexpected overview clipping domain')
    country_feature = mask_rows.GetNextFeature()
    country = country_feature.GetGeometryRef().Clone()
    # A conservative interior cut for cartographic display only. This mask is
    # not drawn, does not assert political boundaries and never gates topology.
    interior = country.MakeValid().Buffer(-0.08, 12)
    if interior is None or interior.IsEmpty():
        raise ValueError('No conservative display area')
    rail_db = archive(a.rails, RAILS, 'ne_10m_railroads')
    rail_rows = rail_db.GetLayer()
    rail_rows.SetSpatialFilter(interior)
    rows = []
    for feature in rail_rows:
        g = feature.GetGeometryRef()
        if not g:
            continue
        for line in lines(g.Intersection(interior).SimplifyPreserveTopology(0.001)):
            points = []
            for lon, lat in line:
                pt = [round(lon, 3), round(lat, 3)]
                if not points or pt != points[-1]:
                    points.append(pt)
            if len(points) > 1:
                # Coordinate order is retained; no routing or joins are created.
                rows.append(points)
    if len(rows) < 100 or len(rows) > 5000:
        raise ValueError('Unexpected overview rail coverage')
    with a.output.open('w', encoding='utf-8') as out:
        out.write('[' + ',\n'.join(json.dumps(polyline(x), separators=(',', ':')) for x in rows) + ']\n')
    print(f'{len(rows)} overview line pieces; {sum(map(len, rows))} vertices')

if __name__ == '__main__':
    main()
