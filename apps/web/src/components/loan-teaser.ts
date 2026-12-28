import { LitElement, html, css, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { Loan } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon } from '../styles/mobile-ui';
import { reviewDue, reviewText } from '../utils/loans';
import { todayHere } from '../utils/recurring';

/**
 * On the Expenses screen: a variable rate that is about to be reviewed, or was
 * and has no new figure yet, and the way to type it in. Shows nothing
 * otherwise.
 */
@customElement('loan-teaser')
export class LoanTeaser extends LitElement {
  @property({ attribute: false }) loans: Loan[] = [];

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
    this.toggleAttribute('hidden', !reviewDue(this.loans, todayHere()));
  }

  render() {
    const today = todayHere();
    const loan = reviewDue(this.loans, today);
    if (!loan) return nothing;
    return html`
      <a href="loans?loan=${loan.id}">${icon('percent', 20)}<span>${reviewText(loan, today)}</span>${icon('chevron_right', 20)}</a>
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
    'loan-teaser': LoanTeaser;
  }
}
