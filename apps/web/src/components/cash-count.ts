import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { cashApi, type CashWallet } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { icon, mobileUI } from '../styles/mobile-ui';
import { formatDay, money, todayHere } from '../utils/recurring';

/**
 * What is still in a wallet, by the last time it was counted, and the form to
 * count it. Saves by itself, then fires `changed`.
 */
@customElement('cash-count')
export class CashCount extends LitElement {
  @property({ attribute: false }) wallet!: CashWallet;
  @state() private form: { amount: string; day: string } | null = null;
  @state() private busy = false;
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
    const before = changed.get('wallet') as CashWallet | undefined;
    if (before && before.id !== this.wallet.id) {
      this.form = null;
      this.error = '';
    }
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`cash.${key}`, params);
  }

  private open() {
    this.form = { amount: '', day: todayHere() };
    void this.updateComplete.then(() => (this.renderRoot.querySelector('input[name="amount"]') as HTMLElement | null)?.focus());
  }

  private async change(work: () => Promise<unknown>) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      await work();
      this.form = null;
      this.dispatchEvent(new CustomEvent('changed'));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.busy = false;
    }
  }

  private save() {
    const { form } = this;
    const amount = Number(form?.amount);
    if (!form || form.amount === '' || !(amount >= 0) || !form.day) return;
    return this.change(() => cashApi.count(this.wallet.id, form.day, Math.round(amount * 100) / 100));
  }

  render() {
    const { count, held, id } = this.wallet;
    const { form } = this;
    return html`
      <section class="d-panel">
        <h2>${this.t('count_title')}</h2>
        ${count ? html`
          <dl>
            <div><dt>${this.t('count_held')}</dt><dd>${money(held)}</dd></div>
            <div><dt>${this.t('count_last', { date: formatDay(count.day, todayHere()) })}</dt><dd>${money(count.amount)}</dd></div>
          </dl>
        ` : html`<p class="muted">${this.t('count_intro')}</p>`}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${form ? html`
          <form class="fields" @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
            <label>
              <span class="label">${this.t('count_field')}</span>
              <input class="d-input" name="amount" type="number" inputmode="decimal" step="any" min="0" required
                .value="${form.amount}" @input="${(e: Event) => { this.form = { ...form, amount: (e.target as HTMLInputElement).value }; }}" />
            </label>
            <label>
              <span class="label">${this.t('count_day')}</span>
              <input class="d-input" name="day" type="date" required max="${todayHere()}"
                .value="${form.day}" @change="${(e: Event) => { this.form = { ...form, day: (e.target as HTMLInputElement).value }; }}" />
            </label>
            <div class="acts wide">
              <button class="d-btn small" ?disabled="${this.busy || form.amount === ''}">${i18n.t('common.save')}</button>
              <button type="button" class="d-btn-text" @click="${() => { this.form = null; }}">${i18n.t('common.cancel')}</button>
            </div>
          </form>
        ` : html`
          <div class="acts">
            <button class="d-btn-tonal" @click="${this.open}">${icon('calculate', 18)}<span>${this.t(count ? 'count_again' : 'count_do')}</span></button>
            ${count ? html`
              <button class="d-btn-text" ?disabled="${this.busy}" @click="${() => this.change(() => cashApi.removeCount(id, count.day))}">${this.t('count_forget')}</button>
            ` : nothing}
          </div>
        `}
      </section>
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css``];
}

declare global {
  interface HTMLElementTagNameMap {
    'cash-count': CashCount;
  }
}
