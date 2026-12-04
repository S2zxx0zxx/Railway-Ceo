export type ArchiveRow=readonly [code:string,name:string,trainCount:number,labelCount:number,membership:string];

export function findArchiveStations(rows:readonly ArchiveRow[],raw:string,limit=20){
 const q=raw.trim().toUpperCase();
 if(!q||q.length>70||!Number.isInteger(limit)||limit<=0||limit>50)return [];
 return rows.flatMap(row=>{
  const [code,name]=row;
  const rank=code===q?0:code.startsWith(q)?1:name.startsWith(q)?2:name.includes(q)?3:null;
  return rank===null?[]:[{row,rank}];
 }).sort((a,b)=>a.rank-b.rank||a.row[0].localeCompare(b.row[0],'en')).slice(0,limit).map(x=>x.row);
}

/** Explicit identity matches between the railway codes and the existing game IDs.
 * No historical coordinate, fuzzy station name or route can enter the game graph. */
const PILOT_IDS:Readonly<Record<string,string>>={HWH:'s-hwh',KGP:'s-kgp',TATA:'s-tata'};
export function matchArchiveGameStation<T extends {id:string}>(code:string,stations:readonly T[]){
 const id=PILOT_IDS[code];
 return id?stations.find(s=>s.id===id):undefined;
}


export function archiveCommonTrainCount(left:ArchiveRow,right:ArchiveRow):number|null{
 if(left[0]===right[0])return null;
 const decode=(row:ArchiveRow)=>{
   let id=0;
   const parts=row[4].split('.');
   if(parts.length!==row[2]||parts.length>5500)return null;
   const results:number[]=[];
   for(const part of parts){
     if(!/^[1-9a-f][0-9a-f]{0,3}$/.test(part))return null;
     id+=Number.parseInt(part,16);
     if(id>5500)return null;
     results.push(id);
   }
   return results;
 };
 const a=decode(left),b=decode(right);
 if(!a||!b)return null;
 let i=0,j=0,count=0;
 while(i<a.length&&j<b.length){
   if(a[i]===b[j]){count++;i++;j++;}
   else if(a[i]!<b[j]!)i++;
   else j++;
 }
 return count;
}
