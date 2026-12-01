import * as maplibreModule from 'maplibre-gl';
import {PMTiles,Protocol} from 'pmtiles';
import {createRoot} from 'react-dom/client';
import React from 'react';
import {BasemapPresetSelector} from '../../../src/ui/railway/BasemapPresetSelector';
import {RailGraph} from '../../../src/rail/graph';
import {RailSpatialIndex} from '../../../src/rail/spatial';
import {RailwayMapRenderer} from '../../../src/rail/map/renderer';
import {registerOfflineProtocols} from '../../../src/rail/map/pmtiles-adapter';
import {decodeC04TileManifest} from '../../../src/rail/map/contracts';
import {VerifiedInstalledPMTilesSource} from '../../../src/rail/regions/pmtiles-range-source';
import {PMTILES_INTEGRITY_BLOCK_BYTES,sha256Hex} from '../../../src/rail/regions/contracts';

const lib=maplibreModule;
const w=window as any;
async function bytes(path:string){const res=await fetch(path);if(!res.ok)throw Error('missing '+path);return new Uint8Array(await res.arrayBuffer());}
async function boot(){
 lib.setWorkerUrl(new URL('./worker.js',location.href).href);
 const b=JSON.parse(new TextDecoder().decode(await bytes('./bundle.json')));
 const tile=decodeC04TileManifest(b.tileBuildManifest),graph=new RailGraph(b.graphPack);
 const archive=await bytes('./fixture.pmtiles');
 if(await sha256Hex(archive)!==tile.pmtilesSha256)throw Error('archive digest mismatch');
 const blockHashes=[];for(let i=0;i<archive.length;i+=PMTILES_INTEGRITY_BLOCK_BYTES)
  blockHashes.push(await sha256Hex(archive.subarray(i,i+PMTILES_INTEGRITY_BLOCK_BYTES)));
 // Memory backing for synthetic browser QA only; actual MAP-06 integrity source executes.
 const source=new VerifiedInstalledPMTilesSource({versionKey:'map07-qa',archiveId:'map07-qa',committedKey:'fixture',
  backend:{committedStat:async()=>({exists:true,byteLength:archive.length}),readCommittedRange:async(_key:string,o:number,n:number)=>archive.slice(o,o+n)} as any,
  expectedByteLength:archive.length,expectedSha256:tile.pmtilesSha256,blockSha256s:blockHashes});
 if(!(await source.verifyIntegrity()).ok)throw Error('range integrity failed');
 const ranges=new Map();
 for(const font of ['Inter Regular','Inter SemiBold'])ranges.set(font+'/0-255.pbf',await bytes('./assets/fonts/'+font+'/0-255.pbf'));
 const registrar=registerOfflineProtocols(lib,Protocol as any,PMTiles as any,new Map([['map07-qa',source]]),{
  ranges,fallbackEmptyRange:await bytes('./assets/fonts/_empty/0-255.pbf'),strictMissingRanges:true});
 let missingDenied=false;
 try{await registrar.loadOfflineFont({url:'offlinefont://Inter%20Regular/256-511.pbf'});}catch{missingDenied=true;}
 if(!missingDenied)throw Error('missing font was accepted');
 const errors:string[]=[],events:string[]=[];
 let map:any;
 const renderer=new RailwayMapRenderer({container:document.querySelector('#map')!,maplibregl:{Map:function(opts:any){map=new lib.Map(opts);return map;} as any},
  graph,spatialIndex:new RailSpatialIndex(graph),regionManifest:b.regionManifest,tileManifest:tile,
  pmtilesSourceUrl:'pmtiles://map07-qa',spriteUrl:location.origin+'/assets/sprites/railway-sprites',
  glyphsUrl:'offlinefont://{fontstack}/{range}.pbf',allowedOrigin:location.origin,allowedArchiveIds:registrar.registeredArchiveIds,
  expectedGraphSha256:graph.graphSha256,expectedPmtilesSha256:tile.pmtilesSha256,
  onInteraction:e=>{events.push(e.type);if(e.type==='tile_error')errors.push(e.reason);}});
 if(await renderer.waitUntilReady()!=='READY')throw Error(renderer.statusReason);
 const pack=graph.snapshot(),edge=pack.edges[0],station=pack.stations[0];
 renderer.setCompanyRoutes([{routeId:'fixture-route',name:'Fixture route',colorHex:'#059669',edgeIds:[edge.id],coordinates:edge.geometry}]);
 renderer.selectRoute('fixture-route');renderer.selectStation(station.id);
 renderer.setLayerGroupVisibility('places',true);
 let switchMetrics:unknown=null;
 const root=createRoot(document.querySelector('#selector')!);root.render(React.createElement(BasemapPresetSelector,{renderer,onSwitch:metrics=>{switchMetrics=metrics;}}));
 const idle=()=>new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('map idle timeout')),15000);map.once('idle',()=>{clearTimeout(timer);resolve();});map.triggerRepaint();});
 const snapshot=()=>JSON.stringify({follow:renderer.followingTrainId,center:map.getCenter().toArray(),zoom:map.getZoom(),bearing:map.getBearing(),pitch:map.getPitch(),
  graph:graph.graphSha256,station:renderer.selectedStationId,route:renderer.selectedRouteId,train:renderer.selectedTrainId,
  overlays:Object.fromEntries(Object.entries(map.getStyle().sources).filter(([k])=>k.startsWith('c03-'))),
  layouts:map.getStyle().layers.filter((l:any)=>l.id.startsWith('c03-')||l.id.startsWith('basemap-')).map((l:any)=>[l.id,l.layout?.visibility??'visible'])});
 const frames=async(n:number)=>{const values:number[]=[];let last=performance.now();for(let i=0;i<n;i++){const now=await new Promise<number>(r=>requestAnimationFrame(r));values.push(now-last);last=now;}return values;};
 w.map07={ready:true,errors,events,missingDenied,archiveSha256:tile.pmtilesSha256,graphSha256:graph.graphSha256,
  async zoom(z:number){renderer.resize();map.jumpTo({zoom:z,bearing:12,pitch:15});await idle();},
  snapshot,preset:()=>renderer.basemapPreset,metrics:()=>switchMetrics,async settle(){await idle();},async switchTo(p:'standard'|'railway-focus'){const before=snapshot();const t=performance.now();const m=renderer.setBasemapPreset(p);await idle();const elapsedMs=performance.now()-t;if(snapshot()!==before)throw Error('camera/overlay parity failed');return {...m,settledMs:elapsedMs};},
  async frames(n:number){return frames(n);},telemetry:()=>source.getTelemetry(),
  rendered:()=>({rail:map.queryRenderedFeatures({layers:['c03-civilian-rail-core']}).length,stations:map.queryRenderedFeatures({layers:['c03-station-markers']}).length,context:map.queryRenderedFeatures({layers:['basemap-rail-pmtiles-context']}).length,land:map.queryRenderedFeatures({layers:['basemap-landuse-forest','basemap-landuse-park','basemap-landuse-urban']}).length,water:map.queryRenderedFeatures({layers:['basemap-water','basemap-waterway-river','basemap-waterway-stream']}).length,roads:map.queryRenderedFeatures({layers:['basemap-roads-major','basemap-roads-local']}).length,places:map.queryRenderedFeatures({layers:['basemap-place-city','basemap-place-town','basemap-place-village']}).length}),
  memory:()=> (performance as any).memory?.usedJSHeapSize??null,
  attribution:()=>document.querySelector('.maplibregl-ctrl-attrib')?.textContent??''};
}
boot().catch(e=>{w.map07={error:String(e)};console.error(e);});
