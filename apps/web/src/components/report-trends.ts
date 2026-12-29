import { LitElement, html, css, nothing, svg, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  bankCheckApi,
  trendsApi,
  type BankCheck,
  type NetWorthHistory,
  type NetWorthPoint,
  type SpendingTrends,
} from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI, segmented } from '../styles/desktop-ui';
import { icon, mobileUI } from '../styles/mobile-ui';
import { budgetLabel, monthName } from '../utils/budgets';
import { leftOutNote, leftOutText } from '../utils/exceptional';
import { formatDay, money } from '../utils/recurring';
import {
  ALL_SPENDING,
  difference,
  inRange,
  leftOutOf,
  monthlyAverage,
  netWorthInRange,
  recentChange,
  signedMoney,
  spendingRows,
  type NetWorthScope,
  type SpendingRow,
  type TrendRange,
} from '../utils/trends';
import type { ChartPoint, ChartReference } from './time-chart';
import './asset-list';
import './bank-check-teaser';
import './investment-list';
import './loan-list';
import './savings-cushion';
import './time-chart';

/** Where the choice of what counts in net worth is remembered. */
const SCOPE_KEY = 'priperfin_net_worth_scope';

/** Groups listed on a phone before "show all". */
const LISTED_ON_PHONE = 8;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Reports over time: what each category costs month by month, and net worth
 * with the investments, valuables and loans that count in it.
 */
@customElement('report-trends')
export class ReportTrends extends LitElement {
  @property() range: TrendRange = '12';
  /** Spending of one account only; net worth is always all of them. */
  @property() accountId = '';
  @property() accountName = '';
  @property({ type: Boolean, reflect: true }) mobile = false;
  @property({ type: Boolean, reflect: true }) wide = false;

  @state() private spending: SpendingTrends | null = null;
  @state() private netWorth: NetWorthHistory | null = null;
  @state() private checks: BankCheck[] = [];
  @state() private spendingError = '';
  @state() private netWorthError = '';
  @state() private loading = false;
  @state() private selected = ALL_SPENDING;
  @state() private allRows = false;
  @state() private scope: NetWorthScope = localStorage.getItem(SCOPE_KEY) === 'money' ? 'money' : 'all';

  private request = 0;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    void this.loadNetWorth();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('accountId')) void this.loadSpending();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`trends.${key}`, params);
  }

  /** Everything again, what counts in net worth too. */
  async reload() {
    await Promise.all([
      this.loadSpending(),
      this.loadNetWorth(),
      this.renderRoot.querySelector('savings-cushion')?.load(),
      this.renderRoot.querySelector('investment-list')?.load(),
      this.renderRoot.querySelector('asset-list')?.load(),
      this.renderRoot.querySelector('loan-list')?.load(),
    ]);
  }

  private async loadSpending() {
    const request = ++this.request;
    this.loading = true;
    try {
      const spending = await trendsApi.getSpending(this.accountId || undefined);
      if (request !== this.request) return;
      this.spending = spending;
      this.spendingError = '';
    } catch (e: any) {
      if (request === this.request) this.spendingError = `${i18n.t('reports.load_failed')}: ${e?.message ?? e}`;
    } finally {
      if (request === this.request) this.loading = false;
    }
  }

  private async loadNetWorth() {
    bankCheckApi.getAll().then((checks) => { this.checks = checks; }, () => { this.checks = []; });
    try {
      this.netWorth = await trendsApi.getNetWorth();
      this.netWorthError = '';
    } catch (e: any) {
      this.netWorthError = `${i18n.t('reports.load_failed')}: ${e?.message ?? e}`;
    }
  }

  private select(id: string) {
    this.selected = id;
    if (this.mobile) {
      void this.updateComplete.then(() => this.renderRoot.querySelector('.spending')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    }
  }

  render() {
    return html`
      <div class="grid">
        ${this.renderSpending()}
        ${this.renderNetWorth()}
      </div>
    `;
  }

  // ---- spending ----

  private renderSpending() {
    const data = this.spending;
    if (!data) {
      return html`
        <section class="d-panel span">
          <h2>${this.t('spending_title')}</h2>
          ${this.spendingError ? html`<p class="error" role="alert">${this.spendingError}</p>` : html`<div class="wait"></div>`}
        </section>
      `;
    }
    const rows = spendingRows(data, this.range, this.selected);
    const row = rows.find((r) => r.id === this.selected) ?? rows[0];
    return html`
      <section class="d-panel spending ${this.loading ? 'loading' : ''}" aria-busy="${this.loading}">
        ${this.renderSpendingChart(data, row)}
      </section>
      <section class="d-panel ${this.loading ? 'loading' : ''}">
        ${this.renderCategories(rows)}
      </section>
    `;
  }

  private renderSpendingChart(data: SpendingTrends, row: SpendingRow) {
    const months = inRange(data.months, this.range);
    const average = monthlyAverage(row.usual);
    const change = recentChange(row.usual);
    const exceptional = row.exceptional.some((n) => n !== 0);
    const budgets = row.budgets.map((b) => (b?.period === 'MONTHLY' ? b.amount : null));
    const hasBudgets = budgets.some((b) => b !== null);
    const now = row.budgets[row.budgets.length - 1];

    const points: ChartPoint[] = months.map((month, i) => ({
      month,
      title: i === months.length - 1 ? this.t('so_far', { month: capital(monthName(month)) }) : capital(monthName(month)),
      value: row.spent[i],
      apart: row.exceptional[i],
      open: i === months.length - 1,
      details: [
        ...(exceptional ? [{ label: i18n.t('exceptional.mark'), value: row.exceptional[i] || null }] : []),
        ...(hasBudgets ? [{ label: this.t('budget'), value: budgets[i] }] : []),
      ],
    }));
    const references: ChartReference[] = [];
    if (average !== null) references.push({ label: this.t('average'), values: months.map(() => average) });
    if (hasBudgets) references.push({ label: this.t('budget'), values: budgets });

    const about = change && change.percent !== null
      ? this.t(Math.abs(change.percent) < 5 ? 'recent_same' : change.percent > 0 ? 'recent_more' : 'recent_less', {
          amount: money(change.recent),
          percent: Math.abs(change.percent),
        })
      : null;

    return html`
      <div>
        <h2>${row.icon ? html`<span class="emoji">${row.icon}</span>` : nothing}${row.id === ALL_SPENDING ? this.t('spending_title') : row.name}</h2>
        ${this.accountId ? html`<p class="muted">${this.t('only_account', { account: this.accountName })}</p>` : nothing}
      </div>
      <div>
        <p class="headline">${average === null
          ? html`<strong>${signedMoney(row.spent[row.spent.length - 1] ?? 0)}</strong> <span>${this.t('this_month')}</span>`
          : html`<strong>${signedMoney(average)}</strong> <span>${this.t('a_month')}</span>`}</p>
        <p class="muted">${average === null ? this.t('first_month') : about}</p>
        ${average === null ? nothing : leftOutNote(leftOutText({ out: leftOutOf(row) }))}
        ${now?.period === 'YEARLY' ? html`<p class="muted">${this.t('yearly_budget', { budget: budgetLabel(now.amount, 'YEARLY', money) })}</p>` : nothing}
      </div>
      ${this.spendingError ? html`<p class="error" role="alert">${this.spendingError}</p>` : nothing}
      <time-chart
        kind="bars"
        .points="${points}"
        .references="${references}"
        .parts="${{ own: i18n.t('exceptional.usual'), apart: i18n.t('exceptional.mark') }}"
        .money="${signedMoney}"
        label="${this.t('spending_chart', { name: row.name })}"
        valueLabel="${this.t('spent')}"></time-chart>
    `;
  }

  private renderCategories(rows: SpendingRow[]) {
    const short = this.mobile && !this.allRows && rows.length > LISTED_ON_PHONE + 1;
    const shown = short ? rows.filter((r, i) => i <= LISTED_ON_PHONE || r.id === this.selected) : rows;
    return html`
      <div class="list-head">
        <h2>${this.t('categories')}</h2>
        <span class="muted">${this.t('per_month')}</span>
      </div>
      ${rows.length === 1 ? html`<p class="muted">${this.t('nothing_spent')}</p>` : html`
        <ul class="categories">
          ${shown.map((row) => html`
            <li>
              <button
                class="category ${row.id === this.selected ? 'selected' : ''} ${row.child ? 'child' : ''}"
                aria-pressed="${row.id === this.selected}"
                @click="${() => this.select(row.id)}">
                <span class="emoji">${row.icon || (row.id === ALL_SPENDING ? icon('functions', 18) : '')}</span>
                <span class="name">${row.name}</span>
                ${this.renderShape(row)}
                <span class="figure">${signedMoney(row.average)}</span>
              </button>
            </li>
          `)}
        </ul>
        ${short ? html`
          <button class="d-btn-text" @click="${() => { this.allRows = true; }}">${this.t('show_all', { count: rows.length - 1 })}</button>
        ` : nothing}
      `}
    `;
  }

  /** How it has gone, next to its name; the figures are in the chart. */
  private renderShape(row: SpendingRow) {
    const complete = row.usual.slice(0, -1);
    if (complete.length < 3) return html`<span></span>`;
    const max = Math.max(...complete, 1);
    const points = complete
      .map((v, i) => `${((i / (complete.length - 1)) * 54 + 1).toFixed(1)},${(17 - (Math.max(0, v) / max) * 14).toFixed(1)}`)
      .join(' ');
    return html`<svg class="shape" width="56" height="20" aria-hidden="true">${svg`<polyline points="${points}"></polyline>`}</svg>`;
  }

  // ---- net worth ----

  private renderNetWorth() {
    const data = this.netWorth;
    return html`
      <div class="stack">
        <section class="d-panel">
          ${data ? this.renderNetWorthChart(data) : html`
            <h2>${this.t('net_worth')}</h2>
            ${this.netWorthError ? html`<p class="error" role="alert">${this.netWorthError}</p>` : html`<div class="wait"></div>`}
          `}
        </section>
        <savings-cushion .range="${this.range}"></savings-cushion>
      </div>
      <div class="stack">
        <investment-list @changed="${this.onInvestments}"></investment-list>
        <asset-list @changed="${() => void this.loadNetWorth()}"></asset-list>
        <loan-list></loan-list>
      </div>
    `;
  }

  /** A payment into one is no spending, and what it is worth may be savings. */
  private onInvestments() {
    void this.loadSpending();
    void this.loadNetWorth();
    void this.renderRoot.querySelector('savings-cushion')?.load();
  }

  private renderNetWorthChart(data: NetWorthHistory) {
    const more = data.parts.some((p) => p.kind === 'asset' || p.kind === 'loan');
    const scope = more ? this.scope : 'all';
    const { points, first, now, change } = netWorthInRange(data, this.range, scope);
    const today = now.day;
    const pieces: [keyof NetWorthPoint, string][] = [
      ['accounts', this.t('accounts')],
      ['cards', this.t('cards')],
      ['investments', this.t('investments')],
      ['assets', this.t('assets')],
      ['loans', this.t('loans')],
      ['other', this.t('other')],
    ];
    const used = pieces.filter(([key]) => points.some((p) => p[key] !== 0));
    const chart: ChartPoint[] = points.map((p, i) => ({
      month: p.day.slice(0, 7),
      title: i === points.length - 1 ? this.t('today') : this.t('end_of', { month: monthName(p.day.slice(0, 7)) }),
      value: p.total,
      details: used.length > 1 ? used.map(([key, label]) => ({ label, value: p[key] as number })) : undefined,
    }));
    const parts = data.parts
      .map((p) => ({ ...p, now: p.values[p.values.length - 1] ?? 0 }))
      .filter((p) => p.now !== 0 && (scope === 'all' || (p.kind !== 'asset' && p.kind !== 'loan')))
      .sort((a, b) => b.now - a.now);

    return html`
      <div>
        <h2>${this.t('net_worth')}</h2>
        <p class="muted">${this.t(scope === 'money' ? 'net_worth_hint_money' : more ? 'net_worth_hint_all' : 'net_worth_hint')}</p>
      </div>
      ${more ? segmented<NetWorthScope>(
        [{ value: 'all', label: this.t('scope_all') }, { value: 'money', label: this.t('scope_money') }],
        scope,
        (value) => { this.scope = value; localStorage.setItem(SCOPE_KEY, value); },
        true,
      ) : nothing}
      <div>
        <p class="headline"><strong>${signedMoney(now.total)}</strong></p>
        ${points.length > 1 ? html`
          <p class="muted">${this.t('change_since', { change: difference(change), date: formatDay(first.day, today) })}</p>
        ` : nothing}
      </div>
      ${this.netWorthError ? html`<p class="error" role="alert">${this.netWorthError}</p>` : nothing}
      <bank-check-teaser .checks="${this.checks}"></bank-check-teaser>
      ${points.length > 1 ? html`
        <time-chart
          kind="line"
          .points="${chart}"
          .money="${signedMoney}"
          label="${this.t('net_worth')}"
          valueLabel="${this.t('total')}"></time-chart>
      ` : html`<p class="muted">${this.t('net_worth_first')}</p>`}
      ${parts.length > 1 ? html`
        <ul class="parts">
          ${parts.map((p) => html`
            <li>
              ${icon({ account: 'account_balance', card: 'credit_card', investment: 'trending_up', asset: 'key', loan: 'request_quote', other: 'help' }[p.kind], 18)}
              <span class="name">${p.kind === 'other' ? this.t('other') : p.name}</span>
              <span class="figure">${signedMoney(p.now)}</span>
            </li>
          `)}
        </ul>
      ` : nothing}
      ${parts.some((p) => p.kind === 'other') ? html`<p class="muted">${i18n.t('simulator.no_account_hint')}</p>` : nothing}
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; min-width: 0; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    p, h2, ul { margin: 0; padding: 0; }
    ul { list-style: none; }
    button { border: none; }
    .grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; }
    :host([wide]) .grid { grid-template-columns: minmax(0, 1fr) 380px; }
    :host([wide]) .span { grid-column: 1 / -1; }
    .stack { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    .d-panel { height: auto; overflow: visible; padding: 16px 18px; gap: 12px; }
    .d-seg { align-self: flex-start; }
    .loading { opacity: 0.55; transition: opacity 120ms 150ms; }
    .wait { height: 208px; border-radius: 12px; background: var(--md-sys-color-surface-container); }

    h2 { display: flex; align-items: center; gap: 8px; font: 500 16px/22px 'Roboto', sans-serif; overflow-wrap: anywhere; }
    .emoji { width: 22px; flex-shrink: 0; font-size: 18px; line-height: 1; text-align: center; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .muted a { color: var(--md-sys-color-primary); font-weight: 500; }
    .headline { font: 400 14px/32px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .headline strong { font: 400 28px/34px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    .error { padding: 10px 14px; border-radius: 12px; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
    .figure { font: 500 13px/18px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; }
    .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    .list-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    .categories { margin: 0 -10px; }
    :host([wide]) .categories { max-height: 380px; overflow-y: auto; }
    .category {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 40px;
      padding: 4px 10px;
      border: none;
      border-radius: 10px;
      background: none;
      color: var(--md-sys-color-on-surface);
      font: 400 14px/20px 'Roboto', sans-serif;
      text-align: start;
      cursor: pointer;
    }
    .category:hover { background: var(--md-sys-color-surface-container); }
    .category.selected { background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
    .category.child { padding-inline-start: 34px; }
    .category .figure { min-width: 76px; }
    .shape { flex-shrink: 0; }
    .shape polyline { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; opacity: 0.6; }

    .parts { padding-top: 8px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .parts li { display: flex; align-items: center; gap: 10px; min-height: 32px; }
    .parts .m-icon { color: var(--md-sys-color-on-surface-variant); }

    @media (max-width: 600px) {
      .grid, .stack { gap: 12px; }
      .d-seg { align-self: stretch; height: 44px; }
      .d-seg.small .d-seg-btn { flex: 1; height: 38px; justify-content: center; }
      .d-panel { padding: 16px; }
      .category { min-height: 48px; }
      .d-btn-text { min-height: 44px; border-radius: 22px; align-self: center; }
      .spending { scroll-margin-top: 16px; }
    }
    @media (prefers-reduced-motion: reduce) { .loading { transition: none; } }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'report-trends': ReportTrends;
  }
}
