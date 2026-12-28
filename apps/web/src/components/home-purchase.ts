import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { savingsApi, type SavingsPot } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI, segmented } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { icon, mobileUI } from '../styles/mobile-ui';
import { monthlyPayment, purchase, purchaseTax, REGIONS, runLoan, usualCosts, type HomeKind, type PurchaseCosts } from '../utils/mortgage';
import { money } from '../utils/recurring';

const COSTS: (keyof PurchaseCosts)[] = ['notary', 'registry', 'agency', 'valuation'];

/**
 * What buying a home takes: the savings needed for the deposit, the tax and
 * the costs, and the loan for the rest. Nothing is saved.
 */
@customElement('home-purchase')
export class HomePurchase extends LitElement {
  @state() private price = '';
  @state() private kind: HomeKind = 'used';
  @state() private region = '';
  @state() private reduced = false;
  /** Typed over the usual one; null: the usual one. */
  @state() private tax: string | null = null;
  @state() private financed = '80';
  @state() private rate = '';
  @state() private years = '30';
  @state() private costs: Partial<Record<keyof PurchaseCosts, string>> = {};
  @state() private savings: SavingsPot | null = null;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    savingsApi.get().then((pot) => { this.savings = pot; }, () => { this.savings = null; });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`loans.${key}`, params);
  }

  private get usualTax() {
    return purchaseTax(this.region, this.kind, this.reduced);
  }

  private get figures() {
    const price = Math.max(0, Number(this.price) || 0);
    const usual = usualCosts(price);
    const costs = Object.fromEntries(COSTS.map((c) => {
      const typed = this.costs[c];
      return [c, typed === undefined || typed === '' ? usual[c] : Math.max(0, Number(typed) || 0)];
    })) as unknown as PurchaseCosts;
    const tax = this.tax === null || this.tax === '' ? this.usualTax : Number(this.tax) || 0;
    return { price, usual, costs, tax, ...{ sum: purchase({ price, financed: Number(this.financed) || 0, tax, costs }) } };
  }

  render() {
    const { price, usual, sum } = this.figures;
    return html`
      <div class="grid">
        <section class="d-panel">
          <div>
            <h2>${this.t('tab_buy')}</h2>
            <p class="muted">${this.t('buy_hint')}</p>
          </div>
          ${segmented<HomeKind>(
            [{ value: 'used', label: this.t('buy_used') }, { value: 'new', label: this.t('buy_new') }],
            this.kind,
            (kind) => { this.kind = kind; this.tax = null; },
            true,
          )}
          <div class="fields">
            ${this.field('buy_price', 'price', this.price, (v) => { this.price = v; })}
            <label>
              <span class="label">${this.t('buy_region')}</span>
              <select class="d-input" name="region" @change="${(e: Event) => { this.region = (e.target as HTMLSelectElement).value; this.tax = null; }}">
                <option value="" ?selected="${!this.region}">${this.t('buy_region_none')}</option>
                ${REGIONS.map((r) => html`<option value="${r.id}" ?selected="${r.id === this.region}">${r.name}</option>`)}
              </select>
            </label>
            ${this.field('buy_tax', 'tax', this.tax ?? (this.usualTax ? String(this.usualTax) : ''), (v) => { this.tax = v; }, { max: 30 })}
            ${this.region && this.kind === 'used' ? html`
              <label class="check wide">
                <input type="checkbox" .checked="${this.reduced}"
                  @change="${(e: Event) => { this.reduced = (e.target as HTMLInputElement).checked; this.tax = null; }}" />
                <span>${this.t('buy_reduced')}<span class="muted after">${this.t('buy_reduced_hint')}</span></span>
              </label>
            ` : nothing}
            <p class="muted wide">${this.t('buy_tax_hint')}</p>
          </div>
          <h3>${this.t('buy_loan')}</h3>
          <div class="fields">
            ${this.field('buy_financed', 'financed', this.financed, (v) => { this.financed = v; }, { max: 100 })}
            ${this.field('buy_rate', 'rate', this.rate, (v) => { this.rate = v; }, { max: 50 })}
            ${this.field('buy_years', 'years', this.years, (v) => { this.years = v; }, { max: 50, step: 1 })}
          </div>
          <details>
            <summary>${this.t('buy_costs', { amount: money(sum.costs) })}</summary>
            <div class="fields">
              ${COSTS.map((c) => this.field(`buy_${c}`, c, this.costs[c] ?? '', (v) => { this.costs = { ...this.costs, [c]: v }; }, { placeholder: String(usual[c]) }))}
            </div>
          </details>
        </section>

        <section class="d-panel" aria-live="polite">
          ${price ? this.renderSum() : html`<p class="muted">${this.t('buy_empty')}</p>`}
        </section>
      </div>
    `;
  }

  private field(
    label: string,
    name: string,
    value: string,
    set: (value: string) => void,
    { max, step = 0.01, placeholder = '' }: { max?: number; step?: number; placeholder?: string } = {},
  ) {
    return html`
      <label>
        <span class="label">${this.t(label)}</span>
        <input class="d-input" name="${name}" type="number" inputmode="decimal" min="0" max="${max ?? ''}" step="${step}" placeholder="${placeholder}"
          .value="${value}" @input="${(e: Event) => set((e.target as HTMLInputElement).value)}" />
      </label>
    `;
  }

  private renderSum() {
    const { sum, price, tax } = this.figures;
    const months = Math.round((Number(this.years) || 0) * 12);
    const rate = Number(this.rate) || 0;
    const have = this.savings?.total ?? 0;
    const missing = Math.round((sum.needed - have) * 100) / 100;
    const line = (label: string, amount: number) => html`<li><span class="what">${label}</span><span class="figure">${money(amount)}</span></li>`;
    return html`
      <div>
        <h2>${this.t('buy_needed')}</h2>
        <p class="headline"><strong>${money(sum.needed)}</strong></p>
        ${have > 0 ? html`
          <p class="have">${icon(missing > 0 ? 'savings' : 'check_circle', 18)}<span>${missing > 0
            ? this.t('buy_missing', { have: money(have), missing: money(missing) })
            : this.t('buy_enough', { have: money(have) })}</span></p>
        ` : nothing}
      </div>
      <ul>
        ${line(this.t('buy_deposit', { percent: Math.round((sum.deposit / price) * 100) }), sum.deposit)}
        ${line(this.t('buy_tax_line', { percent: tax.toLocaleString(i18n.getLocale()) }), sum.tax)}
        ${line(this.t('buy_costs_line'), sum.costs)}
      </ul>
      ${sum.loan > 0 ? html`
        <div class="loan">
          <h2>${this.t('buy_loan')}</h2>
          <p class="headline"><strong>${money(sum.loan)}</strong></p>
          ${months > 0 && months <= 600 && this.rate !== '' ? html`
            <p class="muted">${this.t('buy_payment', {
              amount: money(monthlyPayment(sum.loan, rate, months)),
              interest: money(runLoan({ owed: sum.loan, rate, months }).interest),
            })}</p>
          ` : html`<p class="muted">${this.t('buy_rate_missing')}</p>`}
        </div>
      ` : nothing}
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css`
    .grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; }
    .d-seg { align-self: flex-start; }
    .after { display: block; }
    details { border-top: 1px solid var(--md-sys-color-outline-variant); padding-top: 12px; }
    summary { width: fit-content; padding: 4px 0; border-radius: 4px; color: var(--md-sys-color-primary); font: 500 13px/20px 'Roboto', sans-serif; cursor: pointer; }
    details .fields { margin-top: 8px; }
    li { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; }
    .figure { font: 500 14px/20px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .have { display: flex; gap: 8px; align-items: flex-start; text-wrap: pretty; }
    .loan { padding-top: 14px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    select.d-input { padding-right: 8px; }
    @media (min-width: 900px) { .grid { grid-template-columns: minmax(0, 1fr) 360px; } }
    @media (max-width: 600px) {
      .grid { gap: 12px; }
      .d-seg { align-self: stretch; height: 44px; }
      .d-seg.small .d-seg-btn { flex: 1; height: 38px; justify-content: center; }
      summary { padding: 12px 0; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'home-purchase': HomePurchase;
  }
}
