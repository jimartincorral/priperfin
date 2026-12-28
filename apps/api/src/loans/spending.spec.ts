import { Decimal } from '@prisma/client-runtime-utils';
import { spendingOf } from './spending';

describe('spendingOf', () => {
  const of = (amount: number, debtPart?: number | null) =>
    spendingOf({
      amount: new Decimal(amount),
      debtPart: debtPart == null ? debtPart : new Decimal(debtPart),
    });
  it('is all of it, less what paid off a loan', () => {
    expect(of(-50.25)).toBe(-50.25);
    expect(of(-50.25, null)).toBe(-50.25);
    expect(of(-672.93, 0)).toBe(-672.93);
    expect(of(-672.93, -360.43)).toBe(-312.5);
    expect(of(-360.43, -360.43)).toBe(0);
  });
});
