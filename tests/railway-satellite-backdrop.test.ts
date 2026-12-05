import {describe,expect,it} from 'vitest';
import {decodeSatellitePack,visibleSatelliteTiles} from '../src/rail/map/satellite-backdrop';
const tile=(tier:string,file:string,x=700,y=0,width=250,height=250)=>({tier,file,x,y,width,height,bytes:500,sha256:'a'.repeat(64)});
const world=tile('world','sat-world.webp',-26000,-6600,36000,18000);
const overview=tile('overview','sat-overview.webp',-2500,-2100,5000,4500);
const detail=tile('regional','sat-regional-00.webp');
const pilot=tile('sentinel','sat-sentinel-00.webp',775,25,25,25);
describe('private satellite basemap',()=>{
 it('draws only intersecting visible detail layers, low resolution first',()=>{
  const pack=decodeSatellitePack({schema:1,tiles:[pilot,world,detail,overview]});
  const bounds={x:770,y:22,width:35,height:35};
  expect(pack.world).toEqual(world);
  expect(visibleSatelliteTiles(pack,bounds,.08)).toEqual([overview]);
  expect(visibleSatelliteTiles(pack,bounds,1.1)).toEqual([overview,detail]);
  expect(visibleSatelliteTiles(pack,bounds,8)).toEqual([overview,detail,pilot]);
  expect(visibleSatelliteTiles(pack,{...bounds,x:-1000},8)).toEqual([overview]);
 });
 it('keeps fallback independent of detail and ignores impossible viewports',()=>{
  const pack=decodeSatellitePack({schema:1,tiles:[world,overview]});
  expect(pack.world.file).toBe('sat-world.webp');
  expect(visibleSatelliteTiles(pack,{x:0,y:0,width:NaN,height:100},8)).toEqual([]);
 });
 it('rejects changed extents, repeated tiles, path traversal and unbounded files',()=>{
  for(const tiles of [[{...world,x:-16000},overview],[world,overview,detail,detail],
   [world,overview,{...detail,file:'../malicious.webp'}],[world,overview,{...detail,bytes:1_500_001}],
   [world,overview,{...pilot,sha256:'not-a-sha'}]])expect(()=>decodeSatellitePack({schema:1,tiles})).toThrow();
 });
});
