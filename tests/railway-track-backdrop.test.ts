import {describe,expect,it} from 'vitest';
import {decodeTrackPack,visibleTrackTiles} from '../src/rail/map/track-backdrop';
const regional={file:'regional-87-21.webp',tier:'regional',x:700,y:0,width:300,height:300,sha256:'b'.repeat(64),bytes:102};
const detail={file:'detail-88-22.webp',tier:'detail',x:800,y:100,width:100,height:100,sha256:'a'.repeat(64),bytes:200};
const other={...detail,file:'detail-89-22.webp',x:900};
describe('view-only railway artwork',()=>{
 it('does not show tracks on initial view and picks only intersecting tiles at the current detail',()=>{
  const p=decodeTrackPack({schema:1,tiles:[regional,detail,other]});
  const view={x:810,y:110,width:89,height:89};
  expect(visibleTrackTiles(p,view,.12)).toEqual([]);
  expect(visibleTrackTiles(p,view,.45)).toEqual([regional]);
  expect(visibleTrackTiles(p,view,2)).toEqual([detail]);
  expect(visibleTrackTiles(p,{...view,width:Infinity},2)).toEqual([]);
 });
 it('rejects false map extents, duplicate data, wrong types and unsafe filenames',()=>{
  for(const invalid of [{...detail,y:-123},{...detail,tier:'regional'},{...detail,file:'../detail-88-22.webp'},
    {...detail,file:'detail-88-44.webp'},{...detail,sha256:'a'},{...detail,bytes:1000000}])
   expect(()=>decodeTrackPack({schema:1,tiles:[invalid]})).toThrow();
  expect(()=>decodeTrackPack({schema:1,tiles:[detail,detail]})).toThrow();
 });
});
