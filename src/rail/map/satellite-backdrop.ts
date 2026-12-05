import type {AtlasBounds} from './reference-atlas';

export type SatelliteTile=AtlasBounds&{file:string;tier:'world'|'overview'|'regional'|'sentinel';sha256:string;bytes:number};
export type SatellitePack={world:SatelliteTile;tiles:readonly SatelliteTile[]};
const limits={world:1,overview:1,regional:90,sentinel:140} as const;
const thresholds={world:0,overview:0,regional:.25,sentinel:1.25} as const;
const extent:AtlasBounds={x:-26000,y:-6600,width:36000,height:18000};

export function decodeSatellitePack(raw:unknown):SatellitePack{
 if(!raw||typeof raw!=='object')throw Error('Missing satellite pack');
 const {schema,tiles}=raw as {schema?:unknown;tiles?:unknown};
 if(schema!==1||!Array.isArray(tiles)||tiles.length<2||tiles.length>232)throw Error('Invalid satellite pack index');
 const ids=new Set<string>(),counts={world:0,overview:0,regional:0,sentinel:0};
 let total=0;
 const checked=tiles.map((tile:SatelliteTile)=>{
  if(!tile||!Object.hasOwn(limits,tile.tier)||typeof tile.file!=='string'||
    !/^sat-(?:world|overview|regional-\d{2}|sentinel-\d{2,3})\.webp$/.test(tile.file)||
    !tile.file.startsWith('sat-'+tile.tier)||ids.has(tile.file)||++counts[tile.tier]>limits[tile.tier]||
    typeof tile.sha256!=='string'||!/^[a-f0-9]{64}$/.test(tile.sha256)||
    !Number.isInteger(tile.bytes)||tile.bytes<=0||tile.bytes>1_500_000||
    ![tile.x,tile.y,tile.width,tile.height].every(Number.isFinite)||tile.width<=0||tile.height<=0||
    tile.x<extent.x||tile.y<extent.y||tile.x+tile.width>extent.x+extent.width||
    tile.y+tile.height>extent.y+extent.height)throw Error('Invalid satellite tile');
  if(tile.tier==='world'&&(tile.x!==extent.x||tile.y!==extent.y||tile.width!==extent.width||tile.height!==extent.height))throw Error('Invalid global fallback extent');
  total+=tile.bytes;
  ids.add(tile.file);return tile;
 });
 if(counts.world!==1||counts.overview!==1||total>24_000_000)throw Error('Satellite pack exceeds budget or lacks fallback');
 return {world:checked.find(t=>t.tier==='world')!,tiles:checked.filter(t=>t.tier!=='world')};
}

export function visibleSatelliteTiles(pack:SatellitePack,bounds:AtlasBounds,zoom:number){
 if(![bounds.x,bounds.y,bounds.width,bounds.height,zoom].every(Number.isFinite)||
   zoom<=0||bounds.width<=0||bounds.height<=0)return [];
 // Draw coarse-to-fine. Keep the less-detailed layer underneath while new images decode or fail.
 return pack.tiles.filter(t=>zoom>=thresholds[t.tier]&&
   t.x<bounds.x+bounds.width&&t.x+t.width>bounds.x&&t.y<bounds.y+bounds.height&&t.y+t.height>bounds.y)
   .sort((a,b)=>thresholds[a.tier]-thresholds[b.tier]);
}
