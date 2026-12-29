import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
  assetCostsApi, assetsApi, type Asset, type AssetCost, type AssetCosts, type CostPayment,
} from '../api/client';
import { NOTIFY_EVENT, type ToastDetail } from '../components/app-toast';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { appBar, icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import {
  ASSET_GLYPHS, basisText, costRows, inOrder, monthsLabel, yearLabel, yearText, type CostRow,
} from '../utils/ownership';
import { formatDay, money, todayHere } from '../utils/recurring';
import { getAppBasePath } from '../utils/router-paths';
import { whole } from '../utils/savings-pace';
import { transactionLink } from '../utils/search';
import { titleOf } from '../utils/titles';
import '../components/asset-costs-editor';
import '../components/asset-editor';
import '../components/odometer-readings';

/** Payments of one part listed before "show all". */
const LISTED = 6;

/** What a home or a car costs, and what belongs to it. */
@customElement('view-ownership')
export class ViewOwnership extends LitElement {
  @state() private costs: AssetCosts | null = null;
  @state() private assets: Asset[] = [];
  @state() private loadError = '';
  @state() private error = '';
  @state() private busy = false;
  @state() private selectedId: string | null = null;
  @state() private choosing: string | null = null;
  @state() private editing: Asset | null = null;
  /** The part whose payments are listed, and whether all of them are. */
  @state() private openKey: string | null = null;
  @state() private all = false;
  @state() isMobile = false;

  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
    const query = new URLSearchParams(window.location.search);
    this.selectedId = query.get('id');
    void this.load().then(() => { if (query.has('choose')) this.choosing = this.asset?.id ?? null; });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`ownership.${key}`, params);
  }

  private get asset(): AssetCost | undefined {
    const list = this.costs?.assets;
    return list?.find((a) => a.id === this.selectedId) ?? list?.[0];
  }

  private async load() {
    try {
      const [costs, assets] = await Promise.all([assetCostsApi.get(), assetsApi.getAll()]);
      this.assets = assets;
      this.costs = { ...costs, assets: inOrder(costs.assets) };
      this.loadError = '';
    } catch (e: any) {
      console.error('[Ownership] load failed', e);
      this.loadError = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  private goBack() {
    window.location.href = new URL(`${getAppBasePath(document.baseURI)}reports?view=time`, window.location.origin).href;
  }

  /** Says it for one payment, then shows the cost as it is after it. */
  private async setPayment(p: CostPayment, assetId: string | null, leftOut = !assetId, toast?: ToastDetail) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      await assetCostsApi.setPayment(p.id, assetId, leftOut);
      await this.load();
      if (toast) window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: toast }));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.busy = false;
    }
  }

  private leaveOut(a: AssetCost, r: CostRow, p: CostPayment) {
    // Taken back, it goes by its category or bill again when that says so
    const { bills, categories } = this.costs!;
    const says = (r.kind === 'bill' ? bills : r.kind === 'category' ? categories : [])
      .some((x) => r.key === `${r.kind}|${x.id}` && x.assetId === a.id);
    return this.setPayment(p, null, true, {
      message: this.t('left_out', { name: a.name }),
      action: { label: this.t('undo'), run: () => void this.setPayment(p, says ? null : a.id, false) },
    });
  }

  // ---- One home or car ----

  private renderCost(a: AssetCost) {
    const { year } = a;
    const nothingYet = !a.chosen && !year?.parts.length;
    return html`
      <section class="d-panel">
        <div class="head">
          ${icon(ASSET_GLYPHS[a.kind], 22)}
          <h2>${a.name}</h2>
          ${a.soldOn ? html`<span class="muted">${i18n.t('assets.sold', { date: formatDay(a.soldOn, todayHere()) })}</span>` : nothing}
        </div>
        ${nothingYet ? html`<p class="muted">${this.t('nothing_yet')}</p>` : year ? html`
          <p class="headline"><strong>${whole(Math.round(year.perMonth))}</strong> ${this.t('month')}</p>
          <p class="muted">${basisText(year)}</p>
          <dl>
            <div><dt>${monthsLabel(year.months)}</dt><dd>${whole(Math.round(year.total))}</dd></div>
            <div><dt>${this.t('leaves')}</dt><dd>${whole(Math.round(year.paidPerMonth))}</dd></div>
          </dl>
          ${year.parts.some((p) => p.kind === 'loan') ? html`<p class="muted">${this.t('leaves_hint')}</p>` : nothing}
          ${year.gained > 0 ? html`<p class="muted">${this.t('gained', { amount: whole(Math.round(year.gained)) })}</p>` : nothing}
        ` : html`<p class="muted">${this.t('too_soon')}</p>`}
        ${this.renderLoose(a)}
        <div class="acts">
          <button class="${nothingYet ? 'd-btn small' : 'd-btn-tonal'}" @click="${() => { this.choosing = a.id; }}">
            ${icon('checklist', 18)}<span>${this.t(nothingYet ? 'choose' : 'change')}</span>
          </button>
          <button class="d-btn-text" @click="${() => { this.editing = this.assets.find((x) => x.id === a.id) ?? null; }}">
            ${icon('edit', 18)}<span>${i18n.t('assets.edit_short')}</span>
          </button>
          ${a.kind === 'CAR' && !a.soldOn && year && !nothingYet ? html`
            <a class="d-btn-text" href="car-choice?${new URLSearchParams({ id: a.id })}">
              ${icon('compare_arrows', 18)}<span>${i18n.t('car_choice.open')}</span>
            </a>
          ` : nothing}
        </div>
      </section>
    `;
  }

  /** A loan that does not say what it paid for: its interest is missing here. */
  private renderLoose(a: AssetCost) {
    const { loans } = this.costs!;
    if (a.soldOn || a.kind === 'OTHER' || loans.some((l) => l.assetId === a.id)) return nothing;
    return loans.filter((l) => !l.assetId).map((l) => html`
      <p class="muted">
        ${this.t('loan_loose', { loan: l.name, name: a.name })}
        <a class="link" href="loans?${new URLSearchParams({ loan: l.id })}">${this.t('open_loan')}</a>
      </p>
    `);
  }

  private renderHints(a: AssetCost) {
    const noChange = a.kind === 'CAR' && !a.changes && !a.soldOn;
    const today = todayHere();
    return html`
      ${a.asks.map((p) => html`
        <section class="d-panel ask">
          <p><strong>${this.t('ask', { amount: money(p.amount), description: titleOf(p), date: formatDay(p.day, today) })}</strong></p>
          <p class="muted">${this.t('ask_hint')}</p>
          <div class="acts">
            <button class="d-btn small" ?disabled="${this.busy}" @click="${() => this.setPayment(p, null)}">${this.t('ask_price')}</button>
            <button class="d-btn-outlined" ?disabled="${this.busy}" @click="${() => this.setPayment(p, a.id)}">${this.t('ask_cost')}</button>
          </div>
        </section>
      `)}
      ${noChange ? html`
        <section class="d-panel ask">
          <p>${this.t('no_change')}</p>
          <div class="acts">
            <button class="d-btn-tonal" @click="${() => { this.editing = this.assets.find((x) => x.id === a.id) ?? null; }}">
              ${icon('trending_down', 18)}<span>${this.t('no_change_do')}</span>
            </button>
          </div>
        </section>
      ` : nothing}
    `;
  }

  private renderRow(a: AssetCost, r: CostRow) {
    const open = this.openKey === r.key;
    const count = r.payments.length;
    const what = html`
      <span class="what">
        <span class="name">${r.icon ? html`<span class="emoji" aria-hidden="true">${r.icon}</span>` : nothing}${r.name}</span>
        <span class="muted">${whole(Math.round(r.amount))}${count ? ` · ${count === 1 ? this.t('payment') : this.t('payments', { count })}` : ''}</span>
      </span>
      <span class="figure">${whole(Math.round(r.perMonth))}</span>
    `;
    const bar = html`<span class="bar" aria-hidden="true"><span style="width: ${(r.share * 100).toFixed(1)}%"></span></span>`;
    if (!count) return html`<li><div class="part">${what}<span class="space"></span></div>${bar}</li>`;
    const today = todayHere();
    const shown = open ? (this.all ? r.payments : r.payments.slice(0, LISTED)) : [];
    return html`
      <li>
        <button class="part" aria-expanded="${open}" @click="${() => { this.openKey = open ? null : r.key; this.all = false; }}">
          ${what}${icon(open ? 'expand_less' : 'expand_more', 20)}
        </button>
        ${bar}
        ${open ? html`
          <ul class="payments">
            ${shown.map((p) => html`
              <li>
                <a href="${transactionLink(p)}">
                  <span class="text" title="${p.description}">${titleOf(p)}</span>
                  <span class="muted">${formatDay(p.day, today)}</span>
                </a>
                <span class="figure">${p.amount < 0 ? '−' : ''}${money(p.amount)}</span>
                ${r.kind === 'loan' ? nothing : html`
                  <button class="d-icon-btn small" ?disabled="${this.busy}" title="${this.t('leave_out')}" aria-label="${this.t('leave_out')}: ${titleOf(p)}"
                    @click="${() => this.leaveOut(a, r, p)}">${icon('close', 18)}</button>
                `}
              </li>
            `)}
          </ul>
          ${shown.length < count ? html`
            <button class="d-btn-text" @click="${() => { this.all = true; }}">${this.t('show_all', { count })}</button>
          ` : nothing}
        ` : nothing}
      </li>
    `;
  }

  private renderParts(a: AssetCost) {
    const rows = a.year ? costRows(a.year) : [];
    if (!rows.length || (!a.chosen && !a.year!.parts.length)) return nothing;
    return html`
      <section class="d-panel">
        <div class="head"><h2>${this.t('parts')}</h2><span class="muted">${this.t('month')}</span></div>
        <ul class="parts">${rows.map((r) => this.renderRow(a, r))}</ul>
      </section>
    `;
  }

  private renderYears(a: AssetCost) {
    // With one there is nothing to compare, and it is mostly what is above
    if (a.years.length < 2 || (!a.chosen && !a.year?.parts.length)) return nothing;
    const first = a.years.at(-1)!;
    return html`
      <section class="d-panel">
        <h2>${this.t('years')}</h2>
        <ul>
          ${a.years.map((y) => html`
            <li class="year">
              <span class="what">
                <span>${yearLabel(y, todayHere())}</span>
                <span class="muted">${yearText(y)}</span>
              </span>
              <span class="figure">${whole(Math.round(y.total))}</span>
            </li>
          `)}
        </ul>
        ${a.since && first.from > a.since ? html`
          <p class="muted">${this.t('years_from', { date: formatDay(first.from, todayHere()) })}</p>
        ` : nothing}
      </section>
    `;
  }

  private renderBody() {
    if (this.loadError) return html`<p class="error" role="alert">${this.loadError}</p>`;
    if (!this.costs) return html`<div class="m-progress-bar"></div>`;
    const a = this.asset;
    if (!a) {
      return html`
        <div class="empty">
          ${icon('home', 40)}
          <p>${this.t('empty')}</p>
          <a class="d-btn-tonal" href="reports?view=time"><span>${this.t('open_reports')}</span></a>
        </div>
      `;
    }
    const { assets } = this.costs;
    return html`
      ${assets.length > 1 ? html`
        <div class="picks" role="group" aria-label="${this.t('title')}">
          ${assets.map((x) => html`
            <button class="pick ${x === a ? 'selected' : ''}" aria-pressed="${x === a}"
              @click="${() => { this.selectedId = x.id; this.openKey = null; this.error = ''; }}">${x.name}</button>
          `)}
        </div>
      ` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <div class="columns">
        <div class="column">${this.renderCost(a)}${this.renderHints(a)}${this.renderYears(a)}</div>
        <div class="column">
          ${this.renderParts(a)}
          ${a.kind === 'CAR' || a.readings.length ? html`
            <odometer-readings .cost="${a}" @changed="${this.load}"></odometer-readings>
          ` : nothing}
        </div>
      </div>
    `;
  }

  render() {
    return html`
      ${this.isMobile ? html`
        <div class="m-screen">
          ${appBar({ title: this.t('title'), onBack: () => this.goBack() })}
          ${this.renderBody()}
        </div>
      ` : html`
        <div class="d-screen">
          <div class="d-header"><h1>${this.t('title')}</h1></div>
          <div class="scroll">${this.renderBody()}</div>
        </div>
      `}
      <asset-costs-editor
        .costs="${this.costs}"
        .assetId="${this.choosing}"
        @close="${() => { this.choosing = null; }}"
        @saved="${() => { this.choosing = null; void this.load(); }}"></asset-costs-editor>
      <asset-editor
        .editing="${this.editing}"
        .today="${todayHere()}"
        @close="${() => { this.editing = null; }}"
        @saved="${() => { this.editing = null; void this.load(); }}"></asset-editor>
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css`
    .scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .scroll > * { width: 100%; max-width: 1280px; box-sizing: border-box; flex-shrink: 0; }
    .picks { display: flex; flex-wrap: wrap; gap: 8px; }
    .pick {
      height: 36px;
      padding: 0 16px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 18px;
      background: none;
      color: var(--md-sys-color-on-surface);
      font: 500 13px/16px 'Roboto', sans-serif;
      cursor: pointer;
    }
    .pick.selected { border-color: transparent; background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
    .columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
    .column { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    .column:empty { display: none; }
    .head { display: flex; align-items: baseline; gap: 10px; }
    .head .m-icon { align-self: center; color: var(--md-sys-color-on-surface-variant); }
    .head h2 { flex: 1; min-width: 0; }
    .ask { gap: 8px; }
    .ask strong { font-weight: 500; }
    .ask p { text-wrap: pretty; overflow-wrap: anywhere; }
    a.d-btn-tonal, a.d-btn-text { text-decoration: none; }
    .link { color: var(--md-sys-color-primary); font-weight: 500; white-space: nowrap; }

    .parts > li { padding: 6px 0 10px; }
    .part {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      min-height: 44px;
      padding: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: start;
    }
    button.part { cursor: pointer; }
    .part .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .space { width: 20px; flex-shrink: 0; }
    .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .name { overflow-wrap: anywhere; }
    .emoji { display: inline-block; width: 22px; margin-inline-end: 6px; text-align: center; }
    .figure { font: 500 14px/20px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bar { display: block; height: 4px; margin-top: 2px; margin-inline-end: 28px; border-radius: 2px; background: var(--md-sys-color-surface-container-high); overflow: hidden; }
    .bar > span { display: block; height: 100%; border-radius: 2px; background: var(--md-sys-color-primary); }
    .payments { margin-top: 8px; }
    .payments li { display: flex; align-items: center; gap: 4px; min-height: 40px; }
    .payments a { flex: 1; min-width: 0; display: flex; flex-direction: column; color: inherit; text-decoration: none; }
    .payments a:hover .text { text-decoration: underline; }
    .payments .text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 13px/18px 'Roboto', sans-serif; }
    .payments .figure { margin: 0 4px 0 8px; font-weight: 400; font-size: 13px; }
    .payments .muted { font: 400 12px/16px 'Roboto', sans-serif; }
    .year { display: flex; align-items: center; gap: 8px; min-height: 48px; }

    .empty { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 48px 24px; text-align: center; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .empty p { max-width: 460px; }
    @media (max-width: 1000px) { .columns { grid-template-columns: minmax(0, 1fr); } }
    @media (max-width: 600px) {
      .pick { height: 44px; border-radius: 22px; }
      .payments li { min-height: 48px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'view-ownership': ViewOwnership;
  }
}
