import { describe, expect, it } from 'vitest'
import { monthlyPayment, purchase, purchaseTax, runLoan, usualCosts, type ExtraPlan } from './mortgage'

/** The figures of HipoCalc for the same loan; it does not round every month. */
const loan = { owed: 150_000, rate: 2.5, months: 300 }
const extra = (plan: Partial<ExtraPlan>): ExtraPlan => ({ kind: 'once', amount: 0, from: 1, fee: 0, ...plan })
const near = (value: number, expected: number) => expect(Math.abs(value - expected)).toBeLessThan(1)

describe('a loan', () => {
  it('has the payment and interest of the calculator it comes from', () => {
    expect(monthlyPayment(150_000, 2.5, 300)).toBe(672.93)
    const run = runLoan(loan)
    expect(run.months).toBe(300)
    expect(run.payment).toBe(672.93)
    near(run.interest, 51_877.53)
    near(run.owed[11], 145_624.99)
    near(run.owed[119], 100_920.21)
    expect(run.owed.at(-1)).toBe(0)
  })

  it('works without interest, and with nothing owed', () => {
    expect(runLoan({ owed: 12_000, rate: 0, months: 24 })).toMatchObject({ payment: 500, months: 24, interest: 0 })
    expect(runLoan({ owed: 0, rate: 2, months: 10 }).months).toBe(0)
  })

  it('keeps the payment the bank charges, and clears the rest at the end', () => {
    const run = runLoan({ owed: 1000, rate: 0, months: 3, payment: 300 })
    expect(run.owed).toEqual([700, 400, 0])
  })
})

describe('repaying early', () => {
  it('once: a lower payment, or an earlier end', () => {
    const plan = extra({ amount: 10_000, from: 12, fee: 1 })
    const lower = runLoan(loan, plan)
    expect(lower).toMatchObject({ months: 300, payment: 626.72, fees: 100, extra: 10_000 })
    near(lower.interest, 48_569.21)
    const shorter = runLoan(loan, plan, true)
    expect(shorter).toMatchObject({ months: 274, payment: 672.93, fees: 100 })
    near(shorter.interest, 44_144.22)
  })

  it('every month', () => {
    const plan = extra({ kind: 'monthly', amount: 100 })
    const lower = runLoan(loan, plan)
    expect(lower.months).toBe(300)
    near(lower.interest, 46_852.21)
    const shorter = runLoan(loan, plan, true)
    expect(shorter.months).toBe(249)
    near(shorter.interest, 42_392.15)
  })

  it('up to the same sum every month: it ends the same day either way', () => {
    const plan = extra({ kind: 'total', amount: 900 })
    const lower = runLoan(loan, plan)
    const shorter = runLoan(loan, plan, true)
    expect([lower.months, shorter.months]).toEqual([205, 205])
    near(lower.interest, 34_447.92)
    near(shorter.interest, 34_447.92)
  })

  it('never repays more than is owed, nor less than nothing', () => {
    const all = runLoan(loan, extra({ amount: 1_000_000 }))
    expect(all.months).toBe(1)
    expect(all.owed).toEqual([0])
    near(all.extra, 150_000 - 360.43)
    expect(runLoan(loan, extra({ kind: 'total', amount: 500 }))).toEqual(runLoan(loan))
  })
})

describe('buying a home', () => {
  it('adds up the deposit, the tax and the costs', () => {
    const costs = usualCosts(200_000)
    expect(costs).toEqual({ notary: 840, registry: 420, agency: 350, valuation: 350 })
    expect(purchase({ price: 200_000, financed: 80, tax: 6, costs })).toEqual({
      loan: 160_000, deposit: 40_000, tax: 12_000, costs: 1960, needed: 53_960,
    })
  })

  it('keeps the usual costs within what is charged for any price', () => {
    expect(usualCosts(0)).toMatchObject({ notary: 650, registry: 350 })
    expect(usualCosts(5_000_000)).toMatchObject({ notary: 1400, registry: 750 })
  })

  it('knows the tax by region and kind of home', () => {
    expect(purchaseTax('madrid', 'used', false)).toBe(6)
    expect(purchaseTax('madrid', 'used', true)).toBe(5.4)
    expect(purchaseTax('madrid', 'new', true)).toBe(10.75)
    expect(purchaseTax('canarias', 'new', false)).toBe(7.5)
    expect(purchaseTax('', 'used', false)).toBe(0)
  })
})
