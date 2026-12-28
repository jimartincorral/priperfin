import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { investmentsApi, type Investment, type InvestmentPayment } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { icon, mobileUI } from '../styles/mobile-ui';
import { formatDay, money, todayHere } from '../utils/recurring';
import { difference, investmentResult, staleDays } from '../utils/trends';
import { likelyRows, paymentRows, paymentRowStyles, PaymentSearch } from './payment-rows';
import './investment-editor';

/** Values listed before "show all". */
const LISTED = 5;

/**
 * Investments no bank sync reaches: what they are worth, typed in by hand, and
 * the payments that went into them. It loads and saves by itself; `changed`
 * tells the screen around it that spending and net worth are different now.
 */
@customElement('investment-list')
export class InvestmentList extends LitElement {
  @state() private investments: Investment[] | null = null;
  @state() private error = '';
  @state() private busy = false;
  @state() private editing: Investment | 'new' | null = null;
  /** The investment whose value is being typed in. */
  @state() private valueFor: string | null = null;
  @state() private value = '';
  @state() private day = '';
  /** The investment shown with everything about it. */
  @state() private openId: string | null = null;
  @state() private allValues = false;

  private search = new PaymentSearch(
    this,
    (text) => investmentsApi.searchPayments(this.openId!, text),
    (e) => { this.error = `${this.t('load_failed')}: ${e?.message ?? e}`; },
  );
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
    return i18n.t(`investments.${key}`, params);
  }

  private get today() {
    return todayHere();
  }

  async load() {
    try {
      this.investments = await investmentsApi.getAll();
      this.error = '';
    } catch (e: any) {
      this.error = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  /** Saves, then shows everything as it is after it. */
  private async change(save: () => Promise<unknown>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.error = '';
    try {
      await save();
      await this.changed();
      return true;
    } catch (e: any) {
      const failed = `${this.t('save_failed')}: ${e?.message ?? e}`;
      await this.load();
      this.error = failed;
      return false;
    } finally {
      this.busy = false;
    }
  }

  private async changed() {
    await this.load();
    if (this.openId && this.search.found) await this.search.run();
    this.dispatchEvent(new CustomEvent('changed'));
  }

  private startValue(inv: Investment) {
    this.valueFor = inv.id;
    this.value = '';
    this.day = this.today;
    void this.updateComplete.then(() => (this.renderRoot.querySelector('input[name="value"]') as HTMLInputElement | null)?.focus());
  }

  private async saveValue(inv: Investment) {
    const value = Number(this.value);
    if (this.value === '' || !(value >= 0) || !this.day) return;
    if (await this.change(() => investmentsApi.setValue(inv.id, this.day, value))) this.valueFor = null;
  }

  private toggle(inv: Investment) {
    this.openId = this.openId === inv.id ? null : inv.id;
    this.search.reset();
    this.allValues = false;
  }

  private async deleteInvestment(inv: Investment) {
    if (!window.confirm(this.t('delete_confirm', { name: inv.name }))) return;
    if (await this.change(() => investmentsApi.remove(inv.id))) this.openId = null;
  }

  render() {
    const list = this.investments;
    return html`
      <section class="d-panel">
        <div class="head">
          <h2>${this.t('title')}</h2>
          ${list?.length ? html`
            <button class="d-btn-text" @click="${() => { this.editing = 'new'; }}">${icon('add', 18)}<span>${this.t('add_short')}</span></button>
          ` : nothing}
        </div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${list && !list.length ? html`
          <div class="empty">
            <p>${this.t('empty')}</p>
            <button class="d-btn-tonal" @click="${() => { this.editing = 'new'; }}">${icon('add', 18)}<span>${this.t('add')}</span></button>
          </div>
        ` : nothing}
        ${list?.map((inv) => this.renderInvestment(inv))}
      </section>

      <investment-editor
        .editing="${this.editing}"
        .today="${this.today}"
        @close="${() => { this.editing = null; }}"
        @saved="${() => { this.editing = null; void this.changed(); }}"></investment-editor>
    `;
  }

  private renderInvestment(inv: Investment) {
    const open = this.openId === inv.id;
    const stale = staleDays(inv, this.today);
    return html`
      <article>
        <div class="line">
          <h3>${inv.name}</h3>
          <span class="worth">${money(inv.worth)}</span>
        </div>
        <p class="muted">${investmentResult(inv)}</p>
        <p class="muted ${stale ? 'stale' : ''}">
          ${stale ? icon('schedule', 16) : nothing}
          <span>${inv.valuedOn
            ? this.t(stale ? 'value_old' : 'value_from', { date: formatDay(inv.valuedOn, this.today), days: stale ?? 0 })
            : this.t('value_missing')}</span>
        </p>

        ${likelyRows({
          words: 'investments',
          today: this.today,
          busy: this.busy,
          likely: inv.likely,
          figure: (p) => this.into(p),
          add: (ids) => this.change(() => investmentsApi.addPayments(inv.id, ids)),
          dismiss: (ids) => this.change(() => investmentsApi.dismissPayments(inv.id, ids)),
        })}

        ${this.valueFor === inv.id ? html`
          <form class="value" @submit="${(e: Event) => { e.preventDefault(); void this.saveValue(inv); }}">
            <label>
              <span>${this.t('field_value')}</span>
              <input class="d-input" name="value" type="number" inputmode="decimal" step="0.01" min="0" required
                .value="${this.value}" @input="${(e: Event) => { this.value = (e.target as HTMLInputElement).value; }}" />
            </label>
            <label>
              <span>${this.t('field_value_day')}</span>
              <input class="d-input" name="day" type="date" required max="${this.today}"
                .value="${this.day}" @change="${(e: Event) => { this.day = (e.target as HTMLInputElement).value; }}" />
            </label>
            <div class="acts">
              <button class="d-btn small" ?disabled="${this.busy || this.value === ''}">${i18n.t('common.save')}</button>
              <button type="button" class="d-btn-text" @click="${() => { this.valueFor = null; }}">${i18n.t('common.cancel')}</button>
            </div>
          </form>
        ` : html`
          <div class="acts">
            <button class="d-btn-tonal" @click="${() => this.startValue(inv)}">${icon('edit', 18)}<span>${this.t('update_value')}</span></button>
            <button class="d-btn-text" aria-expanded="${open}" @click="${() => this.toggle(inv)}">
              <span>${this.t(open ? 'less' : 'more')}</span>${icon(open ? 'expand_less' : 'expand_more', 18)}
            </button>
          </div>
        `}

        ${open ? this.renderDetails(inv) : nothing}
      </article>
    `;
  }

  /** From the investment's side: what left an account went into it. */
  private into(p: InvestmentPayment): string {
    return p.amount > 0 ? this.t('taken_out', { amount: money(p.amount) }) : money(p.amount);
  }

  private renderDetails(inv: Investment) {
    const values = this.allValues ? inv.values : inv.values.slice(0, LISTED);
    return html`
      <div class="details">
        <h4>${this.t('payments')}</h4>
        ${inv.openingAmount ? html`
          <p class="muted">${inv.openingDay
            ? this.t('opening_since', { amount: money(inv.openingAmount), date: formatDay(inv.openingDay, this.today) })
            : this.t('opening', { amount: money(inv.openingAmount) })}</p>
        ` : nothing}
        ${paymentRows({
          words: 'investments',
          today: this.today,
          busy: this.busy,
          payments: inv.payments,
          search: this.search,
          figure: (p) => this.into(p),
          foundFigure: (p) => difference(p.amount),
          add: (ids) => this.change(() => investmentsApi.addPayments(inv.id, ids)),
          remove: (id) => this.change(() => investmentsApi.removePayment(inv.id, id)),
        })}

        ${inv.values.length ? html`
          <h4>${this.t('values')}</h4>
          <ul>
            ${values.map((v) => html`
              <li>
                <span class="what"><span class="text">${formatDay(v.day, this.today)}</span></span>
                <span class="figure">${money(v.value)}</span>
                <button class="d-icon-btn small" ?disabled="${this.busy}" title="${this.t('value_remove')}" aria-label="${this.t('value_remove')}: ${formatDay(v.day, this.today)}"
                  @click="${() => this.change(() => investmentsApi.removeValue(inv.id, v.day))}">${icon('delete', 18)}</button>
              </li>
            `)}
          </ul>
          ${values.length < inv.values.length ? html`
            <button class="d-btn-text" @click="${() => { this.allValues = true; }}">${this.t('show_all', { count: inv.values.length })}</button>
          ` : nothing}
        ` : nothing}

        <div class="acts">
          <button class="d-btn-text" @click="${() => { this.editing = inv; }}">${icon('edit', 18)}<span>${this.t('edit')}</span></button>
          <button class="d-btn-text destructive" ?disabled="${this.busy}" @click="${() => this.deleteInvestment(inv)}">${icon('delete', 18)}<span>${this.t('delete')}</span></button>
        </div>
      </div>
    `;
  }

  static styles = [mobileUI, desktopUI, paymentRowStyles, css`
    :host { display: block; min-width: 0; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    p, h2, h3, h4, ul { margin: 0; padding: 0; }
    ul { list-style: none; }
    button { border: none; }
    .d-panel { height: auto; overflow: visible; padding: 16px 18px; gap: 12px; }
    .head { display: flex; align-items: center; justify-content: space-between; min-height: 36px; margin: -6px 0; }
    h2 { font: 500 16px/22px 'Roboto', sans-serif; }
    h3 { font: 500 14px/20px 'Roboto', sans-serif; overflow-wrap: anywhere; min-width: 0; }
    h4 { font: 500 13px/18px 'Roboto', sans-serif; }
    article { display: flex; flex-direction: column; gap: 4px; }
    article + article { padding-top: 14px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .line { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    .worth { font: 500 18px/24px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .stale { display: flex; align-items: flex-start; gap: 6px; color: var(--md-sys-color-on-surface); }
    .stale .m-icon { margin-top: 1px; }
    .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 6px; }
    .empty { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; }
    .empty p { color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .error { padding: 10px 14px; border-radius: 12px; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }

    .value { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; margin-top: 8px; }
    .value .acts { grid-column: 1 / -1; }
    label > span { display: block; margin-bottom: 4px; font: 500 13px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .d-input { width: 100%; min-width: 0; box-sizing: border-box; }
    .details { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; padding-top: 12px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .details h4:not(:first-child) { margin-top: 12px; }

    @media (max-width: 600px) {
      .d-panel { padding: 16px; }
      .d-btn.small, .d-btn-tonal, .d-btn-text { min-height: 44px; border-radius: 22px; }
      .d-icon-btn.small { width: 44px; height: 44px; min-width: 44px; border-radius: 22px; }
      .d-input { height: 44px; font-size: 16px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'investment-list': InvestmentList;
  }
}
