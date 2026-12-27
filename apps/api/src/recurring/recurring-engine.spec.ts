import {
  addMonths,
  LedgerRow,
  normalizePayee,
  payeeName,
  suggest,
  track,
  Tracked,
  TrackOptions,
} from './recurring-engine';

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

let nextId = 0;
const row = (
  date: string,
  amount: number,
  description: string,
  extra: Partial<LedgerRow> = {},
): LedgerRow => ({
  id: `t${++nextId}`,
  date: day(date),
  amount,
  description,
  iban: null,
  mcc: null,
  accountId: 'acc',
  categoryId: null,
  pending: false,
  ...extra,
});

/** One payment per date, all alike or with an amount each. */
const series = (
  description: string,
  dates: string[],
  amount: number | number[],
  extra: Partial<LedgerRow> = {},
) =>
  dates.map((d, i) =>
    row(d, Array.isArray(amount) ? amount[i] : amount, description, extra),
  );

const monthly = (first: string, count: number) =>
  Array.from({ length: count }, (_, i) => iso(addMonths(day(first), i)));

const payment = (over: Partial<Tracked> = {}): Tracked => ({
  id: 'p1',
  status: 'ACTIVE',
  cadence: 'MONTHLY',
  amount: 12.99,
  amountKnownOn: null,
  amountVaries: false,
  anchorDate: day('2026-12-05'),
  matchText: 'netflix com',
  matchIban: null,
  skippedUntil: null,
  endedAt: null,
  ...over,
});

const options = (today: string, known = today): TrackOptions => ({
  today: day(today),
  knownUntil: () => day(known),
});

const follow = (
  t: Tracked,
  ledger: LedgerRow[],
  today: string,
  known = today,
) => track([t], ledger, options(today, known)).states.get(t.id)!;

const find = (ledger: LedgerRow[], today: string, tracked: Tracked[] = []) => {
  const o = options(today);
  const found = suggest(tracked, ledger, track(tracked, ledger, o).used, o);
  // Accepting a suggestion must give exactly what it showed.
  found.forEach((s, i) => {
    const accepted = payment({ ...s, id: `new${i}`, amountKnownOn: null });
    const others = found
      .filter((other) => other !== s)
      .map((other, k) => payment({ ...other, id: `other${k}` }));
    const state = track([accepted, ...others], ledger, o).states.get(
      accepted.id,
    )!;
    expect(state).toMatchObject({ state: 'upcoming', priceChange: null });
    expect(iso(state.nextDate)).toBe(iso(s.nextDate));
    expect(state.payments.length).toBeGreaterThanOrEqual(s.payments.length);
    // …and it is not suggested a second time.
    const all = [...tracked, accepted, ...others];
    expect(suggest(all, ledger, track(all, ledger, o).used, o)).toEqual([]);
  });
  return found;
};

describe('payeeName', () => {
  it.each([
    ['NETFLIX.COM 823313', 'NETFLIX.COM'],
    [
      ' Recibo Iberdrola  Clientes 1013 - 12/2026 ',
      'Recibo Iberdrola Clientes',
    ],
    ['Movistar 5G', 'Movistar 5G'],
    ['20241205', '20241205'],
  ])('names %s "%s"', (input, expected) => {
    expect(payeeName(input)).toBe(expected);
  });
});

describe('normalizePayee', () => {
  it.each([
    ['NETFLIX.COM', 'netflix com'],
    ['Recibo Iberdrola Nº 0049384 marzo 2026', 'recibo iberdrola no'],
    ['COMPRA TARJ. 5402XXXXXXXX1234 SPOTIFY', 'compra tarj spotify'],
    ['Telefónica de España', 'telefonica de espana'],
    ['Amazon Prime*2K3LM9', 'amazon prime'],
    // nothing stable: better than nothing at all
    ['M365 2026', 'm365 2026'],
    ['***', ''],
  ])('%s → %s', (input, expected) => {
    expect(normalizePayee(input)).toBe(expected);
  });
});

describe('suggest', () => {
  it('finds a monthly subscription', () => {
    const [s, ...rest] = find(
      series('NETFLIX.COM', monthly('2026-09-05', 4), 12.99),
      '2026-12-27',
    );
    expect(rest).toEqual([]);
    expect(s).toMatchObject({
      name: 'NETFLIX.COM',
      cadence: 'MONTHLY',
      amount: 12.99,
      amountVaries: false,
      matchText: 'netflix com',
    });
    expect(iso(s.nextDate)).toBe('2027-01-05');
  });

  it('takes the usual day, not the one a weekend moved it to', () => {
    const [s] = find(
      series(
        'Comunidad',
        ['2026-08-03', '2026-09-01', '2026-10-01', '2026-11-02', '2026-12-01'],
        60,
      ),
      '2026-12-27',
    );
    expect(iso(s.anchorDate)).toBe('2026-12-01');
    expect(iso(s.nextDate)).toBe('2027-01-01');
  });

  it('keeps month-end billing at the month end', () => {
    const [s] = find(
      series(
        'Alquiler',
        ['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30'],
        900,
      ),
      '2026-12-15',
    );
    expect(s.cadence).toBe('MONTHLY');
    expect(iso(s.nextDate)).toBe('2026-12-31');
  });

  it.each([
    ['WEEKLY', ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24']],
    ['BIWEEKLY', ['2026-11-12', '2026-11-26', '2026-12-10', '2026-12-24']],
    ['BIMONTHLY', ['2026-07-10', '2026-09-10', '2026-11-10']],
    ['QUARTERLY', ['2026-05-20', '2026-08-20', '2026-11-20']],
    ['SEMIANNUAL', ['2026-04-15', '2026-10-15']],
    ['YEARLY', ['2025-06-01', '2026-06-02']],
  ])('recognises %s', (cadence, dates) => {
    const found = find(series('Cuota club', dates, 25), '2026-12-27');
    expect(found.map((s) => s.cadence)).toEqual([cadence]);
  });

  it('keeps one suggestion through a price rise, at the new price', () => {
    const found = find(
      series(
        'Spotify',
        monthly('2026-07-10', 6),
        [10.99, 10.99, 10.99, 10.99, 11.99, 11.99],
      ),
      '2026-12-27',
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ amount: 11.99, amountVaries: false });
    expect(found[0].payments).toHaveLength(6);
  });

  it('suggests a bill that varies with its usual amount', () => {
    const [s] = find(
      series(
        'Iberdrola Clientes',
        monthly('2026-08-12', 5),
        [61.2, 48.9, 55.1, 70.35, 88.4],
      ),
      '2026-12-27',
    );
    expect(s).toMatchObject({ amountVaries: true, amount: 61.2 });
  });

  it('picks the subscription out of other purchases at the same shop', () => {
    const found = find(
      [
        ...series('Amazon', monthly('2026-08-14', 5), 4.99),
        row('2026-08-20', 31.5, 'Amazon'),
        row('2026-09-02', 12, 'Amazon'),
        row('2026-09-03', 80.1, 'Amazon'),
        row('2026-11-28', 19.99, 'Amazon'),
      ],
      '2026-12-27',
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ amount: 4.99, cadence: 'MONTHLY' });
  });

  it('finds two contracts with the same company', () => {
    const found = find(
      [
        ...series('Vodafone', monthly('2026-09-03', 4), 15),
        ...series('Vodafone', monthly('2026-09-03', 4), 20),
      ],
      '2026-12-27',
    );
    expect(found.map((s) => s.amount)).toEqual([20, 15]);
  });

  it('uses the IBAN when the description never repeats', () => {
    const names = ['Alfa', 'Bravo', 'Charlie', 'Delta'];
    const found = find(
      monthly('2026-09-01', 4).map((d, i) =>
        row(d, 750, `Pago ${names[i]}`, { iban: 'ES9121000418450200051332' }),
      ),
      '2026-12-15',
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      matchText: null,
      matchIban: 'ES9121000418450200051332',
    });
  });

  it('does not take ordinary shopping for a bill', () => {
    const shop = (description: string, mcc: string | null) =>
      series(
        description,
        [
          '2026-09-04',
          '2026-09-12',
          '2026-09-19',
          '2026-10-02',
          '2026-10-10',
          '2026-10-25',
          '2026-11-07',
          '2026-11-20',
          '2026-12-05',
        ],
        [54.2, 80.1, 23.4, 61, 92.3, 45, 38.8, 71.2, 66],
        { mcc },
      );
    expect(find(shop('Mercadona', null), '2026-12-10')).toEqual([]);
    // Once a month, but different every time and at a supermarket
    expect(
      find(
        series(
          'Mercadona',
          monthly('2026-08-04', 5),
          [54.2, 80.1, 63.4, 61, 92.3],
          { mcc: '5411' },
        ),
        '2026-12-10',
      ),
    ).toEqual([]);
    // Twice the same amount half a year apart, among other purchases
    expect(
      find(
        [
          row('2026-03-01', 30, 'Zara'),
          row('2026-06-10', 45, 'Zara'),
          row('2026-07-22', 12, 'Zara'),
          row('2026-12-10', 45, 'Zara'),
        ],
        '2026-12-15',
      ),
    ).toEqual([]);
    // Cash
    expect(
      find(
        series('Cajero', monthly('2026-08-04', 5), 50, { mcc: '6011' }),
        '2026-12-10',
      ),
    ).toEqual([]);
  });

  it('leaves out one that is already over', () => {
    expect(
      find(series('Gimnasio', monthly('2026-03-01', 5), 30), '2026-12-27'),
    ).toEqual([]);
  });

  it('does not suggest again what is tracked or was turned down', () => {
    const ledger = series(
      'NETFLIX.COM',
      monthly('2026-07-05', 6),
      [9.99, 9.99, 9.99, 12.99, 12.99, 12.99],
    );
    for (const status of ['ACTIVE', 'ENDED', 'DISMISSED'] as const) {
      expect(find(ledger, '2026-12-27', [payment({ status })])).toEqual([]);
    }
  });
});

describe('track', () => {
  const netflix = (first: string, count: number) =>
    series('NETFLIX.COM', monthly(first, count), 12.99);

  it('is upcoming once this month is paid', () => {
    const s = follow(payment(), netflix('2026-09-05', 4), '2026-12-27');
    expect(s.state).toBe('upcoming');
    expect(iso(s.dueDate)).toBe('2027-01-05');
    expect(s.payments.map((p) => iso(p.date))).toEqual(
      monthly('2026-09-05', 4),
    );
    expect(s.priceChange).toBeNull();
  });

  it('counts a payment made a few days early for its own due date', () => {
    const s = follow(
      payment(),
      [...netflix('2026-10-05', 3), row('2027-01-02', 12.99, 'NETFLIX.COM')],
      '2027-01-03',
    );
    expect(s.state).toBe('upcoming');
    expect(iso(s.dueDate)).toBe('2027-02-05');
  });

  it('is due, then late, then stopped as payments fail to arrive', () => {
    const ledger = netflix('2026-10-05', 3);
    expect(follow(payment(), ledger, '2027-01-05').state).toBe('upcoming');
    expect(follow(payment(), ledger, '2027-01-08').state).toBe('due');

    const late = follow(payment(), ledger, '2027-01-12');
    expect(late.state).toBe('late');
    expect(iso(late.dueDate)).toBe('2027-01-05');
    expect(iso(late.nextDate)).toBe('2027-02-05');

    expect(follow(payment(), ledger, '2027-02-12').state).toBe('stopped');
  });

  it('calls nothing late that the bank data does not reach', () => {
    const s = follow(
      payment(),
      netflix('2026-10-05', 3),
      '2027-02-12',
      '2027-01-06', // consent expired: last sync
    );
    expect(s.state).toBe('due');
  });

  it('reports a new price until it is accepted', () => {
    const ledger = [
      ...netflix('2026-10-05', 3),
      row('2027-01-05', 14.99, 'NETFLIX.COM'),
    ];
    const s = follow(payment(), ledger, '2027-01-10');
    expect(s.priceChange).toEqual({
      from: 12.99,
      to: 14.99,
      date: day('2027-01-05'),
    });
    expect(s.expected).toBe(14.99);

    const accepted = payment({
      amount: 14.99,
      amountKnownOn: day('2027-01-05'),
    });
    expect(follow(accepted, ledger, '2027-01-10').priceChange).toBeNull();
    // The price was set by hand to something the bank has not charged yet
    const ahead = payment({ amount: 16, amountKnownOn: day('2027-01-05') });
    const next = follow(ahead, ledger, '2027-01-10');
    expect(next.priceChange).toBeNull();
    expect(next.expected).toBe(16);
  });

  it('does not take a pending amount for a new price', () => {
    const s = follow(
      payment(),
      [
        ...netflix('2026-10-05', 3),
        row('2027-01-05', 14.99, 'NETFLIX.COM', { pending: true }),
      ],
      '2027-01-06',
    );
    expect(s.state).toBe('upcoming');
    expect(s.priceChange).toBeNull();
  });

  it('notices the end of a cheap trial', () => {
    const s = follow(
      payment({ amount: 0.99, matchText: 'disney plus' }),
      [
        ...series('Disney Plus', monthly('2026-10-05', 3), 0.99),
        row('2027-01-05', 9.99, 'Disney Plus'),
      ],
      '2027-01-10',
    );
    expect(s.priceChange).toMatchObject({ from: 0.99, to: 9.99 });
  });

  it('does not take another purchase at the same shop for the payment', () => {
    const s = follow(
      payment({ amount: 4.99, matchText: 'amazon' }),
      [
        ...series('Amazon', monthly('2026-09-05', 4), 4.99),
        row('2026-09-20', 31, 'Amazon'),
        row('2026-10-11', 55, 'Amazon'),
        row('2026-11-18', 24, 'Amazon'),
        row('2026-12-22', 75, 'Amazon'),
        row('2027-01-07', 80, 'Amazon'),
      ],
      '2027-01-15',
    );
    expect(s.state).toBe('late');
    expect(s.priceChange).toBeNull();
  });

  it('never reports a price change on a bill that varies', () => {
    const s = follow(
      payment({ amountVaries: true, amount: 60, matchText: 'iberdrola' }),
      series('Iberdrola', monthly('2026-08-05', 5), [50, 60, 70, 90, 110]),
      '2026-12-27',
    );
    expect(s.priceChange).toBeNull();
    expect(s.expected).toBe(70);
  });

  it('follows the billing day when it moves for good', () => {
    const s = follow(
      payment({ anchorDate: day('2026-10-05') }),
      series('NETFLIX.COM', ['2026-10-05', '2026-11-05', '2026-12-18'], 12.99),
      '2026-12-27',
    );
    expect(iso(s.dueDate)).toBe('2027-01-18');
  });

  it('respects a due date the user set, whatever the history says', () => {
    const s = follow(
      payment({ anchorDate: day('2027-01-20') }),
      netflix('2026-10-05', 3),
      '2026-12-27',
    );
    expect(s.state).toBe('upcoming');
    expect(iso(s.dueDate)).toBe('2027-01-20');
    expect(s.payments).toHaveLength(3);
  });

  it('moves on when a payment is skipped', () => {
    const s = follow(
      payment({ skippedUntil: day('2027-01-05') }),
      netflix('2026-10-05', 3),
      '2027-01-20',
    );
    expect(s.state).toBe('upcoming');
    expect(iso(s.dueDate)).toBe('2027-02-05');
  });

  it('gives each of two contracts with one company its own payments', () => {
    const a = payment({ id: 'a', amount: 15, matchText: 'vodafone' });
    const b = payment({ id: 'b', amount: 20, matchText: 'vodafone' });
    const ledger = [
      ...series('Vodafone', monthly('2026-10-05', 3), 15),
      ...series('Vodafone', monthly('2026-10-05', 3), 20),
      row('2027-01-05', 16.5, 'Vodafone'),
      row('2027-01-05', 22, 'Vodafone'),
    ];
    const { states } = track([a, b], ledger, options('2027-01-10'));
    expect(states.get('a')!.payments.map((p) => p.amount)).toEqual([
      15, 15, 15, 16.5,
    ]);
    expect(states.get('b')!.payments.map((p) => p.amount)).toEqual([
      20, 20, 20, 22,
    ]);
  });

  it('says so when something that ended is charged again', () => {
    const ended = payment({ status: 'ENDED', endedAt: day('2026-12-10') });
    const ledger = netflix('2026-10-05', 3);
    expect(follow(ended, ledger, '2027-01-10').chargedAfterEnd).toBeNull();

    const again = row('2027-01-05', 12.99, 'NETFLIX.COM');
    expect(
      follow(ended, [...ledger, again], '2027-01-10').chargedAfterEnd,
    ).toMatchObject({ id: again.id });
  });

  it('lists the due dates of a period', () => {
    const s = follow(
      payment({
        cadence: 'WEEKLY',
        anchorDate: day('2026-12-24'),
        matchText: 'clase',
      }),
      series('Clase', ['2026-12-10', '2026-12-17', '2026-12-24'], 12.99),
      '2026-12-27',
    );
    expect(s.dueBetween(day('2026-12-01'), day('2027-01-14')).map(iso)).toEqual(
      ['2026-12-31', '2027-01-07', '2027-01-14'],
    );
  });
});
