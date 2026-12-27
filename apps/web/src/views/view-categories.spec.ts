// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('emoji-picker-element', () => ({}));

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
const setBudget = vi.fn();
vi.mock('../api/client', () => ({
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    patch: (...args: unknown[]) => patch(...args),
  },
  budgetsApi: {
    getReport: vi.fn().mockResolvedValue({ kind: 'month', months: 1, items: [], totals: {} }),
    set: (...args: unknown[]) => setBudget(...args),
    restart: vi.fn(),
  },
}));

import { ViewCategories } from './view-categories';

const food = {
  id: 'food',
  name: 'Food',
  icon: '🍎',
  color: null,
  type: 'EXPENSE',
  parentId: null,
  budget: 100,
  budgetPeriod: 'MONTHLY',
  budgetRollover: false,
};

/** The view with a category open for editing, without rendering it. */
function editing(form: Record<string, unknown>) {
  const view = new ViewCategories() as any;
  view.categories = [food];
  view.month = 12;
  view.year = 2026;
  view.toggleRowEdit(food);
  view.categoryForm = { ...view.categoryForm, ...form };
  return view;
}

describe('view-categories: saving a budget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue([food]);
    patch.mockResolvedValue({ id: 'food' });
    post.mockResolvedValue({ id: 'new' });
    localStorage.setItem('priperfin_lang', 'en');
  });

  it('asks when a changed amount applies before saving anything', async () => {
    const view = editing({ budget: 150 });
    await view.saveCategory();
    expect(patch).not.toHaveBeenCalled();
    expect(view.choice.options.map((o: any) => o.label)).toEqual([
      'From December 2026',
      'From January 2027',
      'All months',
    ]);

    await view.choice.options[1].run();
    expect(setBudget).toHaveBeenCalledWith('food', {
      amount: 150,
      period: 'MONTHLY',
      rollover: false,
      month: '2027-01',
    });
  });

  it('can remove a budget', async () => {
    const view = editing({ budget: null });
    await view.saveCategory();
    await view.choice.options[2].run();
    expect(setBudget).toHaveBeenCalledWith(
      'food',
      expect.objectContaining({ amount: null, allMonths: true }),
    );
  });

  it('switches rollover on from this month without asking', async () => {
    const view = editing({ budgetRollover: true });
    await view.saveCategory();
    expect(view.choice).toBeNull();
    expect(setBudget).toHaveBeenCalledWith(
      'food',
      expect.objectContaining({ amount: 100, rollover: true, month: '2026-12' }),
    );
  });

  it('leaves the budget alone when only the name changed', async () => {
    const view = editing({ name: 'Groceries' });
    await view.saveCategory();
    expect(patch).toHaveBeenCalledWith('/categories/food', {
      name: 'Groceries',
      icon: '🍎',
      type: 'EXPENSE',
      parentId: null,
    });
    expect(setBudget).not.toHaveBeenCalled();
  });

  it('gives a new category its budget for every month', async () => {
    const view = editing({});
    view.resetForm();
    view.categoryForm = { ...view.categoryForm, name: 'Car', icon: '🚗', budget: 600, budgetPeriod: 'YEARLY' };
    await view.saveCategory();
    expect(setBudget).toHaveBeenCalledWith('new', {
      amount: 600,
      period: 'YEARLY',
      rollover: false,
      month: '2026-12',
      allMonths: true,
    });
  });
});
