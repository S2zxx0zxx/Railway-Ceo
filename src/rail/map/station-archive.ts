import {atlasProject,indexAtlasLines,type AtlasBounds} from './reference-atlas';

export const ARCHIVE_STATION_ZOOM=1.1;
export function showArchiveStations(zoom:number,enabled:boolean,reviewedAtlasInstalled:boolean){
 return enabled&&!reviewedAtlasInstalled&&Number.isFinite(zoom)&&zoom>=ARCHIVE_STATION_ZOOM;
}

export type ArchiveStation={id:string;name:string;at:readonly [number,number]};
export function indexStationArchive(raw:unknown){
 if(!Array.isArray(raw)||raw.length<1||raw.length>9000)throw Error('Invalid archive station list');
 const rows=new Map<string,ArchiveStation>(),coordinates=new Set<string>();
 for(const entry of raw){
  if(!Array.isArray(entry)||entry.length!==4)throw Error('Invalid archive station record');
  const [id,name,lon,lat]=entry;
  if(typeof id!=='string'||!/^[A-Z0-9]{1,12}$/.test(id)||rows.has(id)||
   typeof name!=='string'||name.trim()!==name||!name||name.length>100||/[\p{Cc}\p{Cf}]/u.test(name)||
   typeof lon!=='number'||typeof lat!=='number'||!Number.isFinite(lon)||!Number.isFinite(lat)||
   lon<68||lon>98||lat<6||lat>38||coordinates.has(lon+','+lat))throw Error('Invalid archive station identity or coordinate');
  coordinates.add(lon+','+lat);
  rows.set(id,{id,name,at:atlasProject([lon,lat])});
 }
 const query=indexAtlasLines([...rows.values()].map(s=>({id:s.id,points:[s.at]})));
 return (b:AtlasBounds)=>query(b).map(s=>rows.get(s.id)!);
}
