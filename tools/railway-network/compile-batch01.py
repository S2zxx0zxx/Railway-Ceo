#!/usr/bin/env python3
"""Compile dated chainages and explicitly modelled gameplay lines; never route by nearest neighbour."""
import argparse
import hashlib
import json
import math
from pathlib import Path

GAME = [
    ('delhi-agra', 'Delhi–Mathura–Agra', 'NDLS NZM FDB BVH PWL KSV MTJ RKM AGC', 112, 120, True, ['FDB', 'MTJ']),
    ('mumbai-ghat', 'Mumbai–Kalyan–Pune', 'CSMT DR TNA KYN BUD KJT LNL TGN SVJR PUNE', 124, 105, True, ['KYN', 'LNL']),
    ('bengaluru-east', 'Bengaluru–Whitefield–Bangarapet', 'SBC BNC BNCE WFD MLO BWT', 113, 100, True, ['WFD', 'MLO']),
    ('bengaluru-north', 'Bengaluru–Yeshwantpur–Chikbanavar', 'SBC YPR BAW DBL', 115, 85, False, ['BAW']),
]
REFERENCE = {
    'HWH_MAIN_GMAN': ('howrah-main', 'Howrah Main via Bandel', ['SHE', 'BDC', 'BWN', 'KAN', 'BHP', 'RPH', 'PKR'], 125),
    'HWH_CHORD_BWN': ('howrah-chord', 'Howrah Chord via Dankuni', ['DKAE', 'KQU', 'SKG'], 125),
    'BDC_AJLE': ('bandel-katwa', 'Bandel–Katwa–Azimganj', ['TBAE', 'ABKA', 'NDAE', 'KWAE', 'BZLE', 'AZ'], 95),
}
BASE_ID = '9bd5e1da3a859e5359a95f40b6009aa468efb177da4faac57ffdcd7daeb4df18'
REFERENCE_ID = 'ER_HWH_MAP_2025'
NEW_COORDS = {'CSMT': [72.8347, 18.9398]}  # Existing game's CSMT node; no station alias.
EXPORT_STATIONS_TO_VALIDATE = 8990

def main():
    p = argparse.ArgumentParser()
    p.add_argument('input', type=Path)
    p.add_argument('output', type=Path)
    a = p.parse_args()
    def load(name):
        return json.loads((a.input / name).read_bytes())
    raw = (a.input / 'stations_original.json').read_bytes()
    assert hashlib.sha256(raw).hexdigest() == BASE_ID
    manifest = load('manifest_sha256.json')
    for name in ('corridors_published_2025.json', 'stations_original.json', 'reference_intervals.json'):
        assert hashlib.sha256((a.input / name).read_bytes()).hexdigest() == manifest[name], name
    ss = {x['properties']['code']: x for x in json.loads(raw)['features']}
    assert len(ss) == EXPORT_STATIONS_TO_VALIDATE
    coords = {c: x['geometry']['coordinates'][:2] if x['geometry'] else None for c,x in ss.items()} | NEW_COORDS
    matched = set()
    refs = []
    for c in load('corridors_published_2025.json'):
        cid, name, stops, cap = REFERENCE[c['corridor_id']]
        assert c['source_id'] == REFERENCE_ID and c['source_as_of'] == '2025-03-31'
        nodes = [[x['code'], x['chainage_m']] for x in c['nodes']]
        for (i, (code, chainage)) in enumerate(nodes):
            matched.add(code)
            assert i == 0 and chainage == 0 or i > 0 and chainage > nodes[i-1][1]
            if coords[code] is None:
                left, right = nodes[i-1], nodes[i+1]
                t = (chainage-left[1])/(right[1]-left[1])
                coords[code] = [u+t*(v-u) for u,v in zip(coords[left[0]],coords[right[0]])]
        refs.append(dict(id=cid, label=name, distanceKind='dated-chainage', capKmh=cap, electric=True, anchors=stops, nodes=nodes))
    assert len(matched) == 136 and sum(len(r['nodes'])-1 for r in refs) == 141
    def dist(a, b):
        x,y = [math.radians(n) for n in coords[a]]
        bx,by = [math.radians(n) for n in coords[b]]
        h=math.sin((by-y)/2)**2+math.cos(y)*math.cos(by)*math.sin((bx-x)/2)**2
        return 2*6371008.8*math.asin(math.sqrt(h))
    game=[]
    for cid,label,sequence,stretch,cap,electric,anchors in GAME:
        keys=sequence.split()
        nodes=[[keys[0],0]]
        for u,v in zip(keys,keys[1:]):
            metres=math.ceil(dist(u,v)*stretch/100/10)*10
            assert metres>0 and metres<100_000
            nodes.append([v,nodes[-1][1]+metres])
        game.append(dict(id=cid,label=label,distanceKind='game-distance',capKmh=cap,electric=electric,anchors=anchors,nodes=nodes,designMultiplierPct=stretch))
    lines = refs+game
    codes={code for line in lines for code,_ in line['nodes']}
    labels={'CSMT':'Mumbai CSMT','IPRA':'Islampur Halt','HWH':'Howrah Junction','BDC':'Bandel Junction','BWN':'Barddhaman Junction','DKAE':'Dankuni Junction','SBC':'Bengaluru City','NDLS':'New Delhi','AGC':'Agra Cantt','PUNE':'Pune Junction','AJLE':'Azimganj Jn Cabin'}
    display=lambda c: labels.get(c) or ss[c]['properties']['name'].strip().title()
    stations={c:[display(c),[round(f,7) for f in coords[c]],'chainage-approximation' if c=='IPRA' else 'existing-game-anchor' if c in NEW_COORDS else 'catalog-point'] for c in sorted(codes)}
    data=dict(schemaVersion=1,stationSourceSha256=BASE_ID,chainageDate='2025-03-31',lines=lines,stations=stations)
    a.output.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n')
if __name__ == '__main__':
    main()
