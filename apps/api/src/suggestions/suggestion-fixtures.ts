import { Entry } from './history';

/** Test data only. Dates as YYYY-MM-DD. */
let next = 0;
export function entry(
  date: string,
  amount: number,
  description: string,
  categoryId: string | null = null,
  extra: Partial<Entry> = {},
): Entry {
  return {
    id: `t${++next}`,
    date: new Date(`${date}T00:00:00.000Z`),
    amount,
    description,
    iban: null,
    mcc: null,
    categoryId,
    ruleId: null,
    split: false,
    ...extra,
  };
}

/** One entry a month, from `from` (YYYY-MM) on. */
export function monthly(
  from: string,
  count: number,
  make: (month: string, index: number) => Entry | Entry[],
): Entry[] {
  const [y, m] = from.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return make(d.toISOString().slice(0, 7), i);
  }).flat();
}

/** A year of an ordinary household, as a Spanish bank would write it. */
export function household(): Entry[] {
  return monthly('2026-01', 12, (month) => [
    entry(`${month}-02`, -70, 'COMPRA TARJ. 5402 MERCADONA VALENCIA', 'food'),
    entry(`${month}-09`, -65, 'COMPRA TARJ. 5402 MERCADONA MADRID', 'food'),
    entry(`${month}-05`, -30, 'COMPRA TARJ. 5402 CONSUM VALENCIA', 'food'),
    entry(`${month}-06`, -45, 'COMPRA TARJ. 5402 REPSOL AUTOVIA', 'car'),
    entry(`${month}-12`, -20, 'COMPRA TARJ. 5402 CINES LYS VALENCIA', 'fun'),
    entry(`${month}-15`, -28, 'COMPRA TARJ. 5402 AMAZON MADRID', 'home'),
    entry(`${month}-16`, -13, 'COMPRA TARJ. 5402 AMAZON MADRID', 'fun'),
    entry(`${month}-03`, -60, 'RECIBO IBERDROLA CLIENTES', 'bills'),
    entry(`${month}-04`, -35, 'RECIBO DIGI SPAIN TELECOM', 'bills'),
    entry(`${month}-01`, -14, 'RECIBO GIMNASIO SPARTA', 'health'),
    entry(`${month}-28`, 2100, 'NOMINA ACME SL', 'salary'),
  ]);
}
