import { LitElement, html, css, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { BankCheck } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon } from '../styles/mobile-ui';
import { headline } from '../utils/bank-check';

/**
 * On the Expenses screen: an account that no longer matches its bank, or a
 * bank that stopped syncing, and the way to it. Shows nothing while all is
 * well.
 */
@customElement('bank-check-teaser')
export class BankCheckTeaser extends LitElement {
  @property({ attribute: false }) checks: BankCheck[] = [];

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  private get notice() {
    return headline(this.checks, new Date().toISOString().slice(0, 10));
  }

  protected updated() {
    // Leaves no gap in the column it is in.
    this.toggleAttribute('hidden', !this.notice);
  }

  render() {
    const notice = this.notice;
    if (!notice) return nothing;
    return html`
      <a class="${notice.tone}" href="bank-check">
        ${icon(notice.tone === 'bad' ? 'error' : 'schedule', 20)}<span>${notice.text}</span>${icon('chevron_right', 20)}
      </a>
    `;
  }

  static styles = css`
    :host { display: block; flex-shrink: 0; }
    :host([hidden]) { display: none; }
    a {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 6px 8px 6px 14px;
      box-sizing: border-box;
      border-radius: 12px;
      background: var(--md-sys-color-surface-container);
      color: var(--md-sys-color-on-surface);
      font: 500 14px/20px 'Roboto', sans-serif;
      text-decoration: none;
    }
    a.bad { background: var(--md-sys-color-error-container); color: var(--md-sys-color-on-error-container); }
    span:nth-child(2) { flex: 1; min-width: 0; text-wrap: pretty; }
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
    'bank-check-teaser': BankCheckTeaser;
  }
}
