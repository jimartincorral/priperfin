import { afterEach, describe, expect, it, vi } from 'vitest';
import './balance-from';
import type { BalanceFrom } from './balance-from';

const movement = { id: 't1', date: '2026-10-05T00:00:00.000Z', description: 'COMPRA TARJ. SUPER SOL 0231', title: 'Super Sol' };

async function open(props: Partial<BalanceFrom> = {}) {
  const el = document.createElement('balance-from');
  Object.assign(el, { movement, suggested: 1234.5, ...props });
  const balance = vi.fn();
  const close = vi.fn();
  el.addEventListener('balance', (e) => balance((e as CustomEvent).detail));
  el.addEventListener('close', close);
  document.body.append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  const type = async (value: string) => {
    const input = root.querySelector('input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await el.updateComplete;
  };
  const submit = () => root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  return { el, root, balance, close, type, submit };
}

describe('balance-from', () => {
  afterEach(() => document.body.replaceChildren());

  it('shows nothing without a movement', async () => {
    const { root } = await open({ movement: null });
    expect(root.querySelector('form')).toBeNull();
  });

  it('starts with the balance known and gives the one typed in, also below zero', async () => {
    const { root, balance, type, submit } = await open();
    expect(root.querySelector('input')!.value).toBe('1234.50');
    expect(root.textContent).toContain('Super Sol');

    await type('-20.35');
    submit();
    expect(balance).toHaveBeenCalledExactlyOnceWith(-20.35);
  });

  it('gives nothing for an empty field', async () => {
    const { root, balance, type, submit } = await open();
    await type('');
    submit();
    expect(balance).not.toHaveBeenCalled();
    expect(root.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  });

  it('asks what is owed for a credit card', async () => {
    const money = (await open()).root.querySelector('.field span')!.textContent;
    const owed = (await open({ credit: true })).root.querySelector('.field span')!.textContent;
    expect(owed).not.toBe(money);
  });

  it('closes with Escape and starts afresh for the next movement', async () => {
    const { el, root, close, type } = await open();
    await type('5');
    root.querySelector('form')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(close).toHaveBeenCalledOnce();

    el.movement = null;
    await el.updateComplete;
    el.movement = { ...movement, id: 't2' };
    await el.updateComplete;
    expect(root.querySelector('input')!.value).toBe('1234.50');
  });
});
