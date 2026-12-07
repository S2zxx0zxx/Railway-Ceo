import type {Management} from '../src/rail/map/projection';

type Template = Management['templates'][number];
type Registry = Pick<Management,'templates'|'licensedRoutes'>;

// Finance, timetable and grid fixtures exercise the sponsored service, not
// whichever independently licensed alternative happens to sort first.
export function openingPassengerReturn(m:Registry,out:Template):Template {
 const licensed = new Set(m.licensedRoutes?.routes.map(x=>x.routeId));
 if(!licensed.has(out.route.id))throw Error('Opening passenger service has no licence');
 const choices=m.templates.filter(t=>t.origin===out.destination&&t.destination===out.origin&&
    t.modelId===out.modelId&&!t.relocationYardId&&licensed.has(t.route.id)&&
    t.claims.some(c=>c.pricing.kind==='passenger'));
 if(choices.length!==1)throw Error('Expected exactly one sponsored reciprocal passenger service; got '+choices.length);
 return choices[0];
}
