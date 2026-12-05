"""Package independently reviewed local data to attach to a private-play atlas.

No network, geographic inference, tag copying, or certification. The authority
review must bind the existing MAP-04 output and normalized SoI administrative
layer by their complete-file SHA-256 hashes. Never commit the output.
"""
import argparse
import hashlib
import json
import os
import pathlib
import re
import subprocess
import tempfile

def sha(b):
    return hashlib.sha256(b).hexdigest()

def read(path, max_size):
    if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= max_size:
        raise ValueError('Invalid input: ' + path.name)
    return path.read_bytes()

def json_bytes(o):
    return (json.dumps(o, ensure_ascii=False, allow_nan=False, separators=(',', ':')) + '\n').encode('utf-8')

def local_workspace(path):
    p = path.resolve()
    if any(part.lower() in ('onedrive', 'dropbox', 'icloud drive', 'google drive', 'workspace') for part in p.parts):
        raise ValueError('Private nonsynchronized workspace required')
    git = subprocess.run(['git', '-C', str(p if p.is_dir() else p.parent), 'rev-parse', '--is-inside-work-tree'],
                         capture_output=True, text=True, check=False)
    if git.returncode == 0:
        raise ValueError('Real geo inputs and outputs must stay out of Git')
    return p

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('map04', 'admin', 'review', 'output'):
        parser.add_argument(name, type=pathlib.Path)
    a = parser.parse_args()
    if os.environ.get('CI') or os.environ.get('RAILWAY_ATLAS_CONFIRMED_PRIVATE_INDIA') != '1':
        raise SystemExit('Run only in reviewed private India environment, not hosted CI')
    for path in (a.map04, a.admin, a.review, a.output):
        local_workspace(path)
    if a.output.exists():
        raise SystemExit('Output must not already exist')
    topo = read(a.map04, 52_428_800)
    admin = read(a.admin, 18_000_000)
    review = json.loads(read(a.review, 8192))
    if (review.get('schema') != 1 or review.get('map04FileSha256') != sha(topo)
            or review.get('soiAdminFileSha256') != sha(admin)):
        raise SystemExit('Review does not bind the exact input bytes')
    checks = ('privateIndiaProcessingAccepted', 'civilianTerritoryAndNegativeAttributesAccepted',
              'graphReferencesAndTurnsAccepted', 'soiPoliticalGeometryAndCapitalsAccepted',
              'railAndSoiPrivateGameDisplayRightsAccepted')
    if any(review.get(k) is not True for k in checks):
        raise SystemExit('Independent review incomplete')
    packed = json.loads(topo)
    if (packed.get('schemaVersion') != 1 or
            any(not re.fullmatch(r'[a-f0-9]{64}', str(packed.get(key, ''))) for key in
                ('sourceSha256','map02OutputSha256','map03OutputSha256','topologyReviewSha256'))):
        raise SystemExit('Invalid MAP-04 provenance chain')
    graph = packed['graph']
    if not all(graph.get(k) for k in ('nodes','stations','edges','turnRules')):
        raise SystemExit('Missing reviewed rail topology')
    if len(json.loads(admin).get('units', [])) != 36:
        raise SystemExit('SoI layer must contain all 36 state and UT entries')
    if not re.match(r'^https://(?:download\.geofabrik\.de/|www\.openstreetmap\.org/)', review['railSourceUrl']):
        raise SystemExit('Unexpected reference rail source')
    rail = json_bytes(graph)
    if len(rail)>52_428_800:
        raise SystemExit('Rail payload exceeds the private atlas bound')
    manifest = json_bytes({'schema':1,'scope':'REVIEWED_CIVILIAN_REFERENCE_ONLY',
        'rail':{'bytes':len(rail),'sha256':sha(rail),'sourceUrl':review['railSourceUrl'],'date':review['railSnapshotDate']},
        'admin':{'bytes':len(admin),'sha256':sha(admin),'source':'Survey of India','edition':review['soiEdition']}})
    with tempfile.TemporaryDirectory(dir=a.output.parent, prefix='.rail-atlas-') as temp:
        staged = pathlib.Path(temp)/'atlas'
        staged.mkdir(mode=0o700)
        for name, data in [('manifest.json',manifest),('rail.json',rail),('admin.json',admin)]:
            (staged/name).write_bytes(data)
        staged.rename(a.output)
    print('Pinned manifest SHA-256:', sha(manifest))

if __name__ == '__main__':
    main()
