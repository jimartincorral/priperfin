import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const { phoneAccessApi } = vi.hoisted(() => ({
  phoneAccessApi: { get: vi.fn(), start: vi.fn(), stop: vi.fn(), createCode: vi.fn(), remove: vi.fn() },
}));
vi.mock('../api/client', () => ({ phoneAccessApi }));

const access = (over: object = {}) => ({
  available: true, fromPhone: false, state: 'off', codeWaiting: false, phones: [], ...over,
});
const READY = { state: 'ready', address: 'https://priperfin.example.ts.net' };
const PHONE = { id: 'p1', name: 'iPhone', createdAt: '2026-12-01T10:00:00Z', lastUsedAt: '2026-12-02T10:00:00Z' };
const code = (shortCode = 'ABCD-2345', minutes = 10) => ({
  url: `${READY.address}/phone/connect#${'x'.repeat(43)}`,
  shortCode,
  expiresAt: new Date(Date.now() + minutes * 60_000).toISOString(),
});

const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ').trim();
const press = async (el: any, label: string) => {
  const found = [...el.renderRoot.querySelectorAll('button')].filter((b: any) => b.textContent.includes(label));
  expect(found.length, `a button "${label}"`).toBeGreaterThan(0);
  (found.at(-1) as HTMLButtonElement).click();
  await vi.advanceTimersByTimeAsync(0);
  await el.updateComplete;
};
const wait = async (el: any, ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await el.updateComplete;
};

describe('phone-access', () => {
  let toasts: string[];
  const onToast = (e: any) => toasts.push(e.detail.message);

  const mount = async () => {
    await import('./phone-access');
    const el: any = document.createElement('phone-access');
    document.body.append(el);
    await wait(el, 0);
    return el;
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    i18n.setLocale('en');
    toasts = [];
    window.addEventListener('priperfin-notify', onToast);
  });
  afterEach(() => {
    window.removeEventListener('priperfin-notify', onToast);
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('goes through the setup one step at a time, by itself', async () => {
    phoneAccessApi.get.mockResolvedValue(access());
    phoneAccessApi.start.mockResolvedValue(access({ state: 'starting' }));
    const el = await mount();
    expect(text(el)).toContain('Scan a QR code');

    phoneAccessApi.get.mockResolvedValue(access({ state: 'sign-in', url: 'https://login.tailscale.com/a/1' }));
    await press(el, 'Set up');
    expect(phoneAccessApi.start).toHaveBeenCalledTimes(1);
    expect(text(el)).toContain('Sign in to Tailscale');
    expect(el.renderRoot.querySelector('a').href).toBe('https://login.tailscale.com/a/1');
    expect(text(el)).not.toContain('Allow the address');

    phoneAccessApi.get.mockResolvedValue(access({ state: 'approve', url: 'https://login.tailscale.com/f/2' }));
    await wait(el, 2000);
    expect(text(el)).toContain('Allow the address');
    expect(el.renderRoot.querySelector('a').href).toBe('https://login.tailscale.com/f/2');

    phoneAccessApi.get.mockResolvedValue(access({ state: 'preparing' }));
    await wait(el, 2000);
    expect(text(el)).toContain('Getting your address ready');

    phoneAccessApi.get.mockResolvedValue(access(READY));
    await wait(el, 2000);
    expect(text(el)).toContain('Ready for your phone');
  });

  it('shows the code until a phone uses it, and says so', async () => {
    phoneAccessApi.get.mockResolvedValue(access(READY));
    phoneAccessApi.createCode.mockResolvedValue(code());
    const el = await mount();
    phoneAccessApi.get.mockResolvedValue(access({ ...READY, codeWaiting: true }));
    await press(el, 'Connect a phone');
    expect(el.renderRoot.querySelector('svg path').getAttribute('d').length).toBeGreaterThan(1000);
    expect(text(el)).toContain('priperfin.example.ts.net ABCD-2345');

    await wait(el, 4000);
    expect(el.renderRoot.querySelector('svg')).not.toBeNull();
    expect(toasts).toEqual([]);

    phoneAccessApi.get.mockResolvedValue(access({ ...READY, phones: [PHONE] }));
    await wait(el, 2000);
    expect(toasts).toEqual(['Phone connected']);
    expect(el.renderRoot.querySelector('svg')).toBeNull();
    expect(text(el)).toContain('iPhone');
  });

  it('replaces a code that ran out instead of claiming a phone used it', async () => {
    phoneAccessApi.get.mockResolvedValue(access({ ...READY, codeWaiting: true }));
    phoneAccessApi.createCode.mockResolvedValue(code('OLDD-2345', 1));
    const el = await mount();
    await press(el, 'Connect a phone');

    phoneAccessApi.createCode.mockResolvedValue(code('NEWW-2345'));
    await wait(el, 56_000);
    phoneAccessApi.get.mockResolvedValue(access(READY));
    vi.setSystemTime(Date.now() + 5000);
    phoneAccessApi.get.mockResolvedValueOnce(access(READY)).mockResolvedValue(access({ ...READY, codeWaiting: true }));
    await wait(el, 2000);
    expect(text(el)).toContain('NEWW-2345');
    expect(toasts).toEqual([]);
  });

  it('ignores an answer that was asked for before something was pressed', async () => {
    phoneAccessApi.get.mockResolvedValue(access({ ...READY }));
    phoneAccessApi.createCode.mockResolvedValue(code());
    const el = await mount();
    let late!: (data: object) => void;
    phoneAccessApi.get.mockReturnValueOnce(new Promise((resolve) => { late = resolve; }));
    await wait(el, 15_000);
    phoneAccessApi.get.mockResolvedValue(access({ ...READY, codeWaiting: true }));
    await press(el, 'Connect a phone');
    late(access(READY)); // before the code existed: nothing was waiting
    await wait(el, 0);
    expect(toasts).toEqual([]);
    expect(el.renderRoot.querySelector('svg')).not.toBeNull();
  });

  it('asks once more before removing a phone or turning it off', async () => {
    phoneAccessApi.get.mockResolvedValue(access({ ...READY, phones: [PHONE] }));
    phoneAccessApi.remove.mockResolvedValue(access(READY));
    phoneAccessApi.stop.mockResolvedValue(access());
    const el = await mount();
    const buttons = () => [...el.renderRoot.querySelectorAll('button')].map((b: any) => b.textContent.trim());

    await press(el, 'Remove');
    expect(phoneAccessApi.remove).not.toHaveBeenCalled();
    expect(text(el)).toContain('will no longer open PriPerFin');
    phoneAccessApi.get.mockResolvedValue(access(READY));
    await press(el, 'Remove');
    expect(phoneAccessApi.remove).toHaveBeenCalledWith('p1');
    expect(text(el)).toContain('None yet.');

    await press(el, 'Turn off');
    await press(el, 'Cancel');
    expect(phoneAccessApi.stop).not.toHaveBeenCalled();
    expect(buttons()).toContain('Turn off');
    phoneAccessApi.get.mockResolvedValue(access());
    await press(el, 'Turn off');
    await press(el, 'Turn off');
    expect(phoneAccessApi.stop).toHaveBeenCalledTimes(1);
    expect(text(el)).toContain('Set up'.slice(0, 3));
  });

  it('says what went wrong and lets the user try again', async () => {
    phoneAccessApi.get.mockResolvedValue(access({ state: 'error', message: 'no route to host' }));
    phoneAccessApi.start.mockRejectedValue(new Error('Still broken'));
    const el = await mount();
    expect(text(el)).toContain('no route to host');
    await press(el, 'Try again');
    expect(toasts).toEqual(['Still broken']);
  });

  it('stops asking once it is off the screen', async () => {
    phoneAccessApi.get.mockResolvedValue(access({ state: 'starting' }));
    const el = await mount();
    el.remove();
    const asked = phoneAccessApi.get.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(phoneAccessApi.get.mock.calls.length).toBe(asked);
  });

  it('has every text in both languages, with the same blanks to fill', () => {
    const blanks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    const [a, b] = [en, es].map((l: any) => l.phone_access as Record<string, string>);
    expect(Object.keys(b)).toEqual(Object.keys(a));
    for (const key of Object.keys(a)) expect([key, blanks(b[key])]).toEqual([key, blanks(a[key])]);
  });
});
