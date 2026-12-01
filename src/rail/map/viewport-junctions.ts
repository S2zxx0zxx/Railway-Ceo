import type { RailGraph } from '../graph';
import type { BBox } from '../spatial';

type VisibleEdge = Readonly<{properties:Readonly<{from:string;to:string}>}>;

/** Exact junctions in viewport from indexed visible edge endpoints. No national node scan. */
export function visibleJunctionFeatures(graph: RailGraph, bbox: BBox, edges: readonly VisibleEdge[]) {
  const ids = new Set<string>();
  for (const e of edges) {
    ids.add(e.properties.from);
    ids.add(e.properties.to);
  }
  const features = [];
  for (const id of [...ids].sort()) {
    const node = graph.node(id);
    const [lon, lat] = node.coordinates;
    if (lon < bbox[0] || lon > bbox[2] || lat < bbox[1] || lat > bbox[3]) continue;
    const degree = new Set([...graph.outgoing(id).map(e => e.to), ...graph.incoming(id).map(e => e.from)]).size;
    if (degree >= 3) features.push({
      type: 'Feature' as const,
      id,
      geometry: {type: 'Point' as const, coordinates: node.coordinates},
      properties: {id, degree},
    });
  }
  return features;
}
