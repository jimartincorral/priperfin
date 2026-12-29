import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { bankSyncApi } = vi.hoisted(() => ({
  bankSyncApi: { saveSettings: vi.fn(), removeOwnApplication: vi.fn() },
}));
vi.mock('../api/client', () => ({ bankSyncApi }));

const ID = '12345678-abcd-1234-abcd-1234567890ab';
const none = {
  hasAppId: false, hasKey: false, ownApplication: false, sharedApplication: false,
  redirectUrl: null, autoSyncEnabled: true, initialLookbackDays: 90,
};
const shared = { ...none, hasAppId: true, hasKey: true, sharedApplication: true, redirectUrl: 'https://home.example/settings' };
const own = { ...shared, ownApplication: true };

const text = (el: Element | ShadowRoot | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
let root: ShadowRoot;
let saved: any[];
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(settings: object, profileCount = 1) {
  await import('./bank-application');
  el = Object.assign(document.createElement('bank-application'), { settings, profileCount });
  saved = [];
  el.addEventListener('saved', (e: CustomEvent) => saved.push(e.detail));
  document.body.append(el);
  await settle();
  root = el.shadowRoot;
}
const submit = async () => {
  root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
};
const choose = async (name: string, content = 'KEY\n') => {
  const input = root.querySelector('input[type=file]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [new File([content], name)], configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle();
};
const radios = () => [...root.querySelectorAll('input[type=radio]')] as HTMLInputElement[];
const guide = () => root.querySelector('details') as HTMLDetailsElement;

beforeEach(() => {
  vi.resetAllMocks();
  i18n.setLocale('en');
  bankSyncApi.saveSettings.mockResolvedValue(own);
  bankSyncApi.removeOwnApplication.mockResolvedValue(shared);
});
afterEach(() => { document.body.innerHTML = ''; });

describe('bank-application', () => {
  it('shows the steps and takes the ID from the name of the key file', async () => {
    await mount(none);
    expect(guide().open).toBe(true);
    expect(root.querySelectorAll('li')).toHaveLength(7);
    expect(text(root.querySelector('code'))).toBe('https://localhost/priperfin');
    expect(radios()).toHaveLength(0);

    await choose(`${ID}.pem`);
    expect((root.querySelector('[name=appId]') as HTMLInputElement).value).toBe(ID);
    await submit();
    expect(bankSyncApi.saveSettings).toHaveBeenCalledWith({
      ownApplication: false, appId: ID, key: 'KEY', redirectUrl: 'https://localhost/priperfin',
    });
    expect(saved).toEqual([own]);
  });

  it('does not save half an application', async () => {
    await mount(none);
    await choose('private.pem');
    await submit();
    expect(bankSyncApi.saveSettings).not.toHaveBeenCalled();
    expect(text(root.querySelector('[role=alert]'))).toContain('Application ID');
  });

  it('offers another profile one of its own before replacing the one all share', async () => {
    await mount(shared, 2);
    expect(radios().map((r) => r.checked)).toEqual([true, false]);
    expect(guide().open).toBe(true);
    await submit();
    expect(bankSyncApi.saveSettings).not.toHaveBeenCalled();

    await choose(`${ID}.pem`);
    await submit();
    expect(bankSyncApi.saveSettings.mock.calls[0][0]).toMatchObject({ ownApplication: true, appId: ID });
  });

  it('changes one field of the shared one when asked for it', async () => {
    await mount(shared, 2);
    radios()[1].checked = true;
    radios()[1].dispatchEvent(new Event('change'));
    await settle();
    expect(guide().open).toBe(false);
    await submit();
    expect(bankSyncApi.saveSettings).toHaveBeenCalledWith({
      ownApplication: false, appId: undefined, key: undefined, redirectUrl: 'https://home.example/settings',
    });
  });

  it('goes back to the shared one after asking', async () => {
    await mount(own, 2);
    expect(radios()).toHaveLength(0);
    const button = [...root.querySelectorAll('button')].find((b) => text(b) === 'Use the shared one')!;
    vi.stubGlobal('confirm', vi.fn(() => false));
    button.click();
    await settle();
    expect(bankSyncApi.removeOwnApplication).not.toHaveBeenCalled();
    vi.stubGlobal('confirm', vi.fn(() => true));
    button.click();
    await settle();
    expect(saved).toEqual([shared]);
  });

  it('says what went wrong and keeps what was typed', async () => {
    bankSyncApi.saveSettings.mockRejectedValue(new Error('No server'));
    await mount(none);
    await choose(`${ID}.pem`);
    await submit();
    expect(text(root.querySelector('[role=alert]'))).toContain('No server');
    expect((root.querySelector('[name=key]') as HTMLTextAreaElement).value).toBe('KEY\n');
    expect(saved).toEqual([]);
  });
});
