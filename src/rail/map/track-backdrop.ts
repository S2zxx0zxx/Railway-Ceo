import type {AtlasBounds} from './reference-atlas';

export type TrackTile=AtlasBounds&{file:string;tier:'regional'|'detail';sha256:string;bytes:number};
export type TrackPack={tiles:readonly TrackTile[]};
export const RAIL_DETAIL_ZOOM=1.25;
export const RAIL_REGIONAL_ZOOM=.19;
export function decodeTrackPack(raw:unknown):TrackPack{
 if(!raw||typeof raw!=='object')throw Error('Invalid track pack');
 const {schema,tiles}=raw as {schema?:unknown;tiles?:unknown};
 if(schema!==1||!Array.isArray(tiles)||tiles.length<1||tiles.length>1400)throw Error('Invalid track tile manifest');
 const visited=new Set<string>();let total=0;
 for(const t of tiles as TrackTile[]){
  const m=typeof t?.file==='string'?/^(regional|detail)-(\d{2})-(\d{2})\.webp$/.exec(t.file):null;
  if(!m||m[1]!==t.tier||visited.has(t.file)||typeof t.sha256!=='string'||!/^([0-9a-f]{64})$/.test(t.sha256)||
   !Number.isInteger(t.bytes)||t.bytes<12||t.bytes>500000)throw Error('Invalid track tile entry');
  const lon=Number(m[2]),lat=Number(m[3]),size=t.tier==='regional'?3:1;
  if(lon<63||lon>=99||lat<0||lat>=39||lon%size!==0||lat%size!==0||
     t.x!==(lon-80)*100||t.y!==(24-lat-size)*100||t.width!==size*100||t.height!==size*100)
   throw Error('Track tile coordinate mismatch');
  visited.add(t.file);total+=t.bytes;
 }
 if(total>24_000_000)throw Error('Track tile byte budget exceeded');
 return {tiles};
}
export function visibleTrackTiles(pack:TrackPack,b:AtlasBounds,zoom:number){
 if(![b.x,b.y,b.width,b.height,zoom].every(Number.isFinite)||zoom<RAIL_REGIONAL_ZOOM||b.width<=0||b.height<=0)return [];
 const tier=zoom>=RAIL_DETAIL_ZOOM?'detail':'regional';
 return pack.tiles.filter(t=>t.tier===tier&&t.x<b.x+b.width&&t.x+t.width>b.x&&t.y<b.y+b.height&&t.y+t.height>b.y);
}
