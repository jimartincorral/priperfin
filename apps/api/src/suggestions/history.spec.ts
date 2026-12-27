import { fillerWords, History, leadingPhrases } from './history';
import { normalizePayee } from '../recurring/recurring-engine';
import { entry, household, monthly } from './suggestion-fixtures';

const ask = (history: History, description: string, extra = {}) =>
  history.predict(entry('2026-12-20', -25, description, null, extra));

describe('History', () => {
  const history = new History(household());

  it('repeats what was chosen for the same payee', () => {
    expect(ask(history, 'COMPRA TARJ. 9911 REPSOL AUTOVIA')).toEqual({
      categoryId: 'car',
      because: {
        kind: 'payee',
        text: 'compra tarj repsol autovia',
        agree: 12,
        total: 12,
      },
    });
  });

  it('knows a shop in another town by its name', () => {
    expect(ask(history, 'COMPRA TARJ. 5402 MERCADONA SEVILLA')).toEqual({
      categoryId: 'food',
      because: { kind: 'words', text: 'mercadona', agree: 20, total: 20 },
    });
  });

  it('never decides by the words the bank adds or by the town', () => {
    expect(ask(history, 'COMPRA TARJ. 5402 FARMACIA VALENCIA')).toBeNull();
    expect(ask(history, 'RECIBO SEGURO HOGAR')).toBeNull();
  });

  it('stays silent about a payee filed under several categories', () => {
    expect(ask(history, 'COMPRA TARJ. 5402 AMAZON MADRID')).toBeNull();
  });

  it('sends a refund where the purchase went', () => {
    const refund = entry('2026-12-20', 45, 'COMPRA TARJ. 5402 REPSOL AUTOVIA');
    expect(history.predict(refund)?.categoryId).toBe('car');
  });

  it('follows a change of mind after three equal choices', () => {
    const moved = new History([
      ...monthly('2026-01', 9, (m) => entry(`${m}-10`, -9, 'Netflix', 'fun')),
      ...monthly('2026-10', 3, (m) => entry(`${m}-10`, -9, 'Netflix', 'bills')),
    ]);
    expect(ask(moved, 'Netflix')).toMatchObject({
      categoryId: 'bills',
      because: { agree: 3, total: 3 },
    });
  });

  it('needs more than one choice', () => {
    const once = new History([entry('2026-11-01', -9, 'Bazar Luna', 'home')]);
    expect(ask(once, 'Bazar Luna')).toBeNull();
  });

  it('recognises an account whatever the description says', () => {
    const iban = 'ES9121000418450200051332';
    const rent = new History(
      monthly('2026-08', 4, (m, i) =>
        entry(`${m}-01`, -700, `Alquiler ref ${'abcd'[i]}`, 'rent', { iban }),
      ),
    );
    expect(ask(rent, 'Transferencia', { iban })).toMatchObject({
      categoryId: 'rent',
      because: { kind: 'iban' },
    });
  });

  it('falls back to the kind of shop when that always means one category', () => {
    const fuel = (d: string, name: string) =>
      entry(d, -40, name, 'car', { mcc: '5541' });
    const history = new History([
      fuel('2026-06-01', 'Repsol'),
      fuel('2026-07-01', 'Cepsa'),
      fuel('2026-08-01', 'Shell'),
      fuel('2026-09-01', 'Galp'),
      fuel('2026-10-01', 'Ballenoil'),
    ]);
    expect(ask(history, 'Petroprix', { mcc: '5541' })).toEqual({
      categoryId: 'car',
      because: { kind: 'mcc', text: '5541', agree: 5, total: 5 },
    });
    expect(ask(history, 'Petroprix', { mcc: '5999' })).toBeNull();
  });

  it('ignores divided transactions', () => {
    const split = new History(
      monthly('2026-01', 6, (m) =>
        entry(`${m}-10`, -90, 'Ikea', 'home', { split: true }),
      ),
    );
    expect(ask(split, 'Ikea')).toBeNull();
  });
});

describe('fillerWords', () => {
  it('finds what the bank puts in front, in any language', () => {
    const filler = fillerWords(
      household().map((e) => ({
        payee: normalizePayee(e.description),
        categoryId: e.categoryId!,
      })),
    );
    expect(filler).toEqual(new Set(['compra', 'tarj']));
    expect(
      leadingPhrases('compra tarj cines lys valencia'.split(' '), filler),
    ).toEqual(['cines lys valencia', 'cines lys', 'cines']);
  });
});
