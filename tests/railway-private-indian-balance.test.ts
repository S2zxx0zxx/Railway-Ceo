import { describe, expect, it } from 'vitest';
import {prepareDispatch} from '../src/rail/dispatch';
import {prepareMovement} from '../src/rail/movement';
import {
  createIndianPlayableScenario,
  INDIAN_HUB_CHOICES,
  INDIAN_STARTER_CHOICES,
  type IndianDifficulty,
  type IndianHubId,
  type IndianStarterModelId,
} from '../src/rail/guest/private-indian-scenarios';

function runDispatchLoopInvariantCheck(snap: any, fin: any, mgmt: any) {
  expect(Number.isSafeInteger(snap.simTimeS)).toBe(true);
  expect(BigInt(fin.accounting.liquidityView.availableCashMinor) >= 0n).toBe(true);
  expect(mgmt.rows.length).toBeGreaterThanOrEqual(1);
}

describe('Private Indian Railway Playable Scenarios & 100-Seed Lifecycle Checks', () => {
  it('initializes all 4 hubs across both starters & difficulties and runs a full gameplay lifecycle', async () => {
    const hubs: IndianHubId[] = ['s-hwh', 's-ndls', 's-csmt', 's-sbc'];
    for (let i = 0; i < hubs.length; i++) {
      const hub = hubs[i];
      const starter: IndianStarterModelId = i % 2 === 0 ? 'rc-dp-01' : 'rc-ep-01';
      const difficulty: IndianDifficulty = i < 2 ? 'easy' : 'realism';
      const sc = await createIndianPlayableScenario({
        companyName: `Hub Test ${hub}`,
        difficulty,
        baseStationId: hub,
        starterModelId: starter,
        seed: 9000 + i,
      });
      expect(sc.starterTemplateId).toContain(starter);
      expect(sc.catalog.snapshot().entries.length).toBe(18);

      const auth = await sc.runtime.initialize(0, 9000 + i, sc.opening);
      const q = await auth.quoteTrip(
        { quoteId: `q-${hub}-1`, trainId: sc.starterTrainId, templateId: sc.starterTemplateId },
        auth.snapshot().checksum,
      );
      expect(BigInt(q.quote.quote.reserveMinor)).toBeGreaterThanOrEqual(0n);

      const disp = await auth.dispatch(
        { commandId: `d-${hub}-1`, quoteId: q.quote.quote.id },
        auth.snapshot().checksum,
      );
      const tripId = disp.receipt.tripId;
      const mgmt0 = await auth.inspectManagement();
      const tr = mgmt0.rows.find((r: any) => r.tripId === tripId)!.trip!;
      await auth.advance(tr.expectedArrivalSimS + 60, 500, auth.snapshot().checksum);

      const settled = await auth.settle({ commandId: `s-${hub}-1`, tripId }, auth.snapshot().checksum);
      expect(settled.receipt.outcome).toBe('settled');

      const fin = await auth.inspectFinance();
      const mgmt = await auth.inspectManagement();
      runDispatchLoopInvariantCheck(auth.snapshot(), fin, mgmt);
      const tripRev = mgmt.trips.find((t: any) => t.receipt.tripId === tripId)?.revenue;
      expect(BigInt(tripRev?.netRevenueMinor ?? '0')).toBeGreaterThan(0n);
    }
  }, 60000);

  it('executes buy-train, expand-yard, licensed-route custom fares, ipo-issue, and sell-train cleanly', async () => {
    const sc = await createIndianPlayableScenario({
      companyName: 'Bharat Rail Corp',
      difficulty: 'easy',
      baseStationId: 's-hwh',
      starterModelId: 'rc-ep-01',
      seed: 4242,
    });
    // Explicit approval for this combined lifecycle fixture only; production
    // scenarios and all other balance runs keep the absent-policy deny default.
    const r=sc.runtime.workerRecipe, m=r.movement;
    const movement=await prepareMovement(sc.graph,sc.catalog,m.infrastructure,m.plans,m.roster,m.limits);
    const approved=await prepareDispatch(sc.graph,sc.catalog,movement,r.config,r.lifecycle??undefined,r.fleet??undefined,{
      policyId:'balance-test-only-ipo',approval:'APPROVED',minCompanyAgeSimS:60,minCompletedTrips:2,maxUnpaidPayrollMinor:'0',
    });
    const auth = await approved.initialize(0, 4242, sc.opening);

    // 1. Dispatch & settle first trip
    const q1 = await auth.quoteTrip(
      { quoteId: 'q1', trainId: sc.starterTrainId, templateId: sc.starterTemplateId },
      auth.snapshot().checksum,
    );
    const d1 = await auth.dispatch({ commandId: 'cmd-d1', quoteId: q1.quote.quote.id }, auth.snapshot().checksum);
    const mgmt1 = await auth.inspectManagement();
    const tr1 = mgmt1.rows.find((r: any) => r.tripId === d1.receipt.tripId)!.trip!;
    await auth.advance(tr1.expectedArrivalSimS + 30, 500, auth.snapshot().checksum);
    await auth.settle({ commandId: 'cmd-s1', tripId: d1.receipt.tripId }, auth.snapshot().checksum);

    // 2. Buy a second train at Howrah yard
    await auth.finance(
      {
        commandId: 'cmd-buy-2',
        action: { type: 'buy-train', trainId: 'train-in-2', modelId: 'rc-dp-02', yardId: 'yard-hwh-main' },
      },
      auth.snapshot().checksum,
    );
    const mgmtAfterBuy = await auth.inspectManagement();
    expect(mgmtAfterBuy.rows.some((r: any) => r.trainId === 'train-in-2')).toBe(true);

    // 3. Expand yard capacity
    const hwhYardBefore = mgmtAfterBuy.yards.find((y: any) => y.id === 'yard-hwh-main')!;
    await auth.finance(
      { commandId: 'cmd-expand-1', action: { type: 'expand-yard', yardId: 'yard-hwh-main' } },
      auth.snapshot().checksum,
    );
    const mgmtAfterExpand = await auth.inspectManagement();
    const hwhYardAfter = mgmtAfterExpand.yards.find((y: any) => y.id === 'yard-hwh-main')!;
    expect(hwhYardAfter.capacity).toBe(hwhYardBefore.capacity + 2);

    // 4. Create & license a new route with custom fares
    const secondTmpl = 'hwh-tata--rc-dp-02';
    const createdRoute = await auth.licensedRoute(
      {
        eventId: 'ev-route-create-2',
        type: 'create',
        templateId: secondTmpl,
        expectedRouteRevision: mgmtAfterExpand.licensedRoutes!.revision,
        name: 'Bengal Steel Commuter',
        color: '#216d46',
        fares: [{ classId: 'std', policy: { baseMinor: '3000', rateMinorPerKm: '160', discountBps: 0, capMinor: '300000' } }],
      },
      auth.snapshot().checksum,
    );
    const routeRow = createdRoute.result.registry.routes.find((r: any) => r.settings.name === 'Bengal Steel Commuter')!;
    expect(routeRow).toBeTruthy();

    await auth.licensedRoute(
      {
        eventId: 'ev-route-assign-2',
        type: 'assign',
        routeId: routeRow.routeId,
        routeVersion: routeRow.version,
        expectedRouteRevision: createdRoute.result.routeRevision,
        trainId: 'train-in-2',
      },
      auth.snapshot().checksum,
    );

    // Unpark & dispatch second train on newly licensed custom-fare route!
    await auth.fleetCommand(
      { commandId: 'cmd-unpark-2', action: 'unpark', trainId: 'train-in-2', yardId: null },
      auth.snapshot().checksum,
    );
    const q2 = await auth.quoteTrip(
      { quoteId: 'q2', trainId: 'train-in-2', templateId: secondTmpl },
      auth.snapshot().checksum,
    );
    const d2 = await auth.dispatch({ commandId: 'cmd-d2', quoteId: q2.quote.quote.id }, auth.snapshot().checksum);
    const mgmt2 = await auth.inspectManagement();
    const tr2 = mgmt2.rows.find((r: any) => r.tripId === d2.receipt.tripId)!.trip!;
    await auth.advance(tr2.expectedArrivalSimS + 30, 500, auth.snapshot().checksum);
    await auth.settle({ commandId: 'cmd-s2', tripId: d2.receipt.tripId }, auth.snapshot().checksum);
    const mgmtAfterT2 = await auth.inspectManagement();
    const rev2 = mgmtAfterT2.trips.find((t: any) => t.receipt.tripId === d2.receipt.tripId)?.revenue;
    expect(BigInt(rev2?.netRevenueMinor ?? '0')).toBeGreaterThan(0n);

    // 5. Issue virtual IPO equity shares to fictional investors
    const finBeforeIpo = await auth.inspectFinance();
    expect(finBeforeIpo.ipoEligibility).toMatchObject({eligible:true,code:'IPO_ELIGIBLE'});
    const investorId = finBeforeIpo.equityPolicy!.npcs[0].ownerId;
    const ipo = await auth.finance(
      { commandId: 'cmd-ipo-1', action: { type: 'ipo-issue', buyerId: investorId, shares: 100 } },
      auth.snapshot().checksum,
    );
    expect(BigInt(ipo.result.cashAfterMinor)).toBeGreaterThan(BigInt(ipo.result.cashBeforeMinor));

    // 6. Run return corridor back to Howrah, park & sell second train
    const mgMid = await auth.inspectManagement();
    const un1 = await auth.licensedRoute(
      {
        eventId: 'ev-route-unassign-2a',
        type: 'unassign',
        routeId: routeRow.routeId,
        routeVersion: routeRow.version,
        expectedRouteRevision: mgMid.licensedRoutes!.revision,
        trainId: 'train-in-2',
      },
      auth.snapshot().checksum,
    );
    const retCreate = await auth.licensedRoute(
      {
        eventId: 'ev-route-create-2-ret',
        type: 'create',
        templateId: 'tata-hwh--rc-dp-02',
        expectedRouteRevision: un1.result.routeRevision,
        name: 'Tatanagar Return Commuter',
        color: '#c7a365',
      },
      auth.snapshot().checksum,
    );
    const retRow = retCreate.result.registry.routes.find((r: any) => r.settings.name === 'Tatanagar Return Commuter')!;
    await auth.licensedRoute(
      {
        eventId: 'ev-route-assign-2-ret',
        type: 'assign',
        routeId: retRow.routeId,
        routeVersion: retRow.version,
        expectedRouteRevision: retCreate.result.routeRevision,
        trainId: 'train-in-2',
      },
      auth.snapshot().checksum,
    );
    const q2Ret = await auth.quoteTrip(
      { quoteId: 'q2-ret', trainId: 'train-in-2', templateId: 'tata-hwh--rc-dp-02' },
      auth.snapshot().checksum,
    );
    const d2Ret = await auth.dispatch({ commandId: 'cmd-d2-ret', quoteId: q2Ret.quote.quote.id }, auth.snapshot().checksum);
    const m2Ret = await auth.inspectManagement();
    const tr2Ret = m2Ret.rows.find((r: any) => r.tripId === d2Ret.receipt.tripId)!.trip!;
    await auth.advance(tr2Ret.expectedArrivalSimS + 30, 500, auth.snapshot().checksum);
    await auth.settle({ commandId: 'cmd-s2-ret', tripId: d2Ret.receipt.tripId }, auth.snapshot().checksum);

    await auth.fleetCommand(
      { commandId: 'cmd-park-2', action: 'park', trainId: 'train-in-2', yardId: 'yard-hwh-main' },
      auth.snapshot().checksum,
    );
    await auth.advance(auth.snapshot().simTimeS + 3600, 500, auth.snapshot().checksum);
    const mgmtPreSell = await auth.inspectManagement();
    const assigned = mgmtPreSell.licensedRoutes!.routes.find((r: any) => r.routeId === retRow.routeId)!;
    await auth.licensedRoute(
      {
        eventId: 'ev-route-unassign-2',
        type: 'unassign',
        routeId: assigned.routeId,
        routeVersion: assigned.version,
        expectedRouteRevision: mgmtPreSell.licensedRoutes!.revision,
        trainId: 'train-in-2',
      },
      auth.snapshot().checksum,
    );
    await auth.finance(
      { commandId: 'cmd-sell-2', action: { type: 'sell-train', trainId: 'train-in-2' } },
      auth.snapshot().checksum,
    );
    const mgmtAfterSell = await auth.inspectManagement();
    const soldTrain = mgmtAfterSell.rows.find((r: any) => r.trainId === 'train-in-2');
    expect(soldTrain?.state).toBe('OUT_OF_SERVICE');
  }, 60000);

  it('checks 100 seeds per mode through two trips and every tenth seed at days 30 and 90', async () => {
    const DAY_S = 86400;
    for (const difficulty of ['easy', 'realism'] as const) {
      let settledFirstTrips = 0;
      const baseSc = await createIndianPlayableScenario({
        companyName: `Seed Sweep ${difficulty}`,
        difficulty,
        baseStationId: 's-hwh',
        starterModelId: 'rc-dp-01',
        seed: 1,
      });

      for (let seed = 1; seed <= 100; seed++) {
        const auth = await baseSc.runtime.initialize(0, seed, baseSc.opening);
        for (let leg = 0; leg < 2; leg++) {
          const tmpl = leg % 2 === 0 ? 'hwh-ddu-chord--rc-dp-01' : 'ddu-hwh-chord--rc-dp-01';
          if (leg === 1) {
            const mgBefore = await auth.inspectManagement();
            const curAssign = mgBefore.licensedRoutes!.assignments.find((a: any) => a.trainId === baseSc.starterTrainId);
            let rev = mgBefore.licensedRoutes!.revision;
            if (curAssign) {
              const curRoute = mgBefore.licensedRoutes!.routes.find((r: any) => r.routeId === curAssign.routeId)!;
              const u = await auth.licensedRoute(
                { eventId: `unassign-out-${seed}`, type: 'unassign', routeId: curRoute.routeId, routeVersion: curRoute.version, expectedRouteRevision: rev, trainId: baseSc.starterTrainId },
                auth.snapshot().checksum,
              );
              rev = u.result.routeRevision;
            }
            const retRoute = mgBefore.licensedRoutes!.routes.find((r: any) => r.settings.name.includes('Return'))!;
            await auth.licensedRoute(
              {
                eventId: `assign-ret-${seed}`,
                type: 'assign',
                routeId: retRoute.routeId,
                routeVersion: retRoute.version,
                expectedRouteRevision: rev,
                trainId: baseSc.starterTrainId,
              },
              auth.snapshot().checksum,
            );
          }
          const q = await auth.quoteTrip(
            { quoteId: `q-${seed}-${leg}`, trainId: baseSc.starterTrainId, templateId: tmpl },
            auth.snapshot().checksum,
          );
          const d = await auth.dispatch(
            { commandId: `d-${seed}-${leg}`, quoteId: q.quote.quote.id },
            auth.snapshot().checksum,
          );
          const mg = await auth.inspectManagement();
          const tr = mg.rows.find((r: any) => r.tripId === d.receipt.tripId)!.trip!;
          await auth.advance(tr.expectedArrivalSimS + 120, 500, auth.snapshot().checksum);
          const closure = await auth.settle({ commandId: `s-${seed}-${leg}`, tripId: d.receipt.tripId }, auth.snapshot().checksum);
          expect(closure.receipt.outcome).toBe('settled');
          if (leg === 0) settledFirstTrips++;
        }
        if (seed % 10 === 0) {
          await auth.advance(30 * DAY_S, 500, auth.snapshot().checksum);
          await auth.advance(90 * DAY_S, 500, auth.snapshot().checksum);
        }
        const finalFin = await auth.inspectFinance();
        const finalMgmt = await auth.inspectManagement();
        expect(BigInt(finalFin.accounting.liquidityView.availableCashMinor)).toBeGreaterThanOrEqual(0n);
        expect(finalMgmt.rows[0].condition.odometerM).toBeGreaterThan(0);
      }
      expect(settledFirstTrips).toBe(100);
    }
    expect(INDIAN_HUB_CHOICES.length).toBe(4);
    expect(INDIAN_STARTER_CHOICES.length).toBe(2);
  }, 120000);
});
