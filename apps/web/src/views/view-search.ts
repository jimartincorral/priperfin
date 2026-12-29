import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { searchApi, type FoundTransaction, type SearchResult, type YearFound } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import { desktopUI } from '../styles/desktop-ui';
import { todayHere } from '../utils/recurring';
import { getAppBasePath } from '../utils/router-paths';
import { amountText, countText, detailText, headline, isIncome, net, netOf, notes, transactionLink } from '../utils/search';
import { titleOf } from '../utils/titles';

/** While typing, how long to wait for the next letter. */
const PAUSE = 250;
const STEP = 50;

/**
 * Looks in every year at once and adds up each. What it is looking for is in
 * the address, so going back from a transaction finds it again.
 */
@customElement('view-search')
export class ViewSearch extends LitElement {
  @state() isMobile = false;
  @state() private query = '';
  /** Lists only this year; null for all. */
  @state() private year: number | null = null;
  /** Only what the user marked as exceptional; then the words can be left out. */
  @state() private exceptional = false;
  @state() private result: SearchResult | null = null;
  @state() private error = '';
  private limit = STEP;
  private asked = 0;
  private timer?: number;

  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
    const params = new URLSearchParams(window.location.search);
    this.query = params.get('q') ?? '';
    this.year = Number(params.get('in')) || null;
    this.exceptional = params.has('exceptional');
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
    window.clearTimeout(this.timer);
    this.asked++; // An answer still on its way is no longer wanted
  }

  firstUpdated() {
    if (!this.query && !this.exceptional) this.input?.focus();
  }

  private get input() {
    return this.renderRoot.querySelector<HTMLInputElement>('input');
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`search.${key}`, params);
  }

  private async load() {
    const asked = ++this.asked;
    const q = this.query.trim();
    if (!q && !this.exceptional) {
      this.result = null;
      this.error = '';
      return;
    }
    try {
      const result = await searchApi.find(q, {
        year: this.year, limit: this.limit, ...(this.exceptional && { exceptional: true }),
      });
      if (asked !== this.asked) return;
      this.result = result;
      this.error = '';
    } catch (e: any) {
      if (asked !== this.asked) return;
      console.error('[Search] failed', e);
      this.error = `${this.t('failed')}: ${e?.message ?? e}`;
    }
  }

  private change(query: string, year: number | null = null) {
    this.query = query;
    this.year = year;
    this.limit = STEP;
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    // Not "year": the menu would take that along to the other screens
    if (year) params.set('in', `${year}`);
    if (this.exceptional) params.set('exceptional', '1');
    const search = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${search ? `?${search}` : ''}`);
  }

  private type(query: string) {
    this.change(query);
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.load(), query.trim() ? PAUSE : 0);
  }

  private clear() {
    this.type('');
    this.input?.focus();
  }

  private pick(year: number | null) {
    this.change(this.query, year);
    void this.load();
  }

  private toggleExceptional() {
    this.exceptional = !this.exceptional;
    this.change(this.query);
    void this.load();
  }

  private more() {
    this.limit += this.limit < STEP * 4 ? STEP : STEP * 4;
    void this.load();
  }

  private goToExpenses() {
    window.location.href = new URL(getAppBasePath(document.baseURI), window.location.origin).href;
  }

  private renderInput() {
    return html`
      <label class="field">
        ${icon('search', 20)}
        <input
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          maxlength="200"
          aria-label="${this.t('all_years')}"
          placeholder="${this.t('placeholder')}"
          .value="${this.query}"
          @input="${(e: any) => this.type(e.target.value)}"
          @keydown="${(e: KeyboardEvent) => { if (e.key === 'Enter') this.input?.blur(); }}" />
        ${this.query ? html`
          <button class="clear" aria-label="${this.t('clear')}" title="${this.t('clear')}" @click="${this.clear}">
            ${icon('close', 20)}
          </button>
        ` : nothing}
      </label>
    `;
  }

  private renderFilter() {
    return html`
      <div class="filters">
        <button class="m-filter-chip ${this.exceptional ? 'selected' : ''}" aria-pressed="${this.exceptional}" @click="${this.toggleExceptional}">
          ${this.exceptional ? icon('check', 18) : nothing}${this.t('only_exceptional')}
        </button>
      </div>
    `;
  }

  private renderYears(r: SearchResult, today: string) {
    if (r.years.length < 2) return nothing;
    const income = isIncome(r);
    const most = Math.max(...r.years.map((y) => netOf(y, income)), 0);
    const row = (y: YearFound) => {
      const value = netOf(y, income);
      const count = !y.count
        ? this.t('year_none')
        : y.count === 1 ? this.t('year_count_one') : this.t('year_count', { count: y.count });
      return html`
        <li>
          <button
            class="year"
            aria-pressed="${this.year === y.year}"
            ?disabled="${!y.count}"
            @click="${() => this.pick(this.year === y.year ? null : y.year)}">
            <span class="name">${y.year}</span>
            <span class="track"><span class="bar" style="width: ${most > 0 ? Math.max(0, (value / most) * 100) : 0}%"></span></span>
            <span class="figure">${net(value)}</span>
            <span class="count">${count}${`${y.year}` === today.slice(0, 4) ? ` ${this.t('so_far')}` : ''}</span>
          </button>
        </li>
      `;
    };
    return html`
      <h2>${this.t('per_year')}</h2>
      <ul class="years">${r.years.map(row)}</ul>
    `;
  }

  private renderFound(f: FoundTransaction, today: string) {
    return html`
      <li>
        <a class="found" href="${transactionLink(f)}">
          <span class="emoji" aria-hidden="true">${f.category?.icon || icon(f.kind ? 'sync_alt' : f.split ? 'call_split' : 'receipt_long', 20)}</span>
          <span class="what">
            <span class="desc" title="${f.description}">${titleOf(f)}</span>
            <span class="muted">${detailText(f, today)}</span>
            ${f.notes ? html`<span class="muted note">${f.notes}</span>` : nothing}
          </span>
          <span class="amount">
            <span class="figure ${f.matched > 0 ? 'positive' : ''}">${amountText(f.matched)}</span>
            ${f.matched !== f.amount ? html`<span class="muted">${this.t('part_of', { amount: net(Math.abs(f.amount)) })}</span>` : nothing}
          </span>
        </a>
      </li>
    `;
  }

  private renderResult() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    if (!this.query.trim() && !this.exceptional) {
      return html`<div class="empty">${icon('manage_search', 40)}<strong>${this.t('intro')}</strong><span>${this.t('examples')}</span></div>`;
    }
    const r = this.result;
    if (!r) return nothing;
    if (!r.count && !this.query.trim()) {
      return html`<div class="empty" role="status">${icon('search_off', 40)}<strong>${this.t('none_exceptional')}</strong><span>${this.t('none_exceptional_hint')}</span></div>`;
    }
    if (!r.count) {
      return html`<div class="empty" role="status">${icon('search_off', 40)}<strong>${this.t('none', { q: this.query.trim() })}</strong><span>${this.t('none_hint')}</span></div>`;
    }
    const today = todayHere();
    const total = headline(r, !!this.query.trim());
    const shown = r.transactions.length;
    return html`
      <section class="card">
        <div role="status">
          ${total
            ? html`<p class="total"><strong>${total.amount}</strong> ${total.label}</p>`
            : html`<p class="total plain">${this.t('only_transfers')}</p>`}
          <p class="muted">${countText(r, today)}</p>
        </div>
        ${notes(r).map((note) => html`<p class="muted">${note}</p>`)}
        ${this.renderYears(r, today)}
      </section>
      <section class="list">
        <div class="head">
          <h2>${this.year ? this.t('in_year', { year: this.year }) : this.t('list')}</h2>
          ${this.year ? html`<button class="link" @click="${() => this.pick(null)}">${this.t('show_all')}</button>` : nothing}
        </div>
        <ul>${r.transactions.map((f) => this.renderFound(f, today))}</ul>
        ${shown < r.listed ? html`
          <div class="foot">
            <button class="${this.isMobile ? 'm-btn short outlined' : 'd-btn-outlined'}" @click="${this.more}"><span>${this.t('more')}</span></button>
            <span class="muted">${this.t('shown', { shown, total: r.listed })}</span>
          </div>
        ` : nothing}
      </section>
    `;
  }

  render() {
    return this.isMobile
      ? html`
        <div class="m-screen">
          <div class="m-appbar">
            <button class="m-icon-btn" aria-label="${i18n.t('common.back')}" @click="${this.goToExpenses}">${icon('arrow_back', 24)}</button>
            ${this.renderInput()}
          </div>
          ${this.renderFilter()}
          ${this.renderResult()}
        </div>
      `
      : html`
        <div class="d-screen">
          <div class="d-header"><h1>${this.t('title')}</h1>${this.renderInput()}</div>
          <div class="scroll">${this.renderFilter()}${this.renderResult()}</div>
        </div>
      `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    p, h2, ul { margin: 0; padding: 0; }
    ul { list-style: none; }
    h2 { font: 500 16px/24px 'Roboto', sans-serif; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .scroll > * { width: 100%; max-width: 860px; box-sizing: border-box; flex-shrink: 0; }

    .field {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 1;
      min-width: 0;
      max-width: 560px;
      height: 44px;
      padding: 0 4px 0 16px;
      border-radius: 22px;
      box-sizing: border-box;
      background: var(--md-sys-color-surface-container);
    }
    .field:focus-within { outline: 2px solid var(--md-sys-color-primary); }
    .field > .m-icon { color: var(--md-sys-color-on-surface-variant); }
    input {
      flex: 1;
      min-width: 0;
      border: none;
      outline: none;
      background: none;
      appearance: none;
      font: 400 16px/24px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
    }
    input::placeholder { color: var(--md-sys-color-on-surface-variant); opacity: 1; text-overflow: ellipsis; }
    input::-webkit-search-cancel-button { display: none; }
    .clear {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      padding: 0;
      border: none;
      border-radius: 20px;
      background: none;
      color: var(--md-sys-color-on-surface-variant);
      cursor: pointer;
    }

    .filters { display: flex; }
    .card {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 18px 20px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 16px;
      background: var(--md-sys-color-surface-container-lowest);
    }
    .card h2 { margin-top: 8px; }
    .total { font: 400 16px/28px 'Roboto', sans-serif; text-wrap: pretty; }
    .total strong { margin-inline-end: 4px; font: 400 26px/32px 'Roboto', sans-serif; }
    .total.plain { font-weight: 500; }

    .year {
      display: grid;
      grid-template-columns: 48px minmax(40px, 1fr) minmax(92px, auto) 170px;
      align-items: center;
      gap: 12px;
      width: calc(100% + 16px);
      min-height: 36px;
      margin: 0 -8px;
      padding: 0 8px;
      border: none;
      border-radius: 8px;
      background: none;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .year:hover:not(:disabled, [aria-pressed='true']) { background: var(--md-sys-color-surface-container); }
    .year[aria-pressed='true'] { background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
    .year[aria-pressed='true'] .count { color: inherit; }
    .year:disabled { cursor: default; color: var(--md-sys-color-on-surface-variant); }
    .year .name { font-weight: 500; }
    .track { height: 8px; }
    .bar { display: block; height: 100%; border-radius: 0 4px 4px 0; background: var(--md-sys-color-primary); }
    .figure { font: 500 14px/20px 'Roboto Mono', ui-monospace, monospace; white-space: nowrap; text-align: end; }
    .figure.positive { color: var(--pf-positive); }
    .count { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }

    .head { padding: 0 8px; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; }
    .link { padding: 6px 8px; border: none; border-radius: 8px; background: none; color: var(--md-sys-color-primary); font: 500 14px/20px 'Roboto', sans-serif; cursor: pointer; }
    .link:hover { text-decoration: underline; }
    .found {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 8px;
      border-radius: 8px;
      color: inherit;
      text-decoration: none;
    }
    li + li .found { box-shadow: 0 -1px 0 var(--md-sys-color-outline-variant); border-radius: 0; }
    .found:hover { background: var(--md-sys-color-surface-container); }
    .emoji { display: inline-flex; justify-content: center; width: 28px; font-size: 18px; line-height: 24px; color: var(--md-sys-color-on-surface-variant); flex-shrink: 0; }
    .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .desc { font: 500 14px/20px 'Roboto', sans-serif; overflow-wrap: anywhere; }
    .note { font-style: italic; overflow-wrap: anywhere; }
    .amount { display: flex; flex-direction: column; align-items: flex-end; }
    .foot { display: flex; align-items: center; gap: 12px; padding: 12px 8px 24px; }

    .error { padding: 10px 14px; border-radius: 12px; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
    .empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 48px 24px;
      text-align: center;
      color: var(--md-sys-color-on-surface-variant);
      text-wrap: pretty;
    }
    .empty strong { max-width: 460px; font: 500 16px/24px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); overflow-wrap: anywhere; }
    .empty span:last-child { max-width: 420px; }

    @media (max-width: 600px) {
      .m-appbar { position: sticky; top: -1rem; z-index: 2; padding: 4px 16px 4px 4px; background: var(--md-sys-color-surface); }
      .card { padding: 16px; }
      .year { grid-template-columns: 44px 1fr auto; gap: 2px 10px; min-height: 48px; padding: 6px 8px; }
      .year .count { grid-column: 2 / -1; }
      .link { min-height: 44px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'view-search': ViewSearch;
  }
}
