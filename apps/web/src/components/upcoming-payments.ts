import { LitElement, html, css, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { RecurringOverview, RecurringPayment } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon } from '../styles/mobile-ui';
import { dueLabel, formatDay, hasRecurring, money, needsAttention, paymentStatus, sortPayments } from '../utils/recurring';

const MAX_ROWS = 4;

/**
 * Upcoming recurring payments on the Expenses screen, the ones that need a
 * decision first. A panel on desktop, one line with `compact` on phones. Shows
 * nothing while there is nothing to say; links to the Recurring screen.
 */
@customElement('upcoming-payments')
export class UpcomingPayments extends LitElement {
  @property({ attribute: false }) overview: RecurringOverview | null = null;
  @property({ type: Boolean }) compact = false;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  private count(key: 'attention' | 'found', n: number) {
    return n === 1 ? i18n.t(`recurring.${key}_one`) : i18n.t(`recurring.${key}`, { n });
  }

  render() {
    const o = this.overview;
    if (!hasRecurring(o)) return nothing;
    // Ended ones only matter here when they are charged again.
    const rows = sortPayments(o.payments, o.today).filter(
      (p) => p.status === 'ACTIVE' || needsAttention(p, o.today),
    );
    return this.compact ? this.renderLine(o, rows) : this.renderPanel(o, rows);
  }

  private renderLine(o: RecurringOverview, rows: RecurringPayment[]) {
    const attention = rows.filter((p) => needsAttention(p, o.today)).length;
    const next = o.summary.next;
    let glyph = 'event_repeat';
    let text = i18n.t('recurring.title');
    if (attention) {
      glyph = 'error';
      text = this.count('attention', attention);
    } else if (next) {
      text = i18n.t('recurring.next_line', { name: next.name, date: formatDay(next.date, o.today) });
    } else if (!rows.length && o.suggestions.length) {
      text = this.count('found', o.suggestions.length);
    }
    return html`
      <a class="line ${attention ? 'attention' : ''}" href="recurring">
        ${icon(glyph, 20)}
        <span class="text">${text}</span>
        ${!attention && next ? html`<span class="amount">${money(next.amount)}</span>` : nothing}
        ${icon('chevron_right', 20)}
      </a>
    `;
  }

  private renderPanel(o: RecurringOverview, rows: RecurringPayment[]) {
    if (!rows.length) {
      if (!o.suggestions.length) return nothing;
      return html`
        <section class="panel tonal">
          <h2>${this.count('found', o.suggestions.length)}</h2>
          <p class="caption">${i18n.t('recurring.found_body')}</p>
          <a class="link" href="recurring">${i18n.t('recurring.found_action')}</a>
        </section>
      `;
    }
    return html`
      <section class="panel">
        <div class="head">
          <h2>${i18n.t('recurring.upcoming')}</h2>
          <a class="link" href="recurring">${i18n.t('recurring.see_all')}</a>
        </div>
        <p class="caption">${i18n.t('recurring.upcoming_left', { amount: money(o.summary.dueThisMonth) })}</p>
        <ul>
          ${rows.slice(0, MAX_ROWS).map((p) => {
            const status = paymentStatus(p, o.today);
            return html`
              <li>
                <span class="text">
                  <span class="name">${p.name}</span>
                  <span class="status ${status.tone}">
                    ${status.tone === 'none' && p.state === 'upcoming' ? dueLabel(p.nextDate, o.today) : status.label}
                  </span>
                </span>
                <span class="amount">${money(p.chargedAfterEnd?.amount ?? p.expected)}</span>
              </li>
            `;
          })}
        </ul>
      </section>
    `;
  }

  static styles = css`
    :host { display: block; flex-shrink: 0; font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    a { color: var(--md-sys-color-primary); text-decoration: none; }
    .m-icon {
      font-family: 'Material Symbols Outlined';
      font-weight: normal; font-style: normal; line-height: 1;
      white-space: nowrap; direction: ltr; flex-shrink: 0;
      -webkit-font-smoothing: antialiased;
    }
    h2 { margin: 0; font: 500 15px/20px 'Roboto', sans-serif; }
    p { margin: 0; }
    .panel {
      padding: 16px 18px;
      box-sizing: border-box;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 16px;
      background: var(--md-sys-color-surface-container-lowest);
    }
    .panel.tonal { border-color: transparent; background: var(--md-sys-color-surface-container); display: flex; flex-direction: column; gap: 6px; }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    .link { font: 500 13px/16px 'Roboto', sans-serif; }
    .link:hover { text-decoration: underline; }
    .caption { font: 400 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    ul { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    li { display: flex; align-items: flex-start; gap: 12px; }
    .text { flex: 1; min-width: 0; }
    .name { display: block; font: 500 13px/18px 'Roboto', sans-serif; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .status { display: block; font: 400 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .status.bad { color: var(--md-sys-color-error); }
    .status.warn { color: var(--pf-status-warn-text); }
    .amount { font: 500 13px/18px 'Roboto Mono', ui-monospace, monospace; white-space: nowrap; }

    .line {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 0 8px 0 14px;
      box-sizing: border-box;
      border-radius: 12px;
      background: var(--md-sys-color-surface-container);
      color: var(--md-sys-color-on-surface);
      font: 500 14px/20px 'Roboto', sans-serif;
    }
    .line .text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .line .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .line.attention { background: var(--md-sys-color-error-container); color: var(--md-sys-color-on-error-container); }
    .line.attention .m-icon { color: inherit; }
  `;
}
