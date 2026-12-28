import { InvestmentFacts, looksLike, standing } from './investment-engine';

const facts = (over: Partial<InvestmentFacts> = {}): InvestmentFacts => ({
  openingAmount: 0,
  openingDay: null,
  values: [],
  moves: [],
  ...over,
});

describe('what an investment is worth', () => {
  it('is what was put in until a figure is typed in', () => {
    const fund = facts({
      moves: [
        { day: '2026-03-10', amount: 1000 },
        { day: '2026-05-10', amount: 500.5 },
      ],
    });
    expect(standing(fund, '2026-03-09')).toMatchObject({ worth: 0, putIn: 0 });
    expect(standing(fund, '2026-04-01').worth).toBe(1000);
    expect(standing(fund, '2026-06-01')).toEqual({
      worth: 1500.5,
      putIn: 1500.5,
      gain: 0,
      gainRate: 0,
      valuedOn: null,
    });
  });

  it('starts from the last figure and adds what moved after it', () => {
    const fund = facts({
      values: [
        { day: '2026-06-30', value: 1080 },
        { day: '2026-04-30', value: 1010 },
      ],
      moves: [
        { day: '2026-03-10', amount: 1000 },
        // On the day of a figure: the figure has it already
        { day: '2026-06-30', amount: 50 },
        { day: '2026-07-05', amount: 200 },
      ],
    });
    expect(standing(fund, '2026-05-15').worth).toBe(1010);
    expect(standing(fund, '2026-07-01')).toMatchObject({
      worth: 1080,
      putIn: 1050,
      gain: 30,
      valuedOn: '2026-06-30',
    });
    const now = standing(fund, '2026-07-10');
    expect(now).toMatchObject({ worth: 1280, putIn: 1250, gain: 30 });
    expect(now.gainRate).toBeCloseTo(0.024);
  });

  it('keeps the gain once the money is taken out', () => {
    const fund = facts({
      values: [{ day: '2026-06-30', value: 1080 }],
      moves: [
        { day: '2026-03-10', amount: 1000 },
        // Sold for a little more than the last figure
        { day: '2026-07-15', amount: -1085 },
      ],
    });
    expect(standing(fund, '2026-07-31')).toMatchObject({
      worth: 0,
      putIn: -85,
      gain: 85,
      gainRate: null,
    });
  });

  it('counts money put in before anything was recorded', () => {
    const always = facts({ openingAmount: 5000 });
    expect(standing(always, '2020-01-01').putIn).toBe(5000);
    const since = facts({ openingAmount: 5000, openingDay: '2026-02-01' });
    expect(standing(since, '2026-01-31').putIn).toBe(0);
    expect(standing(since, '2026-02-01').worth).toBe(5000);
  });

  it('does not lose cents', () => {
    const moves = Array.from({ length: 10 }, (_, i) => ({
      day: `2026-01-${10 + i}`,
      amount: 0.1,
    }));
    expect(standing(facts({ moves }), '2026-02-01').putIn).toBe(1);
  });
});

describe('payments that look like an investment', () => {
  const fund = 'Ejemplo Horizonte 24 Meses II, FI (ES9999999990)';

  it('goes by the ISIN, or most words of the name', () => {
    expect(looksLike(fund, 'SUSCRIPCION ES9999999990 REF 991')).toBe(true);
    expect(looksLike(fund, 'Suscripción Ejemplo Horizonte 24 M')).toBe(true);
  });

  it('needs more than the name of the bank', () => {
    expect(looksLike(fund, 'Comisión tarjeta Ejemplo')).toBe(false);
    expect(looksLike(fund, 'Recibo ES9999999991')).toBe(false);
    expect(looksLike('Fondo', 'Transferencia al fondo')).toBe(false);
  });

  it('recognises what reads like one the user confirmed', () => {
    const known = ['SUSCRIPCION FONDO 000123 10/02'];
    expect(looksLike(fund, 'SUSCRIPCIÓN FONDO 000977 10/05', known)).toBe(true);
    expect(looksLike(fund, 'SUSCRIPCION REVISTA 000977', known)).toBe(false);
  });

  it('learns nothing from a single bare word', () => {
    expect(looksLike(fund, 'TRANSFERENCIA 22', ['TRANSFERENCIA 11'])).toBe(
      false,
    );
  });
});
