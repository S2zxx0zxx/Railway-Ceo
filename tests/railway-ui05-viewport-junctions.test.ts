import { describe, it, expect } from 'vitest';
import { RailGraph } from '../src/rail/graph';
import { RailSpatialIndex, type BBox } from '../src/rail/spatial';
import { visibleJunctionFeatures } from '../src/rail/map/viewport-junctions';
import { edge, pack } from './fixtures/railway-synthetic';

describe('UI-05 viewport junctions', () => {
  const g = new RailGraph(pack({a:[0,0], b:[1,0], c:[0,1], d:[-1,0], e:[0,-1], x:[20,20], y:[21,20], z:[20,21], w:[19,20]}, [
    edge('ab','a','b'),edge('ba','b','a'),edge('ab2','a','b'),edge('ac','a','c'),edge('da','d','a'),edge('ae','a','e'),
    edge('xy','x','y'),edge('xz','x','z'),edge('wx','w','x'),
  ]));
  const index = new RailSpatialIndex(g);
  function reference(b: BBox) {
    return g.snapshot().nodes.filter(n => n.coordinates[0]>=b[0]&&n.coordinates[0]<=b[2]&&n.coordinates[1]>=b[1]&&n.coordinates[1]<=b[3])
      .map(n=>({id:n.id,degree:new Set([...g.outgoing(n.id).map(e=>e.to),...g.incoming(n.id).map(e=>e.from)]).size}))
      .filter(n=>n.degree>=3);
  }
  const bounds: BBox[]=[[-0.1,-0.1,0.1,0.1],[19.9,19.9,20.1,20.1],[-30,-30,30,30],[5,5,10,10],[0,0,0.5,0.5]];
  for(const b of bounds) it('matches full graph scan for viewport '+JSON.stringify(b), () => {
    expect(visibleJunctionFeatures(g,b,index.queryMapLibreFeatures(b,10).edges.features).map(f=>f.properties)).toEqual(reference(b));
  });
  it('does not duplicate junctions for directed or parallel tracks',()=>{
    const b: BBox=[-0.1,-0.1,0.1,0.1];
    expect(visibleJunctionFeatures(g,b,index.queryMapLibreFeatures(b,13).edges.features).map(f=>f.properties)).toEqual([{id:'a',degree:4}]);
  });
});
