import { describe, expect, it } from 'vitest';
import { MAX_INTEGER } from '../src/domain/units';
import { closeDemand, createDemandBook, decodeDemandBook, recurringDemandPolicyHash, replenishDemand, reserveDemand } from '../src/rail/economy/demand';
import { freightPayloadLimitKg } from '../src/rail/economy/freight-payload';

const load = {
  schemaVersion: 1, commodityId: 'synthetic-light-cargo', usableVolumeL: 49, bulkDensityGPerM3: 100000,
  evidence: { classification: 'CALIBRATED_GAME', sourceSha256: '7'.repeat(64) },
};
const series = {
  schemaVersion: 1, policyId: 'synthetic-freight-window', revision: 1,
  series: [{
    seriesId: 'mass', kind: 'freight', origin: 'a', destination: 'b',
    startSimS: 0, endSimS: 200, periodS: 100, seasonCycleBps: [10000, 5000],
    parameters: {
      baseDemand: 10, fareMinor: '100', referenceFareMinor: '100',
      generalizedTimeS: 100, referenceTimeS: 100, fareElasticityBps: 0, timeElasticityBps: 0,
      serviceQualityBps: 10000, minRatioBps: 100, maxRatioBps: 1000000, maxDemand: 10,
    },
  }],
};
type Book = ReturnType<typeof createDemandBook>;
const row = (b: Book, index: number) => b.buckets.find(x => x.bucket.id === 'c12:mass:' + index)?.bucket;
const reserve = (book: Book, tripId: string, index: number, dispatchSimS: number) => reserveDemand(book, {
  expectedRevision: book.revision,
  trip: {
    tripId, serviceId: 'bulk', dispatchSimS, stopIds: ['a','b'],
    capacitySeats: 0, cargoCapacityKg: freightPayloadLimitKg(100, load),
    claims: [{ bucketId: 'c12:mass:' + index, boardIndex: 0, alightIndex: 1, requested: 10, outsideWeight: 1, services: [{ serviceId: 'bulk', weight: 9999 }] }],
  },
});

describe('RC19 exact homogeneous-freight payload limits', () => {
  it('rounds down once and applies the lower of volume and catalogue mass limits', () => {
    expect(freightPayloadLimitKg(100, load)).toBe(4);
    expect(freightPayloadLimitKg(100, { ...load, usableVolumeL: 50 })).toBe(5);
    expect(freightPayloadLimitKg(2, load)).toBe(2);
    expect(freightPayloadLimitKg(100, { ...load, usableVolumeL: 1 })).toBe(0);
    expect(freightPayloadLimitKg(100, { ...load, usableVolumeL: MAX_INTEGER, bulkDensityGPerM3: MAX_INTEGER })).toBe(100);
  });

  it('fails closed on wrong units, noninteger data or absent provenance', () => {
    expect(() => freightPayloadLimitKg(100, { ...load, usableVolumeL: 1.5 })).toThrow('usableVolumeL');
    expect(() => freightPayloadLimitKg(100, { ...load, bulkDensityGPerM3: 0 })).toThrow('bulkDensityGPerM3');
    expect(() => freightPayloadLimitKg(100, { ...load, evidence: { ...load.evidence, sourceSha256: 'unverified' } })).toThrow('sourceSha256');
    expect(() => freightPayloadLimitKg(100, { ...load, volumeM3: 49 })).toThrow('volumeM3');
  });

  it('preserves kg separately across a seasonal window transition and late delivery', async () => {
    const policySha256 = await recurringDemandPolicyHash(series);
    const replenish = (book: Book, throughSimS: number) =>
      replenishDemand(book, series, { expectedRevision: book.revision, policySha256, throughSimS, maxNewBuckets: 2 });
    const first = (await replenish(createDemandBook([]), 99)).book;
    const inTransit = reserve(first, 'old-window', 0, 99);
    expect(row(inTransit, 0)).toMatchObject({ total: 10, available: 6, reserved: 4, served: 0 });
    const restored = decodeDemandBook(JSON.parse(JSON.stringify(inTransit)));
    const renewed = (await replenish(restored, 100)).book;
    expect(row(renewed, 0)).toEqual(row(inTransit, 0));
    expect(row(renewed, 1)).toMatchObject({ total: 5, available: 5, reserved: 0, served: 0 });
    expect(() => reserve(renewed, 'old-window-reuse', 0, 100)).toThrow('outside OD interval');
    const dispatched = reserve(renewed, 'new-window', 1, 100);
    expect(row(dispatched, 1)).toMatchObject({ total: 5, available: 1, reserved: 4, served: 0 });
    const delivered = closeDemand(dispatched, { expectedRevision: dispatched.revision, tripId: 'old-window', outcome: 'served' });
    expect(row(delivered, 0)).toMatchObject({ total: 10, available: 6, reserved: 0, served: 4 });
    expect(row(delivered, 1)).toEqual(row(dispatched, 1));
    expect((await replenish(delivered, 100)).book).toEqual(delivered);
  });
});
