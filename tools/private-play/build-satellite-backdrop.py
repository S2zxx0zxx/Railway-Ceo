#!/usr/bin/env python3
"""Transform pinned NASA and Copernicus pixels to the game's existing geographic projection."""
import argparse
from contextlib import ExitStack
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance
import rasterio
from rasterio.transform import from_bounds
from rasterio.warp import reproject, Resampling

PINS = json.loads(Path(__file__).with_name('satellite-inputs.json').read_text())
# The extents below describe coverage, not any political boundary.
BENGAL = (87.375, 22.125, 88.875, 23.875)
Image.MAX_IMAGE_PIXELS = 500_000_000


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    for name, pin in PINS.items():
        if sha(args.input / name) != pin['sha256']:
            raise ValueError('Input hash mismatch: ' + name)
    args.output.mkdir(parents=True, exist_ok=True)
    if any(args.output.iterdir()):
        raise ValueError('Output directory must be empty')
    rows = []

    def emit(name, img, bbox):
        kind = name.split('-')[0]
        file = f'sat-{name}.webp'
        path = args.output / file
        bounded = ImageEnhance.Color(img.convert('RGB')).enhance(1.13)
        if 'A' in img.getbands():
            bounded.putalpha(img.getchannel('A'))
        bounded.save(path, 'WEBP', quality=83, method=5)
        w, s, e, n = bbox
        rows.append(dict(file=file, tier=kind, x=(w-80)*100, y=(24-n)*100, width=(e-w)*100, height=(n-s)*100,
                         sha256=sha(path), bytes=path.stat().st_size))

    with Image.open(args.input/'global.jpg') as world:
        assert world.size == (5400,2700)
        emit('world', world.resize((3072,1536),Image.Resampling.LANCZOS),(-180,-90,180,90))
    national = Image.new('RGB', (2000,1800))
    for name, origin, lo, hi in [('C1',0,55,90),('D1',90,90,105)]:
        with Image.open(args.input/(name+'.jpg')) as im:
            assert im.size == (21600,21600)
            im.load()
            for west in range(lo,hi,5):
                for south in range(0,45,5):
                    crop = im.crop(((west-origin)*240,(90-south-5)*240,(west+5-origin)*240,(90-south)*240))
                    emit(f'regional-{(west-55)//5*9+south//5:02d}',crop.resize((840,840),Image.Resampling.LANCZOS),
                         (west,south,west+5,south+5))
                    national.paste(crop.resize((200,200),Image.Resampling.LANCZOS),
                                   ((west-55)*40,(45-south-5)*40))
    emit('overview',national,(55,0,105,45))

    n = 512
    width, height = 6*n, 7*n
    transform = from_bounds(*BENGAL,width,height)
    rgb = np.zeros((3,height,width),np.uint8)
    with ExitStack() as stack:
        # When grids overlap choose the less cloudy scene last; unobserved pixels do not overwrite.
        scenes = sorted((name for name in PINS if name.endswith('.tif')),key=lambda name:-PINS[name]['cloud'])
        for name in scenes:
            ds = stack.enter_context(rasterio.open(args.input/name))
            assert ds.crs and ds.count==3 and ds.dtypes[0]=='uint8'
            tmp = np.zeros_like(rgb)
            for i in range(3):
                reproject(rasterio.band(ds,i+1),tmp[i],dst_crs='EPSG:4326',dst_transform=transform,
                          src_nodata=0,dst_nodata=0,resampling=Resampling.average,num_threads=2)
            mask = np.any(tmp!=0,axis=0)
            rgb[:,mask] = tmp[:,mask]
    observed = np.any(rgb!=0,axis=0)
    fraction = float(np.mean(observed))
    if fraction<0.995:
        raise ValueError(f'Bengal pilot imagery has coverage gaps: {fraction:.4%}')
    # Feather only the outer coverage edge; do not invent missing pixels.
    xx, yy = np.arange(width), np.arange(height)
    alpha = np.minimum(np.minimum(xx,width-1-xx)[None,:],np.minimum(yy,height-1-yy)[:,None])
    alpha = (np.minimum(alpha,85)*3).astype(np.uint8)*observed.astype(np.uint8)
    rgba = Image.fromarray(np.dstack((rgb.transpose(1,2,0),alpha)))
    west,south,east,north = BENGAL
    for j in range(7):
        for i in range(6):
            emit(f'sentinel-{j*6+i:02d}',rgba.crop((i*n,j*n,(i+1)*n,(j+1)*n)),
                 (west+i/4,north-(j+1)/4,west+(i+1)/4,north-j/4))
    raw = json.dumps(dict(schema=1,tiles=rows),separators=(',',':')).encode()+b'\n'
    (args.output/'manifest.json').write_bytes(raw)
    print(json.dumps(dict(tiles=len(rows),bytes=sum(t['bytes'] for t in rows),
                          sentinel_coverage=fraction,manifestSha256=hashlib.sha256(raw).hexdigest())))


if __name__=='__main__':
    main()
