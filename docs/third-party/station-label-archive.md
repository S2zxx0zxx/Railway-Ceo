# DataMeet station labels (private gameplay map)

The supplied `stations.json` is byte-identical to [DataMeet's stations.json at 21aa4a0](https://github.com/datameet/railways/blob/21aa4a02617bdf300cd65ee69d1a33998d7b694e/stations.json)
(SHA-256 `9bd5e1da3a859e5359a95f40b6009aa468efb177da4faac57ffdcd7daeb4df18`).
DataMeet identifies its railways dataset as [CC0](https://github.com/datameet/railways#license).
This station snapshot was last changed upstream on 2016-08-08; the upload date does not imply freshness.

From 8,990 records, the renderer imports 8,685 point labels. It omits 293 records without a point, one point with an explicitly foreign location, and 11 ambiguous records sharing exact points. The derived file only retains code, display name and original longitude/latitude, normalizing uppercase display names. Raw addresses, state claims, and railway zone metadata are not shipped.

The subset is a historical geographic reference, not an audit of current stations, a jurisdictional boundary source or a current track dataset. Labels are visual only, do not add dots or links, and do not register dispatch destinations. A separately reviewed atlas supersedes archive labels; no GeoJSON feature modifies world, booking, schedule, movement, price or save policies.

Regenerate with `node tools/private-play/import-station-archive.mjs /path/to/stations.json` from the exact source above. The Vite private application loads the data chunk on close zoom. No runtime API calls or third-party tile requests are required.
