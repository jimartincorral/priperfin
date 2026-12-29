import { LitElement, html, css, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { Loan } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon } from '../styles/mobile-ui';
import { questionsText, reviewDue, reviewText } from '../utils/loans';
import { todayHere } from '../utils/recurring';

/**
 * On the Expenses screen: an early repayment to say the effect of, and a
 * variable rate that is about to be reviewed, or was and has no new figure yet.
 * Each leads to its loan. Shows nothing otherwise.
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

  private get lines() {
    const today = todayHere();
    const review = reviewDue(this.loans, today);
    return [
      ...this.loans
        .filter((l) => l.questions.length)
        .map((l) => ({ id: l.id, glyph: 'savings', text: questionsText(l, today) })),
      ...(review ? [{ id: review.id, glyph: 'percent', text: reviewText(review, today) }] : []),
    ];
  }

  protected updated() {
    // Leaves no gap in the column it is in.
    this.toggleAttribute('hidden', !this.lines.length);
  }

  render() {
    const { lines } = this;
    if (!lines.length) return nothing;
    return lines.map(({ id, glyph, text }) => html`
      <a href="loans?loan=${id}">${icon(glyph, 20)}<span>${text}</span>${icon('chevron_right', 20)}</a>
    `);
  }

  static styles = css`
    :host { display: block; flex-shrink: 0; }
    :host([hidden]) { display: none; }
    a + a { margin-top: 8px; }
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
