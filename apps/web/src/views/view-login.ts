import { LitElement, html, css } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { authApi } from '../api/client';
import { i18n } from '../i18n/i18n';
import '../components/filterable-select';
import type { SelectOption } from '../components/filterable-select';
import { getAppBasePath } from '../utils/router-paths';

@customElement('view-login')
export class ViewLogin extends LitElement {
  @state() profiles: Array<{ id: string; name: string; pinLength?: number; pinResetRequired?: boolean }> = [];
  /** New PIN and its confirmation, for a profile whose PIN was reset. */
  @state() newPin = '';
  @state() confirmPin = '';
  @state() selectedProfile = '';
  @state() pin = '';
  @state() pinLength = 6;
  @state() loading = false;
  @state() error = '';
  @state() haHint = '';
  @state() showPin = false;
  @state() rateLimited = false;
  @state() retryAfter = 0;

  static styles = css`
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      background: var(--md-sys-color-surface);
    }

    .login-card {
      background: var(--md-sys-color-surface-container);
      border-radius: var(--md-sys-shape-corner-large);
      padding: 32px;
      max-width: 400px;
      width: 90%;
      box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
    }

    h1 {
      font: var(--md-sys-typescale-headline-medium);
      color: var(--md-sys-color-on-surface);
      margin: 0 0 24px 0;
      text-align: center;
    }

    .form-field {
      margin-bottom: 20px;
    }

    label {
      display: block;
      font: var(--md-sys-typescale-body-medium);
      color: var(--md-sys-color-on-surface);
      margin-bottom: 8px;
    }

    select, input {
      width: 100%;
      padding: 12px;
      border: 1px solid var(--md-sys-color-outline);
      border-radius: var(--md-sys-shape-corner-small);
      background: var(--md-sys-color-surface);
      color: var(--md-sys-color-on-surface);
      font: var(--md-sys-typescale-body-large);
      box-sizing: border-box;
    }

    select:focus, input:focus {
      outline: 2px solid var(--md-sys-color-primary);
    }

    .pin-container {
      margin: 16px 0;
    }

    .pin-line-input {
      width: 100%;
      border: none;
      border-bottom: 2px solid var(--md-sys-color-outline);
      border-radius: 0;
      background: transparent;
      padding: 12px 4px;
      font-size: 24px;
      text-align: center;
      letter-spacing: 6px;
      color: var(--md-sys-color-on-surface);
    }

    .pin-line-input:focus {
      outline: none;
      border-bottom-color: var(--md-sys-color-primary);
    }

    button {
      width: 100%;
      padding: 12px;
      background: var(--md-sys-color-primary);
      color: var(--md-sys-color-on-primary);
      border: none;
      border-radius: var(--md-sys-shape-corner-small);
      font: var(--md-sys-typescale-label-large);
      cursor: pointer;
      margin-top: 16px;
    }

    button:hover {
      opacity: 0.9;
    }

    button:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .ha-hint {
      font: var(--md-sys-typescale-body-small);
      color: var(--md-sys-color-on-surface-variant);
      background: var(--md-sys-color-surface-container);
      border-radius: 8px;
      padding: 8px 12px;
      margin-bottom: 16px;
      text-align: center;
    }

    .error {
      color: var(--md-sys-color-error);
      font: var(--md-sys-typescale-body-small);
      margin-top: 8px;
      text-align: center;
    }

    .forgot {
      margin-top: 20px;
      font: var(--md-sys-typescale-body-small);
      color: var(--md-sys-color-on-surface-variant);
      text-align: center;
    }
    .forgot summary {
      cursor: pointer;
      color: var(--md-sys-color-primary);
    }
    .forgot p {
      text-align: left;
      margin: 8px 0 0;
      line-height: 1.5;
    }

    .show-pin-btn {
      background: transparent;
      color: var(--md-sys-color-primary);
      margin-top: 8px;
      padding: 8px;
    }
  `;

  async connectedCallback() {
    super.connectedCallback();
    
    // Check if user is already authenticated
    try {
      const status = await authApi.getStatus();
      if (!status.setupComplete) {
        // Redirect to setup if not complete
        window.location.href = new URL('setup', document.baseURI).href;
        return;
      }
    } catch (e) {
      console.warn('Auth status check failed:', e);
    }
    
    await this.loadProfiles();
  }

  async loadProfiles() {
    try {
      const [profiles, haUser] = await Promise.all([
        authApi.getProfiles(),
        // Knows a user through Home Assistant Ingress, and on a connected phone
        // the profile it was connected from.
        authApi.getHaUser().catch(() => null),
      ]);
      this.profiles = profiles;
      if (profiles.length > 0) {
        // Pre-select the profile mapped to the Home Assistant user or phone, if any.
        // The PIN is still required: this is a convenience, not a sign-in.
        const mapped = haUser?.mappedProfileName;
        const preselect = mapped && profiles.some((p: any) => p.name === mapped)
          ? mapped
          : profiles[0].name;
        this.selectedProfile = preselect;
        this.pinLength = this.getProfilePinLength(this.selectedProfile);
        if (haUser?.user && mapped && preselect === mapped) {
          this.haHint = i18n.t('auth.login.haSignedInAs', {
            name: haUser.user.displayName || haUser.user.name || mapped,
          });
        }
      }
    } catch (e: any) {
      this.error = i18n.t('auth.login.loadProfilesFailed');
    }
  }

  getProfilePinLength(profileName: string) {
    const profile = this.profiles.find((item) => item.name === profileName);
    const length = profile?.pinLength ?? 6;
    return length >= 4 && length <= 6 ? length : 6;
  }

  handleProfileChange(profileName: string) {
    this.selectedProfile = profileName;
    this.pinLength = this.getProfilePinLength(profileName);
    this.pin = '';
    this.newPin = '';
    this.confirmPin = '';
    this.error = '';
  }

  /** The selected profile's PIN was reset by the server's owner. */
  get resetPending(): boolean {
    return !!this.profiles.find((p) => p.name === this.selectedProfile)?.pinResetRequired;
  }

  async handleCompleteReset() {
    if (!/^\d{4,6}$/.test(this.newPin)) {
      this.error = i18n.t('auth.login.reset.pinFormat');
      return;
    }
    if (this.newPin !== this.confirmPin) {
      this.error = i18n.t('auth.setup.pinMismatch');
      return;
    }

    this.loading = true;
    this.error = '';
    try {
      // Never log the response: it carries the session token.
      await authApi.completePinReset(this.selectedProfile, this.newPin);
      const basePath = getAppBasePath(document.baseURI);
      window.location.href = new URL(basePath, window.location.origin).href;
    } catch (e: any) {
      this.loading = false;
      if (e.status === 429) {
        this.error = i18n.t('auth.login.rateLimited', { seconds: 60 });
      } else if (/same digit/i.test(e.serverMessage || '')) {
        this.error = i18n.t('auth.setup.weakPin');
      } else if (/no PIN reset pending/i.test(e.serverMessage || '')) {
        // Someone else finished it first; show the normal sign-in.
        await this.loadProfiles();
        this.error = i18n.t('auth.login.reset.notPending');
      } else {
        this.error = e.message || i18n.t('auth.setup.failed');
      }
    }
  }

  private digitsOnly(e: Event): string {
    const input = e.target as HTMLInputElement;
    const value = input.value.replace(/\D/g, '').slice(0, 6);
    input.value = value;
    return value;
  }

  private renderResetForm() {
    return html`
      <div class="ha-hint">
        ${i18n.t('auth.login.reset.explain', { name: this.selectedProfile })}
      </div>

      <div class="form-field">
        <label>${i18n.t('auth.login.reset.newPin')}</label>
        <input
          type="${this.showPin ? 'text' : 'password'}"
          inputmode="numeric"
          maxlength="6"
          autocomplete="new-password"
          class="pin-line-input"
          .value="${this.newPin}"
          @input=${(e: Event) => { this.newPin = this.digitsOnly(e); }} />
      </div>

      <div class="form-field">
        <label>${i18n.t('auth.setup.confirmPin')}</label>
        <input
          type="${this.showPin ? 'text' : 'password'}"
          inputmode="numeric"
          maxlength="6"
          autocomplete="new-password"
          class="pin-line-input"
          .value="${this.confirmPin}"
          @input=${(e: Event) => { this.confirmPin = this.digitsOnly(e); }}
          @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') this.handleCompleteReset(); }} />
        <button class="show-pin-btn" @click=${() => this.showPin = !this.showPin}>
          ${this.showPin ? i18n.t('auth.login.hidePin') : i18n.t('auth.login.showPin')}
        </button>
      </div>

      ${this.error ? html`<div class="error">${this.error}</div>` : ''}

      <button @click=${this.handleCompleteReset} ?disabled=${this.loading}>
        ${this.loading ? i18n.t('auth.login.loggingIn') : i18n.t('auth.login.reset.submit')}
      </button>
    `;
  }

  getProfileOptions(): SelectOption[] {
    return this.profiles.map(profile => ({
      value: profile.name,
      label: profile.name
    }));
  }

  async handleLogin() {
    if (!this.selectedProfile || this.pin.length < 4) {
      this.error = i18n.t('auth.login.selectProfileAndPin');
      return;
    }

    this.loading = true;
    this.error = '';

    try {
      // Never log the response: it carries the session token.
      await authApi.login(this.selectedProfile, this.pin);

      const basePath = getAppBasePath(document.baseURI);
      window.location.href = new URL(basePath, window.location.origin).href;
    } catch (e: any) {
      console.error('[Login] Login failed:', e);
      this.loading = false;
      if (e.status === 429) {
        this.rateLimited = true;
        this.retryAfter = 60;
        this.startCountdown();
        this.error = i18n.t('auth.login.rateLimited', { seconds: this.retryAfter });
      } else if (/invalid profile name or pin/i.test(e.serverMessage || '')) {
        // The API's message is English; show the translated equivalent.
        this.error = i18n.t('auth.login.invalidPin');
      } else {
        this.error = e.message || i18n.t('auth.login.invalidPin');
      }
      this.pin = '';
    }
  }

  startCountdown() {
    const interval = setInterval(() => {
      this.retryAfter--;
      if (this.retryAfter <= 0) {
        this.rateLimited = false;
        clearInterval(interval);
      } else {
        this.error = i18n.t('auth.login.rateLimited', { seconds: this.retryAfter });
      }
    }, 1000);
  }

  handlePinInput(e: Event) {
    const input = e.target as HTMLInputElement;
    const onlyDigits = input.value.replace(/\D/g, '');
    this.pin = onlyDigits.slice(0, 6);
    input.value = this.pin;

    if (this.pin.length === this.pinLength) {
      this.handleLogin();
    }
  }

  handlePinKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      if (this.pin.length >= 4 && this.pin.length <= 6) {
        this.handleLogin();
      }
      return;
    }
  }

  render() {
    return html`
      <div class="login-card">
        <h1>${i18n.t('auth.login.title')}</h1>

        ${this.haHint ? html`<div class="ha-hint">${this.haHint}</div>` : ''}

        <div class="form-field">
          <label>${i18n.t('auth.login.profile')}</label>
          <filterable-select
            .value="${this.selectedProfile}"
            .options="${this.getProfileOptions()}"
            .placeholder="${i18n.t('auth.login.profile')}"
            @change="${(e: CustomEvent) => this.handleProfileChange(e.detail.value)}">
          </filterable-select>
        </div>

        ${this.resetPending ? this.renderResetForm() : html`
        <div class="form-field">
          <label>${i18n.t('auth.login.pin')}</label>
          <div class="pin-container">
            <input
              type="${this.showPin ? 'text' : 'password'}"
              inputmode="numeric"
              maxlength="6"
              class="pin-line-input"
              .value="${this.pin}"
              @input=${(e: Event) => this.handlePinInput(e)}
              @keydown=${(e: KeyboardEvent) => this.handlePinKeydown(e)}
            />
          </div>
          <button class="show-pin-btn" @click=${() => this.showPin = !this.showPin}>
            ${this.showPin ? i18n.t('auth.login.hidePin') : i18n.t('auth.login.showPin')}
          </button>
        </div>

        ${this.error ? html`<div class="error">${this.error}</div>` : ''}

        <button @click=${this.handleLogin} ?disabled=${this.loading || this.rateLimited}>
          ${this.loading ? i18n.t('auth.login.loggingIn') : i18n.t('auth.login.submit')}
        </button>
        `}

        ${this.resetPending ? '' : html`
          <details class="forgot">
            <summary>${i18n.t('auth.login.forgot.title')}</summary>
            <p>${i18n.t('auth.login.forgot.body')}</p>
          </details>
        `}
      </div>
    `;
  }
}
