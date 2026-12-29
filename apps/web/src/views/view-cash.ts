import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
  api, cashApi, type CashEntry, type CashFound, type CashOverview, type CashWallet, type InvestmentPayment,
} from '../api/client';
import { NOTIFY_EVENT, type ToastDetail } from '../components/app-toast';
import { PaymentSearch } from '../components/payment-rows';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { appBar, icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import {
  categoryIcon, categoryName, countText, lastWallet, notExplained, rememberWallet, type CashCategory,
} from '../utils/cash';
import { formatDay, money, todayHere } from '../utils/recurring';
import { getAppBasePath } from '../utils/router-paths';
import { monthName } from '../utils/savings-pace';
import { transactionLink } from '../utils/search';
import { titleOf } from '../utils/titles';
import '../components/cash-count';
import '../components/cash-entry';
import '../components/cash-lots';
import '../components/wallet-editor';

/** What was entered, listed before "show more". */
const LISTED = 8;

/** Wallets: what was taken out in cash, what it went on and what is left. */
@customElement('view-cash')
export class ViewCash extends LitElement {
  @state() private data: CashOverview | null = null;
  @state() private categories: CashCategory[] = [];
  @state() private loadError = '';
  @state() private error = '';
  @state() private busy = false;
  @state() private selectedId = '';
  /** The withdrawal a link led to. */
  @state() private lotId = '';
  @state() private editing: CashWallet | 'new' | null = null;
  @state() private startWith = '';
  @state() private paying: CashEntry | 'new' | null = null;
  @state() private allEntries = false;
  @state() private missing = false;
  @state() isMobile = false;

  private search = new PaymentSearch(this, (text) => cashApi.search(text), (e) => {
    this.error = `${this.t('load_failed')}: ${e?.message ?? e}`;
  });
  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
    const query = new URLSearchParams(window.location.search);
    void this.load().then(() => {
      const wallets = this.data?.wallets ?? [];
      const lot = query.get('lot');
      const of = lot && wallets.find((w) => w.lots.some((l) => l.id === lot));
      this.selectedId = (of || wallets.find((w) => w.id === query.get('wallet')) || lastWallet(wallets))?.id ?? '';
      if (of) this.lotId = lot;
      if (this.data && !wallets.length && query.has('setup')) this.editing = 'new';
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`cash.${key}`, params);
  }

  private get wallet(): CashWallet | undefined {
    const list = this.data?.wallets;
    return list?.find((w) => w.id === this.selectedId) ?? list?.[0];
  }

  private load = async () => {
    try {
      const [data, categories] = await Promise.all([cashApi.get(), api.get('/categories')]);
      this.data = data;
      this.categories = categories;
      this.loadError = '';
    } catch (e: any) {
      console.error('[Cash] load failed', e);
      this.loadError = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  };

  private goBack() {
    window.location.href = new URL(getAppBasePath(document.baseURI), window.location.origin).href;
  }

  private select(id: string) {
    this.selectedId = id;
    this.lotId = '';
    this.allEntries = false;
    this.missing = false;
    this.error = '';
    this.search.reset();
    rememberWallet(id);
  }

  private async change(work: () => Promise<unknown>, toast?: ToastDetail) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      await work();
      await this.load();
      if (toast) window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: toast }));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.busy = false;
    }
  }

  /** Into the wallet, and from now on all of its account by themselves. */
  private add(f: CashFound, wallet: CashWallet) {
    const linked = wallet.accountIds.includes(f.accountId);
    return this.change(async () => {
      if (!linked) {
        const { name, categoryId, accountIds } = wallet;
        await cashApi.update(wallet.id, { name, categoryId, accountIds: [...accountIds, f.accountId] });
      }
      const open = linked ? f : (await cashApi.get()).found.find((x) => x.accountId === f.accountId);
      const shown = new Set(f.withdrawals.map((w) => w.id));
      const ids = open?.withdrawals.filter((w) => shown.has(w.id)).map((w) => w.id) ?? [];
      if (ids.length) await cashApi.put(wallet.id, ids);
      if (!this.selectedId) this.selectedId = wallet.id;
    }, { message: this.t('added', { name: wallet.name }) });
  }

  private addOne(p: InvestmentPayment, wallet: CashWallet) {
    return this.change(async () => {
      await cashApi.put(wallet.id, [p.id]);
      void this.search.run();
    }, {
      message: this.t('added', { name: wallet.name }),
      action: { label: this.t('undo'), run: () => void this.change(() => cashApi.leaveOut([p.id])) },
    });
  }

  // ---- Rendering ----

  private renderWallet(w: CashWallet) {
    const left = notExplained(w.lots);
    return html`
      <section class="d-panel">
        <div class="head">
          ${icon('account_balance_wallet', 22)}
          <h2>${w.name}</h2>
          <button class="d-icon-btn small" title="${this.t('edit')}" aria-label="${this.t('edit')}: ${w.name}"
            @click="${() => { this.editing = w; }}">${icon('edit', 18)}</button>
        </div>
        ${w.lots.length ? html`
          <div>
            <p class="headline"><strong>${money(left)}</strong> ${this.t('not_explained')}</p>
            <p class="muted">${this.t('not_explained_hint')}</p>
          </div>
        ` : nothing}
        <div class="acts">
          <button class="d-btn small" @click="${() => { this.paying = 'new'; }}">${icon('add', 18)}<span>${this.t('pay')}</span></button>
        </div>
        <cash-lots
          .wallet="${w}"
          .wallets="${this.data!.wallets}"
          .categories="${this.categories}"
          .openId="${this.lotId}"
          @changed="${() => { this.lotId = ''; void this.load(); }}"></cash-lots>
      </section>
    `;
  }

  private renderWent(w: CashWallet) {
    const { categories, unexplained } = w.went;
    const rows = [
      ...categories.map((c) => ({ icon: categoryIcon(this.categories, c.categoryId), name: categoryName(this.categories, c.categoryId), amount: c.amount, open: false })),
      ...(unexplained > 0 ? [{ icon: '❔', name: this.t('went_left'), amount: unexplained, open: true }] : []),
    ];
    // With nothing said yet it would only repeat what is not explained
    if (!categories.length) return nothing;
    const most = Math.max(...rows.map((r) => r.amount));
    return html`
      <section class="d-panel">
        <div class="head"><h2>${this.t('went')}</h2><span class="muted">${this.t('went_since', { month: monthName(w.since.slice(0, 7)) })}</span></div>
        <ul class="went">
          ${rows.map((r) => html`
            <li class="${r.open ? 'left' : ''}">
              <span class="name"><span class="emoji" aria-hidden="true">${r.icon}</span>${r.name}</span>
              <span class="figure">${money(r.amount)}</span>
              <span class="bar" aria-hidden="true"><span style="width: ${((r.amount / most) * 100).toFixed(1)}%"></span></span>
            </li>
          `)}
        </ul>
      </section>
    `;
  }

  private renderEntries(w: CashWallet) {
    const { entries } = w;
    if (!entries.length) return nothing;
    const today = todayHere();
    const shown = this.allEntries ? entries : entries.slice(0, LISTED);
    return html`
      <section class="d-panel">
        <h2>${this.t('entries')}</h2>
        <ul>
          ${shown.map((e) => {
            const category = categoryName(this.categories, e.categoryId);
            const about = [formatDay(e.day, today), e.divided ? null : category].filter((x) => x && x !== e.description).join(' · ');
            const label = `${this.t(e.divided ? 'entry_divided' : 'entry_edit')}: ${e.description}`;
            return html`
              <li class="entry">
                <span class="emoji" aria-hidden="true">${e.divided ? '🔀' : categoryIcon(this.categories, e.categoryId)}</span>
                <span class="what"><span class="text">${e.description}</span><span class="muted">${about}</span></span>
                <span class="figure">${money(e.amount)}</span>
                ${e.divided ? html`
                  <a class="d-icon-btn small" href="${transactionLink(e)}" title="${this.t('entry_divided')}" aria-label="${label}">${icon('open_in_new', 18)}</a>
                ` : html`
                  <button class="d-icon-btn small" title="${this.t('entry_edit')}" aria-label="${label}"
                    @click="${() => { this.paying = e; }}">${icon('edit', 18)}</button>
                `}
              </li>
            `;
          })}
        </ul>
        ${shown.length < entries.length ? html`
          <button class="d-btn-text show" @click="${() => { this.allEntries = true; }}">${this.t('entries_all', { count: entries.length - shown.length })}</button>
        ` : nothing}
      </section>
    `;
  }

  private renderFound(f: CashFound) {
    const { wallets, accounts } = this.data!;
    const linked = accounts.find((a) => a.id === f.accountId)?.walletId;
    const count = f.withdrawals.length;
    const today = todayHere();
    const into = linked ? wallets.filter((w) => w.id === linked) : wallets;
    const say = (key: string) => this.t(count === 1 ? `${key}_one` : key);
    return html`
      <section class="d-panel">
        <h3>${countText('found', count, { account: f.accountName })}</h3>
        ${linked ? nothing : html`<p class="muted">${this.t('found_link')}</p>`}
        <ul class="found">
          ${f.withdrawals.map((w) => html`
            <li class="entry">
              <span class="what"><span class="text" title="${w.description}">${titleOf(w)}</span><span class="muted">${formatDay(w.day, today)}</span></span>
              <span class="figure">${money(w.amount)}</span>
            </li>
          `)}
        </ul>
        <div class="acts">
          ${into.map((w, i) => html`
            <button class="${i ? 'd-btn-outlined' : 'd-btn small'}" ?disabled="${this.busy}" @click="${() => this.add(f, w)}">${this.t('found_in', { name: w.name })}</button>
          `)}
          ${linked ? nothing : html`
            <button class="d-btn-outlined" @click="${() => { this.startWith = f.accountId; this.editing = 'new'; }}">${this.t('add_wallet')}</button>
          `}
          <button class="d-btn-text" ?disabled="${this.busy}"
            @click="${() => this.change(() => cashApi.leaveOut(f.withdrawals.map((w) => w.id)), { message: this.t('found_dismissed') })}">${say('found_no')}</button>
        </div>
      </section>
    `;
  }

  private renderMissing(w: CashWallet) {
    const { search } = this;
    const today = todayHere();
    return html`
      <section class="d-panel">
        <button class="fold" aria-expanded="${this.missing}" @click="${() => { this.missing = !this.missing; if (this.missing) void search.run(); }}">
          <span>${this.t('missing')}</span>${icon(this.missing ? 'expand_less' : 'expand_more', 20)}
        </button>
        ${this.missing ? html`
          <p class="muted">${this.t('missing_hint')}</p>
          <input class="d-input" type="search" aria-label="${this.t('missing_placeholder')}" placeholder="${this.t('missing_placeholder')}"
            .value="${search.text}" @input="${(e: Event) => search.type((e.target as HTMLInputElement).value)}" />
          ${!search.found ? nothing : search.found.length ? html`
            <ul class="found">
              ${search.found.map((p) => html`
                <li class="entry">
                  <span class="what"><span class="text" title="${p.description}">${titleOf(p)}</span><span class="muted">${formatDay(p.day, today)}${p.accountName ? ` · ${p.accountName}` : ''}</span></span>
                  <span class="figure">${p.amount > 0 ? '+' : ''}${money(p.amount)}</span>
                  <button class="d-icon-btn small" ?disabled="${this.busy}" title="${this.t('missing_add')}" aria-label="${this.t('missing_add')}: ${titleOf(p)}"
                    @click="${() => this.addOne(p, w)}">${icon('add', 20)}</button>
                </li>
              `)}
            </ul>
          ` : html`<p class="muted">${this.t('missing_none')}</p>`}
        ` : nothing}
      </section>
    `;
  }

  private renderIntro() {
    const { found, accounts } = this.data!;
    const [year, month] = todayHere().split('-').map(Number);
    const since = new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10);
    const list = found.flatMap((f) => f.withdrawals).filter((w) => w.day >= since);
    const total = money(list.reduce((n, w) => n + Math.round(w.amount * 100), 0) / 100);
    return html`
      <section class="d-panel intro">
        ${icon('account_balance_wallet', 40)}
        <h2>${this.t('intro_title')}</h2>
        <p>${this.t('intro')}</p>
        ${accounts.length ? html`<p class="muted">${list.length ? countText('intro_found', list.length, { amount: total }) : this.t('intro_none')}</p>` : nothing}
        <button class="d-btn" @click="${() => { this.startWith = ''; this.editing = 'new'; }}">${this.t('setup')}</button>
      </section>
    `;
  }

  private renderBody() {
    if (this.loadError) return html`<p class="error" role="alert">${this.loadError}</p>`;
    if (!this.data) return html`<div class="m-progress-bar"></div>`;
    const { wallets, found } = this.data;
    const w = this.wallet;
    if (!w) return this.renderIntro();
    return html`
      <div class="picks">
        ${wallets.length > 1 ? wallets.map((x) => html`
          <button class="pick ${x === w ? 'selected' : ''}" aria-pressed="${x === w}" @click="${() => this.select(x.id)}">${x.name}</button>
        `) : nothing}
        <button class="d-btn-text" @click="${() => { this.startWith = ''; this.editing = 'new'; }}">${icon('add', 18)}<span>${this.t('add_wallet')}</span></button>
      </div>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <div class="columns">
        <div class="column">${found.map((f) => this.renderFound(f))}${this.renderWallet(w)}</div>
        <div class="column">
          <cash-count .wallet="${w}" @changed="${this.load}"></cash-count>
          ${this.renderWent(w)}
          ${this.renderEntries(w)}
          ${this.renderMissing(w)}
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
      <cash-entry
        .open="${this.paying}"
        .wallets="${this.data?.wallets ?? []}"
        .categories="${this.categories}"
        .walletId="${this.wallet?.id ?? ''}"
        @close="${() => { this.paying = null; }}"
        @saved="${() => { this.paying = null; void this.load(); }}"></cash-entry>
      <wallet-editor
        .editing="${this.editing}"
        .overview="${this.data}"
        .categories="${this.categories}"
        .accountId="${this.startWith}"
        @close="${() => { this.editing = null; }}"
        @saved="${(e: CustomEvent<string | null>) => {
          this.editing = null;
          void this.load().then(() => this.select(e.detail ?? this.data?.wallets[0]?.id ?? ''));
        }}"></wallet-editor>
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css`
    .scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .scroll > * { width: 100%; max-width: 1280px; box-sizing: border-box; flex-shrink: 0; }
    .picks { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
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
    .columns { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 16px; align-items: start; }
    .column { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    .head { display: flex; align-items: center; gap: 10px; }
    .head .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .head h2 { flex: 1; min-width: 0; }
    .headline + .muted { margin-top: 2px; }

    .emoji { display: inline-block; width: 22px; margin-inline-end: 8px; text-align: center; flex-shrink: 0; }
    .figure { font: 500 14px/20px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .went { display: flex; flex-direction: column; gap: 12px; }
    .went li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; }
    .went .name { overflow-wrap: anywhere; }
    .bar { grid-column: 1 / -1; height: 4px; border-radius: 2px; background: var(--md-sys-color-surface-container-high); overflow: hidden; }
    .bar > span { display: block; height: 100%; border-radius: 2px; background: var(--md-sys-color-primary); }
    .left .bar > span { background: var(--md-sys-color-outline); }

    .entry { display: flex; align-items: center; gap: 4px; min-height: 44px; }
    .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .what .muted { font: 400 12px/16px 'Roboto', sans-serif; }
    .entry .figure { margin: 0 4px 0 8px; font-weight: 400; }
    .entry a { text-decoration: none; }
    .found { max-height: 280px; overflow-y: auto; }
    .show { align-self: flex-start; margin-inline-start: -16px; }
    .picks > .d-btn-text:first-child { margin-inline-start: -16px; }
    .fold { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 28px; padding: 0; background: none; color: inherit; font: 500 16px/22px 'Roboto', sans-serif; text-align: start; cursor: pointer; }

    .intro { align-items: center; padding: 40px 24px; text-align: center; }
    .intro > .m-icon { color: var(--md-sys-color-primary); }
    .intro p { max-width: 560px; text-wrap: pretty; }
    @media (max-width: 1000px) { .columns { grid-template-columns: minmax(0, 1fr); } }
    @media (max-width: 600px) {
      .pick { height: 44px; border-radius: 22px; }
      .fold { min-height: 44px; margin: -8px 0; }
      .entry { min-height: 48px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'view-cash': ViewCash;
  }
}
