import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { codeFromCallback } from '../utils/bank-setup';

/**
 * Dialog for the address the bank sent someone back to, when that is not
 * PriPerFin's own page; a bottom sheet on phones. Its own dialog because the
 * desktop app has no window.prompt(). Fires `code` with the code in it, and
 * `close` when dismissed.
 */
@customElement('bank-callback')
export class BankCallback extends LitElement {
  @property({ type: Boolean }) open = false;
  @state() private pasted = '';
  @state() private error = '';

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
    if (!changed.has('open')) return;
    this.pasted = '';
    this.error = '';
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('open') && this.open) this.renderRoot.querySelector('input')?.focus();
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private submit(e: Event) {
    e.preventDefault();
    const code = codeFromCallback(this.pasted);
    if (code) this.dispatchEvent(new CustomEvent('code', { detail: code }));
    else this.error = i18n.t('bank_app.no_code');
  }

  render() {
    if (!this.open) return nothing;
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${this.submit}">
        <h2 id="title">${i18n.t('bank_app.paste_title')}</h2>
        <span>${i18n.t('bank_app.paste_body')}</span>
        <label class="field">
          <span>${i18n.t('bank_app.paste_label')}</span>
          <input
            type="text" inputmode="url" autocomplete="off" spellcheck="false"
            placeholder="https://…?code=…"
            .value="${this.pasted}"
            @input="${(e: Event) => { this.pasted = (e.target as HTMLInputElement).value; this.error = ''; }}" />
        </label>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="actions">
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled">${i18n.t('bank_app.paste_connect')}</button>
        </div>
      </form>
    `;
  }

  static styles = dialogStyles;
}

declare global {
  interface HTMLElementTagNameMap {
    'bank-callback': BankCallback;
  }
}
