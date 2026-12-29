import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { i18n } from '../i18n/i18n';
import type { TimeChart } from './time-chart';
import './time-chart';

const money = (v: number) => `€${v}`;
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();

let el: TimeChart;
async function chart(props: Partial<TimeChart>) {
  el = document.createElement('time-chart');
  Object.assign(el, { money, label: 'Food', valueLabel: 'Spent' }, props);
  document.body.append(el);
  await el.updateComplete;
  return el.shadowRoot!;
}
const key = async (name: string) => {
  el.shadowRoot!.querySelector('.plot')!.dispatchEvent(new KeyboardEvent('keydown', { key: name }));
  await el.updateComplete;
};

const points = [
  { month: '2026-01', title: 'January 2026', value: 100, details: [{ label: 'Budget', value: 90 }] },
  { month: '2026-02', title: 'February 2026', value: 0, details: [{ label: 'Budget', value: null }] },
  { month: '2026-03', title: 'March 2026, so far', value: 40, open: true, details: [{ label: 'Budget', value: 90 }] },
];

describe('time-chart', () => {
  beforeEach(() => i18n.setLocale('en'));
  afterEach(() => el.remove());

  it('draws a bar per month and marks the one still running', async () => {
    const root = await chart({ points });
    const bars = root.querySelectorAll('.bar');
    expect(bars).toHaveLength(3);
    expect(bars[2].classList.contains('open')).toBe(true);
    expect(bars[0].classList.contains('open')).toBe(false);
    // Nothing spent, nothing drawn
    expect(bars[1].getAttribute('d')).toBeFalsy();
    expect(root.querySelector('.line')).toBeNull();
  });

  it('names what the months are compared to, each on its own side of its line', async () => {
    const root = await chart({
      points,
      references: [
        { label: 'Average', values: [50, 50, 50] },
        { label: 'Budget', values: [90, null, 52] },
        { label: 'None', values: [null, null, null] },
      ],
    });
    const names = [...root.querySelectorAll('.reference-name')];
    expect(names.map(text)).toEqual(['Budget €52', 'Average €50']);
    const [upper, lower] = names.map((n) => Number(n.getAttribute('y')));
    expect(lower - upper).toBeGreaterThan(16);
    // Two separate pieces, as there was no budget in between
    expect(root.querySelectorAll('.reference')[0].getAttribute('d')!.match(/M/g)).toHaveLength(2);
  });

  it('names the average where no bar stands behind its name', async () => {
    const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, title: `Month ${i + 1}`, value: 50 }));
    const nameAt = async (high: number[]) => {
      const root = await chart({
        points: months.map((p, i) => ({ ...p, value: high.includes(i) ? 200 : 50 })),
        references: [{ label: 'Average', values: months.map(() => 60) }],
      });
      const x = Number(root.querySelector('.reference-name')!.getAttribute('x'));
      el.remove();
      return x;
    };
    const right = await nameAt([]);
    expect(await nameAt([2])).toBe(right);
    expect(await nameAt([11])).toBeLessThan(right);
    // Nowhere free: where it always is
    expect(await nameAt(months.map((_, i) => i))).toBe(right);
  });

  it('can compare two ways to go on, with one point a year', async () => {
    const root = await chart({
      kind: 'line',
      points: [2025, 2026, 2027].map((y, i) => ({ month: String(y), title: `End of ${y}`, value: 300 - i * 100, open: y > 2025 })),
      comparison: { own: 'As it goes now', label: 'Sooner done', values: [250, 100, null] },
    });
    expect([...root.querySelectorAll('.legend span')].map(text)).toEqual(['As it goes now', 'Sooner done']);
    expect(root.querySelector('.line.compared')!.getAttribute('d')).toMatch(/^M/);
    // The table for those who cannot see it speaks of years
    expect(text(root.querySelector('table th'))).toBe('Year');
  });

  it('draws what is apart on top of the rest, and names the two', async () => {
    const parts = { own: 'Usual', apart: 'Exceptional' };
    expect((await chart({ points, parts })).querySelector('.legend')).toBeNull();
    el.remove();
    const root = await chart({
      parts,
      points: [
        { month: '2026-01', title: 'January 2026', value: 1000, apart: 900 },
        { month: '2026-02', title: 'February 2026', value: 900, apart: 900 },
        // Money that came back is no part of a bar
        { month: '2026-03', title: 'March 2026', value: 100, apart: -50 },
      ],
    });
    expect(text(root.querySelector('.legend'))).toBe('Usual Exceptional');
    const bars = [...root.querySelectorAll('.bar')].map((b) => [b.classList.contains('apart'), !!b.getAttribute('d')]);
    expect(bars).toEqual([[false, true], [true, true], [false, false], [true, true], [false, true]]);
    // From the baseline up: where the usual part ends, where the other starts and where it ends
    const [usual, apart] = [...root.querySelectorAll('.bar')].slice(0, 2).map((b) => b.getAttribute('d')!.match(/^M[\d.]+,([\d.]+)V([\d.]+)/)!.slice(1).map(Number));
    expect(apart[0]).toBeLessThan(usual[1]);
    expect(apart[1]).toBeLessThan(apart[0]);
  });

  it('reads each month with the arrow keys', async () => {
    const root = await chart({ points });
    const tooltip = () => text(root.querySelector('.tooltip'));
    expect(tooltip()).toBeUndefined();
    await key('ArrowLeft');
    expect(tooltip()).toBe('March 2026, so far €40 Budget€90');
    await key('ArrowLeft');
    expect(tooltip()).toBe('February 2026 €0');
    await key('Home');
    expect(tooltip()).toContain('January 2026');
    await key('ArrowLeft');
    expect(tooltip()).toContain('January 2026');
    await key('Escape');
    expect(tooltip()).toBeUndefined();
  });

  it('has the same figures in a table, the latest first', async () => {
    const root = await chart({ points });
    expect([...root.querySelectorAll('tr')].map((r) => [...r.children].map(text))).toEqual([
      ['Month', 'Spent', 'Budget'],
      ['March 2026, so far', '€40', '€90'],
      ['February 2026', '€0', '–'],
      ['January 2026', '€100', '€90'],
    ]);
  });

  it('draws a line, filled only when it stands on zero', async () => {
    const line = (values: number[]) => chart({ kind: 'line', points: values.map((value, i) => ({ month: `2026-0${i + 1}`, title: `${i}`, value })) });
    expect((await line([21_000, 24_000])).querySelector('.area')).toBeNull();
    el.remove();
    const root = await line([100, 24_000]);
    expect(root.querySelector('.area')).not.toBeNull();
    expect(root.querySelectorAll('.bar')).toHaveLength(0);
  });
});
