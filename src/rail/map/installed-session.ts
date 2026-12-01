// C32 host adapter over promoted C05 installer and C04 renderer. The host
// must supply the signed pinned release index and local renderer libraries.
// No remote source, fake region, or production trust root is supplied here.
import {RegionInstallationManager,type PackageArchiveSource} from '../regions/installer';
import type {RegionStorageBackend} from '../regions/storage';
import {decodeTrustedRegionAuthority,decodeSignedRegionPackageEnvelope,verifySignedRegionPackageEnvelope} from '../regions/contracts';
import {decodeC04TileManifest,DEFAULT_UNACQUIRED_BOUNDARY_CONTRACT} from './contracts';
import {registerOfflineProtocols,verifyGraphTilesBundleMatch,type OfflineProtocolRegistrar} from './pmtiles-adapter';
import {RailwayMapRenderer,type RendererOptions} from './renderer';
import {RAILWAY_CEO_STYLE_VERSION} from './style';
import {RailSpatialIndex} from '../spatial';
import type {RailGraph} from '../graph';
import {requireRegionRights} from '../compliance/rights';
type ProtocolDependencies=Parameters<typeof registerOfflineProtocols>;
export type InstalledMapLibraries={maplibregl:ProtocolDependencies[0]&RendererOptions['maplibregl'];Protocol:ProtocolDependencies[1];PMTiles:ProtocolDependencies[2];fonts:NonNullable<ProtocolDependencies[4]>};
const fail=(s:string):never=>{throw Error('C32 region: '+s);};
export async function createInstalledMapHost(backend:RegionStorageBackend,authorityInput:unknown,packages:readonly PackageArchiveSource[]){
 const authority=decodeTrustedRegionAuthority(authorityInput);
 if(!authority.requirePinnedIndex||!authority.requireSignature||!authority.pinnedManifestSha256s?.length||!authority.trustedKeys.some(k=>k.active))fail('signed pinned authority required');
 if(packages.length>1024)fail('package index bound');
 const approved=new Map<string,{source:PackageArchiveSource;envelope:ReturnType<typeof decodeSignedRegionPackageEnvelope>}>();
 for(const source of packages){
  const envelope=decodeSignedRegionPackageEnvelope(source.envelope),verified=await verifySignedRegionPackageEnvelope(envelope,authority);
  if(!verified.ok)fail(verified.reason??'package denied');
  requireRegionRights(envelope.manifestSha256,envelope.manifest);
  if(approved.has(envelope.manifestSha256))fail('duplicate manifest');
  approved.set(envelope.manifestSha256,{source:{envelope,getEntryBytes:p=>source.getEntryBytes(p)},envelope});
 }
 const manager=new RegionInstallationManager({backend,authority,expectedStyleVersion:RAILWAY_CEO_STYLE_VERSION});
 let leased=false,closed=false,operations=0;
 const guard=()=>{if(closed)fail('host disposed');};
 const exclusive=async<T>(fn:()=>Promise<T>)=>{guard();if(leased||operations)fail('region operation in progress');operations++;try{return await fn();}finally{operations--;}};
 const list=()=>exclusive(async()=>{
  const registry=await manager.inspectInstalledRegions();
  return {available:[...approved.values()].map(({envelope:e})=>({manifestSha256:e.manifestSha256,regionId:e.manifest.regionId,version:e.manifest.version,syntheticOnly:e.manifest.syntheticOnly,graphSha256:e.manifest.graphSha256,bytes:e.manifest.totalUncompressedBytes})),installed:registry.versions.map(v=>({versionKey:v.versionKey,regionId:v.regionId,version:v.version,syntheticOnly:v.syntheticOnly,graphSha256:v.graphSha256,corrupted:v.corrupted,approved:approved.has(v.packageManifestSha256),active:registry.regions.some(r=>r.activeVersionKey===v.versionKey)}))};
 });
 const install=(hash:string)=>exclusive(async()=>{const p=approved.get(hash)??fail('unapproved manifest');return manager.installPackage(p.source,{activateImmediately:true,allowUnknownQuota:false});});
 const installForGraph=(hash:string,graph:RailGraph)=>exclusive(async()=>{const p=approved.get(hash)??fail('unapproved manifest');const m=p.envelope.manifest;if(m.syntheticOnly||m.regionId!==graph.regionId||m.graphSha256!==graph.graphSha256)fail('package does not match current production graph');const active=(await manager.inspectActiveVersions()).get(graph.regionId);if(active&&active.packageManifestSha256!==hash)fail('active region replacement requires approved save migration');return manager.installPackage(p.source,{activateImmediately:true,allowUnknownQuota:false});});
 const remove=(key:string)=>exclusive(()=>manager.removeUnusedVersion(key));
 const recover=()=>exclusive(()=>manager.recoverInstallations());
 async function open(graph:RailGraph,container:HTMLElement,libraries:InstalledMapLibraries,onInteraction?:RendererOptions['onInteraction']){
  guard();if(leased||operations)fail('region operation in progress');
  leased=true;let renderer:RailwayMapRenderer|undefined,protocol:OfflineProtocolRegistrar|undefined,key:string|undefined;
  const ref='c32-map:'+crypto.randomUUID();
  try{
   const active=(await manager.inspectActiveVersions()).get(graph.regionId)??fail('region not installed');
   const p=approved.get(active.packageManifestSha256)??fail('installed manifest not in trusted index');
   if(active.corrupted||active.graphSha256!==graph.graphSha256||active.syntheticOnly!==p.envelope.manifest.syntheticOnly)fail('installed graph or scope mismatch');
   await manager.pinVersionReference(active.versionKey,'activeRoutes',ref);key=active.versionKey;
   const stored=await manager.openVersionArtifacts(key),manifest=p.envelope.manifest,tile=decodeC04TileManifest(stored.tileManifest);
   if(stored.graph.graphSha256!==graph.graphSha256||JSON.stringify(stored.graph.snapshot())!==JSON.stringify(graph.snapshot()))fail('runtime graph mismatch');
   const match=verifyGraphTilesBundleMatch(graph,stored.regionManifest,tile,RAILWAY_CEO_STYLE_VERSION,{expectedGraphSha256:manifest.graphSha256,expectedPmtilesSha256:manifest.tilesSha256});
   if(!match.ok)fail(match.reason);
   protocol=registerOfflineProtocols(libraries.maplibregl,libraries.Protocol,libraries.PMTiles,new Map([[active.pmtilesArchiveId,stored.pmtilesSource]]),libraries.fonts);
   renderer=new RailwayMapRenderer({container,maplibregl:libraries.maplibregl,graph,spatialIndex:new RailSpatialIndex(graph),regionManifest:stored.regionManifest,tileManifest:tile,pmtilesSourceUrl:manifest.styleUrls.pmtilesSourceUrl,spriteUrl:manifest.styleUrls.spriteUrl,glyphsUrl:manifest.styleUrls.glyphsUrl,allowedArchiveIds:[active.pmtilesArchiveId],boundaryContract:DEFAULT_UNACQUIRED_BOUNDARY_CONTRACT,expectedGraphSha256:manifest.graphSha256,expectedPmtilesSha256:manifest.tilesSha256,onInteraction});
   if(await renderer.waitUntilReady()!=='READY')fail(renderer.statusReason);
   const instance=renderer;let disposed=false;
   return Object.freeze({renderer:instance,versionKey:key,syntheticOnly:active.syntheticOnly,
    setBasemapPreset(preset:Parameters<RailwayMapRenderer['setBasemapPreset']>[0]){
      if(disposed)fail('map session disposed');
      return instance.setBasemapPreset(preset);
    },async dispose(){if(disposed)return;disposed=true;try{instance.dispose();}finally{try{protocol?.dispose();}finally{try{await manager.unpinVersionReference(key!,'activeRoutes',ref);}finally{leased=false;}}}}});
  }catch(e){try{renderer?.dispose();}finally{try{protocol?.dispose();}finally{try{if(key)await manager.unpinVersionReference(key,'activeRoutes',ref);}finally{leased=false;}}}throw e;}
 }
 return Object.freeze({list,install,installForGraph,remove,recover,open,async close(){guard();if(leased||operations)fail('dispose map or region operation first');closed=true;await backend.close();}});
}
