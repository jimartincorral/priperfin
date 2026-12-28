import { assetWorth, firstDayOf } from './asset-engine';

describe('assetWorth', () => {
  const values = [
    { day: '2024-03-01', value: 20000 },
    { day: '2025-03-01', value: 15000 },
  ];
  it('stays at the last figure, and is nothing before the first', () => {
    const home = { yearlyChange: null, values };
    expect(assetWorth(home, '2024-02-29')).toBe(0);
    expect(assetWorth(home, '2024-03-01')).toBe(2000000);
    expect(assetWorth(home, '2025-02-28')).toBe(2000000);
    expect(assetWorth(home, '2026-01-01')).toBe(1500000);
    expect(firstDayOf(home)).toBe('2024-03-01');
    expect(firstDayOf({ yearlyChange: null, values: [] })).toBeNull();
  });

  it('loses its percentage a year from the last figure on', () => {
    const car = { yearlyChange: -20, values };
    expect(assetWorth(car, '2025-03-01')).toBe(1500000);
    expect(assetWorth(car, '2026-03-01') / 100).toBeCloseTo(12000, -1);
    expect(assetWorth(car, '2027-03-01') / 100).toBeCloseTo(9600, -1);
  });

  it('stays at nothing once it is sold', () => {
    const sold = {
      yearlyChange: -20,
      values: [...values, { day: '2026-01-10', value: 0 }],
    };
    expect(assetWorth(sold, '2026-06-01')).toBe(0);
  });
});
