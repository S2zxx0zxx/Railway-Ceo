import {RailGraph,type GraphEdge,type GraphStation} from '../graph';
import {decodeGraphPack} from '../../domain/models';
import {canonicalJsonBytes,sha256Hex} from '../regions/contracts';

type Point=readonly [number,number];
export type AtlasBounds={x:number;y:number;width:number;height:number};
export const atlasProject=([lon,lat]:Point):Point=>[(lon-80)*100,(24-lat)*100];
export const atlasStroke=(points:readonly Point[])=>points.map(([x,y],i)=>(i?'L':'M')+x.toFixed(3)+' '+y.toFixed(3)).join('');
/** Local east-west scale for the actual equirectangular projection. */
export function atlasScaleBar(projectedY:number,zoom:number,maxPx=88){
 const lat=(24-projectedY/100)*Math.PI/180;
 if(!Number.isFinite(lat)||Math.abs(lat)>=Math.PI/2||!Number.isFinite(zoom)||zoom<=0||!(maxPx>0))return null;
 const sin=Math.sin(lat);
 const radius=6378137/Math.sqrt(1-0.00669437999014*sin*sin);
 const perPx=Math.PI/180*radius*Math.cos(lat)/(100*zoom);
 const maxM=perPx*maxPx,base=10**Math.floor(Math.log10(maxM));
 const metres=(maxM/base>=5?5:maxM/base>=2?2:1)*base;
 return Number.isFinite(metres)&&metres>=1?{metres,px:metres/perPx}:null;
}
const fail=(s:string):never=>{throw Error('Rail atlas: '+s);};
const object=(v:unknown)=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:fail('invalid object');
const text=(v:unknown,max=100)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\u0000-\u001f]/.test(v)?v:fail('invalid text');
const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)?v:fail('invalid SHA-256');
function coordinates(v:unknown):Point{
 if(!Array.isArray(v)||v.length!==2||!v.every(n=>typeof n==='number'&&Number.isFinite(n))||v[0]<55||v[0]>105||v[1]<-5||v[1]>45)fail('coordinate outside supported viewport bounds');
 const p=v as [number,number];return Object.freeze([p[0],p[1]]);
}
export function decodeAtlasManifest(input:unknown){
 const o=object(input);
 if(o.schema!==1||o.scope!=='REVIEWED_CIVILIAN_REFERENCE_ONLY')fail('reference scope not reviewed');
 function file(v:unknown,limit:number){
  const f=object(v),bytes=f.bytes;
  if(typeof bytes!=='number'||!Number.isSafeInteger(bytes)||bytes<1||bytes>limit)return fail('asset size');
  return {bytes,sha256:hash(f.sha256)};
 }
 const rail=object(o.rail),admin=object(o.admin);
 const sourceUrl=text(rail.sourceUrl,300);
 if(!/^https:\/\/(?:download\.geofabrik\.de\/|www\.openstreetmap\.org\/)/.test(sourceUrl))fail('unknown rail source');
 const date=text(rail.date);
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||new Date(date).toISOString().slice(0,10)!==date)fail('invalid rail date');
 if(admin.source!=='Survey of India')fail('official administrative source required');
 return {rail:{...file(rail,52_428_800),sourceUrl,date},admin:{...file(admin,18_000_000),edition:text(admin.edition)}};
}
export type AtlasManifest=ReturnType<typeof decodeAtlasManifest>;
export type AdminUnit={id:string;name:string;label:Point;capitals:readonly {name:string;coordinates:Point}[];lines:readonly (readonly Point[])[]};
export function decodeAtlasAdmin(input:unknown):readonly AdminUnit[]{
 const rows=object(input).units;
 if(!Array.isArray(rows)||rows.length!==36)return fail('expected 36 state and union territory entries');
 const ids=new Set<string>(),names=new Set<string>();let vertexCount=0;
 return Object.freeze(rows.map((row):AdminUnit=>{
  const o=object(row),id=text(o.id),name=text(o.name),label=coordinates(o.label);
  if(ids.has(id)||names.has(name))fail('duplicate administrative unit');
  ids.add(id);names.add(name);
  const lines=o.lines,capitals=o.capitals;
  if(!Array.isArray(lines)||!lines.length||!Array.isArray(capitals)||capitals.length<1||capitals.length>4)return fail('missing boundary or capital');
  const paths=lines.map(raw=>{
   if(!Array.isArray(raw)||raw.length<4||(vertexCount+=raw.length)>700_000)return fail('invalid boundary ring');
   const line=raw.map(coordinates);
   if(line[0][0]!==line.at(-1)![0]||line[0][1]!==line.at(-1)![1])fail('unclosed boundary ring');
   return Object.freeze(line);
  });
  const seats=capitals.map(v=>{const c=object(v);return Object.freeze({name:text(c.name),coordinates:coordinates(c.coordinates)});});
  return Object.freeze({id,name,label,lines:Object.freeze(paths),capitals:Object.freeze(seats)});
 }));
}
export async function readPinnedAtlasJson(url:URL,expected:{sha256:string;bytes?:number},maxBytes:number,fetcher:typeof fetch=fetch):Promise<unknown>{
 const r=await fetcher(url,{credentials:'same-origin',mode:'same-origin',redirect:'error'});
 if(!r.ok||!r.body)fail('reference file unavailable');
 const reader=r.body!.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{
  while(true){const b=await reader.read();if(b.done)break;n+=b.value.length;if(n>maxBytes)fail('reference file exceeds byte budget');chunks.push(b.value);}
 }catch(e){await reader.cancel().catch(()=>{});throw e;}
 finally{reader.releaseLock();}
 if(expected.bytes!==undefined&&n!==expected.bytes)fail('reference byte count mismatch');
 const bytes=new Uint8Array(n);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!==expected.sha256)fail('reference file checksum mismatch');
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
const supported=(e:GraphEdge)=>e.active&&e.access==='allowed';
type Candidate={cost:number;edge:GraphEdge};
class MinQueue{
 readonly heap:Candidate[]=[];
 push(x:Candidate){let i=this.heap.length;this.heap.push(x);while(i>0){const p=(i-1)>>1;if(this.heap[p].cost<=x.cost)break;this.heap[i]=this.heap[p];i=p;}this.heap[i]=x;}
 pop(){const a=this.heap,top=a[0],last=a.pop();if(!last||!a.length)return top;let i=0;while(i*2+1<a.length){const l=i*2+1,r=l+1,c=r<a.length&&a[r].cost<a[l].cost?r:l;if(a[c].cost>=last.cost)break;a[i]=a[c];i=c;}a[i]=last;return top;}
}
export type ReferenceRoute={kind:'route';edges:readonly GraphEdge[];distanceM:number}|{kind:'disconnected'|'budget'};
/** Reference route only. A turn is usable only if the reviewed topology explicitly allows it. */
export function findAtlasRoute(graph:RailGraph,from:string,to:string,budget=220_000):ReferenceRoute{
 const a=graph.station(from),b=graph.station(to),targets=new Set(b.nodeIds);
 if(a.nodeIds.some(n=>targets.has(n)))return {kind:'route',edges:[],distanceM:0};
 const q=new MinQueue(),cost=new Map<string,number>(),previous=new Map<string,GraphEdge|null>();
 const push=(edge:GraphEdge,d:number,prev:GraphEdge|null)=>{
  if(!supported(edge)||(cost.get(edge.id)??Infinity)<=d)return;
  cost.set(edge.id,d);previous.set(edge.id,prev);q.push({edge,cost:d});
 };
 for(const n of a.nodeIds)for(const edge of graph.outgoing(n))push(edge,edge.lengthM,null);
 let work=0;
 for(let item=q.pop();item;item=q.pop()){
  if(item.cost!==cost.get(item.edge.id))continue;
  if(targets.has(item.edge.to)){
   const result:GraphEdge[]=[];for(let e:GraphEdge|null=item.edge;e;e=previous.get(e.id)??null)result.push(e);
   return {kind:'route',edges:result.reverse(),distanceM:item.cost};
  }
  if(++work>budget)return {kind:'budget'};
  for(const next of graph.outgoing(item.edge.to))if(graph.turn(item.edge.id,next.id)?.permitted===true)push(next,item.cost+next.lengthM,item.edge);
 }
 return {kind:'disconnected'};
}
export function matchAtlasStations(stations:readonly GraphStation[],query:string,limit=12){
 const norm=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const q=norm(query);if(!q)return [];
 return stations.map(s=>{const n=norm(s.name);return {s,n,rank:n===q?0:n.startsWith(q)?1:n.includes(q)?2:-1};}).filter(x=>x.rank>=0)
  .sort((a,b)=>a.rank-b.rank||a.n.localeCompare(b.n,'en')||a.s.id.localeCompare(b.s.id,'en')).slice(0,limit).map(x=>x.s);
}
export type AtlasLine={id:string;points:readonly Point[]};
type BoundsLine=AtlasLine&{minX:number;maxX:number;minY:number;maxY:number};
export function indexAtlasLines(rows:readonly AtlasLine[]){
 const bins=new Map<string,BoundsLine[]>(),wide:BoundsLine[]=[],cell=150;
 for(const row of rows){
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const [x,y] of row.points){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
  const r={...row,minX,minY,maxX,maxY};
  const x0=Math.floor(minX/cell),x1=Math.floor(maxX/cell),y0=Math.floor(minY/cell),y1=Math.floor(maxY/cell);
  if((x1-x0+1)*(y1-y0+1)>64){wide.push(r);continue;}
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){
   const key=x+':'+y,b= bins.get(key);if(b)b.push(r);else bins.set(key,[r]);
  }
 }
 return (b:AtlasBounds)=>{
  const selected=new Set<BoundsLine>(),right=b.x+b.width,bottom=b.y+b.height;
  const consider=(r:BoundsLine)=>{if(r.maxX>=b.x&&r.minX<=right&&r.maxY>=b.y&&r.minY<=bottom)selected.add(r);};
  for(const r of wide)consider(r);
  const x0=Math.floor(b.x/cell),x1=Math.floor(right/cell),y0=Math.floor(b.y/cell),y1=Math.floor(bottom/cell);
  if((x1-x0+1)*(y1-y0+1)>5000){for(const bin of bins.values())for(const r of bin)consider(r);}
  else for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)for(const r of bins.get(x+':'+y)??[])consider(r);
  return [...selected];
 };
}
/** Decode quantized Natural Earth overview linework; this format has no graph IDs. */
export function decodeOverviewTracks(input:unknown):readonly (readonly Point[])[]{
 if(!Array.isArray(input)||input.length<1||input.length>5000)return fail('invalid rail overview');
 let vertices=0;
 return input.map(raw=>{
  if(typeof raw!=='string'||raw.length>350_000)return fail('invalid overview line');
  const line:Point[]=[];
  let offset=0,x=0,y=0;
  function take(){
   let n=0,shift=0;
   while(offset<raw.length){
    const byte=raw.charCodeAt(offset++)-63;
    if(byte<0||byte>63||shift>20)fail('invalid overview coordinate');
    n+=(byte&31)*2**shift;
    if(byte<32)return n%2===1?-(n+1)/2:n/2;
    shift+=5;
   }
   return fail('incomplete overview coordinate');
  }
  while(offset<raw.length){x+=take();y+=take();line.push(coordinates([x/1000,y/1000]));if(++vertices>250_000)fail('overview vertex budget');}
  if(line.length<2)fail('empty overview rail');
  return line;
 });
}
export type ReferenceRailPower=GraphEdge['electrification'];
type ReferenceTrackLine=AtlasLine&{power:ReferenceRailPower};
export function referenceTrackLines(graph:RailGraph):ReferenceTrackLine[]{
 // Deduplicate only opposing render geometry, never the directed graph or its turns.
 const rows=new Map<string,ReferenceTrackLine>();
 for(const e of graph.snapshot().edges){
  if(!supported(e))continue;
  const reverse=e.from>e.to,ordered=reverse?[...e.geometry].reverse():e.geometry;
  const key=e.from===e.to?e.id:JSON.stringify([reverse?e.to:e.from,reverse?e.from:e.to,ordered]);
  const existing=rows.get(key);
  if(existing){if(existing.power!==e.electrification)existing.power='unknown';continue;}
  rows.set(key,{id:e.id,points:e.geometry.map(atlasProject),power:e.electrification});
 }
 return [...rows.values()];
}
export type ReferenceStationLabel={id:string;name:string;at:Point;connections:number};
export function referenceStationLabels(graph:RailGraph):ReferenceStationLabel[]{
 const neighbors=new Map<string,Set<string>>();
 const add=(a:string,b:string)=>{if(a!==b){let ns=neighbors.get(a);if(!ns){ns=new Set();neighbors.set(a,ns);}ns.add(b);}};
 const pack=graph.snapshot();
 for(const e of pack.edges)if(supported(e)){add(e.from,e.to);add(e.to,e.from);}
 return pack.stations.map(s=>{
  const anchors=new Set(s.nodeIds),connected=new Set<string>();
  for(const n of anchors)for(const other of neighbors.get(n)??[])if(!anchors.has(other))connected.add(other);
  return {id:s.id,name:s.name,at:atlasProject(s.coordinates),connections:connected.size};
 });
}
export function stationLabelVisible(label:ReferenceStationLabel,zoom:number){
 return zoom>=.9||(zoom>=.32?label.connections>=2:label.connections>=3);
}
export function decodeReferenceGraph(input:unknown){
 const g=new RailGraph(input), p=g.snapshot();
 if(!p.edges.length||!p.stations.length||!p.turnRules.length)fail('reference graph empty or lacks turns');
 const flags=['SYNTHETIC_NOT_REAL_DATA','PROVISIONAL_CORRIDOR_TOPOLOGY','NOT_SOI_REAL_GEOGRAPHY'];
 for(const row of [...p.nodes,...p.stations,...p.edges]){
  if(row.provenance.qualityFlags.some(x=>flags.includes(x)))fail('fictional graph cannot activate the atlas');
  if('coordinates' in row)coordinates(row.coordinates);
  else for(const point of row.geometry)coordinates(point);
 }
 return g;
}

export async function verifyReferenceGraph(input:unknown){
 const pack=decodeGraphPack(input);
 const {graphSha256,...body}=pack;
 if(await sha256Hex(canonicalJsonBytes(body))!==graphSha256)fail('canonical graph checksum mismatch');
 return decodeReferenceGraph(pack);
}
