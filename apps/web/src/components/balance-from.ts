import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { formatDay, todayHere } from '../utils/recurring';
import { titleOf } from '../utils/titles';

/** The movement a balance is set from. */
export interface BalanceMovement {
  id: string;
  date: string;
  description: string;
  title?: string;
}

/**
 * Dialog for the real balance after one movement; a bottom sheet on phones.
 * Its own dialog because the desktop app has no window.prompt(). Fires
 * `balance` with the figure, and `close` when dismissed.
 */
@customElement('balance-from')
export class BalanceFrom extends LitElement {
  /** Open while there is one. */
  @property({ attribute: false }) movement: BalanceMovement | null = null;
  /** For a credit card the figure is what is owed on it. */
  @property({ type: Boolean }) credit = false;
  /** What the field starts with. */
  @property({ type: Number }) suggested = 0;
  @state() private amount = '';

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
    if (changed.has('movement') && this.movement) this.amount = this.suggested.toFixed(2);
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('movement') && this.movement) this.renderRoot.querySelector('input')?.select();
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private submit(e: Event) {
    e.preventDefault();
    const amount = Number(this.amount);
    if (this.amount === '' || !Number.isFinite(amount)) return;
    this.dispatchEvent(new CustomEvent('balance', { detail: amount }));
  }

  render() {
    const { movement } = this;
    if (!movement) return nothing;
    const day = formatDay(movement.date.slice(0, 10), todayHere());
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${this.submit}">
        <h2 id="title">${i18n.t('table.set_balance_from_here')}</h2>
        <span>${[day, titleOf(movement)].filter(Boolean).join(' · ')}</span>
        <label class="field">
          <span>${i18n.t(this.credit ? 'expenses.set_from_movement_owed' : 'expenses.set_from_movement_balance')}</span>
          <input
            type="number" inputmode="decimal" step="any" required
            .value="${this.amount}"
            @input="${(e: Event) => { this.amount = (e.target as HTMLInputElement).value; }}" />
          <span class="hint">${i18n.t('expenses.set_from_movement_hint')}</span>
        </label>
        <div class="actions">
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${this.amount === ''}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = dialogStyles;
}

declare global {
  interface HTMLElementTagNameMap {
    'balance-from': BalanceFrom;
  }
}
