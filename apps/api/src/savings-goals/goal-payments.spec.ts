import { type Payable, paymentFor, targetFor } from './goal-payments';

const payment = (id: string, day: string, amount = 600) => ({
  id,
  day,
  amount,
  description: 'INSURANCE',
});
const bill = (over: Partial<Payable> = {}): Payable => ({
  kind: 'bill',
  id: 'b1',
  name: 'Insurance',
  amount: 600,
  due: '2027-03-10',
  over: false,
  worthSaving: true,
  payments: [],
  early: 146,
  ...over,
});
const none = () => false;

describe('paymentFor', () => {
  it('is not the one of the year before', () => {
    const b = bill({ payments: [payment('p1', '2026-03-09')] });
    expect(paymentFor(b, '2027-03-10', none)).toBeNull();
  });

  it('is the newest one around the day the goal was for, also a bit early or late', () => {
    for (const day of ['2027-02-20', '2027-03-10', '2027-04-02']) {
      const b = bill({
        payments: [payment('p2', day), payment('p1', '2026-03-09')],
        due: '2028-03-10',
      });
      expect(paymentFor(b, '2027-03-10', none)?.id).toBe('p2');
    }
  });

  it('is nothing when other money paid it, and the next one is asked about', () => {
    const paid = [payment('p2', '2027-03-10'), payment('p1', '2026-03-09')];
    const no = (id: string) => id === 'p2';
    expect(paymentFor(bill({ payments: paid }), '2027-03-10', no)).toBeNull();
    const next = bill({ payments: [payment('p3', '2028-03-10'), ...paid] });
    expect(paymentFor(next, '2027-03-10', no)?.id).toBe('p3');
  });

  it('is what paid a loan off, on whatever day', () => {
    const loan = bill({
      kind: 'loan',
      early: null,
      payments: [payment('p1', '2026-01-05')],
    });
    expect(paymentFor(loan, '2029-06-01', none)?.id).toBe('p1');
  });
});

describe('targetFor', () => {
  it('is what is to be paid, or was', () => {
    expect(targetFor(bill(), null)).toEqual({ amount: 600, due: '2027-03-10' });
    expect(targetFor(bill(), payment('p', '2027-03-08', 640))).toEqual({
      amount: 640,
      due: '2027-03-08',
    });
  });

  it('stays what it was once a bill ends, but not for a loan', () => {
    expect(targetFor(bill({ over: true }), null)).toBeNull();
    expect(targetFor(bill({ over: true, kind: 'loan' }), null)).toEqual({
      amount: 600,
      due: '2027-03-10',
    });
  });
});
