import { describe, expect, it } from 'vitest';
import { inspectEnergyMarket } from '../src/rail/economy/market';
import { createIndianPlayableScenario } from '../src/rail/guest/private-indian-scenarios';

const SEED = 20261130;
const scenario = () => createIndianPlayableScenario({
  companyName: 'Market boundary test', baseStationId: 's-hwh', starterModelId: 'rc-dp-01',
  difficulty: 'easy', economyStart: 'starter-v2', seed: SEED,
});

describe('RC-17 contract and consultant availability on the authoritative V6 clock', () => {
  it('expires an undrawn contract between spot ticks without repricing, stock delivery or a save write', async () => {
    const sc = await scenario();
    try {
      const a = await sc.runtime.initialize(0, SEED, sc.opening);
      const issued = await a.finance({ commandId: 'lock', action: {
        type: 'contract', unit: 'mL', quantity: '1000', expiresAtSimS: 17,
      } }, a.snapshot().checksum);
      const id = issued.result.contract!.id;
      const basis = await a.inspectFinance();
      const original = basis.market!.contracts.find(c => c.id === id)!;
      expect(original).toMatchObject({ status: 'active', drawableQuantity: '1000' });
      await a.advance(16, 20, a.snapshot().checksum);
      expect((await a.inspectFinance()).market!.contracts.find(c => c.id === id)!.status).toBe('active');
      await a.advance(17, 20, a.snapshot().checksum);
      const saved = a.snapshot();
      expect(inspectEnergyMarket(saved.state.market).simTimeS).toBe(0);

      const reopened = await sc.runtime.open(JSON.parse(JSON.stringify(saved)));
      const expired = await reopened.inspectFinance();
      expect(expired.market!.contracts.find(c => c.id === id)).toMatchObject({
        status: 'expired', drawableQuantity: '0', remainingQuantity: '1000',
        totalPriceMinor: original.totalPriceMinor,
      });
      expect(expired.market).toMatchObject({availabilityAsOfSimS:17,simTimeS:0,secondsUntilUpdate:86383});
      expect(expired.market!.prices).toEqual(basis.market!.prices);
      expect(expired.market!.history).toEqual(basis.market!.history);
      expect(expired.energy).toEqual(basis.energy);
      expect(expired.accounting.liquidityView.cashMinor).toBe(basis.accounting.liquidityView.cashMinor);
      expect(reopened.snapshot().checksum).toBe(saved.checksum);
      await expect(reopened.finance({ commandId: 'expired-draw', action: {
        type: 'purchase', unit: 'mL', quantity: '1', contractId: id,
      } }, saved.checksum)).rejects.toThrow('contract expired');
      expect(reopened.snapshot().checksum).toBe(saved.checksum);
    } finally { sc.session.close(); }
  });

  it('ends consultant benefit between ticks, matching the price applied by the purchase authority', async () => {
    const sc = await scenario();
    try {
      const a = await sc.runtime.initialize(0, SEED, sc.opening);
      await a.advance(1, 20, a.snapshot().checksum);
      await a.finance({ commandId: 'hire', action: { type: 'hire-consultant', unit: 'mL' } }, a.snapshot().checksum);
      const hired = await a.inspectFinance();
      const consultant = hired.market!.procurement!.consultants.find(c => c.unit === 'mL')!;
      const expires = consultant.expiresAtSimS;
      await a.advance(expires - 1, 60, a.snapshot().checksum);
      expect((await a.inspectFinance()).market!.procurement!.consultants.find(c => c.unit === 'mL')!.active).toBe(true);
      await a.advance(expires, 60, a.snapshot().checksum);
      const before = a.snapshot(), expired = await a.inspectFinance();
      expect(inspectEnergyMarket(before.state.market).simTimeS).toBe(expires - 1);
      expect(expired.market!.procurement!.consultants.find(c => c.unit === 'mL')!.active).toBe(false);
      expect(a.snapshot().checksum).toBe(before.checksum);

      const issued = await a.finance({ commandId: 'lock-after-consultant', action: {
        type: 'contract', unit: 'mL', quantity: '1000', expiresAtSimS: expires + 30,
      } }, before.checksum);
      expect(issued.result.contract!.discountBps).toBe(hired.marketPolicy!.rules.find(r => r.unit === 'mL')!.contractDiscountBps);
      expect(issued.result.cashAfterMinor).toBe(issued.result.cashBeforeMinor);
      expect((await a.inspectFinance()).market!.history).toEqual(expired.market!.history);
    } finally { sc.session.close(); }
  });
});
