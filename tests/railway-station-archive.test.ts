import {describe,expect,it} from 'vitest';
import manifest from '../private-play/rail-station-archive.json';
import {archiveCommonTrainCount,findArchiveStations,matchArchiveGameStation,type ArchiveRow} from '../private-play/rail-station-archive';

const rows=manifest.stations as ArchiveRow[];
describe('historical station archive',()=>{
 it('pins distinct records from the timetable without raw geography or private data',()=>{
  expect(manifest.sourceSha256).toBe('105d63816acb177eac30a7d156eb2d312625a42ddebd273edee810d2989878ec');
  expect(rows).toHaveLength(8514);
  expect(new Set(rows.map(r=>r[0])).size).toBe(rows.length);
  expect(rows.every(r=>r.length===5&&r[2]>0&&r[4].split('.').length===r[2])).toBe(true);
 });
 it('prioritizes an exact station code and computes historical common services independently of direction',()=>{
  const hwh=findArchiveStations(rows,' hwh ')[0]!,kgp=findArchiveStations(rows,'KGP')[0]!;
  expect(hwh.slice(0,4)).toEqual(['HWH','HOWRAH JN',280,1]);
  expect(findArchiveStations(rows,'Kharagpur').some(x=>x[0]==='KGP')).toBe(true);
  expect(archiveCommonTrainCount(hwh,kgp)).toBe(107);
  expect(archiveCommonTrainCount(kgp,hwh)).toBe(107);
  expect(archiveCommonTrainCount(kgp,kgp)).toBeNull();
  expect(archiveCommonTrainCount([hwh[0],hwh[1],hwh[2],hwh[3],'0'],kgp)).toBeNull();
 });
 it('never guesses a runtime station for an archived name or absent code',()=>{
  const stations=[{id:'s-hwh'},{id:'s-whatever'}];
  expect(matchArchiveGameStation('HWH',stations)).toEqual(stations[0]);
  expect(matchArchiveGameStation('KGP',stations)).toBeUndefined();
  expect(matchArchiveGameStation('WHATEVER',stations)).toBeUndefined();
  expect(findArchiveStations(rows,'')).toEqual([]);
 });
});
