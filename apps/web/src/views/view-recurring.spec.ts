import { beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { recurringApi } = vi.hoisted(() => ({
  recurringApi: {
    getOverview: vi.fn(),
    create: vi.fn(),
    dismiss: vi.fn(),
    update: vi.fn(),
    skip: vi.fn(),
    remove: vi.fn(),
  },
}));
vi.mock('../api/client', () => ({ recurringApi }));

const base = {
  status: 'ACTIVE',
  cadence: 'MONTHLY',
  amount: 12.99,
  amountVaries: false,
  matchText: 'netflix',
  matchIban: null,
  state: 'upcoming',
  dueDate: '2027-01-05',
  nextDate: '2027-01-05',
  expected: 12.99,
  monthlyCost: 12.99,
  priceChange: null,
  chargedAfterEnd: null,
  endedAt: null,
  category: null,
  accountId: null,
  payments: [{ id: 't1', date: '2026-12-05', amount: 12.99 }],
};
const suggestion = {
  name: 'GYM',
  cadence: 'MONTHLY',
  amount: 30,
  amountVaries: false,
  anchorDate: '2026-12-01',
  nextDate: '2027-01-01',
  monthlyCost: 30,
  matchText: 'gym',
  matchIban: null,
  category: null,
  accountId: null,
  payments: [{ id: 't2', date: '2026-12-01', amount: 30 }],
};
const overview = (o: object = {}) => ({
  today: '2026-12-27',
  summary: { activeCount: 1, monthlyCost: 12.99, dueThisMonth: 0, paidThisMonth: 12.99, lateCount: 0, next: null },
  payments: [],
  suggestions: [],
  ...o,
});

const settle = async (el: any) => {
  await new Promise((r) => setTimeout(r, 10));
  await el.updateComplete;
};
const button = (el: any, text: string) =>
  [...el.renderRoot.querySelectorAll('button')].find((b: any) => b.textContent.trim().includes(text)) as HTMLButtonElement;

async function mount(o: object, mobile = false) {
  recurringApi.getOverview.mockResolvedValue(overview(o));
  vi.stubGlobal('matchMedia', () => ({ matches: mobile, addEventListener() {}, removeEventListener() {} }));
  await import('./view-recurring');
  const el = document.createElement('view-recurring') as any;
  document.body.appendChild(el);
  await settle(el);
  return el;
}

describe('view-recurring', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    i18n.setLocale('en');
    for (const fn of Object.values(recurringApi)) fn.mockReset().mockResolvedValue({});
  });

  it('tracks a suggestion exactly as found, and turns another down', async () => {
    const el = await mount({ suggestions: [suggestion] });
    const sent = {
      name: 'GYM',
      cadence: 'MONTHLY',
      amount: 30,
      amountVaries: false,
      anchorDate: '2026-12-01',
      matchText: 'gym',
    };
    button(el, 'Track').click();
    await settle(el);
    expect(recurringApi.create).toHaveBeenCalledWith(sent);
    expect(recurringApi.getOverview).toHaveBeenCalledTimes(2);

    button(el, 'Not recurring').click();
    await settle(el);
    expect(recurringApi.dismiss).toHaveBeenCalledWith(sent);
  });

  for (const mobile of [false, true]) {
    it(`offers what fits the payment (${mobile ? 'phone' : 'desktop'})`, async () => {
      const el = await mount({
        payments: [
          { ...base, id: 'price', name: 'Netflix', expected: 14.99, priceChange: { from: 12.99, to: 14.99, date: '2026-12-05' } },
          { ...base, id: 'late', name: 'Gym', state: 'late', dueDate: '2026-12-10' },
          { ...base, id: 'back', name: 'Paper', status: 'ENDED', endedAt: '2026-11-01', chargedAfterEnd: { date: '2026-12-02', amount: 9 } },
        ],
      }, mobile);
      const open = async (name: string) => {
        if (el.openId) { el.openId = null; await settle(el); }
        button(el, name).click();
        await settle(el);
      };

      await open('Netflix');
      button(el, 'Accept new price').click();
      await settle(el);
      expect(recurringApi.update).toHaveBeenLastCalledWith('price', { amount: 14.99 });

      await open('Gym');
      expect(button(el, 'Accept new price')).toBeUndefined();
      button(el, 'Skip this one').click();
      await settle(el);
      expect(recurringApi.skip).toHaveBeenCalledWith('late');

      await open('Paper');
      expect(button(el, 'Skip this one')).toBeUndefined();
      button(el, 'It is still ended').click();
      await settle(el);
      expect(recurringApi.update).toHaveBeenLastCalledWith('back', { status: 'ENDED' });
    });
  }

  it('asks before deleting', async () => {
    const el = await mount({ payments: [{ ...base, id: 'a', name: 'Netflix' }] });
    button(el, 'Netflix').click();
    await settle(el);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    button(el, 'Delete').click();
    await settle(el);
    expect(recurringApi.remove).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    button(el, 'Delete').click();
    await settle(el);
    expect(recurringApi.remove).toHaveBeenCalledWith('a');
  });

  it('changes only what was edited', async () => {
    const el = await mount({ payments: [{ ...base, id: 'a', name: 'Netflix' }] });
    button(el, 'Netflix').click();
    await settle(el);
    button(el, 'Edit').click();
    await settle(el);
    const editor = el.renderRoot.querySelector('recurring-editor') as any;
    const name = editor.renderRoot.querySelector('input[name="name"]') as HTMLInputElement;
    name.value = 'TV';
    name.dispatchEvent(new Event('input'));
    await editor.updateComplete;
    editor.renderRoot.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await settle(el);
    expect(recurringApi.update).toHaveBeenCalledWith('a', { name: 'TV' });
    expect(editor.renderRoot.querySelector('form')).toBeNull();
  });
});
