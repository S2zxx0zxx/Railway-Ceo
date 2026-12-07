import type {Management} from '../src/rail/map/projection';

type Template=Management['templates'][number];
type LicenceView=Pick<Management,'licensedRoutes'|'templates'>;
export type ServiceKind='passenger'|'freight';

export function licensedReturns(view:LicenceView,out:Template,kind?:ServiceKind){
 const licences=new Set(view.licensedRoutes?.routes.map(r=>r.routeId));
 if(out.relocationYardId||!licences.has(out.route.id)||out.claims.length===0)return [];
 return view.templates.filter(t=>t.id!==out.id&&!t.relocationYardId
  &&t.origin===out.destination&&t.destination===out.origin&&t.modelId===out.modelId
  &&licences.has(t.route.id)&&t.claims.some(c=>(!kind||c.pricing.kind===kind)
    &&out.claims.some(o=>o.pricing.kind===c.pricing.kind)));
}

export function serviceRouteLabel(t:Template|undefined){
 if(!t)return 'Route not available in this save';
 const line=t.risks.find(r=>r.id==='batch01-line-label')?.reason;
 return [t.stations.map(s=>s.name).join(' → '),line,(t.route.distanceM/1000).toLocaleString('en-IN',{maximumFractionDigits:3})+' km']
  .filter(Boolean).join(' · ');
}
