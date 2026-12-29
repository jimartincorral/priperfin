import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { bankSyncApi, type BankSyncSettings } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon, mobileUI } from '../styles/mobile-ui';
import { desktopUI } from '../styles/desktop-ui';
import { CONTROL_PANEL_URL, appIdFromKeyFile, returnsByItself, suggestedRedirectUrl } from '../utils/bank-setup';

/**
 * The Enable Banking application this profile connects its banks with: how to
 * get one, step by step, and the form to enter it. Either the one all profiles
 * share or one of the profile's own. Saves by itself, then fires `saved` with
 * the new settings; fires `close` when dismissed.
 */
@customElement('bank-application')
export class BankApplication extends LitElement {
  @property({ attribute: false }) settings: BankSyncSettings | null = null;
  /** Of this installation; with a single one there is nobody to share with. */
  @property({ type: Number }) profileCount = 1;

  @state() private mine = false;
  @state() private appId = '';
  @state() private key = '';
  @state() private redirectUrl = '';
  @state() private busy = false;
  @state() private error = '';
  @state() private copied = false;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (!changed.has('settings') || changed.get('settings')) return;
    // Someone new here would replace the application of everyone else, whose
    // banks then stop: the shared one is only changed by asking for it.
    this.mine = !!this.settings?.ownApplication || !!this.settings?.sharedApplication;
    this.redirectUrl = this.settings?.redirectUrl || suggestedRedirectUrl();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`bank_app.${key}`, params);
  }

  private get choice() {
    return this.profileCount > 1 && !this.settings?.ownApplication;
  }

  private get own() {
    return this.settings?.ownApplication || (this.choice && this.mine);
  }

  /** Whether the one being edited is already there, so a field may stay empty. */
  private get stored() {
    return !!(this.own ? this.settings?.ownApplication : this.settings?.sharedApplication);
  }

  private async keyFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.key = await file.text();
    this.appId = appIdFromKeyFile(file.name) ?? this.appId;
    input.value = '';
  }

  private async copyUrl() {
    try {
      await navigator.clipboard.writeText(this.redirectUrl.trim());
      this.copied = true;
    } catch {
      // Not over plain HTTP: the address is there to select by hand.
      this.copied = false;
      const code = this.renderRoot.querySelector('code');
      if (code) window.getSelection()?.selectAllChildren(code);
    }
  }

  private async act(request: () => Promise<BankSyncSettings>) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      const detail = await request();
      this.key = '';
      this.appId = '';
      this.dispatchEvent(new CustomEvent('saved', { detail }));
    } catch (e: any) {
      this.error = `${i18n.t('bank_sync.save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.busy = false;
    }
  }

  private save(e: Event) {
    e.preventDefault();
    const appId = this.appId.trim();
    const key = this.key.trim();
    if (!this.stored && !(appId && key)) {
      this.error = this.t('both_needed');
      return;
    }
    void this.act(() => bankSyncApi.saveSettings({
      ownApplication: !!this.own,
      appId: appId || undefined,
      key: key || undefined,
      redirectUrl: this.redirectUrl.trim() || undefined,
    }));
  }

  private removeOwn() {
    const { sharedApplication } = this.settings!;
    if (!window.confirm(this.t(sharedApplication ? 'remove_confirm_shared' : 'remove_confirm'))) return;
    void this.act(() => bankSyncApi.removeOwnApplication());
  }

  private renderGuide() {
    return html`
      <details ?open="${!this.stored}">
        <summary>${this.t('guide_title')}</summary>
        <p class="hint">${this.t('guide_intro')}</p>
        <ol>
          <li>
            ${this.t('step_account')}
            <a href="${CONTROL_PANEL_URL}" target="_blank" rel="noopener noreferrer">${this.t('open_panel')} ${icon('open_in_new', 16)}</a>
          </li>
          <li>${this.t('step_register')}</li>
          <li>
            ${this.t('step_redirect')}
            <span class="copy">
              <code>${this.redirectUrl}</code>
              <button type="button" class="d-btn-text" @click="${this.copyUrl}">
                ${icon(this.copied ? 'check' : 'content_copy', 16)} ${this.t(this.copied ? 'copied' : 'copy')}
              </button>
            </span>
            ${returnsByItself(this.redirectUrl) ? nothing : html`<span class="hint">${this.t('redirect_refused')}</span>`}
          </li>
          <li>${this.t('step_rest')}</li>
          <li>${this.t('step_key')}</li>
          <li><strong>${this.t('step_link_title')}</strong> ${this.t('step_link')}</li>
          <li>${this.t('step_back')}</li>
        </ol>
        <p class="hint">${this.t('guide_labels')}</p>
      </details>
    `;
  }

  private renderChoice() {
    const shared = this.settings?.sharedApplication;
    const option = (mine: boolean, label: string, hint: string) => html`
      <label class="option">
        <input type="radio" name="whose" .checked="${this.mine === mine}" @change="${() => { this.mine = mine; this.error = ''; }}" />
        <span><span>${this.t(label)}</span><span class="hint">${this.t(hint)}</span></span>
      </label>
    `;
    return html`
      <fieldset>
        <legend>${this.t('whose')}</legend>
        ${option(true, 'whose_mine', 'whose_mine_hint')}
        ${option(false, 'whose_all', shared ? 'whose_all_replace_hint' : 'whose_all_hint')}
      </fieldset>
    `;
  }

  render() {
    if (!this.settings) return nothing;
    const { stored } = this;
    return html`
      <h2>${this.t('title')}</h2>
      ${this.renderGuide()}
      <form @submit="${this.save}">
        ${this.choice ? this.renderChoice() : nothing}
        ${this.settings.ownApplication ? html`
          <div class="own">
            <span>${this.t('is_own')}</span>
            <button type="button" class="d-btn-text" ?disabled="${this.busy}" @click="${this.removeOwn}">
              ${this.t(this.settings.sharedApplication ? 'use_shared' : 'remove')}
            </button>
          </div>
        ` : nothing}
        <label class="d-btn-outlined file">
          ${icon('upload_file', 18)} ${this.t('choose_file')}
          <input type="file" accept=".pem,.key,.txt" @change="${this.keyFile}" />
        </label>
        <label class="field">
          <span>${i18n.t('bank_sync.app_id_label')}</span>
          <input
            class="d-input" name="appId" type="text" autocomplete="off" spellcheck="false"
            .value="${this.appId}"
            placeholder="${stored ? this.t('kept') : i18n.t('bank_sync.app_id_placeholder')}"
            @input="${(e: Event) => { this.appId = (e.target as HTMLInputElement).value; }}" />
        </label>
        <label class="field">
          <span>${i18n.t('bank_sync.key_label')}</span>
          <textarea
            class="d-input" name="key" rows="3" autocomplete="off" spellcheck="false"
            .value="${this.key}"
            placeholder="${stored ? this.t('kept') : i18n.t('bank_sync.key_placeholder')}"
            @input="${(e: Event) => { this.key = (e.target as HTMLTextAreaElement).value; }}"></textarea>
        </label>
        <label class="field">
          <span>${i18n.t('bank_sync.redirect_url_label')}</span>
          <input
            class="d-input" name="redirectUrl" type="text" inputmode="url" autocomplete="off" spellcheck="false"
            .value="${this.redirectUrl}"
            @input="${(e: Event) => { this.redirectUrl = (e.target as HTMLInputElement).value; this.copied = false; }}" />
          <span class="hint">${this.t(returnsByItself(this.redirectUrl) ? 'redirect_own' : 'redirect_paste')}</span>
        </label>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="actions">
          <button type="button" class="d-btn-text" @click="${() => this.dispatchEvent(new CustomEvent('close'))}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="d-btn small plain" ?disabled="${this.busy}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host {
      display: block;
      padding: 20px;
      border-radius: 16px;
      background: var(--md-sys-color-surface-container);
      color: var(--md-sys-color-on-surface);
      font: 400 14px/20px 'Roboto', sans-serif;
    }
    button { border: none; }
    h2 { margin: 0 0 12px; font: 500 16px/24px 'Roboto', sans-serif; }
    details { margin-bottom: 20px; padding: 12px 16px; border-radius: 12px; background: var(--md-sys-color-surface-container-lowest); }
    summary { min-height: 24px; font-weight: 500; cursor: pointer; }
    ol { margin: 12px 0; padding-left: 20px; display: flex; flex-direction: column; gap: 12px; }
    li { text-wrap: pretty; }
    a { color: var(--md-sys-color-primary); font-weight: 500; white-space: nowrap; }
    a .m-icon { vertical-align: -3px; }
    .copy { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin-top: 4px; }
    code { padding: 6px 10px; border-radius: 8px; background: var(--md-sys-color-surface-container-high); font: 400 13px/18px 'Roboto Mono', ui-monospace, monospace; overflow-wrap: anywhere; }
    form { display: flex; flex-direction: column; gap: 16px; }
    fieldset { margin: 0; padding: 0; border: none; display: flex; flex-direction: column; gap: 12px; }
    legend { margin-bottom: 8px; padding: 0; font-weight: 500; }
    .option { display: flex; gap: 10px; cursor: pointer; }
    .option input { width: 18px; height: 18px; margin: 1px 0 0; flex-shrink: 0; accent-color: var(--md-sys-color-primary); }
    .own { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; }
    .file { align-self: flex-start; cursor: pointer; }
    .file input { position: absolute; width: 1px; height: 1px; opacity: 0; }
    .file:focus-within { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; }
    .field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .field > span:first-child { font: 500 13px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .field .d-input { width: 100%; box-sizing: border-box; }
    textarea.d-input { height: auto; padding: 10px 12px; resize: vertical; font: 400 13px/18px 'Roboto Mono', ui-monospace, monospace; }
    .hint { display: block; margin: 0; font-size: 13px; line-height: 18px; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    li .hint { margin-top: 4px; }
    .error { margin: 0; color: var(--md-sys-color-error); }
    .actions { display: flex; justify-content: flex-end; gap: 8px; }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'bank-application': BankApplication;
  }
}
