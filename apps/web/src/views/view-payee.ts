import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { api, payeesApi, type PayeeDetails } from '../api/client';
import type { PayeeToEdit } from '../components/payee-editor';
import type { ChartPoint } from '../components/time-chart';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { appBar, icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import { categoryIcon, categoryName, type CashCategory } from '../utils/cash';
import { howOften, payeeLink, totalText, usualText } from '../utils/payees';
import { formatDay, money, todayHere } from '../utils/recurring';
import { getAppBasePath } from '../utils/router-paths';
import { monthName } from '../utils/savings-pace';
import { amountText, countText, net, netOf, transactionLink } from '../utils/search';
import '../components/payee-editor';
import '../components/time-chart';

const STEP = 25;

/**
 * One shop, company or person: what it came to per month and year, how often
 * and how much it usually is, and every payment. Which one is in the address:
 * `id` for one with a name, `key` for one that is only shown that way.
 */
@customElement('view-payee')
export class ViewPayee extends LitElement {
  @state() isMobile = false;
  @state() private data: PayeeDetails | null = null;
  @state() private categories: CashCategory[] = [];
  @state() private loadError = '';
  @state() private shown = STEP;
  @state() private editing: PayeeToEdit | null = null;
  private of: { id: string } | { key: string } = { key: '' };

  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
    const query = new URLSearchParams(window.location.search);
    const id = query.get('id');
    this.of = id ? { id } : { key: query.get('key') ?? '' };
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`payees.${key}`, params);
  }

  private load = async () => {
    try {
      const [data, categories] = await Promise.all([payeesApi.details(this.of), api.get('/categories')]);
      this.data = data;
      this.categories = categories;
      this.loadError = '';
    } catch (e: any) {
      console.error('[Payee] load failed', e);
      this.loadError = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  };

  /** Where it was opened from: Expenses, Reports, a search or the list. */
  private goBack() {
    if (window.history.length > 1) window.history.back();
    else this.goToList();
  }

  private goToList() {
    window.location.href = new URL(`${getAppBasePath(document.baseURI)}payees`, window.location.origin).href;
  }

  private onSaved(id: string | null) {
    this.editing = null;
    if (!id) return this.goToList();
    this.of = { id };
    window.history.replaceState(window.history.state, '', payeeLink({ id })!);
    void this.load();
  }

  private edit(d: PayeeDetails) {
    this.editing = d.payee ? { payee: d.payee } : { transactionId: d.payments[0].id };
  }

  // ---- Rendering ----

  private renderSummary(d: PayeeDetails, today: string) {
    const { amount, label } = totalText(d);
    const year = d.years.find((y) => `${y.year}` === today.slice(0, 4));
    const often = howOften(d.usual);
    const usual = d.usual && usualText(d.usual);
    return html`
      <section class="d-panel">
        <div>
          <p class="headline"><strong>${amount}</strong> ${label}</p>
          <p class="muted">${countText({ ...d, transfers: 0, listed: d.count, transactions: [] }, today)}</p>
          ${d.notSpending > 0 ? html`<p class="muted">${i18n.t('search.not_spending', { amount: money(d.notSpending) })}</p>` : nothing}
        </div>
        <dl>
          ${d.years.length > 1 || !year ? html`<div><dt>${this.t('this_year')}</dt><dd>${net(year ? netOf(year, d.way === 'in') : 0)}</dd></div>` : nothing}
          ${usual && d.count > 1 ? html`<div><dt>${usual.label}</dt><dd>${usual.amount}</dd></div>` : nothing}
          ${often ? html`<div><dt>${this.t('often')}</dt><dd>${often}</dd></div>` : nothing}
        </dl>
      </section>
    `;
  }

  private renderMonths(d: PayeeDetails, today: string) {
    if (d.months.filter((m) => m.amount).length < 2) return nothing;
    const points: ChartPoint[] = d.months.map((m) => ({
      month: m.month,
      title: monthName(m.month),
      value: m.amount,
      open: m.month === today.slice(0, 7),
    }));
    return html`
      <section class="d-panel">
        <h2>${this.t('per_month')}</h2>
        <time-chart
          kind="bars"
          .points="${points}"
          .money="${net}"
          .label="${this.t(d.way === 'in' ? 'chart_in' : 'chart_out', { name: d.name })}"
          .valueLabel="${i18n.t('common.amount')}"></time-chart>
      </section>
    `;
  }

  private renderYears(d: PayeeDetails, today: string) {
    if (d.years.length < 2) return nothing;
    const values = d.years.map((y) => netOf(y, d.way === 'in'));
    const most = Math.max(...values, 0);
    return html`
      <section class="d-panel">
        <h2>${this.t('per_year')}</h2>
        <ul class="bars">
          ${d.years.map((y, i) => html`
            <li>
              <span class="name">${y.year}</span>
              <span class="figure">${net(values[i])}</span>
              <span class="bar" aria-hidden="true"><span style="width: ${most ? (Math.max(0, values[i]) / most) * 100 : 0}%"></span></span>
              <span class="muted">
                ${!y.count ? i18n.t('search.year_none') : i18n.t(y.count === 1 ? 'search.year_count_one' : 'search.year_count', { count: y.count })}
                ${`${y.year}` === today.slice(0, 4) ? i18n.t('search.so_far') : nothing}
              </span>
            </li>
          `)}
        </ul>
      </section>
    `;
  }

  private renderCategories(d: PayeeDetails) {
    if (d.categories.length < 2) return nothing;
    const most = Math.max(...d.categories.map((c) => c.amount));
    return html`
      <section class="d-panel">
        <h2>${this.t('categories')}</h2>
        <ul class="bars">
          ${d.categories.map((c) => html`
            <li>
              <span class="name"><span class="emoji" aria-hidden="true">${categoryIcon(this.categories, c.categoryId)}</span>${categoryName(this.categories, c.categoryId)}</span>
              <span class="figure">${money(c.amount)}</span>
              <span class="bar" aria-hidden="true"><span style="width: ${(c.amount / most) * 100}%"></span></span>
            </li>
          `)}
        </ul>
      </section>
    `;
  }

  private renderTexts(d: PayeeDetails) {
    if (d.texts.length === 1 && d.texts[0].description === d.name) return nothing;
    return html`
      <section class="d-panel">
        <h2>${this.t('texts')}</h2>
        <ul class="texts">
          ${d.texts.map((x) => html`<li><span class="mono">${x.description}</span><span class="muted">${x.payments} ×</span></li>`)}
        </ul>
      </section>
    `;
  }

  private renderPayments(d: PayeeDetails, today: string) {
    const listed = d.payments.slice(0, this.shown);
    const left = d.payments.length - listed.length;
    return html`
      <section class="d-panel">
        <h2>${this.t('payments')}</h2>
        <ul class="payments">
          ${listed.map((p) => {
            const about = [
              p.pending ? i18n.t('bank_sync.pending') : null,
              p.split ? i18n.t('search.split') : categoryName(this.categories, p.categoryId),
              p.accountName,
            ].filter(Boolean).join(' · ');
            return html`
              <li>
                <a href="${transactionLink(p)}" title="${p.description}">
                  <span class="emoji" aria-hidden="true">${p.split ? '🔀' : categoryIcon(this.categories, p.categoryId)}</span>
                  <span class="what">
                    <span class="day">${formatDay(p.day, today)}</span>
                    <span class="muted">${about}</span>
                    ${p.notes ? html`<span class="muted note">${p.notes}</span>` : nothing}
                  </span>
                  <span class="figure ${p.amount > 0 ? 'positive' : ''}">${amountText(p.amount)}</span>
                </a>
              </li>
            `;
          })}
        </ul>
        ${left > 0 ? html`
          <button class="d-btn-text show" @click="${() => { this.shown += STEP * 4; }}">${this.t('show_more', { count: Math.min(left, STEP * 4) })}</button>
        ` : d.count > d.payments.length ? html`<p class="muted">${this.t('payments_limit', { count: d.payments.length })}</p>` : nothing}
      </section>
    `;
  }

  private renderBody() {
    if (this.loadError) return html`<p class="error" role="alert">${this.loadError}</p>`;
    const d = this.data;
    if (!d) return html`<div class="m-progress-bar"></div>`;
    if (!d.count) {
      return html`
        <div class="empty">
          ${icon('storefront', 40)}
          <p>${this.t('gone')}</p>
          ${d.payee ? html`<button class="d-btn-tonal" @click="${() => this.edit(d)}">${icon('edit', 18)}<span>${this.t('change')}</span></button>` : nothing}
        </div>
      `;
    }
    const today = todayHere();
    return html`
      <div class="columns">
        <div class="column">
          ${this.renderSummary(d, today)}
          ${this.renderMonths(d, today)}
          ${this.renderYears(d, today)}
        </div>
        <div class="column">
          ${this.renderCategories(d)}
          ${this.renderTexts(d)}
          ${this.renderPayments(d, today)}
        </div>
      </div>
    `;
  }

  render() {
    const d = this.data;
    const label = d && this.t(d.payee ? 'change' : 'give');
    return html`
      ${this.isMobile ? html`
        <div class="m-screen">
          ${appBar({
            title: d?.name || this.t('title'),
            onBack: () => this.goBack(),
            action: d?.count ? html`<button class="m-icon-btn" title="${label}" aria-label="${label}" @click="${() => this.edit(d)}">${icon('edit', 24)}</button>` : undefined,
          })}
          ${this.renderBody()}
        </div>
      ` : html`
        <div class="d-screen">
          <div class="d-header">
            <button class="d-icon-btn" title="${i18n.t('common.back')}" aria-label="${i18n.t('common.back')}" @click="${this.goBack}">${icon('arrow_back', 22)}</button>
            <h1>${d?.name || this.t('title')}</h1>
            <div class="d-spacer"></div>
            <a class="d-btn-text" href="payees">${this.t('title')}</a>
            ${d?.count ? html`<button class="d-btn-tonal" @click="${() => this.edit(d)}">${icon('edit', 18)}<span>${label}</span></button>` : nothing}
          </div>
          <div class="scroll">${this.renderBody()}</div>
        </div>
      `}
      <payee-editor
        .editing="${this.editing}"
        .categories="${this.categories}"
        @close="${() => { this.editing = null; }}"
        @saved="${(e: CustomEvent<string | null>) => this.onSaved(e.detail)}"
        @changed="${this.load}"></payee-editor>
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css`
    .scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .scroll > * { width: 100%; max-width: 1280px; box-sizing: border-box; flex-shrink: 0; }
    .d-header h1 { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .d-header a { text-decoration: none; }
    .columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
    .column { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    dl:not(:has(div)) { display: none; }

    .figure { font: 500 14px/20px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .figure.positive { color: var(--pf-positive); }
    .emoji { display: inline-block; width: 22px; margin-inline-end: 8px; text-align: center; flex-shrink: 0; }
    .bars { display: flex; flex-direction: column; gap: 12px; }
    .bars li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; }
    .bars .name { overflow-wrap: anywhere; }
    .bars .muted { grid-column: 1 / -1; font: 400 12px/16px 'Roboto', sans-serif; }
    .bar { grid-column: 1 / -1; height: 4px; border-radius: 2px; background: var(--md-sys-color-surface-container-high); overflow: hidden; }
    .bar > span { display: block; height: 100%; border-radius: 2px; background: var(--md-sys-color-primary); }

    .texts { display: flex; flex-direction: column; gap: 8px; }
    .texts li { display: flex; align-items: baseline; gap: 12px; }
    .texts .muted { white-space: nowrap; }
    .mono { flex: 1; min-width: 0; font: 400 13px/18px 'Roboto Mono', ui-monospace, monospace; overflow-wrap: anywhere; }

    .payments a { display: flex; align-items: center; min-height: 48px; color: inherit; text-decoration: none; }
    .payments a:hover .day { text-decoration: underline; }
    .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .what .muted { font: 400 12px/16px 'Roboto', sans-serif; }
    .note { font-style: italic; overflow-wrap: anywhere; }
    .payments .figure { margin-inline-start: 8px; font-weight: 400; }
    .show { align-self: flex-start; margin-inline-start: -16px; }

    .empty { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 48px 24px; text-align: center; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    @media (max-width: 1000px) { .columns { grid-template-columns: minmax(0, 1fr); } }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'view-payee': ViewPayee;
  }
}
