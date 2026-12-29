import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { CashWallet } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon } from '../styles/mobile-ui';
import { daysAgo, notExplained, TEASER_DAYS, type CashCategory } from '../utils/cash';
import { money } from '../utils/recurring';
import './cash-entry';

/**
 * On the Expenses screen, for who has a wallet: what is not explained of the
 * last weeks, which leads to Cash, and a button for what was just paid. Fires
 * `changed` when something was entered. Shows nothing without a wallet.
 */
@customElement('cash-teaser')
export class CashTeaser extends LitElement {
  @property({ attribute: false }) wallets: CashWallet[] = [];
  @property({ attribute: false }) categories: CashCategory[] = [];
  @state() private paying = false;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  protected updated() {
    // Leaves no gap in the column it is in.
    this.toggleAttribute('hidden', !this.wallets.length);
  }

  render() {
    const { wallets } = this;
    if (!wallets.length) return nothing;
    const amount = notExplained(wallets.flatMap((w) => w.lots), daysAgo(TEASER_DAYS));
    return html`
      <div class="line">
        <a href="cash">
          ${icon('payments', 20)}
          <span>${i18n.t(amount ? 'cash.teaser' : 'cash.teaser_done', { days: TEASER_DAYS, amount: money(amount) })}</span>
        </a>
        <button @click="${() => { this.paying = true; }}">${icon('add', 18)}<span>${i18n.t('cash.pay')}</span></button>
      </div>
      <cash-entry
        .open="${this.paying ? 'new' : null}"
        .wallets="${wallets}"
        .categories="${this.categories}"
        @close="${() => { this.paying = false; }}"
        @saved="${() => { this.paying = false; this.dispatchEvent(new CustomEvent('changed')); }}"></cash-entry>
    `;
  }

  static styles = css`
    :host { display: block; flex-shrink: 0; }
    :host([hidden]) { display: none; }
    .line { display: flex; align-items: center; min-height: 44px; border-radius: 12px; background: var(--md-sys-color-surface-container); }
    a {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 6px 4px 6px 14px;
      box-sizing: border-box;
      color: var(--md-sys-color-on-surface);
      font: 500 14px/20px 'Roboto', sans-serif;
      text-decoration: none;
    }
    a span:nth-child(2) { flex: 1; min-width: 0; text-wrap: pretty; }
    button {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-height: 44px;
      padding: 0 14px 0 10px;
      border: none;
      border-radius: 12px;
      background: none;
      color: var(--md-sys-color-primary);
      font: 500 13px/16px 'Roboto', sans-serif;
      flex-shrink: 0;
      max-width: 46%;
      cursor: pointer;
    }
    button:hover { background: var(--md-sys-color-surface-container-highest); }
    .m-icon {
      font-family: 'Material Symbols Outlined';
      font-weight: normal; font-style: normal; line-height: 1;
      white-space: nowrap; direction: ltr; flex-shrink: 0;
      -webkit-font-smoothing: antialiased;
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    'cash-teaser': CashTeaser;
  }
}
