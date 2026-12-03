import {useEffect,useMemo,useState} from 'react';

export type GeographicStatus='loading'|'ready'|'unavailable';
type Bounds={x:number;y:number;width:number;height:number};
type TileMeta={id:string;x:number;y:number;size:number};
type TilePaths={land:string;lakes:string;rivers:string};
type Manifest={tiles:TileMeta[]};
const MAX_BYTES=196_608;
// Wide framing can visit the whole validated 100-cell offline index. Keeping
// these bounded, small vector tiles avoids reparsing them on every zoom.
const CACHE_LIMIT=100;
const tileCache=new Map<string,TilePaths>();
const pendingTiles=new Map<string,Promise<TilePaths>>();
let index:Promise<Manifest>|undefined;
const pathPattern=/^(?:[MLZ]|[0-9.\s-])*$/;
const layers=['land','lakes','rivers'] as const;

async function readJson(name:string){
 const response=await fetch(new URL('geography/'+name,document.baseURI),{credentials:'same-origin'});
 if(!response.ok)throw Error('Offline geographic data unavailable');
 const declared=Number(response.headers.get('content-length'));
 if(declared>MAX_BYTES)throw Error('Geographic tile exceeds byte budget');
 const body=await response.text();
 if(body.length>MAX_BYTES)throw Error('Geographic tile exceeds byte budget');
 return JSON.parse(body) as unknown;
}

function loadManifest(){
 if(!index)index=readJson('index.json').then(raw=>{
  const m=raw as {schema?:unknown;credit?:unknown;tiles?:unknown}|null;
  if(m?.schema!==1||m.credit!=='Made with Natural Earth'||!Array.isArray(m.tiles)||m.tiles.length!==100)
   throw Error('Invalid offline geography index');
  const tiles=m.tiles as TileMeta[];
  const ids=new Set<string>();
  for(const tile of tiles){
   if(!tile||typeof tile.id!=='string'||!/^\d{2,3}_-?\d{1,2}$/.test(tile.id)||ids.has(tile.id))throw Error('Invalid geographic tile identifier');
   const [lon,lat]=tile.id.split('_').map(Number);
   if(lon===undefined||lat===undefined||lon<55||lon>=105||lat<-5||lat>=45||
      lon%5!==0||lat%5!==0||tile.id!==`${lon}_${lat}`||tile.size!==500||tile.x!==(lon-80)*100||tile.y!==(24-lat-5)*100)
     throw Error('Invalid geographic tile extent');
   ids.add(tile.id);
  }
  return {tiles};
 }).catch(e=>{index=undefined;throw e;});
 return index;
}

function loadTile(id:string){
 const cached=tileCache.get(id);
 if(cached){tileCache.delete(id);tileCache.set(id,cached);return Promise.resolve(cached);}
 const pending=pendingTiles.get(id);
 if(pending)return pending;
 const task=readJson('tile-'+id+'.json').then(raw=>{
  const data=raw as TilePaths|null;
  if(!data||layers.some(key=>typeof data[key]!=='string'||!pathPattern.test(data[key])))throw Error('Invalid geographic tile data');
  tileCache.set(id,data);
  while(tileCache.size>CACHE_LIMIT){const first=tileCache.keys().next().value;if(first!==undefined)tileCache.delete(first);else break;}
  return data;
 }).finally(()=>{pendingTiles.delete(id);});
 pendingTiles.set(id,task);
 return task;
}

export function GeographicBackdrop({bounds,onStatus}:{bounds:Bounds;onStatus?:(state:GeographicStatus)=>void}){
 const [manifest,setManifest]=useState<Manifest|null>(null);
 const [failed,setFailed]=useState(false);
 const [paths,setPaths]=useState<Record<string,TilePaths>>({});
 const [failedSet,setFailedSet]=useState('');
 useEffect(()=>{
  let active=true;
  void loadManifest().then(data=>{if(active)setManifest(data);},()=>{if(active)setFailed(true);});
  return ()=>{active=false;};
 },[]);
 const visible=useMemo(()=>{
  if(!manifest||!Object.values(bounds).every(Number.isFinite)||bounds.width<=0||bounds.height<=0)return [];
  return manifest.tiles.filter(t=>t.x<bounds.x+bounds.width&&t.x+t.size>bounds.x&&t.y<bounds.y+bounds.height&&t.y+t.size>bounds.y);
 },[manifest,bounds.x,bounds.y,bounds.width,bounds.height]);
 const cellKey=visible.map(t=>t.id).join(',');
 useEffect(()=>{
  if(!cellKey)return;
  let live=true;
  const ids=cellKey.split(',');
  const cached:Record<string,TilePaths>={};
  for(const id of ids){const tile=tileCache.get(id);if(tile)cached[id]=tile;}
  setPaths(prev=>Object.fromEntries(ids.flatMap(id=>{const tile=prev[id]??cached[id];return tile?[[id,tile]]:[];})));
  // Pace on cell crossings while panning so it does not fetch every transient viewport.
  const delay=window.setTimeout(()=>{
   void (async()=>{
    const result:Record<string,TilePaths>={};
    for(let i=0;i<ids.length;i+=6){
     const chunk=await Promise.all(ids.slice(i,i+6).map(async id=>[id,await loadTile(id)] as const));
     if(!live)return;
     for(const [id,data] of chunk)result[id]=data;
     setPaths({...result});
    }
    if(live)setFailedSet('');
   })().catch(()=>{if(live)setFailedSet(cellKey);});
  },80);
  return ()=>{live=false;window.clearTimeout(delay);};
 },[cellKey]);
 const status:GeographicStatus=failed||(manifest&&(!cellKey||failedSet===cellKey))?'unavailable':
   manifest&&visible.every(t=>paths[t.id])?'ready':'loading';
 useEffect(()=>{onStatus?.(status);},[onStatus,status]);

 const filled=visible.filter(t=>paths[t.id]);
 const draw=(layer:typeof layers[number])=>filled.map(t=>paths[t.id]![layer]).join('');
 return <g data-geographic-backdrop={status} aria-hidden="true" pointerEvents="none">
  {filled.map(t=><rect key={t.id} data-geographic-tile={t.id} x={t.x} y={t.y}
    width={t.size} height={t.size} fill="#a5d6df" shapeRendering="crispEdges"/>)}
  <path d={draw('land')} fill="#d9e7be" fillRule="evenodd"/>
  <path d={draw('lakes')} fill="#a1ccd7" fillRule="evenodd"/>
  <path d={draw('rivers')} fill="none" stroke="#70afc3" strokeWidth="0.75"
    vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"/>
 </g>;
}
