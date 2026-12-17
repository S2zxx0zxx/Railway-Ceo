import type {Management} from '../src/rail/map/projection';

type Template=Management['templates'][number];
type LicenceView=Pick<Management,'licensedRoutes'|'templates'>;
export type ServiceKind='passenger'|'freight';

export function licenceFor(view:Pick<Management,'licensedRoutes'>,t:Template){
 return view.licensedRoutes?.routes.find(r=>r.routeId===t.route.id&&
   r.catalogReference.modelId===t.modelId&&r.settings.serviceId===t.serviceId);
}
export function licensedReturns(view:LicenceView,out:Template,kind?:ServiceKind){
 if(out.relocationYardId||!licenceFor(view,out)||out.claims.length===0)return [];
 return view.templates.filter(t=>t.id!==out.id&&!t.relocationYardId
  &&t.origin===out.destination&&t.destination===out.origin&&t.modelId===out.modelId
  &&licenceFor(view,t)&&t.claims.some(c=>(!kind||c.pricing.kind===kind)
    &&out.claims.some(o=>o.pricing.kind===c.pricing.kind)));
}

export function serviceRouteLabel(t:Template|undefined){
 if(!t)return 'Route not available in this save';
 const line=t.risks?.find(r=>r.id==='batch01-line-label')?.reason;
 const pattern=t.risks?.find(r=>r.id==='service-pattern')?.reason;
 return [t.stations.map(s=>s.name).join(' → '),line,pattern,(t.route.distanceM/1000).toLocaleString('en-IN',{maximumFractionDigits:3})+' km']
  .filter(Boolean).join(' · ');
}

export function recurringRerouteBlocked(view:Pick<Management,'licensedRoutes'|'commercialSeries'>,trainId:string,t:Template){
 const previous=view.licensedRoutes?.assignments.find(a=>a.trainId===trainId);
 return !!previous&&previous.routeId!==t.route.id&&view.commercialSeries.some(s=>s.trainId===trainId&&s.status==='running');
}
