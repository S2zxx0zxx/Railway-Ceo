import { describe, expect, it } from 'vitest';
import { geodesicDistanceM, interpolateEdgePosition, polylineCumulativeDistances } from '../src/rail/geometry';
import { RailGraph } from '../src/rail/graph';
import { edge, pack } from './fixtures/railway-synthetic';

describe('RC-08 render-only polyline distance', () => {
  it('interpolates the wrapped longitude, not a transglobal shortcut, in both directions', () => {
    const graph = new RailGraph(pack({ a: [179.5, 0], b: [-179.5, 0] }, [edge('ab', 'a', 'b', 5000)]));
    const crossing = graph.edge('ab');
    const eastbound = interpolateEdgePosition(crossing, 1250);
    const westbound = interpolateEdgePosition(crossing, 1250, true);
    expect(eastbound).toMatchObject({coordinates: [179.75, 0], headingDeg: 90, progress: 0.25});
    expect(westbound).toMatchObject({coordinates: [-179.75, 0], headingDeg: 270, progress: 0.25});
    expect(Math.abs(interpolateEdgePosition(crossing, 2500).coordinates[0])).toBe(180);
    expect(interpolateEdgePosition(crossing, 5000).coordinates).toEqual([-179.5, 0]);
    expect(interpolateEdgePosition(crossing, 5000, true).coordinates).toEqual([179.5, 0]);
  });
  it('recognizes geometrically coincident aliases as exactly zero, including at a pole', () => {
    expect(geodesicDistanceM([-180, 14], [180, 14])).toBe(0);
    expect(geodesicDistanceM([90, 90], [-90, 90])).toBe(0);
    expect(() => polylineCumulativeDistances([[-180, 14], [180, 14]])).toThrow('zero-length');
    expect(() => polylineCumulativeDistances([[90, 90], [-90, 90]])).toThrow('zero-length');
  });
  it('rejects non-finite and out-of-range coordinates instead of returning invalid metres', () => {
    expect(() => polylineCumulativeDistances([[0, 0], [1, NaN]])).toThrow();
    expect(() => geodesicDistanceM([0, 0], [181, 0])).toThrow();
    expect(() => geodesicDistanceM([0, 0], [0, -90.1])).toThrow();
  });
  it('keeps the same spherical metres and ordered bends for non-wrapped geometry', () => {
    const oneDegree = 6_371_000 * Math.PI / 180;
    const travelled = polylineCumulativeDistances([[0, 0], [1, 0], [1, 1]]);
    expect(travelled.segmentDistancesM[0]).toBeCloseTo(oneDegree, 8);
    expect(travelled.segmentDistancesM[1]).toBeCloseTo(oneDegree, 8);
    expect(travelled.totalGeomM).toBeCloseTo(2 * oneDegree, 8);
    expect(geodesicDistanceM([179.5, 0], [-179.5, 0])).toBeCloseTo(oneDegree, 8);
    expect(geodesicDistanceM([0, 0], [180, 0])).toBeCloseTo(Math.PI * 6_371_000, 8);
  });
});
