import { describe, expect, it } from 'vitest';
import { RailGraph } from '../src/rail/graph';
import { validateRouteSnapshot } from '../src/rail/quotes';
import { findRoute, findRouteAlternatives } from '../src/rail/routing';
import { fixture, request } from './railway-r09.cases';

const diesel = {
  id: 'p', traction: 'diesel', gaugesMm: [1676], voltagesV: [], frequenciesHz: [],
  maxSpeedKmh: 100, rangeM: 1000, massKg: 50000,
};

function withDeadEnd(reverseOrder = false) {
  const pack = fixture();
  pack.edges = pack.edges.filter(edge => ['ab', 'bd', 'ac'].includes(edge.id));
  pack.turnRules = pack.turnRules.filter(turn => turn.incoming === 'ab' && turn.outgoing === 'bd');
  // a→c is traversable, but c has no outgoing link and is not the destination.
  // a→b→d reaches the final station, also on a directed sink.
  if (reverseOrder) pack.edges.reverse();
  return new RailGraph(pack);
}

describe('RC-07 bounded pathfinding with directed dead ends', () => {
  it('fits a two-edge route in three labels without reserving one for a dead end', async () => {
    const graph = withDeadEnd();
    const query = await request({ maxLabels: 3 }, diesel);
    const result = await findRoute(graph, query);
    if (!result.ok) throw Error(JSON.stringify(result));
    expect(result.route.edgeIds).toEqual(['ab', 'bd']);
    expect(result.route.distanceM).toBe(200);
    expect(result.stopAnchors).toEqual(['a', 'd']);
    expect(await validateRouteSnapshot(graph, query, result)).toEqual(result);
    expect(await findRoute(withDeadEnd(true), query)).toEqual(result);
  });

  it('still charges for considered edges and respects hard label and work limits', async () => {
    const graph = withDeadEnd();
    expect(await findRoute(graph, await request({ maxLabels: 2 }, diesel))).toMatchObject({
      ok: false, code: 'SEARCH_LIMIT', reason: 'LABEL_LIMIT',
    });
    expect(await findRoute(graph, await request({ maxWork: 3 }, diesel))).toMatchObject({
      ok: false, code: 'SEARCH_LIMIT', reason: 'WORK_LIMIT',
    });
  });

  it('does not spend a label on an already reported terminal path', async () => {
    const pack = fixture();
    const ab = pack.edges.find(edge => edge.id === 'ab')!;
    const bd = pack.edges.find(edge => edge.id === 'bd')!;
    pack.edges = [ab, bd, { ...ab, id: 'ad', to: 'd', lengthM: 50, geometry: [ab.geometry[0], bd.geometry[1]] }];
    pack.turnRules = pack.turnRules.filter(turn => turn.incoming === 'ab' && turn.outgoing === 'bd');
    const graph = new RailGraph(pack);
    const query = await request({ maxLabels: 3 }, diesel);
    const variants = await findRouteAlternatives(graph, query, 2);
    expect(variants.routes.map(route => route.route.edgeIds)).toEqual([['ad'], ['ab', 'bd']]);
    expect(variants).toMatchObject({ complete: true, stop: null });
  });

  it('does not invent alternatives and can still finish at a different directed sink', async () => {
    const graph = withDeadEnd();
    const query = await request({ maxLabels: 3 }, diesel);
    const variants = await findRouteAlternatives(graph, query, 2);
    expect(variants.routes.map(route => route.route.edgeIds)).toEqual([['ab', 'bd']]);
    expect(variants).toMatchObject({ complete: true, stop: { code: 'NO_ROUTE' } });
    const toSink = await findRoute(graph, await request({ stopIds: ['start', 'mid'] }, diesel));
    expect(toSink).toMatchObject({ ok: true, route: { edgeIds: ['ac'] } });
  });
});
