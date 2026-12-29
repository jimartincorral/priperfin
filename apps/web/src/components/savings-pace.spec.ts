import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { i18n } from '../i18n/i18n';

const pot = (over: object = {}) => ({
  source: 'followed', total: 1500, assigned: 800, unassigned: 700, division: null,
  options: [{ kind: 'account', id: 's', name: 'Savings', amount: 1500, counted: true }], ...over,
});
const pace = (over: object = {}) => ({
  monthly: 200,
  months: [{ month: '2026-09', amount: 300 }, { month: '2026-10', amount: -100 }, { month: '2026-11', amount: 400 }],
  knownFrom: '2026-12',
  forGoals: 0,
  exceptional: { out: 0, in: 0 },
  enough: 250,
  goals: [{ goalId: 'Trip', ready: false, full: '2027-06', late: 2, short: 0, missed: true }],
  ...over,
});

const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ').trim();
const mount = async (props: object) => {
  await import('./savings-pace');
  const el: any = Object.assign(document.createElement('savings-pace'), props);
  document.body.append(el);
  await el.updateComplete;
  return el;
};

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});
afterEach(() => { document.body.innerHTML = ''; });

describe('savings-pace', () => {
  it('says what is saved, what that means and where it comes from', async () => {
    const el = await mount({ pot: pot(), pace: pace() });
    expect(el.hasAttribute('hidden')).toBe(false);
    expect(text(el)).toContain('You save about €200 a month');
    expect(text(el)).toContain('1 goal is not ready in time. Filling the nearest date first, €250 a month would be enough for all.');
    expect(text(el)).toContain('what really reached Savings from September to November 2026');
    expect(el.renderRoot.querySelector('.verdict.missed')).not.toBeNull();
    expect(text(el)).not.toContain('exceptional');
  });

  it('says what was exceptional and is not in it', async () => {
    const el = await mount({ pot: pot(), pace: pace({ exceptional: { out: 900.4, in: 5000 } }) });
    expect(text(el)).toContain('Without €900 of exceptional payments and €5,000 of exceptional income. Show them');
    expect(el.renderRoot.querySelector('a').getAttribute('href')).toBe('search?exceptional=1');
  });

  it('shows the months when asked, with money that went out as such', async () => {
    const el = await mount({ pot: pot(), pace: pace({ forGoals: 900 }) });
    expect(el.renderRoot.querySelector('ul')).toBeNull();
    const button = el.renderRoot.querySelector('button') as HTMLButtonElement;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    await el.updateComplete;
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect([...el.renderRoot.querySelectorAll('.figure')].map((f: any) => f.textContent)).toEqual(['€300', '−€100', '€400']);
    const bars = [...el.renderRoot.querySelectorAll('.bar')] as HTMLElement[];
    expect(bars.map((b) => b.style.width)).toEqual(['60%', '20%', '80%']);
    expect(bars.map((b) => b.style.left)).toEqual(['20%', '0%', '20%']);
    expect(bars.map((b) => b.classList.contains('out'))).toEqual([false, true, false]);
    expect(text(el)).toContain('Without the €900 taken out for goals you paid.');
  });

  it('says from when it can tell, while too few months are known', async () => {
    const el = await mount({ pot: pot(), pace: pace({ monthly: null, months: [], knownFrom: '2027-03', enough: null, goals: [] }) });
    expect(text(el)).toContain('From March 2027, PriPerFin can tell how much you really save.');
    expect(el.renderRoot.querySelector('section')).toBeNull();
  });

  it.each([
    ['a total that is typed in', { pot: pot({ source: 'typed' }), pace: pace() }],
    ['no answer', { pot: pot(), pace: null }],
    ['savings in which nothing ever moved', { pot: pot(), pace: pace({ monthly: null, months: [], knownFrom: null }) }],
  ])('takes no room with %s', async (_, props) => {
    const el = await mount(props);
    expect(text(el)).toBe('');
    expect(el.hasAttribute('hidden')).toBe(true);
  });
});
