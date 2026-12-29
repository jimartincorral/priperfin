import { runWallet, type Count, type Movement } from './cash-engine';

let at = 0;
beforeEach(() => (at = 0));

const came = (id: string, day: string, amount: number): Movement => ({
  id,
  day,
  cents: amount * 100,
  at: ++at,
});
const paid = (
  id: string,
  day: string,
  amount: number,
  lot?: string,
): Movement => ({ id, day, cents: -amount * 100, at: ++at, lot });
const counted = (id: string, day: string, amount: number): Count => ({
  id,
  day,
  cents: amount * 100,
  at: ++at,
});

/** What is left of each lot, in the currency. */
const left = (movements: Movement[], counts: Count[] = []) =>
  Object.fromEntries(
    runWallet(movements, counts).lots.map((l) => [l.id, l.left / 100]),
  );
const extras = (movements: Movement[], counts: Count[] = []) =>
  Object.fromEntries(
    runWallet(movements, counts).extras.map((e) => [e.id, e.cents / 100]),
  );
const held = (movements: Movement[], counts: Count[] = []) =>
  runWallet(movements, counts).held / 100;

describe('runWallet', () => {
  it('counts all that came in as not explained until something is said', () => {
    expect(left([came('a', '2026-12-10', 100)])).toEqual({ a: 100 });
  });

  it('takes what was paid off what is not explained', () => {
    const list = [came('a', '2026-12-10', 100), paid('p', '2026-12-12', 30)];
    expect(left(list)).toEqual({ a: 70 });
    expect(extras(list)).toEqual({});
  });

  it('uses the newest money first, but none that came in later', () => {
    const list = [
      came('a', '2026-01-10', 50),
      came('b', '2026-12-10', 60),
      came('c', '2026-12-20', 100),
    ];
    // What nobody explained in January was not today's coffee.
    expect(left([...list, paid('p', '2026-12-29', 5)])).toEqual({
      a: 50,
      b: 60,
      c: 95,
    });
    expect(left([...list, paid('p', '2026-12-12', 80)])).toEqual({
      a: 30,
      b: 0,
      c: 100,
    });
  });

  it('does not pay with money that came in much later', () => {
    const list = [paid('p', '2026-12-01', 30), came('a', '2026-12-10', 100)];
    expect(left(list)).toEqual({ a: 100 });
    expect(extras(list)).toEqual({ p: 30 });
  });

  it('allows for a bank that books the withdrawal days later', () => {
    const list = [paid('p', '2026-12-08', 30), came('a', '2026-12-10', 100)];
    expect(left(list)).toEqual({ a: 70 });
    expect(extras(list)).toEqual({});
  });

  it('explains the withdrawal that was divided, whatever the day', () => {
    expect(
      left([
        came('a', '2026-12-01', 50),
        came('b', '2026-12-10', 100),
        paid('p', '2026-12-01', 80, 'b'),
      ]),
    ).toEqual({ a: 50, b: 20 });
  });

  it('takes the rest elsewhere when more was said than there was', () => {
    expect(
      left([
        came('a', '2026-12-01', 50),
        came('b', '2026-12-10', 100),
        paid('p', '2026-12-10', 120, 'b'),
      ]),
    ).toEqual({ a: 30, b: 0 });
  });

  it('treats what explains a lot that is gone as any payment', () => {
    expect(
      left([came('a', '2026-12-01', 50), paid('p', '2026-12-02', 20, 'gone')]),
    ).toEqual({ a: 30 });
  });

  describe('with a count', () => {
    it('does not count what is still in the wallet', () => {
      const list = [came('a', '2026-12-10', 100), paid('p', '2026-12-12', 30)];
      const counts = [counted('c', '2026-12-20', 20)];
      expect(left(list, counts)).toEqual({ a: 50 });
      expect(held(list, counts)).toBe(20);
    });

    it('takes the money that came in last as what is still there', () => {
      expect(
        left(
          [came('a', '2026-12-01', 50), came('b', '2026-12-10', 100)],
          [counted('c', '2026-12-20', 120)],
        ),
      ).toEqual({ a: 30, b: 0 });
    });

    it('pays from what was counted first', () => {
      const a = came('a', '2026-12-10', 100);
      const counts = [counted('c', '2026-12-20', 20)];
      const list = [
        a,
        came('b', '2026-12-22', 60),
        paid('p', '2026-12-23', 30),
      ];
      expect(left(list, counts)).toEqual({ a: 80, b: 50 });
      expect(held(list, counts)).toBe(0);
    });

    it('says what went missing between two counts, on the day of the second', () => {
      const list = [came('a', '2026-12-10', 100)];
      const counts = [
        counted('c', '2026-12-31', 20),
        counted('d', '2027-01-31', 5),
      ];
      const state = runWallet(list, counts);
      expect(state.lots).toEqual([
        {
          id: 'a',
          counted: false,
          day: '2026-12-10',
          cents: 10000,
          left: 8000,
        },
        { id: 'd', counted: true, day: '2027-01-31', cents: 1500, left: 1500 },
      ]);
      expect(state.held).toBe(500);
    });

    it('explains what went missing', () => {
      const list = [
        came('a', '2026-12-10', 100),
        paid('p', '2027-01-31', 10, 'd'),
      ];
      const counts = [
        counted('c', '2026-12-31', 20),
        counted('d', '2027-01-31', 5),
      ];
      expect(left(list, counts)).toEqual({ a: 80, d: 5 });
      expect(held(list, counts)).toBe(5);
    });

    it('keeps dividing a withdrawal from before the count apart from it', () => {
      const a = came('a', '2026-12-10', 100);
      const counts = [counted('c', '2026-12-20', 20)];
      const list = [
        a,
        paid('p', '2026-12-10', 50, 'a'),
        paid('q', '2026-12-10', 30, 'a'),
      ];
      expect(left(list, counts)).toEqual({ a: 0 });
      expect(held(list, counts)).toBe(20);
    });

    it('takes what is entered after a count of the same day as paid after it', () => {
      const a = came('a', '2026-12-10', 100);
      const before = paid('p', '2026-12-20', 10);
      const counts = [counted('c', '2026-12-20', 20)];
      const after = paid('q', '2026-12-20', 5);
      expect(left([a, before, after], counts)).toEqual({ a: 70 });
      expect(held([a, before, after], counts)).toBe(15);
    });

    it('knows a withdrawal of the same day was there, whenever it is booked', () => {
      const counts = [counted('c', '2026-12-20', 100)];
      const a = came('a', '2026-12-20', 100);
      expect(left([a], counts)).toEqual({ a: 0 });
      expect(held([a], counts)).toBe(100);
    });

    it('knows a withdrawal booked just after the count was in it', () => {
      const counts = [counted('c', '2026-12-20', 100)];
      const a = came('a', '2026-12-22', 100);
      expect(left([a], counts)).toEqual({ a: 0 });
      expect(extras([a], counts)).toEqual({});
    });

    it('takes money nobody saw come in as already there', () => {
      const counts = [counted('c', '2026-12-20', 40)];
      expect(extras([], counts)).toEqual({ c: 40 });
      expect(held([], counts)).toBe(40);
    });

    it('takes back what it took for spent when it turns up again', () => {
      const list = [came('a', '2026-12-10', 100)];
      const counts = [
        counted('c', '2026-12-15', 20),
        counted('d', '2026-12-20', 50),
      ];
      expect(left(list, counts)).toEqual({ a: 50 });
      expect(extras(list, counts)).toEqual({});
    });

    it('pays with money from before the count when the count has no more', () => {
      const a = came('a', '2026-12-10', 100);
      const counts = [counted('c', '2026-12-20', 20)];
      const list = [a, paid('p', '2026-12-22', 30)];
      expect(left(list, counts)).toEqual({ a: 70 });
      expect(extras(list, counts)).toEqual({});
    });
  });

  it('never loses or invents a cent', () => {
    // A fixed sequence, so a failure can be repeated.
    let seed = 7;
    const random = (n: number) =>
      (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const day = () => `2026-12-${String(1 + random(28)).padStart(2, '0')}`;

    for (let round = 0; round < 400; round++) {
      at = 0;
      const movements: Movement[] = [];
      const counts: Count[] = [];
      for (let i = 0; i < 12; i++) {
        const kind = random(6);
        if (kind < 2) movements.push(came(`m${i}`, day(), 1 + random(200)));
        else if (kind < 5) {
          const lot = random(3)
            ? undefined
            : random(2)
              ? `m${random(12)}`
              : `c${random(12)}`;
          movements.push(paid(`m${i}`, day(), 1 + random(90), lot));
        } else {
          const on = day();
          if (counts.every((c) => c.day !== on)) {
            counts.push(counted(`c${i}`, on, random(120)));
          }
        }
      }
      const state = runWallet(movements, counts);
      const sum = (list: { cents: number }[]) =>
        list.reduce((total, x) => total + x.cents, 0);
      const unexplained = state.lots.reduce((total, l) => total + l.left, 0);

      expect(sum(movements) + sum(state.extras) - unexplained).toBe(state.held);
      expect(state.held).toBeGreaterThanOrEqual(0);
      for (const lot of state.lots) {
        expect(lot.left).toBeGreaterThanOrEqual(0);
        expect(lot.left).toBeLessThanOrEqual(lot.cents);
      }
      for (const e of state.extras) expect(e.cents).toBeGreaterThan(0);
    }
  });
});
