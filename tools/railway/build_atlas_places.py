"""Generate the coarse, non-political Natural Earth city orientation layer."""
import argparse
import hashlib
import json
import pathlib
import subprocess
import tempfile
import zipfile

SOURCE_SHA = 'cd149186f03d2603e0410da399b980a4357d0ac32d3a2305a49ed3dffcc41d7b'
p = argparse.ArgumentParser(description=__doc__)
p.add_argument('source', type=pathlib.Path)
p.add_argument('output', type=pathlib.Path)
a = p.parse_args()
if hashlib.sha256(a.source.read_bytes()).hexdigest() != SOURCE_SHA:
    raise SystemExit('Natural Earth archive hash mismatch')
with zipfile.ZipFile(a.source) as archive:
    assert archive.testzip() is None
with tempfile.TemporaryDirectory() as scratch:
    f = pathlib.Path(scratch) / 'places.geojson'
    subprocess.run([
        'ogr2ogr', '-f', 'GeoJSON', str(f), '/vsizip/' + str(a.source.resolve()),
        'ne_10m_populated_places', '-where', "ADM0NAME = 'India'",
        '-select', 'NE_ID,NAME,NAME_EN,SCALERANK,POP_MAX'
    ], check=True)
    rows = []
    ids = set()
    for r in json.loads(f.read_text(encoding='utf-8'))['features']:
        fields = r['properties']
        identity = fields['NE_ID']
        assert identity not in ids and r['geometry']['type'] == 'Point'
        ids.add(identity)
        lon, lat = r['geometry']['coordinates']
        name = fields.get('NAME_EN') or fields['NAME']
        rows.append([identity, name, round(lon, 3), round(lat, 3), fields['SCALERANK'], fields['POP_MAX']])
    assert len(rows) == 214
    rows.sort(key=lambda r: (r[4], -r[5], r[0]))
    a.output.write_text('[' + ',\n'.join(json.dumps(r[:5], ensure_ascii=False, separators=(',', ':')) for r in rows) + ']\n', encoding='utf-8')
