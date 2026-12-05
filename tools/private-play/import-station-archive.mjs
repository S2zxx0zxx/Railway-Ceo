import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';

// Owner's uploaded file was byte-identical to this public CC0 snapshot.
export const archiveSHA='9bd5e1da3a859e5359a95f40b6009aa468efb177da4faac57ffdcd7daeb4df18';
export const archiveCommit='21aa4a02617bdf300cd65ee69d1a33998d7b694e';
const source=new URL('../..',import.meta.url);
const [file]=process.argv.slice(2);
if(!file)throw Error('Usage: node tools/private-play/import-station-archive.mjs <stations.json>');
const bytes=await readFile(file);
if(createHash('sha256').update(bytes).digest('hex')!==archiveSHA)throw Error('Unreviewed station archive: source digest differs');
const {type,features}=JSON.parse(bytes);
if(type!=='FeatureCollection'||features.length!==8990)throw Error('Unexpected station archive');
const positions=new Map();
for(const r of features){
 if(r.geometry?.type!=='Point')continue;
 const key=r.geometry.coordinates.join(',');
 positions.set(key,(positions.get(key)??0)+1);
}
const stats={input:features.length,missing:0,outside:0,ambiguousPosition:0,nonStationCode:0,invalid:0};
const rows=[];
for(const r of features){
 const {code,name:raw,state}=r.properties;
 if(!r.geometry){stats.missing++;continue;}
 const {type:geometryType,coordinates}=r.geometry;
 if(geometryType!=='Point'||!Array.isArray(coordinates)||coordinates.length!==2||!coordinates.every(Number.isFinite)){
  stats.invalid++;continue;
 }
 const [lon,lat]=coordinates;
 if(lon<68||lon>98||lat<6||lat>38||state==='Bangladesh'){stats.outside++;continue;}
 if(!/^[A-Z0-9]{1,12}$/.test(code)){stats.nonStationCode++;continue;}
 if(positions.get(coordinates.join(','))!==1){stats.ambiguousPosition++;continue;}
 if(typeof raw!=='string'||!raw.trim()||raw.length>100||/[\p{Cc}\p{Cf}]/u.test(raw)){stats.invalid++;continue;}
 const clean=raw.trim().replace(/\s+/g,' ');
 const name=clean===clean.toUpperCase()?clean.toLowerCase().replace(/\b[a-z]/g,c=>c.toUpperCase()):clean;
 rows.push([code,name,lon,lat]);
}
rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
const dest=new URL('private-play/station-archive-data.json',source);
await writeFile(dest,'[\n'+rows.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n');
console.log(JSON.stringify({...stats,displayable:rows.length,archiveCommit,archiveSHA}));
