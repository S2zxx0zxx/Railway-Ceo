import type {RailGraph} from '../graph';
import type {RollingStockCatalog} from '../catalog';
import {bearingDeg,polylineCumulativeDistances,buildRouteGeometryProfile} from '../geometry';
import {validateLicensedDescriptor} from '../dispatch/route-book';
import type {CompanyRouteOverlay,CompanyYardOverlay} from './contracts';
import {projectMapTrain,type Management} from './projection';
import type {Coord} from '../../domain/models';

/** Read-only presentation DTO. Unknown trip/heading values stay null, not invented. */
export type GameplayDisplayTrain=Readonly<{trainId:string;tripId:string|null;planId:string|null;status:string;coordinates:Coord;headingDeg:number|null;routeProgress:number|null;speedMmPerS:number}>;
export function gameplayDisplayTrains(graph:RailGraph,rows:Management['rows']):readonly GameplayDisplayTrain[]{
 return rows.map(row=>{
  const position=projectMapTrain(graph,row),motion=row.trip?.motion;
  let headingDeg:number|null=null;
  if(motion?.edgeId){
   const edge=graph.edge(motion.edgeId),g=edge.geometry,lengths=polylineCumulativeDistances(g);
   const target=motion.edgeDistanceM/edge.lengthM*lengths.totalGeomM;
   const idx=lengths.cumulativeGeomM.findIndex((d,i)=>i>0&&d>=target);
   const end=idx>0?idx:g.length-1;headingDeg=bearingDeg(g[end-1],g[end]);
  }
  return Object.freeze({trainId:row.trainId,tripId:row.tripId??null,planId:motion?.planId??null,status:row.state,coordinates:position.coordinates,headingDeg,
   routeProgress:motion&&row.trip&&row.trip.distanceM>0?motion.distanceM/row.trip.distanceM:null,speedMmPerS:position.speedMmPerS});
 });
}
export async function gameplayCompanyOverlays(graph:RailGraph,catalog:RollingStockCatalog,management:Management){
 const routes:CompanyRouteOverlay[]=[];
 for(const descriptor of management.licensedRoutes?.routes??[]){
  const d=await validateLicensedDescriptor(graph,catalog,descriptor),profile=buildRouteGeometryProfile(graph,d.route);
  routes.push({routeId:d.routeId,name:d.settings.name,colorHex:d.settings.color,edgeIds:profile.spans.map(s=>s.edgeId),coordinates:profile.spans.flatMap((s,i)=>i?s.geometry.slice(1):s.geometry)});
 }
 const yards:CompanyYardOverlay[]=management.yards.filter(y=>y.owned).map(y=>({yardId:y.id,baseId:y.base.id,stationId:y.base.stationId,name:y.stationName,coordinates:graph.node(y.nodeId).coordinates}));
 return {routes,yards};
}
