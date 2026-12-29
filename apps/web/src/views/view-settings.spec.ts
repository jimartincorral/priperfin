import { describe, it, expect, vi, beforeEach } from 'vitest';

const { api, authApi, bankSyncApi, haApi, store } = vi.hoisted(() => {
  const store = { accounts: [] as any[], costObjects: [] as any[] };
  return {
    store,
    api: {
      get: vi.fn(async (path: string) => {
        if (path === '/accounts') return store.accounts;
        if (path === '/cost-objects') return store.costObjects;
        if (path === '/transactions/balance') return { balance: 0 };
        return [];
      }),
      post: vi.fn(async () => ({})),
      patch: vi.fn(async () => ({})),
      delete: vi.fn(async () => ({})),
    },
    authApi: {
      getCurrentProfile: vi.fn(async () => null),
      getProfiles: vi.fn(async () => []),
      getHaUser: vi.fn(async () => null),
      listApiTokens: vi.fn(async () => []),
    },
    bankSyncApi: {
      getSettings: vi.fn(async () => ({ hasAppId: false, hasKey: false, redirectUrl: 'x' })),
      getConnections: vi.fn(async (): Promise<any[]> => []),
      handleCallback: vi.fn(async () => ({ aspspName: 'Abanca', accounts: [{}] })),
    },
    haApi: { getInfo: vi.fn(async () => null) },
  };
});
vi.mock('../api/client', () => ({
  api,
  authApi,
  bankSyncApi,
  haApi,
  getApiBaseUrl: () => 'http://localhost:3000',
}));
vi.mock('emoji-picker-element', () => ({}));

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function mount() {
  await import('./view-settings');
  const el = document.createElement('view-settings') as any;
  document.body.appendChild(el);
  await tick(10);
  await el.updateComplete;
  return el;
}

async function openSection(el: any, section: string) {
  await el.selectSection(section);
  await el.updateComplete;
}

const $ = (el: any, selector: string) => el.renderRoot.querySelector(selector) as HTMLElement | null;

async function click(el: any, target: HTMLElement | null) {
  expect(target).not.toBeNull();
  target!.click();
  await tick();
  await el.updateComplete;
}

async function type(el: any, input: HTMLInputElement | null, value: string) {
  expect(input).not.toBeNull();
  input!.value = value;
  input!.dispatchEvent(new Event('input'));
  await el.updateComplete;
}

describe('view-settings desktop accounts', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    store.accounts = [];
    store.costObjects = [];
  });

  it('opens a new-account form from the pane header, even with no accounts yet', async () => {
    const el = await mount();
    expect(el.isMobile).toBe(false);
    await openSection(el, 'accounts');
    expect($(el, '.ds-new-account')).toBeNull();

    await click(el, $(el, '.ds-pane-head .d-btn'));

    const form = $(el, '.ds-new-account');
    expect(form).not.toBeNull();
    expect($(el, '.d-empty-row')).toBeNull();

    await type(el, form!.querySelector('input[type="text"]'), 'Checking');
    store.accounts = [{ id: 'a1', name: 'Checking', type: 'DEBIT', initialBalance: 0 }];
    await click(el, form!.querySelector('.d-btn'));
    await tick(10);
    await el.updateComplete;

    expect(api.post).toHaveBeenCalledWith('/accounts', { name: 'Checking', initialBalance: 0, type: 'DEBIT' });
    expect($(el, '.ds-new-account')).toBeNull();
    expect(el.renderRoot.querySelectorAll('.ds-account-row')).toHaveLength(1);
    expect(el.accountBalances).toEqual({ a1: 0 });
  });

  it('closes an open account row when adding a new account', async () => {
    store.accounts = [{ id: 'a1', name: 'Checking', type: 'DEBIT', initialBalance: 100 }];
    const el = await mount();
    await openSection(el, 'accounts');

    await click(el, $(el, '.ds-account-row'));
    expect(el.openAccountId).toBe('a1');

    await click(el, $(el, '.ds-pane-head .d-btn'));

    expect(el.openAccountId).toBeNull();
    const form = $(el, '.ds-new-account');
    expect(form).not.toBeNull();
    expect((form!.querySelector('input[type="text"]') as HTMLInputElement).value).toBe('');
  });

  it('leads to a first wallet, and then to the wallet itself, which is not edited here', async () => {
    store.accounts = [{ id: 'a1', name: 'Everyday', type: 'DEBIT', initialBalance: 0 }];
    let el = await mount();
    await openSection(el, 'accounts');
    expect($(el, 'a[href="cash?setup"]')?.textContent).toBe('Where does your cash go?');
    el.remove();

    store.accounts = [...store.accounts, { id: 'w1', name: 'Robin', type: 'DEBIT', initialBalance: 0, isWallet: true }];
    el = await mount();
    await openSection(el, 'accounts');
    expect($(el, 'a[href="cash?setup"]')).toBeNull();
    const row = $(el, 'a[href="cash?wallet=w1"]');
    expect(row?.textContent?.replace(/\s+/g, ' ')).toContain('Robin Set up under Cash');
    expect(row?.querySelector('button')).toBeNull();
    el.remove();
  });

  it('cancel closes the new-account form without saving', async () => {
    const el = await mount();
    await openSection(el, 'accounts');
    await click(el, $(el, '.ds-pane-head .d-btn'));

    await click(el, $(el, '.ds-new-account .d-btn-text'));

    expect($(el, '.ds-new-account')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('view-settings desktop cost objects', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    store.accounts = [];
    store.costObjects = [];
  });

  it('opens a new cost-object form from the pane header, even with none yet', async () => {
    const el = await mount();
    await openSection(el, 'costObjects');

    await click(el, $(el, '.ds-pane-head .d-btn'));

    const form = $(el, '.ds-cost-object-form');
    expect(form).not.toBeNull();
    const [name, emoji] = Array.from(form!.querySelectorAll('input')) as HTMLInputElement[];
    await type(el, name, 'Work');
    await type(el, emoji, '💼');
    await click(el, $(el, '.ds-cost-object-form .d-btn'));

    expect(api.post).toHaveBeenCalledWith('/cost-objects', { name: 'Work', icon: '💼', color: '#6366f1' });
  });

  it('edits a cost object under its own row', async () => {
    store.costObjects = [{ id: 'c1', name: 'Work', icon: '💼', color: '#ff0000' }];
    const el = await mount();
    await openSection(el, 'costObjects');

    await click(el, $(el, '.ds-row .d-icon-btn'));

    const form = $(el, '.ds-cost-object-form');
    expect(form).not.toBeNull();
    expect((form!.querySelector('input') as HTMLInputElement).value).toBe('Work');
    expect($(el, '.d-add-row')).not.toBeNull();

    await click(el, $(el, '.ds-cost-object-form .d-btn'));
    expect(api.patch).toHaveBeenCalledWith('/cost-objects/c1', { name: 'Work', icon: '💼', color: '#ff0000' });
  });
});

describe('names of shops and people', () => {
  it('are reached from General, on a computer and on the phone', async () => {
    const el = await mount();
    await openSection(el, 'general');
    expect($(el, 'a[href="payees"]')).not.toBeNull();
    el.isMobile = true;
    el.mobileSection = null;
    await el.updateComplete;
    expect($(el, 'a.s-row[href="payees"]')).not.toBeNull();
    el.remove();
  });
});

describe('view-settings bank sync', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    bankSyncApi.handleCallback.mockClear();
  });
  const button = (el: any, label: string) =>
    ([...el.renderRoot.querySelectorAll('button')] as HTMLElement[]).find((b) => b.textContent!.includes(label)) ?? null;

  it('connects a bank from the address it sent people to, without window.prompt', async () => {
    // The desktop app has none: calling it throws.
    vi.stubGlobal('prompt', () => { throw new Error('prompt() is not supported.'); });
    bankSyncApi.getSettings.mockResolvedValueOnce({ hasAppId: true, hasKey: true, redirectUrl: 'https://localhost/priperfin' });
    const el = await mount();
    await openSection(el, 'bankSync');
    await click(el, button(el, 'Paste Callback'));

    const dialog = ($(el, 'bank-callback') as any).shadowRoot as ShadowRoot;
    const paste = async (value: string) => {
      const input = dialog.querySelector('input')!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await tick(5);
    };
    await paste('https://localhost/priperfin?error=access_denied');
    expect(bankSyncApi.handleCallback).not.toHaveBeenCalled();
    expect(dialog.querySelector('[role=alert]')).not.toBeNull();

    await paste('https://localhost/priperfin?state=1&code=abc');
    expect(bankSyncApi.handleCallback).toHaveBeenCalledWith('abc');
    expect(dialog.querySelector('form')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('says why an account can be missing once a bank is connected', async () => {
    const el = await mount();
    await openSection(el, 'bankSync');
    expect($(el, '.missing-account')).toBeNull();

    document.body.innerHTML = '';
    bankSyncApi.getConnections.mockResolvedValueOnce([{ id: 'b1', aspspName: 'Abanca', aspspCountry: 'ES', accounts: [], validUntil: '2030-01-01' }]);
    const connected = await mount();
    await openSection(connected, 'bankSync');
    expect($(connected, '.missing-account')).not.toBeNull();
  });
});
