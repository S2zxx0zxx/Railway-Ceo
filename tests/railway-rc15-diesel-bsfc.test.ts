import { describe, expect, it } from 'vitest';
import { estimateDieselFuel } from '../src/rail/economy/diesel-bsfc';

const curve = [
  { loadBps: 2500, bsfcMgPerKWh: 270000 },
  { loadBps: 5000, bsfcMgPerKWh: 210000 },
  { loadBps: 10000, bsfcMgPerKWh: 230000 },
];
const loaded = (shaftOutputPowerW: number, durationS: number) => ({ state: 'loaded', shaftOutputPowerW, durationS });
const idle = (durationS: number) => ({ state: 'idle', durationS });
const off = (durationS: number) => ({ state: 'off', durationS });
const fixture = (intervals: unknown[]) => ({
  ratedShaftPowerW: 2000000,
  densityMgPerMl: 840,
  idleMassMgPerHour: 8400000,
  bsfcCurve: curve,
  intervals,
});

describe('RC-15 shaft-load diesel consumption (synthetic inputs)', () => {
  it('yields 125 L for 1 MW × 0.5 h at 210 g/kWh and 0.84 kg/L', () => {
    const result = estimateDieselFuel(fixture([loaded(1000000, 1800)]));
    expect(result).toEqual({ unit: 'mL', quantity: '125000', massMgNumerator: '105000000', massMgDenominator: '1' });
  });

  it('uses exact power-dependent interpolation, both upward and downward', () => {
    expect(estimateDieselFuel(fixture([loaded(750000, 3600)])).massMgNumerator).toBe('180000000');
    expect(estimateDieselFuel(fixture([loaded(1500000, 3600)])).massMgNumerator).toBe('330000000');
    const result = estimateDieselFuel(fixture([loaded(500001, 1)]));
    // 2,000,000 W rated; first bracket spans 500,000–1,000,000 W.
    expect(result.massMgNumerator).toBe('375000583333');
    expect(result.massMgDenominator).toBe('10000000');
  });

  it('separates stationary mass flow and gives engine-off exactly zero', () => {
    expect(estimateDieselFuel(fixture([idle(1800), off(1800)])).quantity).toBe('5000');
    expect(estimateDieselFuel(fixture([off(1800)]))).toEqual({unit: 'mL', quantity: '0', massMgNumerator: '0', massMgDenominator: '1'});
  });

  it('rounds group consumption once, independent of order and interval subdivision', () => {
    const result = estimateDieselFuel(fixture([loaded(500001, 7), loaded(1200001, 13), idle(3), off(42)]));
    const reordered = estimateDieselFuel(fixture([loaded(1200001, 8), idle(2), loaded(500001, 6), loaded(1200001, 5), idle(1), loaded(500001, 1), off(1), off(41)]));
    expect(result).toEqual(reordered);
  });

  it.each([
    { intervals: [loaded(499999, 1)] }, { intervals: [loaded(2000001, 1)] },
    { intervals: [loaded(0, 1)] }, { intervals: [loaded(1000000, 0)] },
    { intervals: [{ ...off(1), shaftOutputPowerW: 500000 }] }, { intervals: [] },
    { densityMgPerMl: 0 }, { idleMassMgPerHour: 0 }, { ratedShaftPowerW: Infinity },
    { bsfcCurve: [curve[0], curve[0], curve[1]] }, { bsfcCurve: [...curve].reverse() },
    { bsfcCurve: [{ loadBps: 0, bsfcMgPerKWh: 2 }, curve[0]] },
  ])('rejects missing, unsupported or uncalibrated assumptions %j', override => {
    expect(() => estimateDieselFuel({ ...fixture([loaded(1000000, 1)]), ...override })).toThrow();
  });

  it('rejects overflow at the canonical inventory boundary', () => {
    const cap = Number.MAX_SAFE_INTEGER;
    expect(() => estimateDieselFuel({
      ...fixture([loaded(cap, cap)]), ratedShaftPowerW: cap, densityMgPerMl: 1,
      bsfcCurve: [{ loadBps: 1, bsfcMgPerKWh: cap }, { loadBps: 10000, bsfcMgPerKWh: cap }],
    })).toThrow('overflow');
  });
});
