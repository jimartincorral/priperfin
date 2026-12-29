/**
 * What a loan costs and what repaying it early saves, and what buying a home
 * takes. Ported from HipoCalc, the mortgage calculator PriPerFin's loans come
 * from: French amortisation, where the payment stays the same until something
 * changes. In whole cents, as the server counts the loan itself, so that both
 * give the same figures.
 */

const toCents = (n: number) => Math.round(n * 100);
const fromCents = (n: number) => n / 100;

/** With `final`, the last of the payments is that much. */
const instalmentCents = (owed: number, monthlyRate: number, months: number, final = 0): number => {
  if (months <= 0) return owed;
  if (final && months > 1) {
    // Never more than is owed: the others at least pay the interest.
    const last = Math.min(final, owed);
    if (monthlyRate === 0) return Math.round((owed - last) / (months - 1));
    const growth = (1 + monthlyRate) ** (months - 1);
    const rest = owed - last / (growth * (1 + monthlyRate));
    return Math.round((rest * monthlyRate * growth) / (growth - 1));
  }
  if (monthlyRate === 0) return Math.round(owed / months);
  const growth = (1 + monthlyRate) ** months;
  return Math.round((owed * monthlyRate * growth) / (growth - 1));
};

/**
 * The monthly payment that clears `owed` in `months`, the last one being
 * `final` when there is one; `rate` is per cent a year.
 */
export function monthlyPayment(owed: number, rate: number, months: number, final = 0): number {
  return fromCents(instalmentCents(toCents(owed), rate / 1200, months, toCents(final)));
}

export interface ExtraPlan {
  /**
   * once: `amount` in one month. monthly: `amount` more every month. total:
   * whatever the payment leaves of `amount`, so the same sum every month.
   */
  kind: 'once' | 'monthly' | 'total';
  amount: number;
  /** The month it starts, or happens in: 1 is the next payment. */
  from: number;
  /** Per cent of what is repaid early, charged by the bank. */
  fee: number;
}

export interface LoanRun {
  /** How many payments it takes. */
  months: number;
  interest: number;
  fees: number;
  extra: number;
  /** The bank's payment once the first extra is in, or the first one without. */
  payment: number;
  /** Owed after each payment. */
  owed: number[];
}

/**
 * Runs a loan from today to its end. With `extra`, `shorter` keeps the payment
 * and ends sooner; otherwise the end stays and the payment goes down.
 */
export function runLoan(
  loan: { owed: number; rate: number; months: number; payment?: number; final?: number | null },
  extra?: ExtraPlan,
  shorter = false,
): LoanRun {
  const r = loan.rate / 1200;
  let owed = toCents(loan.owed);
  const final = toCents(loan.final ?? 0);
  let payment = loan.payment ? toCents(loan.payment) : instalmentCents(owed, r, loan.months, final);
  let after = payment;
  let changed = false;
  const run = { interest: 0, fees: 0, extra: 0 };
  const left: number[] = [];

  for (let month = 1; owed > 0 && month <= loan.months; month++) {
    const interest = Math.round(owed * r);
    // Sooner done: the larger last payment comes as soon as it clears the rest.
    const last = month === loan.months
      || (final > 0 && shorter && changed && owed + interest <= final + payment * 0.005);
    const repaid = last ? owed : Math.min(owed, Math.max(0, payment - interest));
    owed -= repaid;
    run.interest += interest;

    if (extra && owed > 0 && (extra.kind === 'once' ? month === extra.from : month >= extra.from)) {
      const wanted = extra.kind === 'total' ? toCents(extra.amount) - payment : toCents(extra.amount);
      const early = Math.min(owed, Math.max(0, wanted));
      if (early > 0) {
        owed -= early;
        run.extra += early;
        run.fees += Math.round((early * extra.fee) / 100);
        if (!shorter) payment = instalmentCents(owed, r, loan.months - month, final);
        if (!changed && owed > 0) after = payment;
        changed = true;
      }
    }
    left.push(fromCents(owed));
  }
  return {
    months: left.length,
    interest: fromCents(run.interest),
    fees: fromCents(run.fees),
    extra: fromCents(run.extra),
    payment: fromCents(after),
    owed: left,
  };
}

// ---- Buying a home ----

export interface Region {
  id: string;
  name: string;
  /** Transfer tax on a second-hand home (ITP), and its reduced rate. */
  transfer: number;
  reduced: number;
  /** Stamp duty on a new home (AJD), on top of VAT. */
  stamp: number;
  /** VAT on a new home, or IGIC in the Canary Islands. */
  vat: number;
}

const region = (id: string, name: string, transfer: number, reduced: number, stamp: number, vat = 10): Region =>
  ({ id, name, transfer, reduced, stamp, vat });

/**
 * Usual rates in Spain, from HipoCalc. They change, and some regions charge
 * more above a price, so the screen lets every percentage be changed.
 */
export const REGIONS: Region[] = [
  region('andalucia', 'Andalucía', 7, 3.5, 1.2),
  region('aragon', 'Aragón', 8, 5, 1.5),
  region('asturias', 'Asturias', 8, 3, 1.2),
  region('canarias', 'Canarias', 6.5, 4, 1, 6.5),
  region('cantabria', 'Cantabria', 10, 5, 1.5),
  region('castilla_leon', 'Castilla y León', 8, 4, 1.5),
  region('castilla_mancha', 'Castilla-La Mancha', 9, 5, 1.5),
  region('cataluna', 'Cataluña', 10, 5, 1.5),
  region('ceuta_melilla', 'Ceuta y Melilla', 6, 3, 0.5),
  region('valencia', 'Comunidad Valenciana', 10, 6, 1.5),
  region('extremadura', 'Extremadura', 8, 7, 1.5),
  region('galicia', 'Galicia', 8, 3, 1.5),
  region('baleares', 'Illes Balears', 8, 4, 1.5),
  region('la_rioja', 'La Rioja', 7, 5, 1),
  region('madrid', 'Madrid', 6, 5.4, 0.75),
  region('murcia', 'Murcia', 8, 3, 1.5),
  region('navarra', 'Navarra', 6, 5, 0.5),
  region('pais_vasco', 'País Vasco', 4, 2.5, 0.5),
];

export type HomeKind = 'used' | 'new';

/** The tax on a purchase, in per cent of the price; 0 for a region not listed. */
export function purchaseTax(regionId: string, kind: HomeKind, reduced: boolean): number {
  const found = REGIONS.find((r) => r.id === regionId);
  if (!found) return 0;
  if (kind === 'new') return Math.round((found.vat + found.stamp) * 100) / 100;
  return reduced ? found.reduced : found.transfer;
}

export interface PurchaseCosts {
  notary: number;
  registry: number;
  agency: number;
  valuation: number;
}

const between = (low: number, value: number, high: number) => Math.round(Math.min(high, Math.max(low, value)));

/** What the other costs usually come to in Spain, for a price. */
export function usualCosts(price: number): PurchaseCosts {
  return {
    notary: between(650, 600 + price * 0.0012, 1400),
    registry: between(350, 300 + price * 0.0006, 750),
    agency: 350,
    valuation: 350,
  };
}

/** What a purchase takes: the savings needed and the loan for the rest. */
export function purchase(input: {
  price: number;
  /** Per cent of the price that is borrowed. */
  financed: number;
  /** Per cent of the price. */
  tax: number;
  costs: PurchaseCosts;
}) {
  const loan = Math.round((input.price * Math.min(100, Math.max(0, input.financed))) / 100);
  const deposit = input.price - loan;
  const tax = Math.round(input.price * input.tax) / 100;
  const { notary, registry, agency, valuation } = input.costs;
  const costs = notary + registry + agency + valuation;
  return { loan, deposit, tax, costs, needed: deposit + tax + costs };
}
