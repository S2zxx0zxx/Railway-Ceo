import { describe, expect, it } from 'vitest';
import { RailGraph } from '../src/rail/graph';
import { RailCompatibility } from '../src/rail/compatibility';
import { RollingStockCatalog, type CatalogField } from '../src/rail/catalog';
import { findRoute, policyHash, profileHash } from '../src/rail/routing';
import { prepareMovement } from '../src/rail/movement';
import { pack, edge, policy, diesel } from './fixtures/railway-synthetic';

const cap = (edgeId: string, maxSpeedKmh: number, sourceSha256 = 'a'.repeat(64)) => ({ edgeId, maxSpeedKmh, sourceSha256 });
const restricted = { ...policy(), edgeSpeedCaps: [cap('ab', 18)] };
const graph = (speed: number | null = 36) => new RailGraph(pack({ a: [0, 0], b: [1, 0] }, [
  edge('ab', 'a', 'b', 1000, speed ?? 36, { maxSpeedKmh: speed }), edge('ba', 'b', 'a'),
]));
const fields: CatalogField[] = ['name', 'kind', 'traction', 'gaugesMm', 'voltagesV', 'frequenciesHz', 'maxSpeedKmh', 'rangeM',
  'capacitySeats', 'cargoCapacityKg', 'purchasePriceMinor', 'massKg', 'energyPerKm'];
const getCatalog = () => RollingStockCatalog.prepare({ schemaVersion: 1, id: 'rc10-synthetic', revision: 1, currency: 'INR', entries: [{
  name: 'Synthetic test engine', kind: 'locomotive', identity: 'fictional', modelRevision: 1, model: {
    id: 'engine', traction: 'diesel', gaugesMm: [1676], voltagesV: [], frequenciesHz: [], maxSpeedKmh: 72, rangeM: 10000,
    massKg: 1000, capacitySeats: 0, cargoCapacityKg: 0, purchasePriceMinor: '1000',
    provenance: { sourceUrl: 'urn:railway:rc10-synthetic', sourceId: 'fixture', sourceVersion: '1', license: 'original-fixture', qualityFlags: ['SYNTHETIC_NOT_REAL_DATA'] },
  }, energyPerKm: [], fieldOrigins: fields.map(field => ({ field, classification: 'game-balanced', evidenceId: null })),
}] });
const traverse = (edgeId: string, from: string, to: string) => ({ edgeId, from, to, operating: diesel });

describe('RC-10 version-bound directed speed caps (synthetic)', () => {
  it('enforces 18 km/h out, 36 km/h back, and uses the same restriction in live movement planning', async () => {
    const g = graph(), c = await getCatalog(), catalogReference = c.reference('engine'), profile = c.profile(catalogReference);
    const compat = new RailCompatibility(g, profile, restricted);
    expect(compat.evaluateEdge(traverse('ab', 'a', 'b'))).toMatchObject({ ok: true, speedLimitKmh: 18 });
    expect(compat.evaluateEdge(traverse('ba', 'b', 'a'))).toMatchObject({ ok: true, speedLimitKmh: 36 });
    const request = { routeId: 'route', graphSha256: g.graphSha256, trainProfileSha256: await profileHash(profile),
      policySha256: await policyHash(restricted), profile, policy: restricted, stopIds: ['s-a', 's-b'], objective: 'time',
      initialOperating: diesel, maxLabels: 10, maxWork: 50 };
    const route = await findRoute(g, request);
    expect(route.ok).toBe(true);
    if (!route.ok) throw Error(route.reason);
    expect(route.steps[0].travelS).toBe(200);
    const movement = await prepareMovement(g, c, { schemaVersion: 1, resources: [{ id: 'track', capacity: 1 }],
      edges: [{ edgeId: 'ab', resourceId: 'track' }, { edgeId: 'ba', resourceId: 'track' }], nodes: [] },
    [{ id: 'plan', request, route, catalogReference, dynamics: { accelerationS: 10, brakingS: 10, dwellS: [] } }],
    [{ trainId: 'train', catalogReference, nodeId: 'a' }], { maxTrips: 2, maxPending: 10 });
    expect(movement.plans[0].phases[0]).toMatchObject({ endS: 210, speedLimitKmh: 18, distanceM: 1000 });
  });
  it('never raises baseline/vehicle speed or supplies a missing baseline', async () => {
    const c = await getCatalog(), p = c.profile(c.reference('engine'));
    expect(new RailCompatibility(graph(), p, { ...policy(), edgeSpeedCaps: [cap('ab', 98)] })
      .evaluateEdge(traverse('ab', 'a', 'b'))).toMatchObject({ ok: true, speedLimitKmh: 36 });
    expect(new RailCompatibility(graph(100), p, { ...policy(), edgeSpeedCaps: [cap('ab', 98)] })
      .evaluateEdge(traverse('ab', 'a', 'b'))).toMatchObject({ ok: true, speedLimitKmh: 72 });
    expect(new RailCompatibility(graph(null), p, restricted).evaluateEdge(traverse('ab', 'a', 'b')))
      .toMatchObject({ ok: false, code: 'DATA_MISSING', reason: 'UNKNOWN_SPEED' });
  });
  it('binds; rejects noncanonical or absent inputs without changing legacy policy serialization', async () => {
    const c = await getCatalog(), p = c.profile(c.reference('engine'));
    expect(await policyHash({ ...policy(), edgeSpeedCaps: [cap('ab', 18), cap('ba', 24)] }))
      .toBe(await policyHash({ ...policy(), edgeSpeedCaps: [cap('ba', 24), cap('ab', 18)] }));
    expect(await policyHash(restricted)).not.toBe(await policyHash({ ...policy(), edgeSpeedCaps: [cap('ab', 18, 'b'.repeat(64))] }));
    expect(await policyHash(restricted)).not.toBe(await policyHash(policy()));
    for (const edgeSpeedCaps of [[], [cap('missing', 18)], [cap('ab', 18), cap('ab', 22)], [cap('ab', 0)], [cap('ab', 18, 'not-a-digest')]]) {
      expect(() => new RailCompatibility(graph(), p, { ...policy(), edgeSpeedCaps })).toThrow();
    }
  });
});
