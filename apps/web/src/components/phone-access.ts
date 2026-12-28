import { LitElement, html, css, nothing, svg } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { encode } from 'uqr';
import { phoneAccessApi, type PhoneAccess, type PhoneCode } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { icon } from '../styles/mobile-ui';
import { NOTIFY_EVENT } from './app-toast';

/** While something is about to happen, and while there is nothing to wait for. */
const SOON_MS = 2000;
const LATER_MS = 15000;

/**
 * "Use on your phone" in Settings: turns it on, takes the user through it one
 * step at a time, shows the QR code and lists the connected phones. It loads
 * and saves by itself.
 */
@customElement('phone-access')
export class PhoneAccessCard extends LitElement {
  @state() private data: PhoneAccess | null = null;
  @state() private code: PhoneCode | null = null;
  @state() private busy = false;
  @state() private problem = '';
  /** What is waiting for a second click: a phone's id, or turning it all off. */
  @state() private confirming: string | 'off' | null = null;

  private timer?: ReturnType<typeof setTimeout>;
  /** Counts what was pressed: an answer asked for before that is out of date. */
  private actions = 0;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    void this.refresh();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    clearTimeout(this.timer);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`phone_access.${key}`, params);
  }

  /** Asks how things stand, and again in a while for as long as this is shown. */
  private async refresh() {
    clearTimeout(this.timer);
    try {
      const { actions } = this;
      const data = await phoneAccessApi.get();
      if (actions === this.actions) await this.show(data);
    } catch (e: any) {
      // Kept quiet once there is something to show; the next try is near.
      if (!this.data) this.problem = e?.message ?? String(e);
    }
    clearTimeout(this.timer);
    if (!this.isConnected) return;
    const settled = this.data && ['off', 'ready'].includes(this.data.state) && !this.code;
    this.timer = setTimeout(() => void this.refresh(), settled ? LATER_MS : SOON_MS);
  }

  private async show(data: PhoneAccess) {
    this.data = data;
    this.problem = '';
    if (!this.code) return;
    if (data.state !== 'ready') this.code = null;
    else if (!data.codeWaiting) {
      const expired = Date.parse(this.code.expiresAt) <= Date.now() + SOON_MS;
      this.code = null;
      if (expired) this.code = await phoneAccessApi.createCode();
      else window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message: this.t('connected') } }));
    }
  }

  private async act(send: () => Promise<PhoneAccess | void>) {
    if (this.busy) return;
    this.busy = true;
    this.actions++;
    this.confirming = null;
    try {
      const data = await send();
      if (data) await this.show(data);
    } catch (e: any) {
      window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message: e?.message ?? String(e) } }));
    } finally {
      this.actions++;
      this.busy = false;
    }
    await this.refresh();
  }

  private connectPhone = () => this.act(async () => {
    this.code = await phoneAccessApi.createCode();
  });

  render() {
    const { data } = this;
    if (!data) return this.problem ? html`<p class="bad">${this.problem}</p>` : nothing;
    if (!data.available) return html`<p>${this.t(data.fromPhone ? 'on_phone' : 'unavailable')}</p>`;
    return html`
      ${this.renderStep(data)}
      ${data.state === 'off' && data.phones.length === 0 ? nothing : this.renderPhones(data)}
      ${data.state === 'off' ? nothing : this.renderTurnOff(data)}
    `;
  }

  private renderStep(data: PhoneAccess) {
    switch (data.state) {
      case 'off':
        return html`
          <p>${this.t('intro')}</p>
          <ol>
            <li>${this.t('how_1')}</li>
            <li>${this.t('how_2')}</li>
            <li>${this.t('how_3')}</li>
          </ol>
          <p class="small">${icon('lock', 18)}<span>${this.t('privacy')}</span></p>
          <p class="small">${icon('computer', 18)}<span>${this.t('awake')}</span></p>
          <button class="d-btn plain" ?disabled="${this.busy}" @click="${() => this.act(phoneAccessApi.start)}">
            ${this.t(data.phones.length ? 'turn_on' : 'set_up')}
          </button>
        `;
      case 'sign-in':
      case 'approve': {
        const step = data.state === 'sign-in' ? 'sign_in' : 'approve';
        return html`
          <div class="step">
            <h3>${this.t(`${step}_title`)}</h3>
            <p>${this.t(`${step}_text`)}</p>
            <a class="d-btn" href="${data.url ?? ''}" target="_blank" rel="noopener noreferrer">
              ${icon('open_in_new', 20)}<span>${this.t('open_tailscale')}</span>
            </a>
            <p class="small waiting"><span class="spinner"></span><span>${this.t('waiting')}</span></p>
          </div>
        `;
      }
      case 'starting':
      case 'preparing':
        return html`
          <div class="step">
            <h3><span class="spinner"></span>${this.t(`${data.state}_title`)}</h3>
            <p>${this.t(`${data.state}_text`)}</p>
            ${data.message ? html`<p class="detail">${data.message}</p>` : nothing}
          </div>
        `;
      case 'error':
        return html`
          <div class="step">
            <h3 class="bad">${this.t('error_title')}</h3>
            <p>${this.t('error_text')}</p>
            ${data.message ? html`<p class="detail">${data.message}</p>` : nothing}
            <button class="d-btn plain" ?disabled="${this.busy}" @click="${() => this.act(phoneAccessApi.start)}">
              ${this.t('try_again')}
            </button>
          </div>
        `;
      case 'ready':
        return this.code ? this.renderCode(data, this.code) : html`
          <div class="step">
            <h3>${icon('check_circle', 22)}${this.t('ready_title')}</h3>
            <p>${this.t('ready_text')}</p>
            <button class="d-btn" ?disabled="${this.busy}" @click="${this.connectPhone}">
              ${icon('add', 20)}<span>${this.t('connect_phone')}</span>
            </button>
          </div>
        `;
    }
  }

  private renderCode(data: PhoneAccess, code: PhoneCode) {
    return html`
      <div class="step code">
        ${qrCode(code.url)}
        <div>
          <h3>${this.t('scan_title')}</h3>
          <p>${this.t('scan_text')}</p>
          <p class="small">${this.t('no_scan')}</p>
          <p class="typed">${(data.address ?? '').replace(/^https?:\/\//, '')}</p>
          <p class="typed big">${code.shortCode}</p>
          <button class="d-btn-text" @click="${() => { this.code = null; }}">${this.t('stop_showing')}</button>
        </div>
      </div>
    `;
  }

  private renderPhones(data: PhoneAccess) {
    const day = (iso: string) => new Date(iso).toLocaleDateString(i18n.getLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
    return html`
      <h3>${this.t('phones_title')}</h3>
      ${data.phones.length === 0 ? html`<p>${this.t('no_phones')}</p>` : nothing}
      ${data.phones.map((phone) => html`
        <div class="row">
          ${icon('smartphone', 22)}
          <div class="grow">
            <div>${phone.name || this.t('phone')}</div>
            <div class="caption">
              ${this.confirming === phone.id
                ? this.t('remove_confirm')
                : this.t('phone_caption', { connected: day(phone.createdAt), used: day(phone.lastUsedAt) })}
            </div>
          </div>
          ${this.confirmable(phone.id, 'remove', () => phoneAccessApi.remove(phone.id))}
        </div>
      `)}
    `;
  }

  private renderTurnOff(data: PhoneAccess) {
    return html`
      <div class="row last">
        <div class="grow caption">
          ${this.confirming === 'off'
            ? this.t('turn_off_confirm')
            : data.expires
              ? this.t('expires', { date: new Date(data.expires).toLocaleDateString(i18n.getLocale(), { day: 'numeric', month: 'long', year: 'numeric' }) })
              : nothing}
        </div>
        ${this.confirmable('off', 'turn_off', phoneAccessApi.stop)}
      </div>
    `;
  }

  /** A button that asks once more, in the same place, before it does it. */
  private confirmable(id: string, label: string, send: () => Promise<PhoneAccess>) {
    if (this.confirming !== id) {
      return html`<button class="d-btn-text" ?disabled="${this.busy}" @click="${() => { this.confirming = id; }}">${this.t(label)}</button>`;
    }
    return html`
      <button class="d-btn-text" @click="${() => { this.confirming = null; }}">${i18n.t('common.cancel')}</button>
      <button class="d-btn-text destructive" ?disabled="${this.busy}" @click="${() => this.act(send)}">${this.t(label)}</button>
    `;
  }

  static styles = [desktopUI, css`
    :host { display: block; color: var(--md-sys-color-on-surface); font: 400 14px/20px 'Roboto', sans-serif; }
    p { margin: 0 0 12px; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    h3 { display: flex; align-items: center; gap: 10px; margin: 0 0 6px; font: 500 16px/24px 'Roboto', sans-serif; }
    ol { margin: 0 0 16px; padding: 0 0 0 22px; }
    li { padding: 4px 0 4px 4px; }
    li::marker { color: var(--md-sys-color-primary); font-weight: 500; }
    button { border: 0; }
    a.d-btn { text-decoration: none; }
    .bad { color: var(--md-sys-color-error); }
    .small { display: flex; gap: 10px; font-size: 13px; }
    .small + .d-btn { margin-top: 8px; }
    .step { padding: 16px; margin-bottom: 20px; border-radius: 12px; background: var(--md-sys-color-surface-container); }
    .step > :last-child { margin-bottom: 0; }
    .waiting { align-items: center; margin-top: 14px; }
    .detail { font: 400 12px/16px 'Roboto Mono', monospace; overflow-wrap: anywhere; }
    .code { display: flex; flex-wrap: wrap; gap: 20px; }
    .code > div { flex: 1; min-width: 220px; }
    .code svg { width: 220px; height: 220px; flex: none; border-radius: 12px; background: #fff; margin: 0 auto; }
    .typed { font: 500 14px/20px 'Roboto Mono', monospace; color: var(--md-sys-color-on-surface); overflow-wrap: anywhere; user-select: all; margin-bottom: 4px; }
    .typed.big { font-size: 22px; line-height: 32px; letter-spacing: 0.08em; }
    .code .d-btn-text { margin-left: -16px; }
    .row { display: flex; align-items: center; gap: 12px; min-height: 56px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .row.last { margin-top: 20px; }
    .grow { flex: 1; min-width: 0; }
    .caption { font-size: 12px; line-height: 16px; color: var(--md-sys-color-on-surface-variant); }
    .spinner {
      width: 16px; height: 16px; flex: none; box-sizing: border-box; border-radius: 50%;
      border: 2px solid var(--md-sys-color-primary); border-top-color: transparent;
      animation: spin 1s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .m-icon {
      font-family: 'Material Symbols Outlined';
      font-weight: normal; font-style: normal; line-height: 1;
      white-space: nowrap; direction: ltr; flex-shrink: 0;
      -webkit-font-smoothing: antialiased;
    }
  `];
}

/** Always dark on white, in either theme: cameras expect that. */
export function qrCode(text: string) {
  const { data, size } = encode(text, { border: 3 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return html`
    <svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR">
      ${svg`<path d="${path}" fill="#000"></path>`}
    </svg>
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    'phone-access': PhoneAccessCard;
  }
}
