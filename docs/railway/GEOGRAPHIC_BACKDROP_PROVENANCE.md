# Offline physical geographic backdrop

The background layer is regional-scale physical geography, not a political map, road atlas, or replacement for the railway graph. Railway lines and station points are rendered separately from the existing rail engine. The downloaded user OSM/administrative archives were not used to build these tiles.

## Sources and rights

[Official Natural Earth 1:10m physical dataset descriptions](https://www.naturalearthdata.com/downloads/10m-physical-vectors/) · [public-domain terms](https://www.naturalearthdata.com/about/terms-of-use/). The map displays “Made with Natural Earth” when the offline layer is loaded. These are SHA-256 pins of the downloaded provider ZIP files, not publisher-authenticated signatures:

| Source | Version | ZIP SHA-256 |
| --- | --- | --- |
| [Land/major physical coastlines](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_land.zip) | 5.1.1 | `e547d749445eaa0964aba76738090ec88f5e63c4585122170f98c67a7ea922dc` |
| [Lakes/reservoirs](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_lakes.zip) | 5.0.0 | `0803a06f9c3cb4671d89b68c48b142aad9366ba40f665245e12a913fbc61722a` |
| [Rivers/lake centerlines](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_rivers_lake_centerlines.zip) | 5.0.0 | `ded71b01870855ccfe19b51f2ec14c9bb48fae23c0e9f3c11974d426433b5c38` |

## Reproduction and limits

1. Stage the three named ZIPs in a private input directory. Reproduction checked with Python 3.12, Shapely 2.1.2, pyshp 2.3.1 and NumPy 2.5.5.
2. Run `python tools/private-play/build-geographic-backdrop.py --input-dir <offline-source-dir> --output-dir private-play-assets/geography`. The builder requires an empty output directory and stops on source hash mismatch. Stage the private directory for the Vite bundle; do not commit source or derived tile data.
3. The generated data contains 100 5° tiles covering 55°–105°E and 5°S–45°N. This is a rectangular regional clip, not a territory definition. Ocean coloring is the complement of the clipped land polygons within each loaded cell. A 1:10,000,000 physical layer will not show neighborhood streets, buildings, fine-scale shorelines or admin boundaries. See the geographic attribution on the map.
4. Each tile retains real provider geometry clipped to its cell after geometry validation and simplification. SVG coordinates use the existing game projection. Interactive requests are same-origin and only for visible cells. Panning cancels outdated viewport work; file sizes, request batch size and retained cache are bounded. The railway diagram remains usable without these assets.

Evidence: generated twice with byte-for-byte matching results. 388,197 tile bytes, largest tile 17,333 bytes. Index SHA-256 `d8b9fe4f6ebcae0ceb88d99c45539187d172492bae923ee9fe9eddfb86fe3c40`. SHA-256 of concatenated hex SHA-256 hashes of lexicographically sorted tile filenames: `0aa3a18d45625aedafdbe6066c9550357a38b4ac3de03be4920186671e447ac7`. Samples in the Bengal and Mumbai coastal cells contain actual land and waterways; no fake road or travel geometry is generated.
