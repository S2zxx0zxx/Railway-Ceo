import type {ReferenceRoute} from '../src/rail/map/reference-atlas';

type GraphIdentity={readonly graphSha256:string;readonly regionId:string};
type Candidate={
 readonly id:string;
 readonly stations:readonly {readonly id:string}[];
 readonly route:{readonly edgeIds:readonly string[]};
};
type ServiceKind='passenger'|'freight';

/** A map preview may select an existing service, never create or dispatch one.
 * Graph identity and exact ordered edges are required, including direction.
 * The caller supplies live candidates from the current train's dispatch store. */
export function matchAtlasDispatch<T extends Candidate>(
 atlas:GraphIdentity|null, runtime:GraphIdentity|null,
 from:string, to:string, preview:ReferenceRoute|null,
 services:Readonly<Record<ServiceKind,readonly T[]>>,
):{kind:ServiceKind;template:T}|null{
 if(!atlas||!runtime||atlas.regionId!==runtime.regionId||
    !/^[a-f0-9]{64}$/.test(atlas.graphSha256)||atlas.graphSha256!==runtime.graphSha256||
    !from||!to||from===to||preview?.kind!=='route'||!preview.edges.length)return null;
 let match:{kind:ServiceKind;template:T}|null=null;
 for(const kind of ['passenger','freight'] as const){
  const matches=services[kind].filter(t=>
   t.stations[0]?.id===from&&t.stations.at(-1)?.id===to&&
   t.route.edgeIds.length===preview.edges.length&&t.route.edgeIds.every((id,i)=>id===preview.edges[i].id));
  // Do not silently choose a service if different products share this path.
  if(matches.length>1||(matches.length===1&&match))return null;
  if(matches.length===1)match={kind,template:matches[0]!};
 }
 return match;
}
