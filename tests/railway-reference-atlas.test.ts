import {createElement} from 'react';
import {matchAtlasDispatch} from '../private-play/atlas-dispatch';
import {renderToStaticMarkup} from 'react-dom/server';
import {AtlasBackdrop,AtlasTrackLegend} from '../private-play/ReferenceAtlas';
import {frameIndia} from '../private-play/camera-model.mjs';
import {createHash} from 'node:crypto';
import {describe, expect, it} from 'vitest';
import {RailGraph} from '../src/rail/graph';
import {
 atlasProject,atlasScaleBar,atlasStroke,decodeAtlasAdmin,decodeAtlasManifest,decodeOverviewTracks,decodeReferenceGraph,findAtlasRoute,
 indexAtlasLines,matchAtlasStations,readPinnedAtlasJson,referenceTrackLines,referenceStationLabels,stationLabelVisible,verifyReferenceGraph,
} from '../src/rail/map/reference-atlas';

const prov={sourceUrl:'urn:railway:atlas-fixture',sourceId:'atlas-fixture',sourceVersion:'1',license:'test-only',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']};
const regionId='test-atlas';
const a=[86,23],bend=[86.06,23.065],b=[86.1,23.1],c=[86.2,23.1],d=[86,23.2],f=[86.2,23];
const node=(id:string,coordinates:number[])=>({id,coordinates,regionId,provenance:prov});
const station=(id:string,name:string,coordinates:number[],nodeIds:string[])=>({id,name,coordinates,regionId,nodeIds,provenance:prov});
const edge=(id:string,from:string,to:string,geometry:number[][],lengthM:number)=>({id,from,to,geometry,lengthM,gaugeMm:null,electrification:'unknown',voltageV:null,frequencyHz:null,maxSpeedKmh:null,active:true,access:'allowed',provenance:prov});
const turn=(incoming:string,outgoing:string,permitted:boolean)=>({incoming,outgoing,permitted,penaltyS:0,reversal:false});
function fixture(){return structuredClone({schemaVersion:1,regionId,graphSha256:'f'.repeat(64),
 nodes:[node('a',a),node('b',b),node('c',c),node('d',d),node('f',f),node('coincident-but-separate',b)],
 stations:[station('from','Ālpha Junction',a,['a']),station('via','Beta Junction',b,['b']),station('to','Gamma',c,['c']),station('cross','Crossing',f,['f']),station('not-connected','Other Beta',b,['coincident-but-separate'])],
 edges:[edge('curve','a','b',[a,bend,b],160),edge('curve-reverse','b','a',[b,bend,a],160),edge('short-denied','a','b',[a,b],100),edge('branch','b','c',[b,c],110),edge('overpass','d','f',[d,b,f],210)],
 turnRules:[turn('curve','branch',true),turn('short-denied','branch',false)]});}
const build=()=>new RailGraph(fixture());
const pin='b'.repeat(64);
const manifest=()=>({schema:1,scope:'REVIEWED_CIVILIAN_REFERENCE_ONLY',rail:{sha256:pin,bytes:100,date:'2026-12-01',sourceUrl:'https://download.geofabrik.de/asia/india.html'},admin:{sha256:pin,bytes:500,source:'Survey of India',edition:'reviewed test edition'}});
const admin=()=>({units:Array.from({length:36},(_,i)=>({id:'test-'+i,name:'Unit '+i,label:a,capitals:[{name:'Test Seat '+i,coordinates:a}],lines:[[a,b,c,a]]}))});

describe('private reference atlas',()=>{
 it('reports a rounded map scale that responds to actual latitude and zoom',()=>{
   const equator=atlasProject([80,0])[1];
   const overview=atlasScaleBar(equator,.11)!,local=atlasScaleBar(equator,1.7)!;
   expect(overview.metres).toBeGreaterThan(local.metres);
   expect(local.px).toBeLessThanOrEqual(88.01);
   expect(atlasScaleBar(atlasProject([80,60])[1],1.7)!.metres).toBeLessThan(local.metres);
   expect(atlasScaleBar(equator,0)).toBeNull();
 });
 it('traces curved source coordinates and explicit directed turns, not the cheaper denied line',()=>{
   const r=findAtlasRoute(build(),'from','to');
   expect(r.kind).toBe('route');
   if(r.kind!=='route')return;
   expect(r.edges.map(e=>e.id)).toEqual(['curve','branch']);
   expect(r.edges[0].geometry[1]).toEqual(bend);
   expect(r.distanceM).toBe(270);
 });
 it('never promotes crossings, coincident nodes, missing turns, or reverse assumptions into connections',()=>{
   const raw=fixture();
   const graph=new RailGraph(raw);
   expect(findAtlasRoute(graph,'from','cross').kind).toBe('disconnected');
   expect(findAtlasRoute(graph,'from','not-connected').kind).toBe('disconnected');
   expect(findAtlasRoute(graph,'to','from').kind).toBe('disconnected');
   raw.turnRules=[];expect(findAtlasRoute(new RailGraph(raw),'from','to').kind).toBe('disconnected');
 });
 it('excludes inactive or unknown-access edges from reference routes',()=>{
   const raw=fixture();raw.edges[0].access='unknown';
   expect(findAtlasRoute(new RailGraph(raw),'from','to').kind).toBe('disconnected');
   raw.edges[0].access='allowed';raw.edges[0].active=false;
   expect(findAtlasRoute(new RailGraph(raw),'from','to').kind).toBe('disconnected');
 });
 it('distinguishes route budget exhaustion, same-node and disconnection',()=>{
   const graph=build();
   expect(findAtlasRoute(graph,'from','to',0).kind).toBe('budget');
   expect(findAtlasRoute(graph,'from','from')).toEqual({kind:'route',edges:[],distanceM:0});
 });
 it('finds typed station matches without aliasing city or geometry identity',()=>{
   const stations=build().snapshot().stations;
   expect(matchAtlasStations(stations,'alpha').map(s=>s.id)).toEqual(['from']);
   expect(matchAtlasStations(stations,'beta').map(s=>s.id)).toEqual(['via','not-connected']);
   expect(matchAtlasStations(stations,'')).toEqual([]);
 });
 it('deduplicates render twins only and selects geometry in the viewport',()=>{
   const graph=build(),lines=referenceTrackLines(graph);
   expect(lines).toHaveLength(4);
   expect(graph.edgeCount).toBe(5);
   const query=indexAtlasLines(lines);
   expect(query({x:605,y:85,width:6,height:15}).map(e=>e.id)).toContain('curve');
   expect(query({x:0,y:0,width:10,height:10})).toEqual([]);
   expect(atlasStroke([a,bend,b].map(x=>atlasProject([x[0],x[1]])))).toMatch(/M.*L.*L/);
 });
 it('expands reviewed station names by topology and zoom without making coincident stops junctions',()=>{
   const labels=referenceStationLabels(build());
   const expected=(z:number)=>labels.filter(s=>stationLabelVisible(s,z)).map(s=>s.id);
   expect(expected(.11)).toEqual([]);
   expect(expected(.4)).toEqual(['via']);
   expect(expected(1)).toEqual(['cross','from','not-connected','to','via']);
   expect(labels.find(s=>s.id==='not-connected')?.connections).toBe(0);
 });
 it('uses recorded electrification and treats conflicting mirrored metadata as unknown',()=>{
   const raw=fixture();
   raw.edges[0].electrification='yes';raw.edges[1].electrification='no';raw.edges[3].electrification='no';
   let rows=referenceTrackLines(new RailGraph(raw));
   expect(rows.find(r=>r.id==='curve')?.power).toBe('unknown');
   expect(rows.find(r=>r.id==='branch')?.power).toBe('no');
   raw.edges[1].electrification='yes';
   rows=referenceTrackLines(new RailGraph(raw));
   expect(rows.find(r=>r.id==='curve')?.power).toBe('yes');
 });
 it('renders the reviewed rail layer with named detail and no browse markers',()=>{
   const raw=fixture();raw.edges[0].electrification='yes';raw.edges[1].electrification='yes';raw.edges[3].electrification='no';
   const graph=new RailGraph(raw),official=decodeAtlasAdmin(admin());
   const markup=(showStationNames:boolean,zoom=1)=>renderToStaticMarkup(createElement(AtlasBackdrop,{
    atlas:{graph,admin:official,date:'2026-12-01',edition:'test'},
    bounds:{x:470,y:-90,width:380,height:420},zoom,showCities:false,showAdmin:true,showTracks:true,showPreview:false,
    route:null,selected:[],showStationNames,markerPoints:[],
   }));
   const close=markup(true);
   expect(close).toContain('data-atlas-rail="yes"');
   expect(close).toContain('data-atlas-rail="no"');
   expect(close).toContain('data-atlas-admin="test-0"');
   expect(close).toContain('fill-rule="evenodd"');
   expect(close).toContain('data-atlas-label="station"');
   expect(close).not.toContain('<circle');
   expect(markup(false)).not.toContain('data-atlas-label="station"');
   expect(markup(true,.12)).not.toContain('data-atlas-label="station"');
   expect(renderToStaticMarkup(createElement(AtlasTrackLegend,{graph}))).toContain('Power not recorded');
 });
 it('keeps the opening atlas sparse on narrow and wide phones',()=>{
   for(const viewport of [{w:320,h:640},{w:390,h:844},{w:430,h:932},{w:800,h:366}]){
    const {x,y,zoom}=frameIndia(viewport),width=viewport.w/zoom,height=viewport.h/zoom;
    const html=renderToStaticMarkup(createElement(AtlasBackdrop,{
     atlas:null,bounds:{x:x-width/2,y:y-height/2,width,height},zoom,
     showCities:true,showAdmin:true,showTracks:false,showPreview:false,showStationNames:true,
     route:null,selected:[],markerPoints:[],
    }));
    expect(html).toContain('data-atlas-label-tier="national"');
    expect(html.match(/data-atlas-label="city"/g)?.length).toBeGreaterThanOrEqual(6);
    expect(html.match(/data-atlas-label="city"/g)?.length).toBeLessThanOrEqual(7);
    expect(html).not.toMatch(/data-atlas-label="(?:station|capital|unit)"/);
   }
 });
 it('rejects fixture or provisional geometry as a real reference pack',()=>{
   expect(()=>decodeReferenceGraph(fixture())).toThrow('fictional graph');
   const raw=fixture();raw.nodes[0].provenance.qualityFlags=['PROVISIONAL_CORRIDOR_TOPOLOGY'];
   expect(()=>decodeReferenceGraph(raw)).toThrow('fictional graph');
 });
 it('rejects a canonical graph identity mismatch independently of envelope bytes',async()=>{
   await expect(verifyReferenceGraph(fixture())).rejects.toThrow('canonical graph checksum');
 });
 it('requires official provenance, pinned content and known source',()=>{
   expect(decodeAtlasManifest(manifest()).rail.date).toBe('2026-12-01');
   const m=manifest();m.admin.source='Unknown map';expect(()=>decodeAtlasManifest(m)).toThrow();
   m.admin=manifest().admin;m.rail.sourceUrl='https://download.geofabrik.de.evil.invalid/foo';expect(()=>decodeAtlasManifest(m)).toThrow();
 });
 it('checks complete administrative coverage and valid geometry',()=>{
   expect(decodeAtlasAdmin(admin())).toHaveLength(36);
   const raw=admin();raw.units[1].id=raw.units[0].id;
   expect(()=>decodeAtlasAdmin(raw)).toThrow('duplicate');
   const line=admin();line.units[1].lines=[[a,b,c,d]];
   expect(()=>decodeAtlasAdmin(line)).toThrow('unclosed');
   expect(()=>decodeAtlasAdmin({units:[]})).toThrow('36');
 });
 it('rejects over-limit, mismatched length and tampered offline asset bytes',async()=>{
   const origin=new URL('https://example.test/map.json'),body='{"real":false}';
   const b=Buffer.from(body),sha256=createHash('sha256').update(b).digest('hex');
   const fetcher=async()=>new Response(body);
   await expect(readPinnedAtlasJson(origin,{sha256,bytes:b.length},100,fetcher)).resolves.toEqual({real:false});
   await expect(readPinnedAtlasJson(origin,{sha256:pin,bytes:b.length},100,fetcher)).rejects.toThrow('checksum');
   await expect(readPinnedAtlasJson(origin,{sha256,bytes:3},100,fetcher)).rejects.toThrow('byte count');
   await expect(readPinnedAtlasJson(origin,{sha256},5,fetcher)).rejects.toThrow('byte budget');
 });
});

describe('bundled public orientation layers',()=>{
 it('includes the named, source-pinned settlements and seats for each of the 36 units',async()=>{
   const {default:places}=await import('../private-play/india-atlas-places.json');
   const {seats}=await import('../private-play/india-atlas-seats');
   expect(places).toHaveLength(214);
   expect(new Set(places.map(p=>p[0])).size).toBe(214);
   expect(new Set(seats.map(([name])=>name)).size).toBe(36);
   const names=new Set(places.map(p=>p[1]));
   for(const [,alias] of seats)expect(names.has(alias)).toBe(true);
 });
 it('keeps the cartographic rail pieces as geometry only, never topology',async()=>{
   const {default:packed}=await import('../private-play/india-atlas-overview-rails.json');
   const overview=decodeOverviewTracks(packed);
   expect(overview).toHaveLength(466);
   expect(overview.reduce((n,line)=>n+line.length,0)).toBe(14289);
   expect(overview.some(line=>line.length>20)).toBe(true);
   expect(overview.every(line=>line.length>=2&&line.every(p=>p.length===2&&p.every(Number.isFinite)))).toBe(true);
   expect(()=>decodeReferenceGraph(overview)).toThrow();
   expect(()=>decodeOverviewTracks(['~'])).toThrow();
 });
});

describe('atlas and runtime dispatch handoff',()=>{
 const selected={id:'live-service',stations:[{id:'from'},{id:'to'}],route:{edgeIds:['curve','branch']}};
 const none={passenger:[],freight:[]};
 const identity={regionId,graphSha256:'f'.repeat(64)};
 const check=(
  passenger:typeof selected[],freight:typeof selected[]=[],runtime=identity,from='from',to='to',
 )=>matchAtlasDispatch(identity,runtime,from,to,findAtlasRoute(build(),from,to),{passenger,freight});
 it('returns the exact eligible runtime service and cannot grant a new one',()=>{
   expect(check([selected])).toEqual({kind:'passenger',template:selected});
   expect(check([], [selected])).toEqual({kind:'freight',template:selected});
   expect(check([])).toBeNull();
   expect(matchAtlasDispatch(null,identity,'from','to',findAtlasRoute(build(),'from','to'),none)).toBeNull();
 });
 it('fails closed for differing graph hashes, regions, station directions and edge order',()=>{
   expect(check([selected],[],{...identity,graphSha256:'e'.repeat(64)})).toBeNull();
   expect(check([selected],[],{...identity,regionId:'other'})).toBeNull();
   expect(check([selected],[],identity,'to','from')).toBeNull();
   expect(check([{...selected,route:{edgeIds:['branch','curve']}}])).toBeNull();
   expect(check([{...selected,stations:[{id:'from'},{id:'via'}]}])).toBeNull();
   expect(check([{...selected,route:{edgeIds:['short-denied','branch']}}])).toBeNull();
 });
 it('does not choose between services with identical geometry',()=>{
   expect(check([selected,{...selected,id:'second'}])).toBeNull();
   expect(check([selected],[{...selected,id:'freight'}])).toBeNull();
 });
});
