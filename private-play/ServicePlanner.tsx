import type {Management} from '../src/rail/map/projection';
import {licenceFor} from './licensed-service-options';
import {energyQuantityText} from './train-operations';
import './service-planner.css';

type Template=Management['templates'][number];
const cap=(t:Template)=>t.operatingCapKmh===80;
const calls=(t:Template)=>t.stations.slice(1,-1);
const seconds=(n:number)=>(n>=3600?Math.floor(n/3600)+'h ':'')+Math.floor((n%3600)/60)+'m '+n%60+'s';

// Never stitch a route from points. Only exact, directed siblings can be selected.
export function serviceOptions(selected:Template,eligible:readonly Template[]){
 const edges=selected.route.edgeIds;
 const group=eligible.filter(t=>t.modelId===selected.modelId&&t.origin===selected.origin&&t.destination===selected.destination&&
   t.risks.some(r=>r.id==='service-pattern')&&t.route.edgeIds.length===edges.length&&t.route.edgeIds.every((id,i)=>id===edges[i]));
 const longest=group.reduce((a,b)=>a.stations.length>b.stations.length?a:b,selected);
 const intermediate=calls(longest);
 const chosen=new Set(calls(selected).map(s=>s.id));
 const find=(ids:ReadonlySet<string>,limited:boolean)=>{
   const matches=group.filter(t=>cap(t)===limited&&calls(t).length===ids.size&&calls(t).every(s=>ids.has(s.id)));
   return matches.length===1?matches[0]:undefined;
 };
 const toggle=(id:string)=>{
   const ids=new Set(chosen);
   if(ids.has(id))ids.delete(id);else ids.add(id);
   return find(ids,cap(selected));
 };
 return {intermediate,chosen,limited:cap(selected),find,toggle};
}

export function ServicePlanner({selected,eligible,management,train,disabled,onChange}:{
 selected:Template;eligible:readonly Template[];management:Management;train:Management['rows'][number];
 disabled:boolean;onChange:(t:Template)=>void;
}){
 const registry=management.licensedRoutes;
 const assigned=registry?.assignments.find(a=>a.trainId===train.trainId);
 const previous=assigned&&management.templates.find(t=>t.route.id===assigned.routeId&&t.modelId===selected.modelId);
 const {intermediate,chosen,limited,find,toggle}=serviceOptions(selected,eligible);
 const change=previous&&previous.id!==selected.id?previous:undefined;
 const compare=change??find(new Set(),false);
 const hasOptions=intermediate.length>0&&!!find(new Set(),false);
 if(!hasOptions&&!change)return null;
 const button=(label:string,active:boolean,target?:Template)=>
   <button type="button" disabled={disabled||!target} aria-pressed={active} onClick={()=>{if(target&&!active)onChange(target);}}>{label}</button>;
 const values=(t:Template)=>[
   t.stations.at(-1)?.name??'—',(t.route.distanceM/1000).toLocaleString('en-IN',{maximumFractionDigits:3})+' km',
   t.peakLimitKmh+' km/h',seconds(t.runningS),seconds(t.dwellS),seconds(t.durationS-t.runningS-t.dwellS),seconds(t.durationS),
   String(train.model.model.capacitySeats),management.passengerDemand[t.id]?.toLocaleString('en-IN')??'—',
   t.requirements.map(e=>energyQuantityText(e.unit,e.quantity)).join(' + ')||'—',
   licenceFor(management,t)?'Owned':'Review fee',
 ];
 const before=compare&&compare.id!==selected.id?values(compare):null;
 const after=values(selected);
 return <details className="rc-service-plan">
   <summary>{hasOptions?'Manage stops & speed':'Review reroute'} · {chosen.size?chosen.size+(chosen.size===1?' stop':' stops'):'Direct'}</summary>
   {hasOptions&&<>
     <div role="group" aria-label="Commercial stops">
       {button('Direct',!chosen.size,find(new Set(),limited))}
       {intermediate.map(s=>{
         return <span key={s.id}>{button(s.name,chosen.has(s.id),toggle(s.id))}</span>;
       })}
     </div>
     <div role="group" aria-label="Operating speed">
       {button('Normal limits',!limited,find(chosen,false))}
       {button('80 km/h cap',limited,find(chosen,true))}
     </div>
     <p>Tap a stop here or on the route. Stops add dwell. Through passengers share the same demand pool.</p>
   </>}
   <table><caption>Base plan comparison</caption><thead><tr><th>Measure</th>{before&&<th>{change?'Assigned':'Direct'}</th>}<th>Selected</th></tr></thead>
    <tbody>{['Terminus','Rail distance','Top limit','Moving','Dwell','Turns','Total','Seats','Demand','Energy bound','Licence'].map((label,i)=>
      <tr key={label}><th scope="row">{label}</th>{before&&<td>{before[i]}</td>}<td>{after[i]}</td></tr>)}</tbody>
   </table>
   <p>Actual load, energy reservation and departure time are checked on the ticket.</p>
   {change&&<p>Preparing departure switches the assignment. The old licence stays in your company.</p>}
 </details>;
}
