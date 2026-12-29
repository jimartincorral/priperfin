import {
  bankWording,
  Named,
  PayeeBook,
  plainText,
  tidyName,
} from './payee-names';
import { nameKey, suggestNames, TextUse } from './payee-suggestions';

const TOWNS = ['MADRID', 'GETAFE', 'VALENCIA'];
const SHOPS: [string, string][] = [
  ['SUPER SOL', 'food'],
  ['FRUTAS EL HUERTO', 'food'],
  ['PANADERIA DE LA ABUELA SL', 'food'],
  ['BAR PEPE', 'out'],
  ['LA TERRAZA', 'out'],
  ['EL RINCON AZUL', 'clothes'],
  ['H&M', 'clothes'],
  ['BP', 'fuel'],
  ['FARMACIA LOPEZ', 'health'],
  ['FARMACIA CENTRAL', 'health'],
  ['MUEBLES NORTE', 'home'],
  ['CINES LUZ', 'fun'],
  ['TALLER RUIZ', 'car'],
];
const PEOPLE: [string, string][] = [
  ['ANA RUIZ', 'income'],
  ['LUIS SANZ', 'out'],
  ['EVA MAS', 'home'],
  ['MARIA GIL', 'fun'],
];
/** As a Spanish bank writes them, in one to three towns each. */
const TEXTS = [
  ...SHOPS.flatMap(([shop, category], i) =>
    TOWNS.slice(0, 1 + (i % 3)).map((town) => ({
      description: `COMPRA TARJ. 4821XXXX ${shop} 0${231 + i} ${town} ES`,
      category,
    })),
  ),
  ...PEOPLE.flatMap(([person, category], i) => [
    { description: `TRANSFERENCIA DE ${person} REF ${i}8821`, category },
    { description: `BIZUM A FAVOR DE ${person}`, category },
  ]),
];
const BANK = bankWording(TEXTS);
const tidy = (description: string) => tidyName(description, BANK);

const named = (over: Partial<Named>): Named => ({
  id: 'p1',
  name: 'Super Sol',
  words: [],
  ibans: [],
  category: null,
  ...over,
});

describe('plainText', () => {
  it('leaves out what changes from one payment to the next', () => {
    expect(plainText('COMPRA 12/11 Panadería-Sol 0231 ref. 8821A')).toBe(
      'compra panaderia sol ref',
    );
    expect(plainText('NOMINA DICIEMBRE 4821XXXX XXX9 EMPRESA')).toBe(
      'nomina empresa',
    );
  });

  it('keeps single letters, for names that have nothing else', () => {
    expect(plainText('H&M 0207')).toBe('h m');
  });
});

describe('tidyName', () => {
  it.each([
    ['COMPRA TARJ. 4821XXXX SUPER SOL 0231 MADRID ES', 'Super Sol'],
    ['COMPRA TARJ. 4821XXXX H&M 0237 MADRID ES', 'H&M'],
    ['COMPRA TARJ. 4821XXXX BP 0238 GETAFE ES', 'BP'],
    ['COMPRA TARJ. 4821XXXX E.S. RUTA SIETE', 'E.S. Ruta Siete'],
    ['COMPRA TARJ. 4821XXXX LA TERRAZA 0235 MADRID ES', 'La Terraza'],
    [
      'COMPRA TARJ. 4821XXXX PANADERIA DE LA ABUELA SL 0233 VALENCIA ES',
      'Panaderia de la Abuela SL',
    ],
    ['TRANSFERENCIA DE ANA RUIZ REF 08821', 'Ana Ruiz'],
    ['BIZUM A FAVOR DE ANA RUIZ', 'Ana Ruiz'],
  ])('%s is %s', (text, name) => {
    expect(tidy(text)).toBe(name);
  });

  it('knows the wording for shops it has not seen', () => {
    expect(
      tidy('COMPRA TARJ. 4821XXXX NUEVA TIENDA*8KD92 0999 VALENCIA ES'),
    ).toBe('Nueva Tienda');
  });

  it('does not take what is bought for wording', () => {
    expect(tidy('COMPRA TARJ. 4821XXXX FARMACIA LOPEZ 0239 MADRID ES')).toBe(
      'Farmacia Lopez',
    );
  });

  it('always leaves something', () => {
    expect(tidy('BIZUM')).toBe('Bizum');
    expect(tidy('123456')).toBe('123456');
    expect(tidy('COMPRA TARJ. 4821XXXX MADRID ES')).toBe('Madrid ES');
  });

  it('keeps how a text is written that is not all in capitals', () => {
    expect(tidy('Cena en el iBar')).toBe('Cena en el iBar');
  });

  it('takes nothing away with little to go by', () => {
    expect(
      tidyName(
        'COMPRA TARJ. SUPER SOL MADRID',
        bankWording([
          { description: 'COMPRA TARJ. SUPER SOL MADRID', category: null },
          { description: 'COMPRA TARJ. BAR PEPE MADRID', category: null },
        ]),
      ),
    ).toBe('Compra Tarj. Super Sol Madrid');
  });

  it('finds the wording without a single category, given enough texts', () => {
    const bank = bankWording(
      TEXTS.map(({ description }) => ({ description, category: null })),
    );
    expect(
      tidyName('COMPRA TARJ. 4821XXXX SUPER SOL 0231 MADRID ES', bank),
    ).toBe('Super Sol');
  });
});

describe('PayeeBook', () => {
  const text = 'COMPRA TARJ. 4821XXXX SUPER SOL 0231 MADRID ES';

  it('puts a name the user gave first', () => {
    const book = new PayeeBook([named({ words: ['super sol'] })], BANK);
    expect(book.shown({ description: text })).toEqual({
      id: 'p1',
      key: 'super sol',
      name: 'Super Sol',
    });
    // Whole words only
    expect(book.named({ description: 'SUPER SOLUCIONES' })).toBeNull();
  });

  it('goes by the bank account before the words, and the longest words', () => {
    const book = new PayeeBook(
      [
        named({ words: ['super sol'] }),
        named({ id: 'p2', name: 'Fuel', words: ['super sol gas'] }),
        named({ id: 'p3', name: 'Landlord', ibans: ['ES11'] }),
      ],
      BANK,
    );
    expect(book.named({ description: 'SUPER SOL GAS 22' })?.id).toBe('p2');
    expect(book.named({ description: text, iban: 'ES11' })?.id).toBe('p3');
    expect(book.named({ description: text, iban: 'ES22' })?.id).toBe('p1');
  });

  it('shows the bank text when tidying is off, except for given names', () => {
    const book = new PayeeBook([named({ words: ['bar pepe'] })], BANK, false);
    expect(book.shown({ description: text })).toEqual({
      id: null,
      key: 'super sol',
      name: text,
    });
    expect(book.shown({ description: 'BAR PEPE 022' }).name).toBe('Super Sol');
  });

  it('leaves what the user typed and own transfers alone', () => {
    const book = new PayeeBook([named({ words: ['super sol'] })], BANK);
    expect(
      book.shown({ description: 'COMPRA TARJ. REGALO', byHand: true }).name,
    ).toBe('COMPRA TARJ. REGALO');
    expect(book.shown({ description: text, own: true })).toEqual({
      id: null,
      key: '',
      name: 'Super Sol',
    });
  });

  it('gives an income category only to money that came in', () => {
    const book = new PayeeBook([
      named({ words: ['empresa'], category: { id: 'pay', type: 'INCOME' } }),
      named({
        id: 'p2',
        words: ['super sol'],
        category: { id: 'food', type: 'EXPENSE' },
      }),
    ]);
    expect(book.categoryFor({ description: 'EMPRESA' }, 1500)).toBe('pay');
    expect(book.categoryFor({ description: 'EMPRESA' }, -20)).toBeNull();
    // A refund
    expect(book.categoryFor({ description: text }, 12)).toBe('food');
    expect(book.categoryFor({ description: 'OTHER' }, -12)).toBeNull();
  });
});

describe('suggestNames', () => {
  const use = (
    description: string,
    payments = 2,
    category: string | null = null,
    iban: string | null = null,
  ): TextUse => ({ description, iban, payments, category });
  const book = new PayeeBook([], BANK);
  // Towns that only came up at a few places, so they are still in the names
  const rare = [
    use('COMPRA TARJ. 4821XXXX TIENDA VERDE 0301 ALCALA', 1),
    use('COMPRA TARJ. 4821XXXX TIENDA VERDE 0302 TOLEDO', 1),
    use('COMPRA TARJ. 4821XXXX OPTICA CLARA 0303 ALCALA', 1),
    use('COMPRA TARJ. 4821XXXX KIOSCO TREN 0304 TOLEDO', 1),
  ];

  it('offers one name for a shop in several towns', () => {
    const found = suggestNames(
      [
        ...rare,
        use('COMPRA TARJ. 4821XXXX SUPER SOL 0231 MADRID ES', 9, 'food'),
        use('COMPRA TARJ. 4821XXXX SUPER SOL 0410 ALCALA', 3, 'food'),
        use('COMPRA TARJ. 4821XXXX SUPER SOL 0411 TOLEDO', 1, 'food'),
      ],
      book,
    );
    expect(found).toEqual([
      {
        kind: 'payee-new',
        name: 'Super Sol',
        words: ['super sol'],
        ibans: [],
        payments: 13,
        shown: ['Super Sol', 'Super Sol Alcala', 'Super Sol Toledo'],
      },
    ]);
    expect(nameKey(found[0])).toBe('payee-new|super sol');
  });

  it('keeps apart what only starts the same', () => {
    expect(
      suggestNames(
        [
          use('COMPRA TARJ. 4821XXXX FARMACIA LOPEZ 0239 MADRID ES', 5),
          use('COMPRA TARJ. 4821XXXX FARMACIA CENTRAL 0240 MADRID ES', 5),
        ],
        book,
      ),
    ).toEqual([]);
  });

  it('offers none for one name, a few payments or a name that is there', () => {
    const both = [
      ...rare,
      use('SUPER SOL ALCALA', 1),
      use('SUPER SOL TOLEDO', 1),
    ];
    expect(suggestNames([use('SUPER SOL', 20)], book)).toEqual([]);
    expect(suggestNames(both, book)).toEqual([]);
    expect(
      suggestNames(
        [...both, use('SUPER SOL', 5)],
        new PayeeBook([named({ words: ['super sol'] })], BANK),
      ),
    ).toEqual([]);
  });

  it('takes one bank account with changing texts for one payee', () => {
    const [found, ...more] = suggestNames(
      [
        use('TRANSFERENCIA DE ANA RUIZ REF 1', 4, null, 'ES11'),
        use('RUIZ ANA ALQUILER', 1, null, 'ES11'),
      ],
      book,
    );
    expect(more).toEqual([]);
    expect(found).toMatchObject({
      name: 'Ana Ruiz',
      words: [],
      ibans: ['ES11'],
      payments: 5,
    });
  });

  it('does not take a payment service for one payee', () => {
    expect(
      suggestNames(
        [
          use('TIENDA VERDE', 4, null, 'ES99'),
          use('OPTICA CLARA', 4, null, 'ES99'),
        ],
        book,
      ),
    ).toEqual([]);
  });

  it('does not ask again for what was turned down', () => {
    expect(
      suggestNames(
        [...rare, use('SUPER SOL ALCALA', 3), use('SUPER SOL TOLEDO', 3)],
        book,
        (key) => key === 'payee-new|super sol',
      ),
    ).toEqual([]);
  });
});
