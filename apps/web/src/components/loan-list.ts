import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { loansApi, type Loan } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { icon, mobileUI } from '../styles/mobile-ui';
import { monthText, questionsText } from '../utils/loans';
import { formatDay, money, todayHere } from '../utils/recurring';

/** On Reports: what is owed on each loan, and the way to its screen. */
@customElement('loan-list')
export class LoanList extends LitElement {
  @state() private loans: Loan[] | null = null;
  @state() private error = '';

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`loans.${key}`, params);
  }

  async load() {
    try {
      this.loans = await loansApi.getAll();
      this.error = '';
    } catch (e: any) {
      this.error = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  render() {
    const today = todayHere();
    const list = this.loans;
    return html`
      <section class="d-panel">
        <h2>${this.t('title')}</h2>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${list?.map((l) => html`
          <a href="loans?loan=${l.id}">
            <span class="text">
              <span class="name">${l.name}</span>
              <span class="muted">${l.next
                ? this.t('list_next', { amount: money(l.next.amount), date: formatDay(l.next.due, today), end: monthText(l.endsOn!) })
                : this.t('paid_off_title')}</span>
              ${l.questions.length ? html`<span class="muted strong">${questionsText(l, today)}</span>` : nothing}
              ${l.likely.length ? html`
                <span class="muted strong">${this.t(l.likely.length === 1 ? 'likely_one' : 'likely', { count: l.likely.length })}</span>
              ` : nothing}
            </span>
            <span class="owed">${money(l.owed)}</span>
            ${icon('chevron_right', 20)}
          </a>
        `)}
        ${list && !list.length ? html`<p class="muted">${this.t('empty')}</p>` : nothing}
        ${list ? html`
          <div class="acts">
            <a class="d-btn-${list.length ? 'text' : 'tonal'}" href="loans?add=1">${icon('add', 18)}<span>${this.t('add')}</span></a>
            <a class="d-btn-text" href="loans?tab=buy">${icon('real_estate_agent', 18)}<span>${this.t('tab_buy')}</span></a>
          </div>
        ` : nothing}
      </section>
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; min-width: 0; height: auto; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    p, h2 { margin: 0; }
    .d-panel { height: auto; overflow: visible; padding: 16px 18px; gap: 12px; }
    h2 { font: 500 16px/22px 'Roboto', sans-serif; }
    a { color: inherit; text-decoration: none; }
    .d-panel > a { display: flex; align-items: center; gap: 10px; margin: 0 -10px; padding: 8px 4px 8px 10px; border-radius: 10px; }
    .d-panel > a:hover { background: var(--md-sys-color-surface-container); }
    .text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .name { font: 500 14px/20px 'Roboto', sans-serif; overflow-wrap: anywhere; }
    .owed { font: 500 18px/24px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .strong { color: var(--md-sys-color-on-surface); }
    .acts { display: flex; flex-wrap: wrap; gap: 4px 8px; }
    .acts .d-btn-text { color: var(--md-sys-color-primary); }
    .error { padding: 10px 14px; border-radius: 12px; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
    @media (max-width: 600px) {
      .d-panel { padding: 16px; }
      .d-btn-tonal, .d-btn-text { min-height: 44px; border-radius: 22px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'loan-list': LoanList;
  }
}
