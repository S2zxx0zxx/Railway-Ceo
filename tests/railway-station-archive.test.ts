import {describe,expect,it} from 'vitest';
import data from '../private-play/station-archive-data.json';
import {atlasProject} from '../src/rail/map/reference-atlas';
import {ARCHIVE_STATION_ZOOM,indexStationArchive,showArchiveStations} from '../src/rail/map/station-archive';

describe('source-pinned reference station labels',()=>{
 it('uses the real supplied points and does not invent missing stations',()=>{
  const query=indexStationArchive(data);
  const rows=query({x:-1200,y:-1400,width:3000,height:3200});
  expect(rows.length).toBe(8685);
  expect(new Set(rows.map(r=>r.id)).size).toBe(8685);
  const at=atlasProject([88.34099900000001,22.584077999999998]);
  expect(query({x:at[0]-.0001,y:at[1]-.0001,width:.0002,height:.0002})).toEqual([{id:'HWH',name:'Howrah Jn',at}]);
  expect(rows.filter(r=>['DSNB','DHCA','ABW','DHH','FLM','NGTG'].includes(r.id))).toEqual([]);
  expect(rows.every(r=>Object.keys(r).join(',')==='id,name,at')).toBe(true);
 });
 it('only reveals historical text at close zoom and yields to the reviewed atlas',()=>{
  expect(showArchiveStations(ARCHIVE_STATION_ZOOM-.001,true,false)).toBe(false);
  expect(showArchiveStations(ARCHIVE_STATION_ZOOM,true,false)).toBe(true);
  expect(showArchiveStations(8,false,false)).toBe(false);
  expect(showArchiveStations(8,true,true)).toBe(false);
  expect(showArchiveStations(Infinity,true,false)).toBe(false);
 });
 it('rejects duplicate, malformed, off-map and non-point data',()=>{
  const q=['HWH','Howrah Jn',88.341,22.584];
  for(const invalid of [
   [q,q],[q,['KGP','Second position alias',88.341,22.584]],[['X','Name',0,0]],
   [['Y','Fake',null,null]],[['Z','Control\u0000',88.34,22.58]],
   [['X','Name',88.3,22.5,30]],[{id:'F',coordinates:[88.3,22.5]}],
  ])expect(()=>indexStationArchive(invalid)).toThrow();
 });
});
