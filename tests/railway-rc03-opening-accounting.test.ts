import { describe, expect, it } from 'vitest';
import { minor } from '../src/domain/units';
import { inspectLicensedRoutes } from '../src/rail/dispatch/route-book';
import { inspectAccountingBook } from '../src/rail/economy/accounting';
import { inspectEnergyMarket } from '../src/rail/economy/market';
import { createIndianPlayableScenario } from '../src/rail/guest/private-indian-scenarios';
import { assertPrivateOpeningAccounting } from '../src/rail/guest/private-opening-accounting';

describe('RC-03 private V6 genesis invariant', () => {
  it('cross-checks the replayed opening books and rejects inconsistent genesis before exposure', async () => {
    const sc = await createIndianPlayableScenario({
      companyName: 'RC-03 Opening Ledger',
      baseStationId: 's-csmt',
      starterModelId: 'rc-ep-01',
      difficulty: 'realism',
      economyStart: 'starter-v2',
    });
    try {
      const book = sc.opening.accounting;
      const view = await inspectAccountingBook(book, { catalog: sc.catalog, ...sc.opening });
      const fees = inspectLicensedRoutes(sc.opening.routes).fees;
      expect(fees).toHaveLength(2);
      const routeFeeMinor = fees.reduce((sum, fee) => sum + BigInt(fee.feeMinor), 0n);
      const lots = inspectEnergyMarket(sc.opening.market).inventory.lots;
      expect(lots.map(lot => lot.lot.id).sort()).toEqual(['open-diesel', 'open-elec']);
      const energyCostMinor = lots.reduce((sum, lot) => sum + BigInt(lot.originalCostMinor), 0n);
      const model = sc.catalog.snapshot().entries.find(entry => entry.model.id === 'rc-ep-01');
      expect(model).toBeDefined();
      const trainCostMinor = model!.model.purchasePriceMinor;
      const authority = await sc.runtime.initialize(0, 20261130, sc.opening);
      const active = await authority.inspectManagement();
      expect(active.rows).toHaveLength(1);
      const input = {
        book, view, starterTrainId: sc.starterTrainId, trainCostMinor, energyCostMinor, routeFeeMinor,
        movementTrainIds: [sc.starterTrainId], fleetTrainIds: [sc.starterTrainId],
      };
      expect(() => assertPrivateOpeningAccounting(input)).not.toThrow();
      expect(view.liquidityView.availableCashMinor).toBe('100000000');
      expect(BigInt(book.openingCashMinor)).toBe(100000000n + BigInt(trainCostMinor) + energyCostMinor + routeFeeMinor);
      expect(view.balanceSheet.totalAssetsMinor).toBe(view.balanceSheet.totalLiabilitiesAndEquityMinor);
      expect(() => assertPrivateOpeningAccounting({ ...input, fleetTrainIds: [] })).toThrow('exactly one reconciled train');
      expect(() => assertPrivateOpeningAccounting({ ...input, movementTrainIds: [sc.starterTrainId, 'unexpected-train'] })).toThrow('exactly one reconciled train');
      expect(() => assertPrivateOpeningAccounting({ ...input, book: { ...book, transactions: [] } })).toThrow('exactly one reconciled train');
      expect(() => assertPrivateOpeningAccounting({
        ...input,
        view: { ...view, liquidityView: { ...view.liquidityView, availableCashMinor: minor('99999999') } },
      })).toThrow('cash or opening debt');
      expect(() => assertPrivateOpeningAccounting({ ...input, routeFeeMinor: 0n })).toThrow('assets, expenses or equity');
      expect(() => assertPrivateOpeningAccounting({ ...input, energyCostMinor: energyCostMinor + 1n })).toThrow('assets, expenses or equity');
    } finally {
      sc.session.close();
    }
  });
});
