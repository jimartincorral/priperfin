import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api } = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../api/client', () => ({ api }));

const categories = [{ id: 'mobile', name: 'Mobile', type: 'EXPENSE' }, { id: 'internet', name: 'Internet', type: 'EXPENSE' }];
const conditionsJson = JSON.stringify({ operator: 'AND', conditions: [{ field: 'description', operator: 'contains', value: 'telco' }] });
const settle = async (el: any) => {
  await new Promise((r) => setTimeout(r, 5));
  await el.updateComplete;
};

describe('rule-editor', () => {
  let saved: any[];
  let toasts: string[];
  const onToast = (e: any) => toasts.push(e.detail.message);

  const mount = async (rule: object | null) => {
    await import('./rule-editor');
    const el: any = Object.assign(document.createElement('rule-editor'), { rule, categories });
    el.addEventListener('save', (e: any) => saved.push(e.detail));
    document.body.append(el);
    await settle(el);
    return el;
  };
  const parts = (el: any) => el.renderRoot.querySelector('rule-parts') as any;
  const field = (el: any, name: string, at = 0) => parts(el).renderRoot.querySelectorAll(`[name="${name}"]`)[at] as HTMLInputElement;
  const set = async (el: any, name: string, at: number, value: string) => {
    const input = field(el, name, at);
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    await settle(el);
    await settle(parts(el));
  };
  const choose = async (el: any, value: string) => {
    el.renderRoot.querySelector(`input[name="action"][value="${value}"]`).dispatchEvent(new Event('change'));
    await settle(el);
  };

  beforeEach(() => {
    vi.resetAllMocks();
    i18n.setLocale('en');
    saved = [];
    toasts = [];
    window.addEventListener('priperfin-notify', onToast);
    api.get.mockResolvedValue([]);
    api.post.mockResolvedValue([]);
  });
  afterEach(() => {
    window.removeEventListener('priperfin-notify', onToast);
    document.body.innerHTML = '';
  });

  it('still makes rules that set a category', async () => {
    const el = await mount({ name: 'Telco', mode: 'SUGGEST', categoryId: 'internet', conditionsJson });
    await el.save();
    expect(saved).toEqual([{ name: 'Telco', mode: 'SUGGEST', categoryId: 'internet', conditionsJson }]);
  });

  it('turns one into a rule that divides, its category taking the rest', async () => {
    const el = await mount({ name: 'Telco', mode: 'AUTO_APPLY', categoryId: 'internet', conditionsJson });
    await choose(el, 'divide');
    await settle(parts(el));
    await el.save();
    expect(toasts).toEqual(['Fill in every amount and percentage']);
    expect(saved).toEqual([]);

    await set(el, 'value', 0, '30.5');
    await set(el, 'category', 0, 'mobile');
    await el.save();
    expect(saved).toEqual([{
      name: 'Telco', mode: 'AUTO_APPLY', categoryId: null, conditionsJson,
      parts: [
        { kind: 'AMOUNT', value: 30.5, categoryId: 'mobile', costObjectId: null, description: null },
        { kind: 'REST', value: null, categoryId: 'internet', costObjectId: null, description: null },
      ],
    }]);
  });

  it('keeps one part that takes the rest, and can go back to a category', async () => {
    const el = await mount({
      name: 'Telco', mode: 'AUTO_APPLY', categoryId: null, conditionsJson,
      parts: [
        { kind: 'PERCENT', value: '20', categoryId: 'mobile', costObjectId: 'c', description: 'Line', category: { id: 'mobile' } },
        { kind: 'REST', value: null, categoryId: 'internet', costObjectId: null, description: null },
      ],
    });
    await settle(parts(el));
    await el.save();
    // What cannot be shown here stays as it was
    expect(saved[0].parts[0]).toEqual({ kind: 'PERCENT', value: 20, categoryId: 'mobile', costObjectId: 'c', description: 'Line' });

    await set(el, 'kind', 0, 'REST');
    expect(el.parts.map((p: any) => p.kind)).toEqual(['REST', 'AMOUNT']);
    parts(el).renderRoot.querySelector('.add').click();
    await settle(el);
    await settle(parts(el));
    (parts(el).renderRoot.querySelector('.icon') as HTMLButtonElement).click();
    await settle(el);
    expect(el.parts.map((p: any) => p.kind)).toEqual(['AMOUNT', 'REST']);

    await choose(el, 'category');
    await el.save();
    expect(saved[1]).toEqual({ name: 'Telco', mode: 'AUTO_APPLY', categoryId: null, conditionsJson, parts: null });
  });
});
