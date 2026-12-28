import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { Loan } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI, segmented } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { mobileUI } from '../styles/mobile-ui';
import { monthText, monthsLater, paymentOn, saved, termText, whatIf, whatIfChart, type WhatIf } from '../utils/loans';
import type { ExtraPlan } from '../utils/mortgage';
import { money } from '../utils/recurring';
import { signedMoney } from '../utils/trends';
import './time-chart';

const KINDS: ExtraPlan['kind'][] = ['once', 'monthly', 'total'];

/**
 * What repaying a loan early would save, from what is owed today: with a lower
 * payment and with an earlier end, side by side. Nothing is saved.
 */
@customElement('early-repayment')
export class EarlyRepayment extends LitElement {
  @property({ attribute: false }) loan!: Loan;
  @state() private kind: ExtraPlan['kind'] = 'once';
  @state() private amount = '';
  @state() private day = '';
  @state() private fee = '';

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
    if (changed.has('loan') && changed.get('loan')?.id !== this.loan.id) {
      this.amount = '';
      this.day = this.loan.next?.due ?? '';
    }
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`loans.${key}`, params);
  }

  render() {
    const { loan } = this;
    if (!loan?.next) return nothing;
    const amount = Number(this.amount) || 0;
    const result = whatIf(loan, {
      kind: this.kind,
      amount,
      from: paymentOn(loan, this.day),
      fee: Math.max(0, Number(this.fee) || 0),
    });
    return html`
      <section class="d-panel">
        <div>
          <h2>${this.t('early_title')}</h2>
          <p class="muted">${this.t('early_hint')}</p>
        </div>
        ${segmented(KINDS.map((kind) => ({ value: kind, label: this.t(`early_${kind}`) })), this.kind, (kind) => { this.kind = kind; }, true)}
        <div class="fields">
          <label>
            <span class="label">${this.t(`early_amount_${this.kind}`)}</span>
            <input class="d-input" name="amount" type="number" inputmode="decimal" min="0" step="0.01"
              .value="${this.amount}" @input="${(e: Event) => { this.amount = (e.target as HTMLInputElement).value; }}" />
          </label>
          <label>
            <span class="label">${this.t(this.kind === 'once' ? 'early_day' : 'early_from')}</span>
            <input class="d-input" name="day" type="date" min="${loan.next.due}"
              .value="${this.day}" @change="${(e: Event) => { this.day = (e.target as HTMLInputElement).value; }}" />
          </label>
          <label>
            <span class="label">${this.t('early_fee')}</span>
            <input class="d-input" name="fee" type="number" inputmode="decimal" min="0" max="10" step="0.01" placeholder="0"
              .value="${this.fee}" @input="${(e: Event) => { this.fee = (e.target as HTMLInputElement).value; }}" />
          </label>
        </div>
        <div aria-live="polite">
          ${result ? this.renderResult(result) : amount > 0 && this.kind === 'total' ? html`
            <p class="muted">${this.t('early_too_little', { amount: money(loan.next.amount) })}</p>
          ` : nothing}
        </div>
      </section>
    `;
  }

  private renderResult(r: WhatIf) {
    const { loan } = this;
    const { points, comparison } = whatIfChart(loan, r);
    const sooner = r.asNow.months - r.shorter.months;
    const end = monthText(monthsLater(loan.next!.due, r.shorter.months - 1));
    const total = this.kind === 'total';
    const gain = (run: WhatIf['lower']) => {
      const net = saved(r.asNow, run);
      return html`
        <p class="gain">${net >= 0 ? this.t('early_saves', { amount: money(net) }) : this.t('early_costs', { amount: money(net) })}</p>
        ${run.fees ? html`<p class="muted">${this.t('early_after_fee', { fee: money(run.fees) })}</p>` : nothing}
      `;
    };
    return html`
      <div class="ways">
        <div class="way">
          <h3>${this.t('way_shorter')}</h3>
          <p class="figure-big">${sooner > 0 ? this.t('way_sooner', { term: termText(sooner) }) : this.t('way_same_end')}</p>
          <p class="muted">${this.t(total ? 'way_shorter_total' : 'way_shorter_detail', { end, amount: money(total ? Number(this.amount) : loan.next!.amount) })}</p>
          ${gain(r.shorter)}
        </div>
        ${total ? nothing : html`
          <div class="way">
            <h3>${this.t('way_lower')}</h3>
            <p class="figure-big">${this.t('way_payment', { amount: money(r.lower.payment) })}</p>
            <p class="muted">${this.t(this.kind === 'once' ? 'way_lower_detail' : 'way_lower_monthly', {
              before: money(loan.next!.amount), end: monthText(monthsLater(loan.next!.due, r.lower.months - 1)),
            })}</p>
            ${gain(r.lower)}
          </div>
        `}
      </div>
      <time-chart
        kind="line"
        .points="${points}"
        .comparison="${comparison}"
        .money="${signedMoney}"
        label="${this.t('chart_label')}"
        valueLabel="${this.t('as_now')}"></time-chart>
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css`
    .d-seg { align-self: flex-start; max-width: 100%; }
    .ways { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .way { display: flex; flex-direction: column; gap: 2px; padding: 14px 16px; border-radius: 12px; background: var(--md-sys-color-surface-container); }
    .way h3 { color: var(--md-sys-color-on-surface-variant); font-size: 13px; line-height: 18px; }
    .figure-big { font: 400 20px/28px 'Roboto', sans-serif; text-wrap: balance; }
    .gain { margin-top: 6px; font: 500 14px/20px 'Roboto', sans-serif; }
    @media (max-width: 600px) {
      .d-seg { align-self: stretch; height: 44px; }
      .d-seg.small .d-seg-btn { flex: 1; height: 38px; padding: 0 8px; justify-content: center; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'early-repayment': EarlyRepayment;
  }
}
