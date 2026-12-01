import { it, expect } from 'vitest';
import {
  DOMAIN_COMPACT_TRIGGER,
  DOMAIN_SEGMENT_SIZE,
  verifyDomainArchive,
} from '../src/rail/domain-checkpoint';
import {
  createDemandBook,
  reserveDemand,
  closeDemand,
  findDemandTrip,
  allDemandTrips,
  decodeDemandBook,
} from '../src/rail/economy/demand';
import {
  createRevenueBook,
  issueRevenueTerms,
  settleRevenue,
  findRevenueRecord,
  allRevenueRecords,
  decodeRevenueBook,
} from '../src/rail/economy/revenue';
import {
  createEnergyBook,
  applyEnergyEvent,
  inspectEnergyBook,
  findEnergyReservation,
} from '../src/rail/economy/energy';
import {
  createLiquidityBook,
  applyLiquidityEvent,
  inspectLiquidityBook,
  findLiquidityReservation,
  allLiquidityEntries,
} from '../src/rail/economy/liquidity';
import { createIncentiveBook } from '../src/rail/economy/incentives';
import {
  createOperatingBook,
  applyOperatingEvent,
  allOperatingEvents,
  decodeOperatingBook,
} from '../src/rail/economy/operations';
import {
  createAccountingBook,
  applyAccountingCommand,
  inspectAccountingBook,
  findAccountingTransaction,
  allAccountingTransactions,
} from '../src/rail/economy/accounting';
import { RollingStockCatalog } from '../src/rail/catalog';
import { fixture } from './fixtures/railway-r39';

it('compacts append-only and terminal-entry domain books into verified schemaVersion 2 archives past 8192 rows', async () => {
  const f = await fixture();
  let demand = createDemandBook([
    {
      kind: 'passenger',
      bucket: {
        id: 'b1',
        origin: 'station-a',
        destination: 'station-b',
        intervalStartS: 0,
        intervalEndS: 1000000,
        available: 20000,
        reserved: 0,
        served: 0,
        total: 20000,
      },
    },
  ]);

  let rev = createRevenueBook();
  const termsPolicySha = 'a'.repeat(64);
  let energy = createEnergyBook([{ unit: 'Wh', quantity: '2000000' }], []);
  energy = applyEnergyEvent(energy, {
    expectedRevision: energy.revision,
    event: {
      type: 'purchase',
      lotId: 'lot-1',
      energy: { unit: 'Wh', quantity: '1000000' },
      availableCashMinor: '100000000',
      source: { kind: 'spot', contractId: null, priceMinor: '1000', priceQuantity: '1000' },
    },
  });

  const targetCount = DOMAIN_COMPACT_TRIGGER + 64;
  for (let i = 0; i < targetCount; i++) {
    const tid = `trip-${i}`;
    demand = reserveDemand(demand, {
      expectedRevision: demand.revision,
      trip: {
        tripId: tid,
        serviceId: 'svc',
        dispatchSimS: i,
        stopIds: ['station-a', 'station-b'],
        capacitySeats: 10,
        cargoCapacityKg: 0,
        claims: [
          {
            bucketId: 'b1',
            boardIndex: 0,
            alightIndex: 1,
            requested: 1,
            outsideWeight: 1,
            services: [{ serviceId: 'svc', weight: 1 }],
          },
        ],
      },
    });
    rev = issueRevenueTerms(rev, demand, {
      expectedRevision: rev.revision,
      expectedDemandRevision: demand.revision,
      terms: {
        tripId: tid,
        policySha256: termsPolicySha,
        segmentDistancesM: [1000],
        promisedDurationS: 10,
        delayRateMinorPerSecond: '0',
        delayCapMinor: '0',
        passengers: [
          {
            bucketId: 'b1',
            classId: 'std',
            quantity: 1,
            policy: { baseMinor: '100', rateMinorPerKm: '10', discountBps: 0, capMinor: '1000' },
          },
        ],
        cargo: [],
      },
    });
    demand = closeDemand(demand, { expectedRevision: demand.revision, tripId: tid, outcome: 'served' });
    rev = settleRevenue(rev, demand, {
      expectedRevision: rev.revision,
      expectedDemandRevision: demand.revision,
      tripId: tid,
      evidence: {
        arrivalSimS: i + 10,
        passengers: [{ bucketId: 'b1', classId: 'std', paid: 1, unpaid: 0, refundMinor: '0' }],
        cargo: [],
      },
    });
  }

  expect(demand.schemaVersion).toBe(2);
  expect(demand.archive?.segments.length).toBeGreaterThanOrEqual(1);
  expect(demand.archive?.segments[0].count).toBe(DOMAIN_SEGMENT_SIZE);
  expect(demand.revision).toBe(targetCount * 2);
  verifyDomainArchive(demand.archive);
  expect(allDemandTrips(demand)).toHaveLength(targetCount);
  expect(findDemandTrip(demand, 'trip-0')?.status).toBe('served');
  expect(findDemandTrip(demand, `trip-${targetCount - 1}`)?.status).toBe('served');

  // Cold JSON reload preserves exact archived + tail state
  const coldDemand = decodeDemandBook(JSON.parse(JSON.stringify(demand)));
  expect(findDemandTrip(coldDemand, 'trip-0')?.status).toBe('served');

  // Tamper rejection inside compacted archive segment
  const tamperedDemand = JSON.parse(JSON.stringify(demand));
  tamperedDemand.archive.segments[0].entries[0].dispatchSimS = 999;
  expect(() => decodeDemandBook(tamperedDemand)).toThrow();

  expect(rev.schemaVersion).toBe(2);
  expect(rev.archive?.segments.length).toBeGreaterThanOrEqual(1);
  verifyDomainArchive(rev.archive);
  expect(allRevenueRecords(rev)).toHaveLength(targetCount);
  expect(findRevenueRecord(rev, 'trip-0')?.closed?.evidence.arrivalSimS).toBe(10);
  const coldRev = decodeRevenueBook(JSON.parse(JSON.stringify(rev)), coldDemand);
  expect(findRevenueRecord(coldRev, `trip-${targetCount - 1}`)?.closed).not.toBeNull();
  const tamperedRev = JSON.parse(JSON.stringify(rev));
  tamperedRev.archive.segments[0].checkpointSha256 = 'f'.repeat(64);
  expect(() => decodeRevenueBook(tamperedRev, coldDemand)).toThrow();

  // Energy + Liquidity + Operations + Accounting append-log compaction past 8192 events
  let liq = createLiquidityBook('1000000000', 0, {
    creditLimitMinor: '1000000',
    maxInterestBps: 500,
    interestPeriodS: 86400,
    maxTermS: 8640000,
  });
  const baseState = f.authority.snapshot().state;
  const emptyDemand = createDemandBook([]);
  const emptyRev = createRevenueBook();
  const emptyEnergy = createEnergyBook([{ unit: 'Wh', quantity: '1000' }], []);
  const emptyInc = createIncentiveBook(
    baseState.incentives.config,
    emptyDemand,
    emptyRev,
  );
  let op = createOperatingBook(f.catalog, f.config.governance.companyId, baseState.operations.policy, baseState.operations.opening);
  const accSrc = {
    catalog: f.catalog,
    demand: emptyDemand,
    revenue: emptyRev,
    energy: emptyEnergy,
    operations: baseState.operations,
    incentives: emptyInc,
  };
  let acc = await createAccountingBook('1000000000', 0, liq.policy, accSrc);

  const reserveCount = 4150; // 4150*2 = 8300 events (> 8192 trigger)
  for (let i = 0; i < reserveCount; i++) {
    const rid = `e-${i}`;
    energy = applyEnergyEvent(energy, {
      expectedRevision: energy.revision,
      event: { type: 'reserve', reservationId: rid, requirements: [{ unit: 'Wh', quantity: '10' }] },
    });
    energy = applyEnergyEvent(energy, {
      expectedRevision: energy.revision,
      event: { type: 'close', reservationId: rid, outcome: 'consumed', actual: [{ unit: 'Wh', quantity: '10' }] },
    });
    liq = applyLiquidityEvent(liq, {
      expectedRevision: liq.revision,
      commandId: `lr-${i}`,
      event: { type: 'reserve', atSimS: i, reservationId: rid, amountMinor: '10' },
    });
    liq = applyLiquidityEvent(liq, {
      expectedRevision: liq.revision,
      commandId: `lc-${i}`,
      event: { type: 'close', atSimS: i, reservationId: rid, outcome: 'released', actualMinor: '0' },
    });
  }

  expect(energy.schemaVersion).toBe(2);
  verifyDomainArchive(energy.archive);
  expect(findEnergyReservation(energy, 'e-0')?.closed?.outcome).toBe('consumed');
  const coldEnergy = inspectEnergyBook(JSON.parse(JSON.stringify(energy)));
  expect(coldEnergy.reservations).toHaveLength(reserveCount);
  const tamperedEnergy = JSON.parse(JSON.stringify(energy));
  tamperedEnergy.archive.segments[0].entries[0].reservationId = 'tampered';
  expect(() => inspectEnergyBook(tamperedEnergy)).toThrow();

  expect(liq.schemaVersion).toBe(2);
  verifyDomainArchive(liq.archive);
  expect(allLiquidityEntries(liq)).toHaveLength(reserveCount * 2);
  expect(findLiquidityReservation(liq, 'e-0')?.closed).not.toBeNull();
  const coldLiq = inspectLiquidityBook(JSON.parse(JSON.stringify(liq)));
  expect(coldLiq.reservations).toHaveLength(reserveCount);

  const opCount = DOMAIN_COMPACT_TRIGGER + 10;
  for (let i = 0; i < opCount; i++) {
    op = applyOperatingEvent(f.catalog, op, {
      expectedRevision: op.revision,
      event: {
        type: 'overhead',
        period: {
          periodIndex: i,
          settledAtSimS: op.policy.payrollOriginSimS + (i + 1) * op.policy.payrollPeriodS,
        },
      },
    });
  }
  expect(op.schemaVersion).toBe(2);
  verifyDomainArchive(op.archive);
  expect(allOperatingEvents(op)).toHaveLength(opCount);
  const coldOp = decodeOperatingBook(f.catalog, JSON.parse(JSON.stringify(op)));
  expect(coldOp.revision).toBe(opCount);

  const src = { ...accSrc };
  const expectedSources = {
    demand: emptyDemand.revision,
    revenue: emptyRev.revision,
    energy: emptyEnergy.revision,
    operations: baseState.operations.revision,
    incentives: emptyInc.revision,
  };
  const accCount = DOMAIN_COMPACT_TRIGGER + 10;
  for (let i = 0; i < accCount; i++) {
    acc = await applyAccountingCommand(acc, src, {
      expectedRevision: acc.revision,
      expectedSources,
      commandId: `cmd-${i}`,
      action: { type: 'advance', atSimS: i },
    });
  }
  expect(acc.schemaVersion).toBe(2);
  verifyDomainArchive(acc.archive);
  expect(allAccountingTransactions(acc)).toHaveLength(accCount);
  expect(findAccountingTransaction(acc, 'cmd-0')?.action.type).toBe('advance');
  const warmAccView = await inspectAccountingBook(acc, src);
  const coldCatalog = await RollingStockCatalog.prepare(JSON.parse(JSON.stringify(f.catalog.snapshot())));
  const coldAccView = await inspectAccountingBook(JSON.parse(JSON.stringify(acc)), {
    ...src,
    catalog: coldCatalog,
  });
  expect(coldAccView).toEqual(warmAccView);

  const tamperedAcc = JSON.parse(JSON.stringify(acc));
  tamperedAcc.archive.segments[0].entriesSha256 = '0'.repeat(64);
  await expect(inspectAccountingBook(tamperedAcc, src)).rejects.toThrow();
}, 120000);
