import type {Management} from '../../rail/map/projection';

type Template = Pick<Management['templates'][number], 'origin'|'destination'|'route'|'relocationYardId'|'claims'|'stations'>;

/** Physical directed paths, not a count of service patterns or model-specific licences. */
export function stationFootprint(templates:readonly Template[],node:string){
 const paths=new Set<string>(),destinations=new Map<string,string>();
 let longestM=0;
 for(const t of templates){
  if(t.origin!==node||t.destination===node||t.relocationYardId||!t.claims.length||!t.route.edgeIds.length)continue;
  const terminal=t.stations.at(-1);
  if(!terminal||t.route.distanceM<=0)continue;
  paths.add(JSON.stringify(t.route.edgeIds));
  destinations.set(terminal.id,terminal.name);
  longestM=Math.max(longestM,t.route.distanceM);
 }
 return {paths:paths.size,longestM,destinations:[...destinations].sort((a,b)=>a[1].localeCompare(b[1])||a[0].localeCompare(b[0]))};
}
