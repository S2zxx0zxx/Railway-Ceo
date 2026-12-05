#!/usr/bin/env python3
"""Render the pinned Geofabrik India extract into independent transparent rail imagery."""
import argparse
from collections import defaultdict
import hashlib
import json
from math import floor
from pathlib import Path

import osmium
from PIL import Image, ImageDraw

PIN = '188ecc3c7b02e61ee73310170d9e75eb25711a57c38d73f0ac2b602b7bd8281b'
SOURCE = 'https://download.geofabrik.de/asia/india/india-261130.osm.pbf'
BOX = (63, 0, 99, 39)
TYPE = ('rail', 'narrow_gauge')
SERVICE = {'siding', 'yard', 'spur', 'crossover'}


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def load(source):
    ways, needed, counts = [], set(), defaultdict(int)
    tags = osmium.filter.TagFilter(*[('railway', value) for value in TYPE])
    for w in osmium.FileProcessor(source, osmium.osm.WAY).with_filter(tags):
        t = w.tags
        if any(t.get(x) not in (None, '', 'no') for x in ('disused', 'abandoned', 'construction', 'proposed', 'razed', 'demolished')):
            counts['excluded_non_running_tags'] += 1
            continue
        service = t.get('service') in SERVICE
        ids = tuple(n.ref for n in w.nodes)
        if len(ids) > 1:
            ways.append((ids, service))
            needed.update(ids)
    print('Rail ways:',len(ways),'referenced nodes:',len(needed),flush=True)
    loc = {}
    for n in osmium.FileProcessor(source, osmium.osm.NODE):
        if n.id in needed and n.location.valid():
            loc[n.id]=(n.location.lon,n.location.lat)
    print('Coordinates available:',len(loc),flush=True)
    lines = []
    for ids, service in ways:
        # Missing nodes always split the line. Never bridge a gap with a straight segment.
        chunk=[]
        for i in (*ids,None):
            if i in loc:
                chunk.append(loc[i])
                continue
            if len(chunk)>1:
                xs,ys=zip(*chunk)
                lines.append(((min(xs),min(ys),max(xs),max(ys)),chunk,service))
                counts['service_shapes' if service else 'non_service_shapes']+=1
            if i is not None:
                counts['missing_node_references']+=1
            chunk=[]
    return lines,counts


def paint(lines, out):
    rows=[]
    west,south,east,north=BOX
    for size,tier,n in ((3,'regional',480),(1,'detail',640)):
        cell=defaultdict(list)
        for (x0,y0,x1,y1),line,service in lines:
            if service and tier=='regional':
                continue
            # Register adjacent cells on a stroke footprint, not just centerlines.
            for x in range(max(west,floor((x0-.02)/size)*size),min(east,(floor((x1+.02)/size)+1)*size),size):
                for y in range(max(south,floor((y0-.02)/size)*size),min(north,(floor((y1+.02)/size)+1)*size),size):
                    cell[(x,y)].append((line,service))
        for (x,y),members in sorted(cell.items()):
            m=2
            dim=n*m
            image=Image.new('RGBA',(dim,dim))
            draw=ImageDraw.Draw(image)
            pp=dim/size
            for service,outer,inner,oc,ic in [
                (True,3.2,1.5,(24,24,25,185),(240,183,111,224)),
                (False,4.2,2.1,(42,26,2,230),(255,201,84,255)),
            ]:
                pts=[[(round((a-x)*pp),round((y+size-b)*pp)) for a,b in ln] for ln,s in members if s==service]
                for width, color in [(outer,oc),(inner,ic)]:
                    for p in pts:
                        draw.line(p,fill=color,width=round(m*width),joint='curve')
            if not image.getbbox():
                continue
            path=out/f'{tier}-{x:02d}-{y:02d}.webp'
            image.resize((n,n),Image.Resampling.LANCZOS).save(path,'WEBP',lossless=True,method=4)
            rows.append(dict(file=path.name,tier=tier,x=(x-80)*100,y=(24-y-size)*100,width=size*100,height=size*100,
                             bytes=path.stat().st_size,sha256=digest(path)))
        print(tier,sum(t['tier']==tier for t in rows),'tiles',flush=True)
    return rows


def main():
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('source',type=Path)
    args.add_argument('out',type=Path)
    opt=args.parse_args()
    if digest(opt.source)!=PIN:
        raise ValueError('Unexpected Geofabrik input SHA-256')
    opt.out.mkdir(parents=True,exist_ok=True)
    if any(opt.out.iterdir()):
        raise ValueError('Output folder is not empty')
    lines, counts=load(opt.source)
    rows=paint(lines,opt.out)
    manifest=opt.out/'manifest.json'
    manifest.write_text(json.dumps(dict(schema=1,source=SOURCE,sourceSha256=PIN,license='ODbL 1.0',tiles=rows),
                                   separators=(',',':'))+'\n')
    print(json.dumps(dict(counts=counts,tiles=len(rows),bytes=sum(t['bytes'] for t in rows),sha256=digest(manifest))))


if __name__=='__main__':
    main()
